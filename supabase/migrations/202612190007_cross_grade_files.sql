-- Keep the existing distinct classroom check and file limits, but allow both grades.
do $$
declare
  definition text := pg_get_functiondef('public.prepare_file_transfer(uuid,text,bigint,text[],text)'::regprocedure);
  old_check constant text := 'coalesce(cardinality(p_classrooms), 0) not between 1 and 7';
begin
  if strpos(definition, old_check) = 0 then raise exception 'Unexpected file target validation'; end if;
  execute replace(definition, old_check, 'coalesce(array_ndims(p_classrooms), 0) <> 1');
end $$;
