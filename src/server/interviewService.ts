import { googleConfigured, deleteCalendarEvent } from './google';
import { busyTimes, openSlots, upsertInterviewEvent } from './interviewCalendar';
import { recipients, requestFeedback, sendInterviewNotice, type InterviewRow } from './interviewMessages';

const BOOKINGS = 'interview_bookings', RESPONSES = 'interview_responses';
const DAY = 86400000;
const now = () => new Date().toISOString();
const stages = ['Initial phone screen','Chief of Staff + RSD','Heart to Heart','AD interview',
  'VP conversation','Internship interview','Other interview'];
const email = (s: unknown) => typeof s === 'string' ? s.trim().toLowerCase() : '';
const validEmail = (s: string) => s.length <= 254 && /^[^\s@,;<>]+@[a-z0-9.-]+\.[a-z]{2,}$/i.test(s);
const uuid = (s: string) => typeof s === 'string' && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(s);
const candidateFields = 'id,name,email,program,role,archived,ta_decision,ta_stage,withdrawn:progress->>withdrawn';
const eligible = (c: any) => c && !c.archived && c.withdrawn !== 'true' &&
  !['Hired','Not moving forward'].includes(c.ta_stage) && c.ta_decision !== 'no' && validEmail(email(c.email));
const googleOn = () => process.env.INTERVIEW_GOOGLE_ENABLED === 'true' && googleConfigured();
const end = (b: InterviewRow) => Date.parse(b.starts_at) + b.duration_min * 60000;
const unavailable = 'This link is unavailable. Please contact the recruiting team.';
const conflict = 'That time is no longer available. Please choose another time.';

export class InterviewError extends Error {
  status: number;
  constructor(status: number, message: string) { super(message); this.status = status; }
}
function check(condition: unknown, message = 'Check the information and try again.', status = 400): asserts condition {
  if (!condition) throw new InterviewError(status, message);
}
async function query(q: any) {
  const {data, error} = await q;
  if (error?.code === '23P01') throw new InterviewError(409, conflict);
  if (error?.code === '23505') throw new InterviewError(409, 'This interview already exists. Refresh the tracker.');
  if (error) throw new Error('Interview storage is unavailable.');
  return data;
}
async function change(db, row: InterviewRow, patch): Promise<InterviewRow> {
  const saved = await query(db.from(BOOKINGS).update({...patch, version: row.version + 1})
    .eq('id', row.id).eq('version', row.version).select().maybeSingle());
  check(saved, 'This interview has changed. Refresh to see the latest details.', 409);
  return saved;
}

async function verifyPeople(db, b: InterviewRow) {
  const [candidate, staff] = await Promise.all([
    query(db.from('candidates').select(candidateFields).eq('id',b.candidate_id).maybeSingle()),
    query(db.from('staff').select('id,email').in('id',b.staff_ids).eq('active',true))
  ]);
  check(eligible(candidate) && email(candidate.email) === b.candidate_email &&
    b.staff_ids.every((id, i) => staff.some(s => s.id === id && email(s.email) === b.panel_emails[i])),
    unavailable, 410);
  return candidate;
}

// Window generation happens on the manager's device. Nothing is offered until
// both local holds and (when selected) the entire staff panel have been checked.
type Panel = Pick<InterviewRow,'panel_emails'|'candidate_email'|'guest_email'|'duration_min'|'check_calendar'|'slots'>;
async function available(db, panel: Panel) {
  const slots = openSlots(panel.slots, panel.duration_min, []);
  if (!slots.length) return [];
  const first = slots[0], last = new Date(Date.parse(slots[slots.length-1]) + panel.duration_min * 60000).toISOString();
  const addresses = [...panel.panel_emails, panel.guest_email, panel.candidate_email].filter(Boolean);
  const holds = await query(db.from('interview_holds').select('starts_at,ends_at')
    .in('address',addresses).gt('ends_at',first).lt('starts_at',last));
  const blocked = holds.map(h => ({start:h.starts_at,end:h.ends_at}));
  if (panel.check_calendar) {
    check(googleOn(), 'Calendar access is unavailable. Please contact the recruiting team.', 503);
    try { blocked.push(...await busyTimes(panel.panel_emails,first,last)); }
    catch { throw new InterviewError(503,'Could not verify panel availability. Please contact the recruiting team.'); }
  }
  return openSlots(slots,panel.duration_min,blocked);
}

