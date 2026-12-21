-- Directors can claim a roster entry in the same way as homeroom teachers.
alter table public.grade_directors alter column user_id drop not null;

-- Replace Lexie's explicitly disposable test account with an unclaimed roster entry.
do $$
declare v_user uuid;
begin
  select user_id into v_user from public.grade_directors
    where grade = '8' and public.name_key(teacher_name) = public.name_key('Lexie');
  if v_user is not null then
    update public.grade_directors set user_id = null where grade = '8' and user_id = v_user;
    delete from auth.users where id = v_user;
  end if;
end $$;

create function public.director_claim_for_name(p_name text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('grade', grade, 'claimed', user_id is not null)
  from public.grade_directors where public.name_key(teacher_name) = public.name_key(p_name)
$$;
revoke execute on function public.director_claim_for_name(text) from public, anon;
grant execute on function public.director_claim_for_name(text) to authenticated, service_role;
