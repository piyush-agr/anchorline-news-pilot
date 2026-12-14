-- Lets the setup script store the two scheduler settings in Vault without either appearing in SQL text.
create function set_job_secret(p_name text, p_value text) returns void
language plpgsql security definer set search_path = '' as $$
declare existing uuid;
begin
  if p_name not in ('app_base_url', 'cron_secret') then raise exception 'Unknown setting'; end if;
  select id into existing from vault.secrets where name = p_name;
  if existing is null then perform vault.create_secret(p_value, p_name);
  else perform vault.update_secret(existing, p_value);
  end if;
end $$;
revoke execute on function set_job_secret(text, text) from public, anon, authenticated;
grant execute on function set_job_secret(text, text) to service_role;
