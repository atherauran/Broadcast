-- The composer needs classroom status, makeup dates and bells before it can safely send.
create function public.teacher_startup() returns jsonb
language sql security invoker set search_path = '' as $$
  select public.classroom_status() || jsonb_build_object(
    'schedules', coalesce((select jsonb_agg(s) from public.schedules s), '[]'::jsonb),
    'bells', (select days from public.lesson_bells)
  )
$$;
revoke execute on function public.teacher_startup() from public, anon;
grant execute on function public.teacher_startup() to authenticated;

-- Look up the few unexpired broadcasts before joining delivery history.
create index broadcasts_expires_idx on public.broadcasts(expires_at);
create or replace function public.pending_broadcasts() returns jsonb
language sql security definer set search_path = '' as $$
  select jsonb_build_object('server_now', clock_timestamp(), 'items', coalesce((
    select jsonb_agg(jsonb_build_object('delivery_id', d.id, 'broadcast_id', b.id, 'body', b.body,
      'teacher_name', b.teacher_name, 'repeat_count', b.repeat_count, 'auto_close', b.auto_close,
      'emotion', b.emotion, 'voice_type', b.voice_type, 'style', b.style, 'banner_position', b.banner_position,
      'created_at', b.created_at, 'expires_at', b.expires_at)
      order by b.created_at, b.id)
    from public.broadcasts b join public.deliveries d on d.broadcast_id = b.id
    where b.expires_at > statement_timestamp() and d.started_at is null
      and d.device_id = (select auth.uid()) and d.classroom_id = (select public.device_classroom())
  ), '[]'::jsonb))
$$;

-- Finished file deliveries stay in history, outside the device's polling index.
create index file_deliveries_pending_idx on public.file_deliveries(device_id, transfer_id)
  where downloaded_at is null and failed_at is null;
create or replace function public.pending_file_transfers() returns jsonb
language sql security definer set search_path = '' as $$
  select jsonb_build_object('server_now', clock_timestamp(), 'items', coalesce((
    select jsonb_agg(jsonb_build_object('delivery_id', d.id, 'transfer_id', f.id, 'filename', f.filename,
      'size_bytes', f.size_bytes, 'object_path', f.object_path, 'expires_at', f.expires_at) order by f.created_at, f.id)
    from public.file_deliveries d join public.file_transfers f on f.id = d.transfer_id
    where d.device_id = (select auth.uid()) and d.classroom_id = (select public.device_classroom())
      and d.downloaded_at is null and d.failed_at is null and f.deleted_at is null and f.expires_at > statement_timestamp()
  ), '[]'::jsonb))
$$;

-- Avoid invoking the Edge Function on an empty bucket with no outstanding reservations.
select cron.schedule('cleanup-classroom-files', '*/15 * * * *', $job$
  select net.http_post(
    url := 'https://kmuuixuiipqxzeyoawap.supabase.co/functions/v1/broadcast-api',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-file-cleanup-token',
      (select decrypted_secret from vault.decrypted_secrets where name = 'file_cleanup_token')),
    body := '{"action":"cleanup-files"}'::jsonb,
    timeout_milliseconds := 60000
  )
  where exists (select 1 from public.file_transfers where deleted_at is null)
    or exists (select 1 from storage.objects where bucket_id = 'classroom-files');
$job$);
