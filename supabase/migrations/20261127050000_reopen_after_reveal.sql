begin;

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

revoke execute on function public.party_phase(jsonb) from public, anon, authenticated;
grant execute on function public.party_phase(jsonb) to service_role;

commit;
