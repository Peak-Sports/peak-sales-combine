// Exercise the actual public service. No external connections or real user data.
import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { randomBytes, randomUUID } from 'node:crypto';

const hooks = registerHooks({
  resolve(spec, context, next) {
    return next(/^\.\/(google|shared|interviewMessages|interviewCalendar)$/.test(spec) ? spec + '.ts' : spec, context);
  }
});
const { InterviewError, publicAction, staffAction, runInterviewJobs } = await import('../src/server/interviewService.ts');
hooks.deregister();

const hour = n => new Date(Date.UTC(2027, 0, 15, 12) + n * 3600000).toISOString();
const token = () => randomBytes(32).toString('hex');
const rejected = (promise, status) => assert.rejects(promise, e => e instanceof InterviewError && e.status === status);

// Only model the Supabase methods used by publicAction. Clone each read so two
// competing requests do not observe mutations to their original versions.
function database(tables) {
  return {
    from(name) {
      const filters = [];
      let patch, insertion, single = false;
      return {
        select() { return this; },
        update(data) { patch = data; return this; },
        single() { single = true; return this; },
        order() { return this; },
        or() { return this; },
        gte(key, value) { filters.push(r => r[key] >= value); return this; },
        insert(data) { insertion = {id:randomUUID(),token:token(),status:'invited',version:0,...data}; return this; },
        upsert(data) {
          if (!tables[name].some(r=>r.staff_id===data.staff_id && r.booking_id===data.booking_id)) {
            tables[name].push({token:token(),submitted_at:null,...data});
          }
          return this;
        },
        maybeSingle() { single = true; return this; },
        eq(key, value) { filters.push(r => r[key] === value); return this; },
        is(key, value) { return this.eq(key, value); },
        in(key, values) { filters.push(r => values.includes(r[key])); return this; },
        gt(key, value) { filters.push(r => r[key] > value); return this; },
        lt(key, value) { filters.push(r => r[key] < value); return this; },
        then(resolve) {
          if (insertion) tables[name].push(insertion);
          const rows = insertion ? [insertion] : tables[name].filter(row => filters.every(matches => matches(row)));
          if (patch) rows.forEach(row => Object.assign(row, patch));
          resolve({ data: structuredClone(single ? rows[0] ?? null : rows) });
        }
      };
    }
  };
}

function setup(t, options = {}) {
  t.mock.timers.enable({apis: ['Date'], now: Date.parse(hour(0))});
  const mail = [];
  const env = { RESEND_API_KEY:'test', APP_URL:'https://example.invalid', INTERVIEW_GOOGLE_ENABLED:'false' };
  for (const [key, value] of Object.entries(env)) {
    const original = process.env[key];
    process.env[key] = value;
    t.after(() => { if (original === undefined) delete process.env[key]; else process.env[key] = original; });
  }
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    assert.equal(url, 'https://api.resend.com/emails');
    mail.push(JSON.parse(init.body));
    return Response.json({id: randomUUID()});
  });
  const candidate = {id:randomUUID(), email:'candidate@example.invalid', name:'Example Candidate',
    role:'Sales', program:'Example College', ta_stage:'Initial interview', archived:false, withdrawn:'false'};
  const panel = {id:randomUUID(), email:'reviewer@example.invalid', active:true};
  const booking = {
    token:token(), id:randomUUID(), candidate_id:candidate.id, staff_ids:[panel.id],
    candidate_email:candidate.email, panel_emails:[panel.email], guest_email:'guest@example.invalid',
    stage:'AD interview', slots:[hour(1), hour(2)], duration_min:30, check_calendar:false, use_google:false,
    version:0, status:'invited', starts_at:null, expires_at:hour(24), meeting_url:null, ...options
  };
  const review = {token:token(), staff_id:panel.id, booking_id:booking.id, submitted_at:null};
  const holds = [];
  const db = database({candidates:[candidate], staff:[panel], interview_bookings:[booking],
    interview_responses:[review], interview_holds:holds});
  const call = (action, params={}) => publicAction(db, {
    token: action.startsWith('feedback') ? review.token : booking.token, action, ...params
  });
  return {db,call, candidate, panel, booking, review, holds, mail};
}

