-- Reads the address and the shared secret from Vault, so neither appears in SQL or in cron.job.
create function call_job(p_job text) returns bigint
language sql security definer set search_path = public as $$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'app_base_url') || '/api/jobs/' || p_job,
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'cron_secret')),
    body := '{}'::jsonb,
    timeout_milliseconds := 15000
  );
$$;
revoke execute on function call_job(text) from public, anon, authenticated;

-- All times UTC. December is EST, so 14:30 UTC is the 9:30 am open.
select cron.schedule('preflight', '0 13 * * 1-5', $$select public.call_job('preflight')$$);
select cron.schedule('preopen', '30 13 * * 1-5', $$select public.call_job('preopen')$$);
select cron.schedule('report', '0 14 * * 1-5', $$select public.call_job('report')$$);
select cron.schedule('cycle', '*/5 14-20 * * 1-5', $$select public.call_job('cycle')$$);
select cron.schedule('exits', '40 20 * * 1-5', $$select public.call_job('exits')$$);
select cron.schedule('close_day', '15 21 * * 1-5', $$select public.call_job('close_day')$$);
select cron.schedule('inbox', '*/10 * * * *', $$select public.call_job('inbox')$$);
select cron.schedule('final_report', '30 3 19 12 *', $$select public.call_job('final_report')$$);
select cron.schedule('health', '0 6 * * *', $$select public.call_job('health')$$);
