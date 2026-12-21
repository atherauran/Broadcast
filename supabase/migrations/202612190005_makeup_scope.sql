-- Apply or cancel the whole selection in one transaction, using each class's own week.
create function public.set_makeup_scope(p_scope text, p_date date, p_weekday integer) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  room text;
  result jsonb := '{}';
begin
  if not public.is_maintainer() then raise exception '无权调课，仅维护者可操作'; end if;
  if p_scope is null or p_scope not in ('8', '9', 'Test') then raise exception '调课范围无效'; end if;
  for room in select classroom_id from public.schedules
    where split_part(classroom_id, '-', 1) = p_scope order by classroom_id
  loop
    result := result || jsonb_build_object(room, public.set_makeup_day(room, p_date, p_weekday));
  end loop;
  if result = '{}' then raise exception '请先在班务中保存课表'; end if;
  return result;
end $$;

revoke execute on function public.set_makeup_scope(text,date,integer) from public, anon;
grant execute on function public.set_makeup_scope(text,date,integer) to authenticated, service_role;
