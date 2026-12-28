create table if not exists public.gtpot_auth_challenges (
  flow_token_hash text not null,
  wallet_address text not null,
  challenge_transaction text not null,
  expires_at timestamptz not null,
  created_at timestamptz not null default timezone('utc', now()),
  primary key (flow_token_hash, wallet_address),
  constraint gtpot_auth_challenges_flow_token_hash_format
    check (flow_token_hash ~ '^[a-f0-9]{64}$'),
  constraint gtpot_auth_challenges_wallet_address_format
    check (wallet_address ~ '^G[A-Z0-9]{55}$')
);

create index if not exists gtpot_auth_challenges_expires_at_idx
  on public.gtpot_auth_challenges(expires_at);

alter table public.gtpot_auth_challenges enable row level security;

revoke all on table public.gtpot_auth_challenges from anon, authenticated;
grant select, insert, update, delete on table public.gtpot_auth_challenges to service_role;

create policy gtpot_auth_challenges_authenticated_deny
  on public.gtpot_auth_challenges
  for all to authenticated
  using (false)
  with check (false);
