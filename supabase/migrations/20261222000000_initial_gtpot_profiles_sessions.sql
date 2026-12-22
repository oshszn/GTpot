create table if not exists public.gtpot_profiles (
  wallet_address text primary key,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  constraint gtpot_profiles_wallet_address_format
    check (wallet_address ~ '^G[A-Z0-9]{55}$')
);

create table if not exists public.gtpot_sessions (
  session_hash text primary key,
  wallet_address text not null references public.gtpot_profiles(wallet_address) on delete cascade,
  expires_at timestamptz not null,
  created_at timestamptz not null default timezone('utc', now()),
  constraint gtpot_sessions_hash_format
    check (session_hash ~ '^[a-f0-9]{64}$')
);

create index if not exists gtpot_sessions_wallet_address_idx
  on public.gtpot_sessions(wallet_address);

create index if not exists gtpot_sessions_expires_at_idx
  on public.gtpot_sessions(expires_at);

alter table public.gtpot_profiles enable row level security;
alter table public.gtpot_sessions enable row level security;

revoke all on table public.gtpot_profiles from anon, authenticated;
revoke all on table public.gtpot_sessions from anon, authenticated;

grant select, insert, update, delete on table public.gtpot_profiles to service_role;
grant select, insert, update, delete on table public.gtpot_sessions to service_role;
