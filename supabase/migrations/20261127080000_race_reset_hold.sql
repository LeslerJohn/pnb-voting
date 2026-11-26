begin;

alter table public.party_poll add column if not exists race_hold boolean not null default false;

create or replace function public.party_snapshot(p jsonb) returns jsonb
language sql stable set search_path = ''
as $$
  select jsonb_build_object(
    'phase', poll.phase,
    'raceVisible', poll.race_visible,
    'stageView', case when p->>'view' in ('host', 'stage') then poll.stage_view end,
    'stageCategory', case when p->>'view' in ('host', 'stage') then poll.stage_category end,
    'revealStarted', case when p->>'view' in ('host', 'stage') then poll.reveal_started end,
    'racePlayStarted', case when p->>'view' in ('host', 'stage') then poll.race_play_started end,
    'raceHold', case when p->>'view' in ('host', 'stage') then poll.race_hold end,
    'nominees', coalesce((
      select jsonb_agg(jsonb_build_object('id', n.id, 'category', n.category, 'name', n.name, 'photo', n.photo) order by n.created_at, n.id)
      from public.party_nominees n
    ), '[]'::jsonb),
    'turnout', case when p->>'view' in ('host', 'stage') then (select count(*) from public.party_ballots) end,
    'issued', case when p->>'view' = 'host' then (select count(*) from public.party_passes) end,
    'codesRemaining', case when p->>'view' = 'host' then (select greatest(0, 1000 - count(*)) from public.party_passes where code_digits = 3) end,
    'results', case when poll.phase = 'revealed' and p->>'view' in ('host', 'stage') then tally.results end,
    'raceResults', case when p->>'view' in ('host', 'stage') and (
      poll.phase = 'revealed' or (poll.race_visible and poll.phase in ('open', 'closed'))
    ) then tally.results end
  )
  from public.party_poll poll
  cross join lateral (
    select coalesce(jsonb_agg(jsonb_build_object('id', n.id, 'votes', coalesce(v.votes, 0))
      order by coalesce(v.votes, 0) desc, n.name, n.id), '[]'::jsonb) as results
    from public.party_nominees n
    left join (
      select nominee_id, count(*) as votes from (
        select female_id as nominee_id from public.party_ballots
        union all
        select male_id as nominee_id from public.party_ballots
      ) choices group by nominee_id
    ) v on v.nominee_id = n.id
    where poll.phase = 'revealed' or (
      poll.race_visible and poll.phase in ('open', 'closed') and p->>'view' in ('host', 'stage')
    )
  ) tally where poll.id
$$;

create or replace function public.party_display(p jsonb) returns jsonb
language plpgsql set search_path = ''
as $$
declare
  current_phase text;
  previous_view text;
  previous_category text;
  reset_play boolean := false;
  reset_race boolean := false;
begin
  select phase, stage_view, stage_category into current_phase, previous_view, previous_category
  from public.party_poll where id for update;
  if p ? 'reset' then
    if jsonb_typeof(p->'reset') is distinct from 'boolean' then
      return jsonb_build_object('status', 'invalid');
    end if;
    reset_race := (p->>'reset')::boolean;
  end if;
  if p ? 'visible' then
    if jsonb_typeof(p->'visible') is distinct from 'boolean' then
      return jsonb_build_object('status', 'invalid');
    end if;
    if current_phase not in ('setup', 'open', 'closed') then
      return jsonb_build_object('status', 'phase');
    end if;
  end if;
  if p ? 'view' and p->>'view' not in ('qr', 'nominees', 'race', 'results') then
    return jsonb_build_object('status', 'invalid');
  end if;
  if p ? 'category' and p->>'category' not in ('female', 'male') then
    return jsonb_build_object('status', 'invalid');
  end if;
  if reset_race
    or (p ? 'view' and p->>'view' is distinct from previous_view)
    or (p ? 'category' and p->>'category' is distinct from previous_category) then
    reset_play := true;
  end if;
  update public.party_poll set
    race_visible = case when p ? 'visible' then (p->>'visible')::boolean else race_visible end,
    stage_view = case when reset_race then 'race' when p ? 'view' then p->>'view' else stage_view end,
    stage_category = case when p ? 'category' then p->>'category' else stage_category end,
    race_play_started = case when reset_play then '{}'::jsonb else race_play_started end,
    race_hold = case
      when reset_race then true
      when p ? 'visible' and (p->>'visible')::boolean then false
      else race_hold
    end
  where id;
  return jsonb_build_object('status', 'ok');
end
$$;

create or replace function public.party_reveal(p jsonb) returns jsonb
language plpgsql set search_path = ''
as $$
declare
  current_phase text;
  selected_category text := p->>'category';
begin
  select phase into current_phase from public.party_poll where id for update;
  if selected_category not in ('female', 'male') then
    return jsonb_build_object('status', 'invalid');
  end if;
  if current_phase not in ('closed', 'revealed') then
    return jsonb_build_object('status', 'phase');
  end if;
  update public.party_poll set
    phase = 'revealed',
    stage_view = 'race',
    stage_category = selected_category,
    reveal_started = jsonb_set(reveal_started, array[selected_category], to_jsonb(now()), true),
    race_play_started = jsonb_set(race_play_started, array[selected_category], to_jsonb(now()), true),
    race_hold = false
  where id;
  return jsonb_build_object('status', 'ok');
end
$$;

create or replace function public.party_phase(p jsonb) returns jsonb
language plpgsql set search_path = ''
as $$
declare
  before_phase text;
  after_phase text := p->>'phase';
  required_count integer;
begin
  select phase, contestants_per_category into before_phase, required_count from public.party_poll where id for update;
  if before_phase = after_phase then
    return jsonb_build_object('status', 'ok');
  end if;
  if after_phase = 'open' then
    if (select count(*) from public.party_nominees where category = 'female') <> required_count
      or (select count(*) from public.party_nominees where category = 'male') <> required_count then
      return jsonb_build_object('status', 'nominees');
    end if;
    if before_phase = 'setup' and not exists (select 1 from public.party_passes) then
      return jsonb_build_object('status', 'passes');
    end if;
  elsif (before_phase, after_phase) not in (
    ('open', 'closed'),
    ('closed', 'open'),
    ('closed', 'revealed'),
    ('revealed', 'open')
  ) then
    return jsonb_build_object('status', 'phase');
  end if;
  update public.party_poll set
    phase = after_phase,
    reveal_started = case when after_phase = 'open' then '{}'::jsonb else reveal_started end,
    race_play_started = case when after_phase = 'open' then '{}'::jsonb else race_play_started end,
    race_hold = case when after_phase = 'open' then false else race_hold end
  where id;
  return jsonb_build_object('status', 'ok');
end
$$;

revoke execute on function
  public.party_snapshot(jsonb), public.party_display(jsonb), public.party_reveal(jsonb), public.party_phase(jsonb)
from public, anon, authenticated;
grant execute on function
  public.party_snapshot(jsonb), public.party_display(jsonb), public.party_reveal(jsonb), public.party_phase(jsonb)
to service_role;

commit;
