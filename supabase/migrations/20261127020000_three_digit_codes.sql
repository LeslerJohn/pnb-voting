begin;

-- Retain existing passes and ballots while tracking the new finite code space.
alter table public.party_passes add column if not exists code_digits smallint not null default 12 check (code_digits in (3, 12));

create or replace function public.party_issue(p jsonb) returns jsonb
language plpgsql set search_path = ''
as $$
declare
  current_phase text;
  requested integer := coalesce((p->>'count')::integer, jsonb_array_length(p->'hashes'));
  remaining integer;
  picked text[];
begin
  -- All batches reserve unused codes under the same lock, including concurrent requests.
  select phase into current_phase from public.party_poll where id for update;
  if current_phase not in ('setup', 'open') then
    return jsonb_build_object('status', 'phase');
  end if;
  if requested is null or requested < 1 or requested > 500 then
    return jsonb_build_object('status', 'invalid');
  end if;
  select greatest(0, 1000 - count(*))::integer into remaining from public.party_passes where code_digits = 3;
  if requested > remaining then
    return jsonb_build_object('status', 'capacity', 'remaining', remaining);
  end if;
  select coalesce(array_agg(code_hash order by position), array[]::text[]) into picked
  from (
    select candidate as code_hash, min(ordinal) as position
    from jsonb_array_elements_text(p->'hashes') with ordinality as candidates(candidate, ordinal)
    where not exists (select 1 from public.party_passes existing where existing.code_hash = candidate)
    group by candidate order by min(ordinal) limit requested
  ) available;
  if cardinality(picked) < requested then
    return jsonb_build_object('status', 'capacity', 'remaining', remaining);
  end if;
  insert into public.party_passes (code_hash, code_digits) select unnest(picked), 3;
  return jsonb_build_object('status', 'ok', 'hashes', to_jsonb(picked), 'remaining', remaining - requested);
end
$$;

create or replace function public.party_snapshot(p jsonb) returns jsonb
language sql stable set search_path = ''
as $$
  select jsonb_build_object(
    'phase', poll.phase,
    'raceVisible', poll.race_visible,
    'nominees', coalesce((
      select jsonb_agg(jsonb_build_object('id', n.id, 'category', n.category, 'name', n.name, 'photo', n.photo) order by n.created_at, n.id)
      from public.party_nominees n
    ), '[]'::jsonb),
    'turnout', case when p->>'view' in ('host', 'stage') or poll.phase = 'revealed' then (select count(*) from public.party_ballots) end,
    'issued', case when p->>'view' = 'host' then (select count(*) from public.party_passes) end,
    'codesRemaining', case when p->>'view' = 'host' then (select greatest(0, 1000 - count(*)) from public.party_passes where code_digits = 3) end,
    'results', case when poll.phase = 'revealed' then tally.results end,
    'raceResults', case when poll.phase = 'revealed' or (
      poll.race_visible and poll.phase in ('open', 'closed') and p->>'view' in ('host', 'stage')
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

revoke execute on function public.party_issue(jsonb), public.party_snapshot(jsonb) from public, anon, authenticated;
grant execute on function public.party_issue(jsonb), public.party_snapshot(jsonb) to service_role;

commit;
