-- Keys are school dates, values are ISO weekdays (Monday = 1). Keep the regular week intact.
alter table public.schedules add column makeup_days jsonb not null default '{}';

create function public.set_makeup_day(p_classroom text, p_date date, p_weekday int) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  today date := (now() at time zone 'Asia/Shanghai')::date;
  result jsonb;
begin
  if not public.can_manage(p_classroom) then raise exception '无权修改本班课表'; end if;
  if p_date is null or p_date < today or p_date > today + 365 or extract(isodow from p_date) < 6 then
    raise exception '请选择一年内的周六或周日';
  end if;
  if p_weekday not between 1 and 5 then raise exception '请选择周一至周五的课表'; end if;
  -- Lock the row so two teachers setting different dates keep both changes.
  select makeup_days into result from public.schedules where classroom_id = p_classroom for update;
  if not found then raise exception '请先保存本班课表'; end if;
  select coalesce(jsonb_object_agg(key, value), '{}') into result
    from jsonb_each(result) where key::date >= today and key::date <> p_date;
  if p_weekday is not null then
    result := result || jsonb_build_object(to_char(p_date, 'YYYY-MM-DD'), p_weekday);
  end if;
  update public.schedules set makeup_days = result where classroom_id = p_classroom;
  return result;
end $$;

revoke execute on function public.set_makeup_day(text,date,int) from public, anon;
grant execute on function public.set_makeup_day(text,date,int) to authenticated, service_role;

create or replace function public.device_catalog() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('subjects', (select jsonb_object_agg(id, jsonb_build_object('label', label, 'rest', rest)) from public.subjects),
    'bells', (select days from public.lesson_bells),
    'makeup_days', (select makeup_days from public.schedules where classroom_id = public.device_classroom()))
$$;

create or replace function public.device_duty_note() returns jsonb
language sql stable security definer set search_path = '' as $$
  with today as (select (now() at time zone 'Asia/Shanghai')::date as day),
  roster as (
    select s.duties, coalesce((s.makeup_days->>to_char(t.day, 'YYYY-MM-DD'))::int, extract(isodow from t.day)::int) - 1 as idx
    from public.schedules s, today t where s.classroom_id = public.device_classroom()
  ),
  lines as (
    select string_agg((d->>'task') || '：' || (d->'days'->>idx), E'\n' order by k) as text
    from roster, jsonb_array_elements(duties) with ordinality as x(d, k)
    where d->'days'->>idx <> ''
  )
  select case when l.text is null then '[]'::jsonb else jsonb_build_array(jsonb_build_object(
    'id', md5(public.device_classroom() || t.day::text)::uuid, 'kind', 'note', 'content', jsonb_build_object('text', l.text, 'color', 'green', 'duty', true),
    'starts_at', '2000-01-01T00:00:00Z'::timestamptz, 'ends_at', (t.day + 1)::timestamp at time zone 'Asia/Shanghai',
    'teacher_name', '今日值日')) end
  from lines l, today t
$$;
