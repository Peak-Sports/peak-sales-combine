-- Apply after schema.sql. A prospect has no job, assessment token, or invitation.
-- Mutations and the corresponding history record commit as one transaction.
begin;

create table if not exists public.talent_people (
  id uuid primary key default gen_random_uuid(),
  profile jsonb not null,
  created_by uuid not null references public.staff(id),
  updated_by uuid not null references public.staff(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  version integer not null default 1 check (version > 0),
  qualified_at timestamptz,
  check (jsonb_typeof(profile) = 'object' and coalesce(btrim(profile->>'name'),'') <> ''),
  check (coalesce(profile->>'status','') in ('Prospect','In touch','Qualified','On hold','Do not contact')),
  check ((profile->>'status' = 'Qualified') = (qualified_at is not null)),
  check (coalesce(nullif(btrim(profile->>'email'),''), nullif(btrim(profile->>'linkedin'),''),
                  nullif(regexp_replace(profile->>'phone','[^0-9]','','g'),'')) is not null)
);
create unique index if not exists talent_email on public.talent_people
  (lower(btrim(profile->>'email'))) where btrim(profile->>'email') <> '';
-- Treat equivalent public profile URLs (including tracking parameters) as one.
create unique index if not exists talent_linkedin on public.talent_people (
  rtrim(regexp_replace(lower(split_part(split_part(btrim(profile->>'linkedin'), '?', 1), '#', 1)),
                        '^(https?://)?(www[.])?', ''), '/')
) where btrim(profile->>'linkedin') <> '';
-- A shared office number alone must not merge two people with distinct emails.
create unique index if not exists talent_phone_only on public.talent_people
  (regexp_replace(regexp_replace(profile->>'phone','[^0-9]','','g'), '^1([0-9]{10})$', '\1'))
  where coalesce(btrim(profile->>'email'),'') = '' and coalesce(btrim(profile->>'linkedin'),'') = '';
create index if not exists talent_updated on public.talent_people(updated_at desc);

create table if not exists public.talent_events (
  id uuid primary key default gen_random_uuid(),
  person_id uuid not null references public.talent_people(id),
  actor_id uuid not null references public.staff(id),
  kind text not null,
  note text not null,
  happened_on date not null default (now() at time zone 'America/Chicago')::date,
  created_at timestamptz not null default now()
);
create index if not exists talent_history on public.talent_events(person_id, created_at desc);

create table if not exists public.talent_links (
  id uuid primary key default gen_random_uuid(),
  person_id uuid not null references public.talent_people(id),
  job_id uuid not null references public.jobs(id),
  candidate_id uuid unique references public.candidates(id) on delete set null,
  created_by uuid not null references public.staff(id),
  created_at timestamptz not null default now(),
  unique(person_id, job_id)
);

alter table public.talent_people enable row level security;
alter table public.talent_events enable row level security;
alter table public.talent_links enable row level security;
revoke all on public.talent_people, public.talent_events, public.talent_links
  from public, anon, authenticated, service_role;
grant select on public.talent_people, public.talent_events, public.talent_links to service_role;

-- Only the RPCs below may write these tables. The server supplies the actor
-- from the verified session. Recheck permissions and serialize edits per person.
create or replace function public.talent_lock(p_actor uuid, p_id uuid, p_version integer)
returns public.talent_people language plpgsql set search_path = pg_catalog, pg_temp as $$
declare
  person public.talent_people;
begin
  perform 1 from public.staff where id=p_actor and active and roles && array['manager','admin'] for share;
  if not found then
    raise exception 'An active hiring manager is required.' using errcode='42501';
  end if;
  if p_id is not null then
    select * into person from public.talent_people where id=p_id for update;
    if not found then raise exception 'Person not found.' using errcode='P0002'; end if;
  end if;
  if person.version is distinct from p_version then
    raise exception 'This person changed. Refresh and try again.' using errcode='40001';
  end if;
  return person;
end $$;

create or replace function public.talent_save(p_actor uuid, p_id uuid, p_version integer, p_profile jsonb,
  p_resume_contact boolean default false)
returns uuid language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare
  prev public.talent_people := public.talent_lock(p_actor,p_id,p_version);
  new_id uuid;
  state text := p_profile->>'status';
  qualified timestamptz;
  action text;
  note text;
begin
  perform 1 from public.staff where id=(p_profile->>'ownerId')::uuid
    and active and roles && array['manager','admin'] for share;
  if not found then raise exception 'Choose an active hiring manager as owner.'; end if;
  if prev.profile->>'status'='Do not contact' and state<>'Do not contact' and p_resume_contact is not true then
    raise exception 'Confirm permission to resume contact.';
  end if;
  if state='Do not contact' then
    p_profile := p_profile || jsonb_build_object('nextDate','','nextAction','');
  end if;
  if state='Qualified' then
    if not coalesce(jsonb_array_length(p_profile->'roles')>0 and jsonb_array_length(p_profile->'markets')>0
        and p_profile->>'pay'='Aligned' and btrim(p_profile->>'availability')<>''
        and btrim(p_profile->>'evidence')<>'' and p_profile->>'confirmedOn' ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
        and nullif(p_profile->>'confirmedOn','')::date <= (now() at time zone 'America/Chicago')::date, false) then
      raise exception 'Complete the qualification evidence and confirmation date.';
    end if;
    qualified := coalesce(prev.qualified_at, now());
  end if;
  if p_id is null then
    insert into public.talent_people(profile,created_by,updated_by,qualified_at)
      values(p_profile,p_actor,p_actor,qualified) returning id into new_id;
    action := 'Created';
    note := 'Added to the talent pool as ' || state || '.';
  else
    update public.talent_people set profile=p_profile, updated_by=p_actor, updated_at=now(),
      qualified_at=qualified, version=version+1 where id=p_id returning id into new_id;
    if prev.profile->>'status' is distinct from state then
      action := state;
      note := 'Status changed from ' || (prev.profile->>'status') || ' to ' || state || '.';
    else
      action := 'Updated';
      note := 'Updated profile.';
    end if;
  end if;
  insert into public.talent_events(person_id,actor_id,kind,note) values(new_id,p_actor,action,note);
  return new_id;
end $$;

create or replace function public.talent_log(p_actor uuid, p_id uuid, p_version integer,
  p_kind text, p_note text, p_date date, p_next_date text, p_next_action text)
returns uuid language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare
  person public.talent_people := public.talent_lock(p_actor,p_id,p_version);
begin
  if person.id is null then raise exception 'Person not found.' using errcode='P0002'; end if;
  if p_kind is null or p_kind not in ('Call','Email','LinkedIn','Meeting','Note')
    or p_date is null or p_date > (now() at time zone 'America/Chicago')::date or coalesce(btrim(p_note),'')='' then
    raise exception 'Provide a valid contact type, date and note.';
  end if;
  if person.profile->>'status' in ('Do not contact','On hold') and p_kind<>'Note' then
    raise exception 'Only internal notes are allowed for this person.';
  end if;
  if person.profile->>'status'='Do not contact' then
    p_next_date := '';
    p_next_action := '';
  end if;
  update public.talent_people set updated_by=p_actor, updated_at=now(), version=version+1,
    profile=profile || jsonb_build_object('nextDate',coalesce(p_next_date,''),'nextAction',coalesce(p_next_action,''))
    where id=p_id;
  insert into public.talent_events(person_id,actor_id,kind,note,happened_on)
    values(p_id,p_actor,p_kind,btrim(p_note),p_date);
  return p_id;
end $$;

create or replace function public.talent_promote(p_actor uuid, p_id uuid, p_version integer,
  p_job uuid, p_confirmed boolean)
returns uuid language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare
  person public.talent_people := public.talent_lock(p_actor,p_id,p_version);
  target public.jobs;
  contact text := lower(btrim(person.profile->>'email'));
  today date := (now() at time zone 'America/Chicago')::date;
  cid uuid;
begin
  if person.id is null then raise exception 'Person not found.' using errcode='P0002'; end if;
  if p_confirmed is not true then raise exception 'Confirm interest in this specific opening.'; end if;
  if person.qualified_at is null or person.profile->>'status'<>'Qualified' or coalesce(contact,'')=''
    or not coalesce((person.profile->>'confirmedOn')::date between today-90 and today,false) then
    raise exception 'Confirm qualification and a current email within the last 90 days.';
  end if;
  select * into target from public.jobs where id=p_job and status='Open' and merged_into is null for update;
  if not found then raise exception 'Choose an open, unmerged job.'; end if;
  if exists (select 1 from public.candidates where job_id=p_job and lower(btrim(email))=contact)
    or exists (select 1 from public.talent_links where person_id=p_id and job_id=p_job) then
    raise exception 'This person is already linked to the job.' using errcode='23505';
  end if;
  -- Explicit field list: no sourcing history, evidence, compensation or notes.
  -- invite_sent_at remains null, so this cannot start assessment reminders.
  insert into public.candidates(name,email,phone,linkedin,loc,role,program,job_id,created_by,
                                  source,ta_stage,stage_changed_at)
    values(btrim(person.profile->>'name'),contact,coalesce(person.profile->>'phone',''),
           coalesce(person.profile->>'linkedin',''),coalesce(person.profile->>'location',''),
           target.title,target.program,target.id,p_actor,'talent_pool','Initial interview',now())
    returning id into cid;
  insert into public.talent_links(person_id,job_id,candidate_id,created_by) values(p_id,p_job,cid,p_actor);
  insert into public.talent_events(person_id,actor_id,kind,note)
    values(p_id,p_actor,'Converted',concat_ws(' · ',target.title,nullif(target.program,'')));
  update public.talent_people set updated_by=p_actor,updated_at=now(),version=version+1 where id=p_id;
  return cid;
end $$;

revoke all on function public.talent_lock(uuid,uuid,integer) from public, anon, authenticated, service_role;
revoke all on function public.talent_save(uuid,uuid,integer,jsonb,boolean),
  public.talent_log(uuid,uuid,integer,text,text,date,text,text),
  public.talent_promote(uuid,uuid,integer,uuid,boolean) from public, anon, authenticated;
grant execute on function public.talent_save(uuid,uuid,integer,jsonb,boolean),
  public.talent_log(uuid,uuid,integer,text,text,date,text,text),
  public.talent_promote(uuid,uuid,integer,uuid,boolean) to service_role;
commit;
