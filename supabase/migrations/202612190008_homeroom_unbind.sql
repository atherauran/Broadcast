-- Unbinding a homeroom must not grant grade-wide controls or bypass a grade pause.
create or replace function public.manages_grade(p_classroom text) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.is_maintainer() or (public.is_admin() and exists (
    select 1 from public.grade_directors where user_id = auth.uid() and grade = split_part(p_classroom, '-', 1)
  ))
$$;

revoke execute on function public.manages_grade(text) from public, anon;
grant execute on function public.manages_grade(text) to authenticated, service_role;

create or replace function public.is_homeroom(p_classroom text) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.manages_grade(p_classroom) or exists (
    select 1 from public.homerooms where classroom_id = p_classroom and user_id = auth.uid()
  )
$$;

create or replace function public.can_unbind(p_classroom text) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.is_admin() and public.is_homeroom(p_classroom)
$$;

create or replace function public.unbind_device(p_classroom text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_device uuid;
begin
  if not public.can_unbind(p_classroom) then raise exception '仅本班班主任、本年级主任和管理员可解绑'; end if;
  select device_id into v_device from public.classrooms where id = p_classroom for update;
  update public.classrooms set device_id = null where id = p_classroom;
  update public.devices set connected = false where id = v_device;
end $$;

create or replace function public.set_grade_mute(p_grade text, p_from timestamptz, p_until timestamptz) returns void
language plpgsql security definer set search_path = '' as $$
declare v_from timestamptz := coalesce(p_from, clock_timestamp());
begin
  if p_grade is null or p_grade not in ('8','9') or not public.manages_grade(p_grade || '-1') then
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
      or (now() >= grade_from and now() < grade_until and not public.manages_grade(id))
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
      'can_unbind', public.can_unbind(c.id), 'manages_grade', public.manages_grade(c.id), 'grade_from', c.grade_from, 'grade_until', c.grade_until,
      'mute_from', c.mute_from, 'mute_until', c.mute_until, 'manage', public.can_manage(c.id), 'own', public.is_homeroom(c.id),
      'homeroom', case when h.classroom_id is not null then jsonb_build_object('teacher_name', h.teacher_name, 'claimed', h.user_id is not null,
        'mine', h.user_id = auth.uid()) end,
      'connected', coalesce(d.connected and d.last_seen_at > clock_timestamp() - interval '270 seconds', false)) order by c.id)
    from public.classrooms c left join public.devices d on d.id = c.device_id left join public.homerooms h on h.classroom_id = c.id
  ));
end $$;
