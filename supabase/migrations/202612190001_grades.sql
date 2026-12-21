alter table public.classrooms drop constraint classrooms_id_check;
alter table public.classrooms add constraint classrooms_id_check check (id = 'Test' or id ~ '^(8-[1-6]|9-[1-7])$');
insert into public.classrooms(id) select '9-' || i from generate_series(1,7) i;

-- Only the backend provisions directors. A signature identifies the login, never the permission.
create table public.grade_directors (
  grade text primary key check (grade in ('8','9')),
  teacher_name text not null check (public.name_key(teacher_name) <> ''),
  user_id uuid unique not null references auth.users(id) on delete cascade
);
alter table public.grade_directors enable row level security;
grant all on public.grade_directors to service_role;

create function public.director_for_name(p_name text) returns text
language sql stable security definer set search_path = '' as $$
  select grade from public.grade_directors where public.name_key(teacher_name) = public.name_key(p_name)
$$;

create function public.can_unbind(p_classroom text) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.is_maintainer() or (public.is_admin() and exists (
    select 1 from public.grade_directors where user_id = auth.uid() and grade = split_part(p_classroom, '-', 1)
  ))
$$;

create or replace function public.is_homeroom(p_classroom text) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.can_unbind(p_classroom) or exists (
    select 1 from public.homerooms where classroom_id = p_classroom and user_id = auth.uid()
  )
$$;

create or replace function public.unbind_device(p_classroom text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_device uuid;
begin
  if not public.can_unbind(p_classroom) then raise exception '仅管理员和本年级主任可解绑'; end if;
  select device_id into v_device from public.classrooms where id = p_classroom for update;
  update public.classrooms set device_id = null where id = p_classroom;
  update public.devices set connected = false where id = v_device;
end $$;
create or replace function public.bind_device(p_device uuid, p_classroom text, p_name text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not (public.is_admin() or auth.role() = 'service_role') then raise exception '需要管理员验证'; end if;
  -- Lock the classrooms in order so concurrent swaps cannot deadlock.
  perform id from public.classrooms order by id for update;
  if not exists(select 1 from public.classrooms where id = p_classroom) then raise exception '班级不存在'; end if;
  if exists(select 1 from public.classrooms where id = p_classroom and device_id is not null and device_id <> p_device) then
    raise exception '该班级已被其他设备绑定';
  end if;
  -- Moving a device also releases its previous classroom.
  if exists (select 1 from public.classrooms where device_id = p_device and id <> p_classroom
    and not (public.can_unbind(id) and public.can_unbind(p_classroom))) then
    raise exception '请联系管理员或年级主任解绑原班级';
  end if;
  insert into public.devices(id, name) values(p_device, left(p_name, 100))
    on conflict(id) do update set name = excluded.name, connected = false;
  update public.classrooms set device_id = null where device_id = p_device;
  update public.classrooms set device_id = p_device where id = p_classroom;
end $$;

-- Keep the grade window separate so lifting it preserves each homeroom's own pause.
alter table public.classrooms add column grade_from timestamptz, add column grade_until timestamptz;

create function public.set_grade_mute(p_grade text, p_from timestamptz, p_until timestamptz) returns void
language plpgsql security definer set search_path = '' as $$
declare v_from timestamptz := coalesce(p_from, clock_timestamp());
begin
  if p_grade is null or p_grade not in ('8','9') or not public.can_unbind(p_grade || '-1') then
    raise exception '仅管理员和本年级主任可暂停全年级广播';
  end if;
  if p_until is not null and (p_until <= v_from or p_until <= clock_timestamp() or p_until > clock_timestamp() + interval '400 days') then
    raise exception '暂停时间无效';
  end if;
  update public.classrooms set grade_from = case when p_until is not null then v_from end, grade_until = p_until
    where split_part(id, '-', 1) = p_grade;
end $$;

create or replace function public.create_broadcast(p_id uuid, p_body text, p_classrooms text[], p_source uuid, p_teacher_name text,
  p_repeat_count integer, p_auto_close boolean, p_emotion text, p_voice_type integer, p_style text, p_banner_position text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_muted text[];
begin
  if not public.is_admin() then raise exception '需要管理员验证'; end if;
  select coalesce(array_agg(id order by id), '{}') into v_muted from public.classrooms
    where id = any(p_classrooms) and (
      (now() >= mute_from and now() < mute_until and not public.is_homeroom(id))
      or (now() >= grade_from and now() < grade_until and not public.can_unbind(id))
    );
  if v_muted <> '{}' and not exists(select 1 from public.broadcasts where id = p_id) and p_classrooms <@ v_muted then
    raise exception '% 已暂停接收广播', array_to_string(v_muted, '、');
  end if;
  return public.create_broadcast_unchecked(p_id, p_body, array(select c from unnest(p_classrooms) c where c <> all(v_muted)), p_source,
    p_teacher_name, p_repeat_count, p_auto_close, p_emotion, p_voice_type, p_style, p_banner_position);
end $$;
create or replace function public.classroom_status() returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception '需要管理员验证'; end if;
  return jsonb_build_object('server_now', clock_timestamp(), 'classrooms', (
    select jsonb_agg(jsonb_build_object('id', c.id, 'device_id', c.device_id, 'device_name', d.name,
      'last_seen_at', d.last_seen_at, 'screen_hidden', c.screen_hidden, 'schedule_hidden', c.schedule_hidden, 'bazaar_enabled', c.bazaar_enabled,
      'can_unbind', public.can_unbind(c.id), 'grade_from', c.grade_from, 'grade_until', c.grade_until,
      'mute_from', c.mute_from, 'mute_until', c.mute_until, 'manage', public.can_manage(c.id), 'own', public.is_homeroom(c.id),
      'homeroom', case when h.classroom_id is not null then jsonb_build_object('teacher_name', h.teacher_name, 'claimed', h.user_id is not null,
        'mine', h.user_id = auth.uid()) end,
      'connected', coalesce(d.connected and d.last_seen_at > clock_timestamp() - interval '270 seconds', false)) order by c.id)
    from public.classrooms c left join public.devices d on d.id = c.device_id left join public.homerooms h on h.classroom_id = c.id
  ));
end $$;

revoke execute on function public.director_for_name(text), public.can_unbind(text),
  public.set_grade_mute(text,timestamptz,timestamptz) from public, anon;
grant execute on function public.director_for_name(text) to anon, authenticated, service_role;
grant execute on function public.can_unbind(text), public.set_grade_mute(text,timestamptz,timestamptz) to authenticated, service_role;
