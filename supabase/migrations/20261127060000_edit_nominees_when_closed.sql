begin;

create or replace function public.party_nominee(p jsonb) returns jsonb
language plpgsql set search_path = ''
as $$
declare
  current_phase text;
  required_count integer;
  nominee_id uuid := (p->>'id')::uuid;
  previous_photo text;
  previous_category text;
  has_ballots boolean;
begin
  select phase, contestants_per_category into current_phase, required_count from public.party_poll where id for update;
  if current_phase not in ('setup', 'closed') then
    return jsonb_build_object('status', 'phase');
  end if;
  if nominee_id is not null then
    select photo, category into previous_photo, previous_category from public.party_nominees where id = nominee_id;
    if not found then
      return jsonb_build_object('status', 'missing');
    end if;
    if current_phase = 'closed' then
      select exists (
        select 1 from public.party_ballots where female_id = nominee_id or male_id = nominee_id
      ) into has_ballots;
      if has_ballots and (
        p->>'action' = 'delete'
        or (p->>'category') is distinct from previous_category
      ) then
        return jsonb_build_object('status', 'votes');
      end if;
    end if;
  end if;
  if p->>'action' = 'delete' then
    delete from public.party_nominees where id = nominee_id;
  else
    if (nominee_id is null or previous_category is distinct from p->>'category')
      and (select count(*) from public.party_nominees where category = p->>'category') >= required_count then
      return jsonb_build_object('status', 'limit');
    end if;
    if nominee_id is null then
      insert into public.party_nominees (name, category, photo)
      values (p->>'name', p->>'category', p->>'photo');
    else
      update public.party_nominees
      set name = p->>'name', category = p->>'category',
          photo = case when p ? 'photo' then p->>'photo' else photo end
      where id = nominee_id;
    end if;
  end if;
  return jsonb_build_object('status', 'ok', 'oldPhoto',
    case when p ? 'photo' or p->>'action' = 'delete' then previous_photo end);
exception when unique_violation then
  return jsonb_build_object('status', 'duplicate');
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
    reveal_started = case when after_phase = 'open' then '{}'::jsonb else reveal_started end
  where id;
  return jsonb_build_object('status', 'ok');
end
$$;

revoke execute on function public.party_nominee(jsonb), public.party_phase(jsonb) from public, anon, authenticated;
grant execute on function public.party_nominee(jsonb), public.party_phase(jsonb) to service_role;

commit;
