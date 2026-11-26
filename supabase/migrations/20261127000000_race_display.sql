begin;

alter table public.party_poll add column if not exists race_visible boolean not null default false;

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
  ) tally
  where poll.id
$$;

create or replace function public.party_display(p jsonb) returns jsonb
language plpgsql set search_path = ''
as $$
declare current_phase text;
begin
  select phase into current_phase from public.party_poll where id for update;
  if jsonb_typeof(p->'visible') is distinct from 'boolean' then
    return jsonb_build_object('status', 'invalid');
  end if;
  if current_phase not in ('setup', 'open', 'closed') then
    return jsonb_build_object('status', 'phase');
  end if;
  update public.party_poll set race_visible = (p->>'visible')::boolean where id;
  return jsonb_build_object('status', 'ok');
end
$$;

revoke execute on function public.party_snapshot(jsonb), public.party_display(jsonb) from public, anon, authenticated;
grant execute on function public.party_snapshot(jsonb), public.party_display(jsonb) to service_role;

commit;
