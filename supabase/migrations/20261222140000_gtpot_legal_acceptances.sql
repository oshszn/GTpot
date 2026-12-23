create table if not exists public.gtpot_legal_acceptances (
  id bigint generated always as identity primary key,
  wallet_address text not null,
  pot_id text,
  terms_version text not null,
  risk_disclosure_version text not null,
  privacy_policy_version text not null,
  accepted_at timestamptz not null default timezone('utc', now()),
  context text not null default 'join_pot',
  constraint gtpot_legal_acceptances_wallet_format
    check (wallet_address ~ '^G[A-Z0-9]{55}$'),
  constraint gtpot_legal_acceptances_versions
    check (
      length(terms_version) between 1 and 32
      and length(risk_disclosure_version) between 1 and 32
      and length(privacy_policy_version) between 1 and 32
    )
);

create index if not exists gtpot_legal_acceptances_wallet_idx
  on public.gtpot_legal_acceptances(wallet_address);

create index if not exists gtpot_legal_acceptances_pot_idx
  on public.gtpot_legal_acceptances(pot_id)
  where pot_id is not null;

alter table public.gtpot_legal_acceptances enable row level security;

revoke all on table public.gtpot_legal_acceptances from anon, authenticated;
revoke all on sequence public.gtpot_legal_acceptances_id_seq from anon, authenticated;

grant select, insert, update, delete on table public.gtpot_legal_acceptances to service_role;
grant usage, select on sequence public.gtpot_legal_acceptances_id_seq to service_role;
