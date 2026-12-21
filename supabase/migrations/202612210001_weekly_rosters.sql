alter table public.classrooms add column roster_enabled boolean not null default true;

create function public.set_roster_enabled(p_classroom text, p_enabled boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() or not public.is_homeroom(p_classroom) then raise exception '无权控制教室设备'; end if;
  update public.classrooms set roster_enabled = p_enabled where id = p_classroom and id like '8-%';
  if not found then raise exception '此班级暂无名单'; end if;
end $$;
revoke execute on function public.set_roster_enabled(text,boolean) from public, anon;
grant execute on function public.set_roster_enabled(text,boolean) to authenticated, service_role;

-- Only the current cards are retained. No names in classroom status or Realtime payloads.
create schema roster;
revoke all on schema roster from public, anon, authenticated;
create table roster.cards(classroom text primary key, monday date not null, items jsonb not null);
create table roster.pending(request_id bigint primary key);

create function roster.refresh(feed jsonb, today date) returns void
language plpgsql set search_path = '' as $$
declare
  monday date := today - extract(isodow from today)::int + 1;
begin
  if feed->'ok' is distinct from 'true'::jsonb or jsonb_typeof(feed->'late') is distinct from 'array'
      or jsonb_typeof(feed->'detention') is distinct from 'array' then return; end if;

  -- Detention dates are scheduled sessions. Late dates are incidents served the following week.
  with records as (
    select '本周留堂' as title, r, (r->>'date')::date as day, nullif(trim(r->>'location'),'') as location
    from jsonb_array_elements(feed->'detention') r
    union all
    select '本周迟到处罚', r, (r->>'date')::date + 7, null
    from jsonb_array_elements(feed->'late') r
  ), sessions as (
    select replace(r->>'className','.','-') as room, title,
      case when title = '本周留堂' then day end as session_day, location,
      string_agg(distinct trim(r->>'name'), '、' order by trim(r->>'name')) as names
    from records where day between monday and monday + 6 and trim(r->>'name') <> ''
      and r->>'className' ~ '^8[.][0-9]+$'
      and today between (feed->'term'->>'first')::date and (feed->'term'->>'lastDay')::date
    group by 1,2,3,4
  ), notes as (
    select room, title, string_agg(case when session_day is null then names else
      concat_ws('  ', to_char(session_day,'FMMM月FMDD日'),location) || E'\n' || names end,
      E'\n' order by session_day, location) as body
    from sessions group by room, title
  ), changed as (
    insert into roster.cards as old (classroom, monday, items)
    select c.id, monday, coalesce(jsonb_agg(jsonb_build_object(
      'id', md5(c.id || monday::text || title)::uuid, 'kind','note',
      'content',jsonb_build_object('title',title,'text',body,'color','yellow'),
      'teacher_name',title, 'starts_at','2000-01-02T00:00:00Z'::timestamptz,
      'ends_at', least(monday + 7, (feed->'term'->>'lastDay')::date + 1)::timestamp at time zone 'Asia/Shanghai'
    ) order by title) filter (where room is not null),'[]'::jsonb)
    from public.classrooms c left join notes on c.id = room where c.id like '8-%' group by c.id
    on conflict (classroom) do update set monday = excluded.monday, items = excluded.items
      where (old.monday,old.items) is distinct from (excluded.monday,excluded.items)
    returning classroom
  )
  -- Wake the same device subscriptions used by the desktop visibility toggle.
  update public.classrooms set roster_enabled = roster_enabled where id in (select classroom from changed) and roster_enabled;
end $$;

-- Consume the previous asynchronous GET before queuing the next one. Discard raw responses immediately.
create function roster.poll() returns void language plpgsql set search_path = '' as $$
declare endpoint text; response text;
begin
  select decrypted_secret into endpoint from vault.decrypted_secrets where name = 'g8_roster_url';
  if endpoint is null then return; end if;
  delete from net._http_response where id in (select request_id from roster.pending) and status_code = 200
    returning content into response;
  delete from net._http_response where id in (select request_id from roster.pending);
  delete from roster.pending;
  insert into roster.pending values (net.http_get(url := endpoint, timeout_milliseconds := 15000));
  if response is not null then
    begin
      perform roster.refresh(response::jsonb, (now() at time zone 'Asia/Shanghai')::date);
    exception when data_exception then
      raise warning 'Invalid weekly roster response';
    end;
  end if;
end $$;
select cron.schedule('weekly-classroom-rosters','30 seconds','select roster.poll()');

create or replace function public.device_screen() returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when c.screen_hidden then jsonb_build_object('items', '[]'::jsonb, 'schedule', null, 'catalog', null, 'birthdays', null)
    else jsonb_build_object('items', public.device_duty_note() ||
      coalesce((select items from roster.cards where classroom = c.id and c.roster_enabled
        and (now() at time zone 'Asia/Shanghai')::date between monday and monday + 6),'[]'::jsonb) || public.device_display_items(),
      'schedule', case when c.schedule_hidden then null else public.device_schedule() end,
      'catalog', case when c.schedule_hidden then null else public.device_catalog() end, 'birthdays', public.device_birthdays()) end
  from public.classrooms c where c.id = public.device_classroom()
$$;
create or replace function public.classroom_status() returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception '需要管理员验证'; end if;
  return jsonb_build_object('server_now', clock_timestamp(), 'classrooms', (
    select jsonb_agg(jsonb_build_object('id', c.id, 'device_id', c.device_id, 'device_name', d.name, 'preview_enabled', c.preview_since is not null,
      'roster_enabled', c.roster_enabled, 'last_seen_at', d.last_seen_at, 'screen_hidden', c.screen_hidden, 'schedule_hidden', c.schedule_hidden,
      'can_unbind', public.can_unbind(c.id), 'manages_grade', public.manages_grade(c.id), 'grade_from', c.grade_from, 'grade_until', c.grade_until,
      'mute_from', c.mute_from, 'mute_until', c.mute_until, 'manage', public.can_manage(c.id), 'own', public.is_homeroom(c.id),
      'homeroom', case when h.classroom_id is not null then jsonb_build_object('teacher_name', h.teacher_name, 'claimed', h.user_id is not null,
        'mine', h.user_id = auth.uid()) end,
      'connected', coalesce(d.connected and d.last_seen_at > clock_timestamp() - interval '270 seconds', false)) order by c.id)
    from public.classrooms c left join public.devices d on d.id = c.device_id left join public.homerooms h on h.classroom_id = c.id
  ));
end $$;
