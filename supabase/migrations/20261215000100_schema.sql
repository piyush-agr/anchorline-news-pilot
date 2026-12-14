create extension if not exists pg_cron;
create extension if not exists pg_net;

create table rules_versions (
  id bigint generated always as identity primary key,
  patch jsonb not null default '{}'::jsonb,
  effective_at timestamptz not null default now(),
  reason text not null,
  quote text,
  email_id bigint,
  created_at timestamptz not null default now()
);

create table sources (
  id text primary key,
  name text not null,
  alpha numeric not null,
  beta numeric not null,
  wins int not null default 0,
  losses int not null default 0,
  start_trust numeric not null
);

create table event_priors (
  id text primary key,
  start_prior numeric not null,
  alpha numeric not null default 2,
  beta numeric not null default 2,
  wins int not null default 0,
  losses int not null default 0
);

create table news_items (
  id bigint generated always as identity primary key,
  source_id text not null references sources(id),
  external_id text not null,
  url text not null,
  headline text not null,
  body text not null default '',
  symbols text[] not null default '{}',
  published_at timestamptz not null,
  status text not null default 'new',
  drop_reason text,
  triage jsonb,
  attempts int not null default 0,
  created_at timestamptz not null default now(),
  unique (source_id, external_id)
);
create index on news_items (status, published_at desc);

create table news_clusters (
  id bigint generated always as identity primary key,
  symbol text not null,
  event_type text not null,
  direction text not null,
  first_published_at timestamptz not null,
  headline text not null,
  best_source_id text not null references sources(id),
  links jsonb not null default '[]'::jsonb,
  item_ids bigint[] not null default '{}',
  decided boolean not null default false,
  attempts int not null default 0,
  created_at timestamptz not null default now()
);
create index on news_clusters (symbol, event_type, first_published_at desc);

