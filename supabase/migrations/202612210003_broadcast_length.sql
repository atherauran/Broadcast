create or replace function public.create_broadcast(p_id uuid, p_body text, p_classrooms text[], p_source uuid, p_teacher_name text,
  p_repeat_count integer, p_auto_close boolean, p_emotion text, p_voice_type integer, p_style text, p_banner_position text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_muted text[];
begin
  if not public.is_admin() then raise exception '需要管理员验证'; end if;
  -- Existing IDs still pass through the original idempotency check.
  if p_style = 'fullscreen' and char_length(btrim(p_body)) > 200
    and not exists(select 1 from public.broadcasts where id = p_id) then
    raise exception '全屏广播最多 200 字';
  end if;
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