test('only the right link opens each page, and the booking response contains only public details', async t => {
  const {call, booking, review} = setup(t, {status:'booked', starts_at:hour(-1)});
  await rejected(call('feedbackView', {token:booking.token}), 410);
  await rejected(call('view', {token:review.token}), 410);
  await rejected(call('view', {token:'malformed'}), 410);
  await rejected(call('cancel'), 400);
  assert.deepEqual(await call('view'), {
    version:0, stage:booking.stage, durationMin:30, role:'Sales', program:'Example College', slots:[],
    status:'booked', start:hour(-1), expiresAt:hour(24), meetingUrl:null
  });
});

test('expired invitations and changed identities block access before any booking', async t => {
  const {call, booking, candidate, panel, mail} = setup(t);
  candidate.email = 'other@example.invalid';
  await rejected(call('view'), 410);
  candidate.email = booking.candidate_email;
  panel.active = false;
  await rejected(call('book', {start:hour(1)}), 410);
  panel.active = true;
  candidate.withdrawn = 'true';
  await rejected(call('view'), 410);
  candidate.withdrawn = 'false';
  booking.expires_at = hour(0);
  await rejected(call('book', {start:hour(1)}), 410);
  assert.equal(mail.length, 0);
});

test('offers exclude conflicts and reject stale choices, unexpected times, pending and cancelled bookings', async t => {
  const {call, booking, holds, mail} = setup(t);
  assert.deepEqual((await call('view')).slots, booking.slots);
  holds.push({address:booking.guest_email, starts_at:hour(1.25), ends_at:hour(1.75)});
  assert.deepEqual((await call('view')).slots, [hour(2)]);
  for (const start of [hour(1), hour(3)]) await rejected(call('book', {start}), 409);
  for (const status of ['pending', 'cancelled']) {
    booking.status = status;
    assert.deepEqual((await call('view')).slots, []);
    await rejected(call('book', {start:hour(2)}), 409);
  }
  assert.equal(mail.length, 0);
});

test('one competing booking wins, replay is idempotent and rescheduling updates each private invite', async t => {
  const {call, booking, mail} = setup(t);
  const book = start => call('book', {start, version:booking.version});
  const results = await Promise.allSettled(booking.slots.map(book));
  assert.equal(results.filter(r => r.status === 'fulfilled').length, 1);
  assert.equal(results.find(r => r.status === 'rejected').reason.status, 409);
  const original = booking.starts_at;
  assert.equal(booking.status, 'booked');
  await book(original);
  assert.equal(mail.length, 3);
  const newTime = booking.slots.find(s => s !== original);
  await rejected(call('book',{start:newTime,version:0}),409);
  await book(newTime);
  assert.equal(booking.starts_at, newTime);
  assert.equal(mail.length, 6);
  for (const msg of mail) {
    assert.equal(msg.to.length, 1);
    assert.equal(msg.cc, undefined);
    assert.equal(msg.text.includes(booking.token), msg.to[0] === booking.candidate_email);
    assert.equal(msg.html.includes(booking.token), msg.to[0] === booking.candidate_email);
    const ics = Buffer.from(msg.attachments[0].content, 'base64').toString();
    assert.ok(!ics.includes(booking.token));
    assert.ok(ics.includes('UID:interview-' + booking.id + '@'));
  }
});

test('feedback opens after the interview, validates notes, accepts once and returns no private responses', async t => {
  const {call, review, candidate} = setup(t, {status:'booked', starts_at:hour(-0.25)});
  const send = (notes, recommendation='Discuss') => call('feedback', {notes, recommendation});
  await rejected(send('Before the end'), 410);
  t.mock.timers.tick(15 * 60000);
  const page = await call('feedbackView');
  assert.equal(page.candidateName, candidate.name);
  assert.equal(page.submitted, false);
  for (const notes of ['  ', 'a'.repeat(2001)]) await rejected(send(notes), 400);
  await rejected(send('Evidence', 'Other'), 400);
  await send('  A concrete example.  ');
  await rejected(send('Different notes', 'Pass'), 409);
  assert.equal(review.notes, 'A concrete example.');
  assert.equal(review.recommendation, 'Discuss');
  assert.deepEqual(await call('feedbackView'), {...page, submitted:true});
  assert.ok(!('notes' in page) && !('recommendation' in page));
  t.mock.timers.tick(7 * 86400000);
  await rejected(call('feedbackView'), 410);
});