create table candidates (
  id bigint generated always as identity primary key,
  cluster_id bigint references news_clusters(id),
  kind text not null default 'entry',
  symbol text not null,
  event_type text not null,
  confidence int,
  expected_move_pct numeric,
  horizon_days int,
  reason text,
  evidence_quote text,
  risks text,
  source_id text references sources(id),
  source_trust numeric,
  event_prior numeric,
  score numeric,
  news_url text,
  headline text,
  news_published_at timestamptz,
  decision text not null,
  rejected_by text,
  rejection_reason text,
  checks jsonb,
  price_at_decision numeric,
  model text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on candidates (decision, created_at desc);

create table trades (
  id bigint generated always as identity primary key,
  code text generated always as ('ANC-T' || case when id < 10 then '0' else '' end || id::text) stored,
  candidate_id bigint references candidates(id),
  symbol text not null,
  company text,
  sector text not null,
  event_type text not null,
  source_id text not null references sources(id),
  reason text not null check (length(reason) > 20),
  evidence_quote text,
  headline text not null,
  news_url text not null check (news_url like 'http%'),
  links jsonb not null default '[]'::jsonb,
  news_published_at timestamptz,
  confidence int not null,
  score numeric not null,
  horizon_days int,
  status text not null default 'pending',
  qty int not null,
  entry_limit numeric,
  submitted_at timestamptz not null default now(),
  entry_price numeric,
  entry_at timestamptz,
  stop_price numeric,
  target_price numeric,
  high_water numeric,
  last_price numeric,
  "trailing" boolean not null default false,
  legs_set boolean not null default false,
  order_seq int not null default 0,
  exit_intent text,
  exit_price numeric,
  exit_at timestamptz,
  exit_reason text,
  exit_note text,
  pnl numeric,
  pnl_pct numeric,
  spy_entry numeric,
  spy_exit numeric,
  spy_return_pct numeric,
  excess_pct numeric,
  learned boolean not null default false
);
create unique index one_live_trade_per_symbol on trades (symbol) where status in ('pending', 'open', 'closing');

create table orders (
  alpaca_id text primary key,
  trade_id bigint references trades(id),
  client_order_id text,
  symbol text not null,
  side text not null,
  type text,
  order_class text,
  status text not null,
  qty numeric,
  filled_qty numeric not null default 0,
  filled_avg_price numeric,
  limit_price numeric,
  stop_price numeric,
  submitted_at timestamptz,
  filled_at timestamptz,
  updated_at timestamptz not null default now()
);

create table source_trust_history (
  id bigint generated always as identity primary key,
  kind text not null,
  key text not null,
  before numeric not null,
  after numeric not null,
  trade_id bigint references trades(id),
  created_at timestamptz not null default now(),
  unique (kind, key, trade_id)
);

create table positions_snapshots (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  positions jsonb not null
);

create table equity_snapshots (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  equity numeric not null,
  cash numeric not null,
  last_equity numeric,
  spy numeric not null,
  is_close boolean not null default false
);
create index on equity_snapshots (at);

create table anand_days (
  day date primary key,
  candidate_id bigint references candidates(id),
  symbol text,
  entry_price numeric,
  close_price numeric,
  return_pct numeric,
  value numeric not null
);

create table families (
  id int primary key,
  name text not null,
  share_pct numeric not null
);

create table emails_out (
  id bigint generated always as identity primary key,
  kind text not null,
  dedupe_key text unique,
  subject text not null,
  body_text text not null,
  body_html text not null,
  message_id text,
  in_reply_to text,
  status text not null,
  error text,
  created_at timestamptz not null default now()
);

create table emails_in (
  id bigint generated always as identity primary key,
  uid bigint not null unique,
  message_id text,
  from_address text not null,
  subject text,
  body text,
  received_at timestamptz not null,
  verified boolean not null default false,
  verification text,
  classification text not null,
  action text,
  asks_for_change boolean not null default false,
  created_at timestamptz not null default now()
);
alter table rules_versions add constraint rules_email_fk foreign key (email_id) references emails_in(id);

create table ai_calls (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  model text not null,
  purpose text not null,
  tokens_in int not null default 0,
  tokens_out int not null default 0,
  cost_usd numeric not null default 0,
  latency_ms int,
  ok boolean not null,
  error text
);
create index on ai_calls (at desc);

create table runs (
  id bigint generated always as identity primary key,
  job text not null,
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  status text not null default 'running',
  counts jsonb not null default '{}'::jsonb,
  errors text[] not null default '{}'
);
create index on runs (job, started_at desc);

create table config_state (
  id int primary key default 1 check (id = 1),
  go_live_at timestamptz,
  kill_switch boolean not null default false,
  kill_reason text,
  pause_day date,
  pace_stage int not null default 0,
  pace_note text,
  start_equity numeric not null default 100000,
  start_spy numeric,
  updated_at timestamptz not null default now()
);

create table job_locks (
  name text primary key,
  holder uuid not null,
  expires_at timestamptz not null
);

-- The only table the browser can read directly. It carries a nudge to refetch plus one public sentence.
create table activity (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  kind text not null,
  message text not null,
  trade_id bigint
);

create function acquire_lock(p_name text, p_holder uuid, p_seconds int) returns boolean
language sql security definer set search_path = public as $$
  with got as (
    insert into job_locks (name, holder, expires_at)
    values (p_name, p_holder, now() + make_interval(secs => p_seconds))
    on conflict (name) do update
      set holder = excluded.holder, expires_at = excluded.expires_at
      where job_locks.expires_at < now()
    returning 1
  )
  select exists (select 1 from got);
$$;

create function release_lock(p_name text, p_holder uuid) returns void
language sql security definer set search_path = public as $$
  update job_locks set expires_at = now() - interval '1 second' where name = p_name and holder = p_holder;
$$;

do $$
declare t text;
begin
  for t in select tablename from pg_tables where schemaname = 'public' loop
    execute format('alter table public.%I enable row level security', t);
  end loop;
end $$;

grant usage on schema public to service_role, anon;
grant select, insert, update on all tables in schema public to service_role;
grant usage, select on all sequences in schema public to service_role;
grant execute on function acquire_lock(text, uuid, int), release_lock(text, uuid) to service_role;
revoke execute on function acquire_lock(text, uuid, int), release_lock(text, uuid) from public, anon, authenticated;

grant select on activity to anon;
create policy "anyone can read activity" on activity for select to anon using (true);
alter publication supabase_realtime add table activity;
