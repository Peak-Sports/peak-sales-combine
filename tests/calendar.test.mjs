// Node 22.15+ or 24: node --experimental-strip-types --test tests/calendar.test.mjs
// No external services. Every Google request goes to an in-process fake.
import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { generateKeyPairSync } from 'node:crypto';

// Vercel uses extensionless TypeScript imports. Resolve that import for native Node.
const hooks = registerHooks({
  resolve(spec, context, next) {
    return next(spec === './google' ? './google.ts' : spec, context);
  }
});
const { openSlots, busyTimes, upsertInterviewEvent } = await import('../src/server/interviewCalendar.ts');
hooks.deregister();

const a = 'first@example.invalid', b = 'second@example.invalid';
const from = '2027-01-13T14:00:00Z', to = '2027-01-13T20:00:00Z';
const busy = {start: '2027-01-13T15:00:00Z', end: '2027-01-13T15:30:00Z'};
const input = {
  id: '5dba4032-d71f-413a-8aa0-c655ed613d1f',
  title: 'Round two', emails: [a, b, 'candidate@example.invalid'],
  start: busy.start, durationMin: 30
};
const eventId = 'peak' + input.id.replaceAll('-', '');
const meet = 'https://meet.google.com/abc-test-abc';
const json = (data, status = 200) => Response.json(data, { status });
const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });

function google(t, respond) {
  const settings = {
    GOOGLE_SERVICE_ACCOUNT_EMAIL: 'service@example.invalid',
    GOOGLE_PRIVATE_KEY: privateKey.export({ type: 'pkcs8', format: 'pem' }),
    GOOGLE_CALENDAR_OWNER: 'host@example.invalid',
    GOOGLE_CALENDAR_ID: 'primary'
  };
  for (const [name, value] of Object.entries(settings)) {
    const old = process.env[name];
    process.env[name] = value;
    t.after(() => { if (old === undefined) delete process.env[name]; else process.env[name] = old; });
  }
  const scopes = [];
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    if (url === 'https://oauth2.googleapis.com/token') {
      const jwt = new URLSearchParams(init.body).get('assertion');
      scopes.push(JSON.parse(Buffer.from(jwt.split('.')[1], 'base64url')).scope);
      return json({ access_token: 'test-token' });
    }
    assert.equal(init.headers.authorization, 'Bearer test-token');
    return respond(new URL(url), init.method, init.body && JSON.parse(init.body));
  });
  return scopes;
}

test('intersection excludes partial overlaps, past times and invalid dates while preserving adjacent slots', () => {
  const times = ['not a time', '2027-02-30T14:00:00Z', '2027-01-13T12:30',
    busy.end, busy.start, from, '2027-01-13T14:31:00Z', '2027-01-13T14:30:00Z',
    '2027-01-13T08:30:00-06:00', '2027-01-13T15:29:00Z'];
  assert.deepEqual(openSlots(times, 30, [busy], Date.parse(from)),
    ['2027-01-13T14:30:00.000Z', '2027-01-13T15:30:00.000Z']);
  assert.deepEqual(openSlots(times, 0, [busy], Date.parse(from)), []);
  assert.throws(() => openSlots(times, 30, [{start: to, end: from}]), /verify/);
});

test('both occurrences of a repeated local time remain distinct when DST ends', () => {
  const times = ['2027-11-07T01:30:00-06:00', '2027-11-07T01:30:00-05:00'];
  assert.deepEqual(openSlots(times, 15, [], 0),
    ['2027-11-07T06:30:00.000Z', '2027-11-07T07:30:00.000Z']);
});

test('a single freeBusy query combines staff conflicts without revealing individual calendars', async t => {
  const scopes = google(t, (url, method, body) => {
    assert.equal(url.pathname, '/calendar/v3/freeBusy');
    assert.equal(method, 'POST');
    assert.deepEqual(body.items, [{id:a}, {id:b}]);
    return json({ calendars: { [a]: {busy: []}, [b]: {busy: [{...busy, privateNote: 'private'}]} } });
  });
  assert.deepEqual(await busyTimes([a, b, b.toUpperCase()], from, to), [busy]);
  assert.deepEqual(scopes, ['https://www.googleapis.com/auth/calendar.events.freebusy']);
});

test('missing calendars, partial access, invalid intervals and unconfigured or unavailable service fail closed', async t => {
  let result;
  google(t, () => result);
  const check = () => assert.rejects(busyTimes([a, b], from, to), /Unable to verify/);
  for (const calendar of [undefined, {errors: [{reason: 'notFound'}], busy: []}, {busy: [{}]}]) {
    result = json({calendars: {[a]: {busy: []}, [b]: calendar}});
    await check();
  }
  result = json({}, 503);
  await check();
  result = json({calendars: {[a]: {busy: []}, [b]: {busy: []}}});
  delete process.env.GOOGLE_CALENDAR_OWNER;
  await check();
});

test('retry after insert conflict reuses the same Meet event, never a different booking', async t => {
  let first, inserts = 0, reads = 0;
  const scopes = google(t, (url, method, body) => {
    if (method === 'GET') {
      reads++;
      assert.ok(url.pathname.endsWith('/events/' + eventId));
      return json(first);
    }
    inserts++;
    assert.equal(method, 'POST');
    assert.equal(url.searchParams.get('sendUpdates'), 'all');
    assert.equal(url.searchParams.get('conferenceDataVersion'), '1');
    assert.equal(body.id, eventId);
    assert.equal(body.conferenceData.createRequest.conferenceSolutionKey.type, 'hangoutsMeet');
    assert.deepEqual(body.attendees.map(x => x.email), input.emails);
    assert.equal(body.description, undefined);
    if (first) return json({}, 409);
    first = {...body, hangoutLink: meet};
    return json(first);
  });
  for (let i = 0; i < 2; i++) {
    assert.deepEqual(await upsertInterviewEvent(input), {eventId, meetingUrl: meet});
  }
  await assert.rejects(upsertInterviewEvent({...input, start: to}), /does not match/);
  assert.deepEqual([inserts, reads], [3, 2]);
  assert.ok(scopes.every(s => s === 'https://www.googleapis.com/auth/calendar.events'));
});

test('rescheduling updates the previous event in place and preserves the Meet link', async t => {
  google(t, (url, method, body) => {
    assert.equal(method, 'PATCH');
    assert.ok(url.pathname.endsWith('/events/' + eventId));
    assert.equal(url.searchParams.get('sendUpdates'), 'all');
    assert.deepEqual(body, {start:{dateTime:'2027-01-13T20:00:00.000Z'}, end:{dateTime:'2027-01-13T20:30:00.000Z'}});
    return json({...body, id: eventId});
  });
  assert.deepEqual(await upsertInterviewEvent({...input, start: to, eventId, meetingUrl: meet}), {eventId, meetingUrl:meet});
  await assert.rejects(upsertInterviewEvent({...input, eventId:'wrong'}), /Invalid interview event/);
});
