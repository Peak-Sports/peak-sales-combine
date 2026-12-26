-- Run once after schema.sql. Existing Combine sessions, evaluations and interview
-- scores are independent. Only the server may access scheduling data and tokens.
begin;
create extension if not exists btree_gist;
create table if not exists public.interview_bookings (
  id uuid primary key default gen_random_uuid(),
  token text not null unique default encode(gen_random_bytes(32),'hex'),
  candidate_id uuid not null references public.candidates(id) on delete cascade,
  created_by uuid not null references public.staff(id),
  stage text not null,
  staff_ids uuid[] not null check (cardinality(staff_ids) between 1 and 6),
  guest_email text,
  -- Snapshot the recipients. A later email change must not redirect an existing link.
  candidate_email text not null,
  panel_emails text[] not null,
  slots timestamptz[] not null check (cardinality(slots) between 1 and 80),
  duration_min integer not null check (duration_min in (15,30,45,60)),
  check_calendar boolean not null,
  use_google boolean not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  status text not null default 'invited' check (status in ('invited','pending','booked','cancelled')),
  starts_at timestamptz,
  pending_start timestamptz,
  pending_action text check (pending_action in ('book','cancel')),
  pending_since timestamptz,
  version integer not null default 0,
  event_id text,
  meeting_url text,
  notified_at timestamptz,
  reminded_at timestamptz,
  feedback_requested_at timestamptz,
  check (cardinality(staff_ids)=cardinality(panel_emails)),
  check (not check_calendar or use_google),
  check ((status='pending') = (pending_action is not null)),
  check ((status='pending') = (pending_since is not null)),
  check (pending_start is null or pending_start=any(slots)),
  check (starts_at is null or starts_at=any(slots)),
  check (status <> 'booked' or starts_at is not null)
);
create unique index if not exists one_active_interview_per_stage on public.interview_bookings(candidate_id, stage)
  where status in ('invited', 'pending', 'booked');
create index if not exists interview_bookings_due on public.interview_bookings(status, starts_at);

-- Range exclusion protects both concurrent requests for the same slot and overlaps
-- of different lengths. Keep the old time blocked while a reschedule is in flight.
create table if not exists public.interview_holds (
  booking_id uuid not null references public.interview_bookings(id) on delete cascade,
  address text not null,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  exclude using gist (address with =, tstzrange(starts_at,ends_at,'[)') with &&)
);
create index if not exists interview_holds_by_booking on public.interview_holds(booking_id);

create or replace function public.sync_interview_holds() returns trigger
language plpgsql set search_path = public, pg_temp as $$
begin
  delete from public.interview_holds where booking_id=new.id;
  if new.status in ('pending','booked') then
    insert into public.interview_holds(booking_id, address, starts_at, ends_at)
      select distinct new.id, lower(addr), s, s + make_interval(mins => new.duration_min)
      from unnest(new.panel_emails || array[new.candidate_email, new.guest_email]) addr
      cross join unnest(array[new.starts_at, new.pending_start]) s
      where addr is not null and s is not null order by 2,3;
  end if;
  return new;
end $$;
drop trigger if exists interview_times_changed on public.interview_bookings;
create trigger interview_times_changed after insert or update of status, starts_at, pending_start
on public.interview_bookings for each row execute function public.sync_interview_holds();

create table if not exists public.interview_responses (
  booking_id uuid references public.interview_bookings(id) on delete cascade,
  staff_id uuid references public.staff(id),
  token text not null unique default encode(gen_random_bytes(32),'hex'),
  requested_at timestamptz,
  submitted_at timestamptz,
  recommendation text check (recommendation in ('Advance','Discuss','Pass')),
  notes text check (length(notes) between 1 and 2000),
  primary key (booking_id,staff_id)
);

alter table public.interview_bookings enable row level security;
alter table public.interview_holds enable row level security;
alter table public.interview_responses enable row level security;
revoke all on public.interview_bookings, public.interview_holds, public.interview_responses from public, anon, authenticated;
grant select,insert,update,delete on public.interview_bookings, public.interview_holds, public.interview_responses to service_role;
revoke all on function public.sync_interview_holds() from public, anon, authenticated;
commit;
