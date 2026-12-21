create or replace function public.set_makeup_day(p_classroom text, p_date date, p_weekday int) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  today date := (now() at time zone 'Asia/Shanghai')::date;
  result jsonb;
begin
  if not public.is_maintainer() then raise exception '无权调课，仅维护者可操作'; end if;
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
