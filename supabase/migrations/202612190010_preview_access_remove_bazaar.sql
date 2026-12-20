-- All teachers may view enabled previews; device controls remain restricted.
create or replace function public.preview_reader(p_name text, p_updated timestamptz) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.is_admin() and exists(select from public.classrooms c where p_name = c.id || '.jpg'
    and p_updated >= c.preview_since)
$$;

create or replace function public.screen_previews() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_object_agg(c.id, o.updated_at), '{}')
  from public.classrooms c left join storage.objects o on o.bucket_id = 'screen-previews'
    and o.name = c.id || '.jpg' and o.updated_at >= c.preview_since
  where c.preview_since is not null and public.is_admin()
$$;

create or replace function public.classroom_status() returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception '需要管理员验证'; end if;
  return jsonb_build_object('server_now', clock_timestamp(), 'classrooms', (
    select jsonb_agg(jsonb_build_object('id', c.id, 'device_id', c.device_id, 'device_name', d.name, 'preview_enabled', c.preview_since is not null,
      'last_seen_at', d.last_seen_at, 'screen_hidden', c.screen_hidden, 'schedule_hidden', c.schedule_hidden,
      'can_unbind', public.can_unbind(c.id), 'manages_grade', public.manages_grade(c.id), 'grade_from', c.grade_from, 'grade_until', c.grade_until,
      'mute_from', c.mute_from, 'mute_until', c.mute_until, 'manage', public.can_manage(c.id), 'own', public.is_homeroom(c.id),
      'homeroom', case when h.classroom_id is not null then jsonb_build_object('teacher_name', h.teacher_name, 'claimed', h.user_id is not null,
        'mine', h.user_id = auth.uid()) end,
      'connected', coalesce(d.connected and d.last_seen_at > clock_timestamp() - interval '270 seconds', false)) order by c.id)
    from public.classrooms c left join public.devices d on d.id = c.device_id left join public.homerooms h on h.classroom_id = c.id
  ));
end $$;

-- Keep the historical ledger and a no-op state RPC for older classroom clients.
-- Their subscriptions must continue working until they are upgraded.
drop function public.record_bazaar_income(uuid,text,integer,uuid);
create or replace function public.bazaar_state() returns jsonb
language sql stable security definer set search_path = '' as $$ select null::jsonb $$;
drop function public.set_bazaar_enabled(text,boolean);
alter table public.classrooms drop column bazaar_enabled;