async function preparePanel(db, data): Promise<Panel & {staff_ids:string[]}> {
  const {staffIds, slots, durationMin, checkCalendar} = data;
  check(Array.isArray(staffIds) && staffIds.length > 0 && staffIds.length <= 6 &&
    staffIds.every(uuid) && new Set(staffIds).size === staffIds.length, 'Choose one to six active interviewers.');
  check([15,30,45,60].includes(durationMin) && typeof checkCalendar === 'boolean');
  check(Array.isArray(slots) && slots.length > 0 && slots.length <= 80);
  const times = openSlots(slots,durationMin,[]);
  check(times.length === slots.length && Date.parse(times[times.length - 1]) + durationMin*60000 <= Date.now()+28*DAY,
    'Choose future times within the next 28 days.');
  const staff = await query(db.from('staff').select('id,email').in('id',staffIds).eq('active',true));
  const panel = staffIds.map(id => email(staff.find(s => s.id === id)?.email));
  const guest = email(data.guestEmail);
  check(new Set(panel).size === panel.length && panel.every(validEmail) && (!guest || (validEmail(guest) && !panel.includes(guest))),
    'Check panel and guest email addresses.');
  return { panel_emails:panel, staff_ids:staffIds, guest_email:guest || null, candidate_email:'',
    check_calendar:checkCalendar, slots:times, duration_min:durationMin };
}

async function notify(db, b: InterviewRow, manual = false) {
  try {
    await sendInterviewNotice(b, 'notice', manual ? crypto.randomUUID() : '');
    await query(db.from(BOOKINGS).update({notified_at:now()}).eq('id',b.id).eq('version',b.version));
    return {ok:true};
  } catch {
    return {ok:true, warning:'Saved, but email delivery is unconfirmed. Check the tracker or contact the recruiting team.'};
  }
}

// Two phases: acquire a versioned hold in Postgres, then synchronize Google.
// A timeout never releases a potentially confirmed slot. The worker retries
// the same event ID and version rather than issuing a second invitation.
async function finish(db, b: InterviewRow) {
  const cancelling = b.pending_action === 'cancel';
  let eventId = b.event_id, meetingUrl = b.meeting_url;
  if (b.use_google) {
    try {
      if (cancelling) {
        if (eventId) await deleteCalendarEvent(eventId);
      } else {
        const result = await upsertInterviewEvent({
          id:b.id, eventId, title:'Peak Sports | ' + b.stage, start:b.pending_start,
          durationMin:b.duration_min, emails:recipients(b), meetingUrl
        });
        eventId = result.eventId; meetingUrl = result.meetingUrl;
      }
    } catch {
      return {ok:false, warning:'Calendar sync is pending. Please check back before scheduling another time.'};
    }
  }
  const saved = await change(db,b,{
    status:cancelling ? 'cancelled':'booked', event_id:eventId, meeting_url:cancelling ? null:meetingUrl,
    starts_at:cancelling ? b.starts_at:b.pending_start, pending_start:null, pending_action:null,
    pending_since:null, notified_at:null, reminded_at:null
  });
  return notify(db,saved);
}

async function bookingPage(db, data) {
  const b: InterviewRow = await query(db.from(BOOKINGS).select('*').eq('token',data.token).maybeSingle());
  check(b && Date.parse(b.expires_at) > Date.now(),unavailable,410);
  const c = await verifyPeople(db,b);
  const canChange = b.status === 'invited' || (b.status === 'booked' && Date.parse(b.starts_at) > Date.now());
  if (data.action === 'view') {
    const view = {version:b.version,role:c.role,program:c.program,stage:b.stage,durationMin:b.duration_min,status:b.status,
      expiresAt:b.expires_at, start:b.starts_at, meetingUrl:b.meeting_url, slots:[]};
    if (canChange) {
      try { view.slots = await available(db,b); }
      catch (err) {
        // A calendar outage must not hide a previously confirmed appointment.
        if (!b.starts_at) throw err;
      }
    }
    return view;
  }
  check(canChange, 'This appointment can no longer be changed.',409);
  if (b.starts_at && Date.parse(data.start) === Date.parse(b.starts_at)) return {ok:true};
  check((data.version ?? 0) === b.version, 'Your booking changed in another window. Review the latest time.',409);
  check(typeof data.start === 'string' && b.slots.some(s => Date.parse(s) === Date.parse(data.start)),conflict,409);
  check((await available(db,{...b,slots:[data.start]})).includes(data.start), conflict,409);
  const locked = await change(db,b,{status:'pending',pending_action:'book',pending_start:data.start,pending_since:now()});
  return finish(db,locked);
}

