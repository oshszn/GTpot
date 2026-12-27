alter table public.gtpot_pots
  add column if not exists contribution_frequency text,
  add column if not exists schedule_anchor_round integer,
  add column if not exists schedule_anchor_at timestamptz;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'gtpot_pots_contribution_frequency_check'
      and conrelid = 'public.gtpot_pots'::regclass
  ) then
    alter table public.gtpot_pots
      add constraint gtpot_pots_contribution_frequency_check
      check (contribution_frequency is null or contribution_frequency in ('3d', '7d', '14d', '21d', '1m'));
  end if;

  if not exists (
    select 1
    from pg_constraint
    where conname = 'gtpot_pots_schedule_anchor_round_check'
      and conrelid = 'public.gtpot_pots'::regclass
  ) then
    alter table public.gtpot_pots
      add constraint gtpot_pots_schedule_anchor_round_check
      check (schedule_anchor_round is null or schedule_anchor_round > 0);
  end if;

  if not exists (
    select 1
    from pg_constraint
    where conname = 'gtpot_pots_schedule_anchor_pair_check'
      and conrelid = 'public.gtpot_pots'::regclass
  ) then
    alter table public.gtpot_pots
      add constraint gtpot_pots_schedule_anchor_pair_check
      check ((schedule_anchor_round is null) = (schedule_anchor_at is null));
  end if;
end
$$;
