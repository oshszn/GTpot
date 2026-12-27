create table if not exists public.gtpot_pots (
  pot_id text primary key,
  name text not null,
  owner_address text not null references public.gtpot_profiles(wallet_address) on delete cascade,
  members text[] not null default '{}',
  status text not null default 'Awaiting members',
  target_count integer,
  fixed_contribution bigint,
  on_chain boolean not null default false,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'gtpot_pots_target_count_check'
      and conrelid = 'public.gtpot_pots'::regclass
  ) then
    alter table public.gtpot_pots
      add constraint gtpot_pots_target_count_check
      check (target_count is null or (target_count between 3 and 10));
  end if;

  if not exists (
    select 1
    from pg_constraint
    where conname = 'gtpot_pots_fixed_contribution_check'
      and conrelid = 'public.gtpot_pots'::regclass
  ) then
    alter table public.gtpot_pots
      add constraint gtpot_pots_fixed_contribution_check
      check (fixed_contribution is null or fixed_contribution >= 10000000);
  end if;
end
$$;

create table if not exists public.gtpot_transactions (
  id uuid primary key,
  wallet_address text not null references public.gtpot_profiles(wallet_address) on delete cascade,
  pot_id text references public.gtpot_pots(pot_id) on delete set null,
  method text not null,
  status text not null,
  hash text,
  xdr text,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create table if not exists public.gtpot_notifications (
  id uuid primary key default gen_random_uuid(),
  wallet_address text not null references public.gtpot_profiles(wallet_address) on delete cascade,
  kind text not null,
  title text not null,
  body text not null,
  read boolean not null default false,
  created_at timestamptz not null default timezone('utc', now())
);

create table if not exists public.gtpot_indexer_checkpoints (
  network_id text not null,
  contract_id text not null,
  cursor text,
  ledger bigint,
  updated_at timestamptz not null default timezone('utc', now()),
  primary key (network_id, contract_id)
);

create table if not exists public.gtpot_contract_events (
  event_id text primary key,
  network_id text not null,
  contract_id text not null,
  ledger bigint,
  tx_hash text,
  type text,
  topic jsonb,
  value jsonb,
  raw jsonb,
  processed_at timestamptz not null default timezone('utc', now())
);

create table if not exists public.gtpot_notification_outbox (
  id uuid primary key,
  wallet_address text not null references public.gtpot_profiles(wallet_address) on delete cascade,
  kind text not null,
  title text not null,
  body text not null,
  status text not null default 'pending',
  attempts integer not null default 0,
  next_attempt_at timestamptz,
  last_error text,
  created_at timestamptz not null default timezone('utc', now())
);

create table if not exists public.gtpot_notification_preferences (
  wallet_address text primary key references public.gtpot_profiles(wallet_address) on delete cascade,
  email_enabled boolean not null default false,
  application_enabled boolean not null default true,
  updated_at timestamptz not null default timezone('utc', now())
);

create index if not exists gtpot_pots_owner_idx on public.gtpot_pots(owner_address);
create index if not exists gtpot_pots_members_idx on public.gtpot_pots using gin(members);
create index if not exists gtpot_transactions_wallet_idx on public.gtpot_transactions(wallet_address);
create index if not exists gtpot_notifications_wallet_idx on public.gtpot_notifications(wallet_address, read);
create index if not exists gtpot_contract_events_contract_ledger_idx on public.gtpot_contract_events(contract_id, ledger);
create index if not exists gtpot_notification_outbox_pending_idx on public.gtpot_notification_outbox(status, next_attempt_at);

alter table public.gtpot_pots enable row level security;
alter table public.gtpot_transactions enable row level security;
alter table public.gtpot_notifications enable row level security;
alter table public.gtpot_indexer_checkpoints enable row level security;
alter table public.gtpot_contract_events enable row level security;
alter table public.gtpot_notification_outbox enable row level security;
alter table public.gtpot_notification_preferences enable row level security;

revoke all on public.gtpot_pots, public.gtpot_transactions, public.gtpot_notifications, public.gtpot_indexer_checkpoints, public.gtpot_contract_events, public.gtpot_notification_outbox, public.gtpot_notification_preferences from anon, authenticated;
grant select, insert, update, delete on public.gtpot_pots, public.gtpot_transactions, public.gtpot_notifications, public.gtpot_indexer_checkpoints, public.gtpot_contract_events, public.gtpot_notification_outbox, public.gtpot_notification_preferences to service_role;

-- Direct browser access is denied; the server uses service_role and mediates
-- wallet/session authorization. Explicit policies prevent accidental permissive
-- access if a table's RLS configuration is later changed.
create policy gtpot_pots_authenticated_deny on public.gtpot_pots for all to authenticated using (false) with check (false);
create policy gtpot_transactions_authenticated_deny on public.gtpot_transactions for all to authenticated using (false) with check (false);
create policy gtpot_notifications_authenticated_deny on public.gtpot_notifications for all to authenticated using (false) with check (false);
create policy gtpot_contract_events_authenticated_deny on public.gtpot_contract_events for all to authenticated using (false) with check (false);
create policy gtpot_notification_outbox_authenticated_deny on public.gtpot_notification_outbox for all to authenticated using (false) with check (false);
create policy gtpot_notification_preferences_authenticated_deny on public.gtpot_notification_preferences for all to authenticated using (false) with check (false);

-- Existing profile/session/legal tables remain protected from browser access.
create policy gtpot_profiles_authenticated_deny on public.gtpot_profiles for all to authenticated using (false) with check (false);
create policy gtpot_sessions_authenticated_deny on public.gtpot_sessions for all to authenticated using (false) with check (false);
do $$
begin
  if to_regclass('public.gtpot_legal_acceptances') is not null then
    execute 'create policy gtpot_legal_acceptances_authenticated_deny on public.gtpot_legal_acceptances for all to authenticated using (false) with check (false)';
  end if;
end $$;