async function feedback(db, data) {
  const row = await query(db.from(RESPONSES).select('*').eq('token',data.token).maybeSingle());
  check(row,unavailable,410);
  const b: InterviewRow = await query(db.from(BOOKINGS).select('*').eq('id',row.booking_id).maybeSingle());
  check(b?.status === 'booked' && b.staff_ids.includes(row.staff_id) && Date.now() >= end(b) &&
    Date.now() < end(b)+7*DAY,unavailable,410);
  const c = await verifyPeople(db,b);
  if (data.action === 'feedbackView') {
    return {role:c.role,program:c.program,candidateName:c.name,stage:b.stage,durationMin:b.duration_min,
      start:b.starts_at,submitted:Boolean(row.submitted_at)};
  }
  const notes = typeof data.notes === 'string' && data.notes.trim();
  check(notes && notes.length <= 2000 && ['Advance','Discuss','Pass'].includes(data.recommendation));
  const updated = await query(db.from(RESPONSES).update({recommendation:data.recommendation,notes,submitted_at:now()})
    .eq('token',data.token).is('submitted_at',null).select('submitted_at').maybeSingle());
  check(updated,'Your feedback has already been submitted.',409);
  return {ok:true};
}

export async function publicAction(db, data) {
  check(typeof data.token === 'string' && /^[a-f0-9]{64}$/.test(data.token),unavailable,410);
  if (data.action === 'feedbackView' || data.action === 'feedback') return feedback(db,data);
  check(data.action === 'book' || data.action === 'view');
  return bookingPage(db,data);
}

async function desk(db) {
  // Do not transfer tokens or unrestricted staff/candidate profiles to the client.
  const [people, staff, rows] = await Promise.all([
    query(db.from('candidates').select(candidateFields).eq('archived',false).order('created_at',{ascending:false})),
    query(db.from('staff').select('id,name,email').eq('active',true).order('name')),
    query(db.from(BOOKINGS).select('*,interview_responses(staff_id,recommendation,notes,submitted_at)')
      .order('created_at',{ascending:false}))
  ]);
  return {
    google:googleOn(), reminders:!!process.env.CRON_SECRET, staff,
    candidates:people.filter(eligible).map(({id,name,email,program,role}) => ({id,name,email,program,role})),
    interviews:rows.map(b => ({
      id:b.id, candidateId:b.candidate_id, stage:b.stage, staffIds:b.staff_ids, guestEmail:b.guest_email,
      slots:b.slots, durationMin:b.duration_min, checkCalendar:b.check_calendar,
      status:b.status, start:b.starts_at, meetingUrl:b.meeting_url, expiresAt:b.expires_at,
      notified:Boolean(b.notified_at), reminded:Boolean(b.reminded_at), feedbackRequested:Boolean(b.feedback_requested_at),
      feedback:(b.interview_responses || []).filter(r => r.submitted_at).map(r =>
        ({staffId:r.staff_id,recommendation:r.recommendation,notes:r.notes}))
    }))
  };
}

