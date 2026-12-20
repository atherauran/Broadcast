-- Both functions already check that every target is a distinct, existing classroom.
-- Drop the old seven-room ceiling without changing the delivery or display logic.
do $$
declare
  fn regprocedure;
  definition text;
  old_check constant text := 'coalesce(array_length(p_classrooms, 1), 0) not between 1 and 7';
begin
  foreach fn in array array[
    'public.create_broadcast_unchecked(uuid,text,text[],uuid,text,integer,boolean,text,integer,text,text)'::regprocedure,
    'public.create_display_item(uuid,text,text[],jsonb,text,timestamptz,integer,timestamptz)'::regprocedure
  ] loop
    definition := pg_get_functiondef(fn);
    if strpos(definition, old_check) = 0 then raise exception 'Unexpected target validation in %', fn; end if;
    execute replace(definition, old_check, 'coalesce(array_ndims(p_classrooms), 0) <> 1');
  end loop;
end $$;
