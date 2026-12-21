alter table public.classrooms add column preview_since timestamptz;

-- A replacement device needs fresh consent. Old pixels remain inaccessible after re-enabling.
create function public.reset_preview() returns trigger language plpgsql set search_path = '' as $$
begin
  if new.device_id is distinct from old.device_id then new.preview_since := null; end if;
  return new;
end $$;
create trigger reset_preview before update of device_id on public.classrooms
  for each row execute function public.reset_preview();

create function public.set_screen_preview(p_classroom text, p_enabled boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.can_unbind(p_classroom) then raise exception '无权控制教室设备'; end if;
  update public.classrooms set preview_since = case when p_enabled then coalesce(preview_since, clock_timestamp()) end
    where id = p_classroom and device_id is not null;
  if not found then raise exception '请先绑定设备'; end if;
end $$;

-- Use absolute times so the receiver need not rely on the PC time zone or a visible timetable.
create function public.preview_windows(p_classroom text, p_day date)
returns table(starts_at timestamptz, ends_at timestamptz)
language sql stable security definer set search_path = '' as $$
  with schedule as (
    select b.days -> (coalesce((s.makeup_days ->> p_day::text)::int, extract(isodow from p_day)::int) - 1) as bells
    from public.lesson_bells b left join public.schedules s on s.classroom_id = p_classroom
  )
  select (p_day + right(bells->>(i-1),5)::time) at time zone 'Asia/Shanghai',
         (p_day + left(bells->>i,5)::time) at time zone 'Asia/Shanghai'
  from schedule, generate_series(1,jsonb_array_length(bells)-1) i
$$;

create function public.device_preview() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('classroom', id, 'since', preview_since, 'windows',
    (select coalesce(jsonb_agg(w), '[]') from public.preview_windows(c.id, (now() at time zone 'Asia/Shanghai')::date) w))
  from public.classrooms c where device_id = auth.uid() and preview_since is not null
$$;

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values ('screen-previews','screen-previews',false,196608,array['image/jpeg']);

create function public.preview_writer(p_name text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists(select from public.classrooms c,
    public.preview_windows(c.id, (now() at time zone 'Asia/Shanghai')::date) w
    where c.device_id = auth.uid() and c.preview_since is not null and p_name = c.id || '.jpg'
      and now() >= w.starts_at and now() < w.ends_at)
$$;

create function public.preview_reader(p_name text, p_updated timestamptz) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists(select from public.classrooms c where p_name = c.id || '.jpg'
    and p_updated >= c.preview_since and public.can_unbind(c.id))
$$;

-- Storage upsert needs SELECT on the existing object as well as INSERT and UPDATE.
create policy preview_read on storage.objects for select to authenticated using (
  bucket_id = 'screen-previews' and (public.preview_reader(name, updated_at) or public.preview_writer(name)));
create policy preview_insert on storage.objects for insert to authenticated with check (
  bucket_id = 'screen-previews' and public.preview_writer(name));
create policy preview_replace on storage.objects for update to authenticated using (
  bucket_id = 'screen-previews' and public.preview_writer(name))
  with check (bucket_id = 'screen-previews' and public.preview_writer(name));

create function public.screen_previews() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_object_agg(c.id, o.updated_at), '{}')
  from public.classrooms c left join storage.objects o on o.bucket_id = 'screen-previews'
    and o.name = c.id || '.jpg' and o.updated_at >= c.preview_since
  where c.preview_since is not null and public.can_unbind(c.id)
$$;

revoke execute on function public.preview_windows(text,date), public.device_preview(), public.reset_preview(),
 public.preview_reader(text,timestamptz), public.preview_writer(text), public.screen_previews(), public.set_screen_preview(text,boolean)
 from public, anon;
grant execute on function public.preview_reader(text,timestamptz), public.preview_writer(text),
 public.screen_previews(), public.set_screen_preview(text,boolean) to authenticated;

create or replace function public.classroom_status() returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception '需要管理员验证'; end if;
  return jsonb_build_object('server_now', clock_timestamp(), 'classrooms', (
    select jsonb_agg(jsonb_build_object('id', c.id, 'device_id', c.device_id, 'device_name', d.name, 'preview_enabled', c.preview_since is not null,
      'last_seen_at', d.last_seen_at, 'screen_hidden', c.screen_hidden, 'schedule_hidden', c.schedule_hidden, 'bazaar_enabled', c.bazaar_enabled,
      'can_unbind', public.can_unbind(c.id), 'manages_grade', public.manages_grade(c.id), 'grade_from', c.grade_from, 'grade_until', c.grade_until,
      'mute_from', c.mute_from, 'mute_until', c.mute_until, 'manage', public.can_manage(c.id), 'own', public.is_homeroom(c.id),
      'homeroom', case when h.classroom_id is not null then jsonb_build_object('teacher_name', h.teacher_name, 'claimed', h.user_id is not null,
        'mine', h.user_id = auth.uid()) end,
      'connected', coalesce(d.connected and d.last_seen_at > clock_timestamp() - interval '270 seconds', false)) order by c.id)
    from public.classrooms c left join public.devices d on d.id = c.device_id left join public.homerooms h on h.classroom_id = c.id
  ));
end $$;
create or replace function public.display_state() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('server_now', clock_timestamp(), 'preview', public.device_preview(), 'items', '[]'::jsonb, 'schedule', null, 'birthdays', null)
    || coalesce(public.device_screen(), '{}'::jsonb)
$$;

create or replace function public.device_heartbeat(p_connected boolean default true) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_class text; v_screen jsonb;
begin
  select id into v_class from public.classrooms where device_id = auth.uid();
  if v_class is null then return jsonb_build_object('active', false, 'server_now', clock_timestamp()); end if;
  update public.devices set last_seen_at = clock_timestamp(), connected = p_connected where id = auth.uid();
  v_screen := public.device_screen();
  return jsonb_build_object('active', true, 'classroom_id', v_class, 'server_now', clock_timestamp(),
    'preview', public.device_preview(), 'display', v_screen->'items', 'schedule', v_screen->'schedule', 'catalog', v_screen->'catalog', 'birthdays', v_screen->'birthdays');
end $$;