test('calendar outage blocks unverified choices but leaves a previous confirmation visible', async t => {
  const {call, booking, mail} = setup(t, {check_calendar:true, use_google:true});
  await rejected(call('view'), 503);
  Object.assign(booking, {status:'booked', starts_at:hour(1)});
  const page = await call('view');
  assert.equal(page.start, hour(1));
  assert.deepEqual(page.slots, []);
  await rejected(call('book', {start:hour(2)}), 503);
  assert.equal(booking.starts_at, hour(1));
  assert.equal(mail.length, 0);
});

test('email failure warns the caller without losing the reservation', async t => {
  const {call, booking, mail} = setup(t);
  delete process.env.RESEND_API_KEY;
  const confirmation = await call('book', {start:hour(1)});
  assert.ok(confirmation.warning);
  assert.equal(booking.status, 'booked');
  assert.equal(booking.notified_at, null);
  assert.equal((await call('view')).start, hour(1));
  assert.equal(mail.length, 0);
});

test('only active managers/admins may offer approved windows, resend or cancel',async t => {
  const {db,panel,candidate,holds,booking,mail} = setup(t);
  const manager = {...panel, roles:['manager']};
  const staff = data => staffAction(db,manager,data);
  for (const bad of [null, {...manager,active:false}, {...panel,roles:['evaluator']}]) {
    await rejected(staffAction(db,bad,{action:'list'}),403);
  }
  const args = {candidateId:candidate.id,stage:'Initial phone screen',staffIds:[panel.id],
    slots:[hour(4),hour(5)],durationMin:30,checkCalendar:false};
  await rejected(staff({...args,action:'invite',guestEmail:candidate.email}),400);
  await rejected(staff({...args,action:'invite',stage:'Unexpected stage'}),400);
  await rejected(staff({...args,action:'invite',slots:[hour(-1)]}),400);
  await rejected(staff({...args,action:'availability',checkCalendar:true}),503);
  holds.push({address:panel.email,starts_at:hour(5),ends_at:hour(5.5)});
  assert.deepEqual((await staff({...args,action:'availability'})).slots,[hour(4)]);
  await rejected(staff({...args,action:'invite'}),409);
  const {id} = await staff({...args,action:'invite',slots:[hour(4)]});
  assert.equal(mail.length,1);
  assert.ok(mail[0].text.includes('/#interview='));
  const {interviews} = await staff({action:'list'});
  assert.ok(interviews.find(row => row.id === id).notified);
  assert.ok(!JSON.stringify(interviews).includes(booking.token));
  await staff({action:'resend',id});
  assert.equal(mail.length,2);
  await staff({action:'cancel',id});
  assert.equal(mail.length,3);
  assert.ok(!mail[2].text.includes('/#interview='));
  await rejected(staff({action:'resend',id}),409);
});

test('reminders run once, then private feedback requests go only to staff after the interview',async t => {
  const {db,booking,panel,mail,review} = setup(t,{status:'booked',starts_at:hour(2),notified_at:hour(-1)});
  assert.deepEqual(await runInterviewJobs(db),{processed:1,failed:0});
  assert.ok(booking.reminded_at);
  assert.equal(mail.length,3);
  await runInterviewJobs(db);
  assert.equal(mail.length,3);
  t.mock.timers.tick(2.5*3600000);
  assert.deepEqual(await runInterviewJobs(db),{processed:1,failed:0});
  assert.ok(booking.feedback_requested_at);
  assert.ok(review.requested_at);
  assert.equal(mail.length,4);
  assert.deepEqual(mail[3].to,[panel.email]);
  assert.ok(mail[3].text.includes('#interviewFeedback=' + review.token));
  assert.ok(!mail[3].text.includes(booking.token));
  await runInterviewJobs(db);
  assert.equal(mail.length,4);
});

test('stalled sync keeps its slot until leased again, then finalizes exactly once',async t => {
  const {db,booking,mail} = setup(t,{status:'pending',pending_start:hour(1),pending_action:'book',pending_since:hour(0)});
  await runInterviewJobs(db);
  assert.equal(booking.status,'pending');
  t.mock.timers.tick(130000);
  await runInterviewJobs(db);
  assert.equal(booking.status,'booked');
  assert.equal(booking.starts_at,hour(1));
  assert.equal(mail.length,3);
  assert.ok(booking.notified_at);
  await staffAction(db,{active:true,roles:['admin']},{action:'cancel',id:booking.id});
  assert.equal(booking.status,'cancelled');
  assert.equal(mail.length,6);
  assert.match(Buffer.from(mail[5].attachments[0].content,'base64').toString(),/STATUS:CANCELLED/);
});
