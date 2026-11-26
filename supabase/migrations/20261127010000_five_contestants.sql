begin;

alter table public.party_poll add column if not exists contestants_per_category integer not null default 5 check (contestants_per_category = 5);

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
  if before_phase = 'setup' and after_phase = 'open' then
    if (select count(*) from public.party_nominees where category = 'female') <> required_count
      or (select count(*) from public.party_nominees where category = 'male') <> required_count then
      return jsonb_build_object('status', 'nominees');
    end if;
    if not exists (select 1 from public.party_passes) then
      return jsonb_build_object('status', 'passes');
    end if;
  elsif (before_phase, after_phase) not in (('open', 'closed'), ('closed', 'revealed')) then
    return jsonb_build_object('status', 'phase');
  end if;
  update public.party_poll set phase = after_phase where id;
  return jsonb_build_object('status', 'ok');
end
$$;

create or replace function public.party_nominee(p jsonb) returns jsonb
language plpgsql set search_path = ''
as $$
declare
  current_phase text;
  required_count integer;
  nominee_id uuid := (p->>'id')::uuid;
  previous_photo text;
  previous_category text;
begin
  -- Serialize roster edits and opening the poll on the same lock.
  select phase, contestants_per_category into current_phase, required_count from public.party_poll where id for update;
  if current_phase <> 'setup' then
    return jsonb_build_object('status', 'phase');
  end if;
  if nominee_id is not null then
    select photo, category into previous_photo, previous_category from public.party_nominees where id = nominee_id;
    if not found then
      return jsonb_build_object('status', 'missing');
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

revoke execute on function public.party_phase(jsonb), public.party_nominee(jsonb) from public, anon, authenticated;
grant execute on function public.party_phase(jsonb), public.party_nominee(jsonb) to service_role;

commit;
