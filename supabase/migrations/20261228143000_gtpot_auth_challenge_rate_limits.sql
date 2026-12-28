create table if not exists public.gtpot_auth_challenge_rate_limits (
  client_hash text primary key,
  window_started_at timestamptz not null,
  request_count integer not null,
  expires_at timestamptz not null,
  created_at timestamptz not null default timezone('utc', now()),
  constraint gtpot_auth_challenge_rate_limits_hash_format
    check (client_hash ~ '^[a-f0-9]{64}$'),
  constraint gtpot_auth_challenge_rate_limits_request_count
    check (request_count between 1 and 11)
);

create index if not exists gtpot_auth_challenge_rate_limits_expires_at_idx
  on public.gtpot_auth_challenge_rate_limits(expires_at);

alter table public.gtpot_auth_challenge_rate_limits enable row level security;

revoke all on table public.gtpot_auth_challenge_rate_limits from anon, authenticated;
grant select, insert, update, delete on table public.gtpot_auth_challenge_rate_limits to service_role;

create policy gtpot_auth_challenge_rate_limits_authenticated_deny
  on public.gtpot_auth_challenge_rate_limits
  for all to authenticated
  using (false)
  with check (false);

create or replace function public.gtpot_consume_auth_challenge_rate_limit(p_client_hash text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_now timestamptz := clock_timestamp();
  v_request_count integer;
begin
  if p_client_hash is null or p_client_hash !~ '^[a-f0-9]{64}$' then
    raise exception 'Invalid authentication challenge rate-limit key.'
      using errcode = '22023';
  end if;

  insert into public.gtpot_auth_challenge_rate_limits as current_window (
    client_hash,
    window_started_at,
    request_count,
    expires_at
  )
  values (
    p_client_hash,
    v_now,
    1,
    v_now + interval '10 minutes'
  )
  on conflict (client_hash) do update
  set
    window_started_at = case
      when current_window.window_started_at <= v_now - interval '5 minutes' then v_now
      else current_window.window_started_at
    end,
    request_count = case
      when current_window.window_started_at <= v_now - interval '5 minutes' then 1
      else least(current_window.request_count + 1, 11)
    end,
    expires_at = case
      when current_window.window_started_at <= v_now - interval '5 minutes'
        then v_now + interval '10 minutes'
      else current_window.expires_at
    end
  returning request_count into v_request_count;

  with expired as (
    select client_hash
    from public.gtpot_auth_challenge_rate_limits
    where expires_at <= v_now
    order by expires_at
    limit 100
  )
  delete from public.gtpot_auth_challenge_rate_limits as rate_limit
  using expired
  where rate_limit.client_hash = expired.client_hash;

  with expired as (
    select flow_token_hash, wallet_address
    from public.gtpot_auth_challenges
    where expires_at <= v_now
    order by expires_at
    limit 100
  )
  delete from public.gtpot_auth_challenges as challenge
  using expired
  where challenge.flow_token_hash = expired.flow_token_hash
    and challenge.wallet_address = expired.wallet_address;

  return v_request_count <= 10;
end;
$function$;

revoke all on function public.gtpot_consume_auth_challenge_rate_limit(text) from public, anon, authenticated;
grant execute on function public.gtpot_consume_auth_challenge_rate_limit(text) to service_role;
