-- Unclaimed classes still allow class data entry, but device controls require ownership.
create or replace function public.set_screen_hidden(p_classroom text, p_hidden boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception '需要管理员验证'; end if;
  if not public.is_homeroom(p_classroom) then raise exception '无权控制 % 教室设备', p_classroom; end if;
  if p_hidden is null then raise exception '隐藏选项无效'; end if;
  update public.classrooms set screen_hidden = p_hidden where id = p_classroom;
  if not found then raise exception '班级无效'; end if;
end $$;

create or replace function public.set_schedule_hidden(p_classroom text, p_hidden boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception '需要管理员验证'; end if;
  if not public.is_homeroom(p_classroom) then raise exception '无权控制 % 教室设备', p_classroom; end if;
  if p_hidden is null then raise exception '隐藏选项无效'; end if;
  update public.classrooms set schedule_hidden = p_hidden where id = p_classroom;
  if not found then raise exception '班级无效'; end if;
end $$;