export async function staffAction(db, me, data) {
  check(me && me.active && me.roles?.some(r => r === 'manager' || r === 'admin'),
    'Sign in as a hiring manager or admin.',403);
  if (data.action === 'list') return desk(db);
  if (data.action === 'availability' || data.action === 'invite') {
    const panel = await preparePanel(db,data);
    check(uuid(data.candidateId));
    const c = await query(db.from('candidates').select(candidateFields).eq('id',data.candidateId).maybeSingle());
    check(eligible(c),'Choose an active candidate with a valid email.');
    panel.candidate_email = email(c.email);
    check(![...panel.panel_emails,panel.guest_email].includes(panel.candidate_email),
      'The candidate and the interviewers must have different emails.');
    const slots = await available(db,panel);
    if (data.action === 'availability') return {slots};
    check(stages.includes(data.stage));
    check(slots.length === panel.slots.length, 'Availability changed. Preview the times again.',409);
    const b = await query(db.from(BOOKINGS).insert({
      ...panel, candidate_id:c.id, created_by:me.id, stage:data.stage, use_google:googleOn(),
      expires_at:new Date(Date.parse(slots[slots.length-1])+DAY).toISOString()
    }).select().single());
    return {id:b.id,...await notify(db,b)};
  }
  check(['cancel','resend'].includes(data.action) && uuid(data.id));
  const b: InterviewRow = await query(db.from(BOOKINGS).select('*').eq('id',data.id).maybeSingle());
  // Give any in-flight request time to finish before reconciling a lost response.
  if (data.action === 'cancel' && b?.status === 'pending') {
    check(Date.parse(b.pending_since) < Date.now()-120000, 'Please allow two minutes for calendar sync.',409);
    const event_id = b.event_id || (b.use_google ? 'peak'+b.id.replace(/-/g,'') : null);
    return finish(db,await change(db,b,{pending_action:'cancel', pending_since:now(),event_id}));
  }
  check(b && (b.status === 'invited' || (b.status === 'booked' && Date.parse(b.starts_at)>Date.now())),
    'Refresh the tracker. This interview cannot be changed.',409);
  if (data.action === 'resend') {
    await verifyPeople(db,b);
    check(b.starts_at || b.slots.some(t => Date.parse(t) > Date.now()),'Cancel this expired invitation and create a new one.');
    return notify(db,b,true);
  }
  return finish(db,await change(db,b,{status:'pending',pending_action:'cancel',pending_since:now()}));
}

async function feedbackRequests(db, b: InterviewRow) {
  for (const [i,id] of b.staff_ids.entries()) {
    await query(db.from(RESPONSES).upsert({booking_id:b.id,staff_id:id},
      {onConflict:'booking_id,staff_id',ignoreDuplicates:true}));
    const row = await query(db.from(RESPONSES).select('*').eq('booking_id',b.id).eq('staff_id',id).single());
    if (row.submitted_at || row.requested_at) continue;
    await requestFeedback(b,id,b.panel_emails[i],row.token);
    await query(db.from(RESPONSES).update({requested_at:now()}).eq('token',row.token));
  }
  await query(db.from(BOOKINGS).update({feedback_requested_at:now()}).eq('id',b.id).eq('version',b.version));
}

// Retried deliveries use the same Resend identity. Independent failure handling
// keeps a missing calendar or an invalid recipient from blocking other bookings.
export async function runInterviewJobs(db) {
  const clock = Date.now();
  const rows: InterviewRow[] = await query(db.from(BOOKINGS).select('*')
    .or('status.eq.pending,and(status.eq.booked,feedback_requested_at.is.null),and(status.eq.cancelled,notified_at.is.null)')
    .gte('expires_at',new Date(clock - 7*DAY).toISOString()).order('created_at'));
  let failed = 0, processed = 0;
  const deadline = clock + 45000;
  for (const b of rows) {
    if (Date.now()>deadline) break;
    try {
      if (b.status === 'cancelled') {
        if ((await notify(db,b)).warning) failed++;
      } else if (b.status === 'pending') {
        if (Date.parse(b.pending_since)>clock-120000) continue;
        if (b.pending_action === 'book') {
          if (Date.parse(b.pending_start) <= clock) continue;
          await verifyPeople(db,b);
        }
        const lock = await change(db,b,{pending_since:now()});
        if ((await finish(db,lock)).warning) failed++;
      } else if (clock < Date.parse(b.starts_at)) {
        const due = !b.reminded_at && Date.parse(b.starts_at)-clock<=DAY;
        if (b.notified_at && !due) continue;
        await verifyPeople(db,b);
        if (!b.notified_at) {
          if ((await notify(db,b)).warning) failed++;
        } else {
          await sendInterviewNotice(b,'reminder');
          await query(db.from(BOOKINGS).update({reminded_at:now()}).eq('id',b.id).eq('version',b.version));
        }
      } else if (clock >= end(b) && clock < end(b)+7*DAY) {
        await verifyPeople(db,b);
        await feedbackRequests(db,b);
      } else continue;
      processed++;
    } catch { failed++; }
  }
  return {processed,failed};
}
