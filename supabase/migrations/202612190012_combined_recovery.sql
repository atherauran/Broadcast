-- One request recovers both kinds of delivery; the existing RPCs remain available to deployed clients.
create function public.pending_deliveries() returns jsonb
language sql stable security invoker set search_path = '' as $$
  select jsonb_build_object('broadcasts', public.pending_broadcasts(), 'files', public.pending_file_transfers())
$$;
revoke execute on function public.pending_deliveries() from public, anon;
grant execute on function public.pending_deliveries() to authenticated;
