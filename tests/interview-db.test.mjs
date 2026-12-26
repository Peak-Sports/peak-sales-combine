// Run with node --test tests/interview-db.test.mjs. PGlite hosts an isolated
// in-memory Postgres instance. No Supabase credentials, network or live records.
import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import { btree_gist } from '@electric-sql/pglite/contrib/btree_gist';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';

const sql = await readFile(new URL('../supabase/interview_scheduling.sql', import.meta.url), 'utf8');
const db = new PGlite({extensions: { btree_gist, pgcrypto }});
const staff = n => '10000000-0000-4000-8000-' + String(n).padStart(12,'0');
const candidate = n => '20000000-0000-4000-8000-' + String(n).padStart(12,'0');
const time = minutes => new Date(Date.UTC(2027,1,1,15,minutes)).toISOString();
const slots = [0,15,30,45,60,90,120].map(time);
const rows = async (query, args=[]) => (await db.query(query, args)).rows;

before(async () => {
  await db.exec(`
    create extension pgcrypto;
    create role anon;
    create role authenticated;
    create role service_role bypassrls;
    create table public.staff(id uuid primary key);
    create table public.candidates(id uuid primary key);
  `);
  for (let i=1; i<=5; i++) {
    await db.query('insert into staff(id) values ($1)', [staff(i)]);
    await db.query('insert into candidates(id) values ($1)', [candidate(i)]);
  }
  await db.exec(sql);
});
beforeEach(async () => {
  await db.exec('reset role; truncate interview_bookings cascade; set role service_role;');
});
after(() => db.close());

async function invite(n, {panel=[1], email='candidate'+n+'@example.invalid', guest=null,
  duration=30, stage='initial'}={}) {
  const [booking] = await rows(`
    insert into interview_bookings
      (candidate_id, created_by, stage, staff_ids, candidate_email, panel_emails,
       guest_email, slots, duration_min, expires_at, check_calendar, use_google)
    values ($1,$2,$3,$4,$5,$6,$7,$8,$9,now()+interval '5 days',false,false)
    returning id,token`,
    [candidate(n), staff(1), stage, panel.map(staff), email,
     panel.map(id=>'staff'+id+'@example.invalid'), guest, slots, duration]);
  return booking;
}

const reserve = (id, minutes) => rows(`
  update interview_bookings set status='pending', pending_action='book',
    pending_start=$2, pending_since=now() where id=$1`, [id, time(minutes)]);
const confirm = id => rows(`
  update interview_bookings set status='booked', starts_at=pending_start,
    pending_start=null, pending_action=null, pending_since=null where id=$1`, [id]);
const holds = id => rows('select * from interview_holds where booking_id=$1', [id]);
const feedback = (id,who) => rows(
  'insert into interview_responses(booking_id,staff_id) values($1,$2) returning token', [id,staff(who)]);

test('migration is repeatable over existing bookings and leaves one hold trigger', async () => {
  const {id,token} = await invite(1);
  await reserve(id,0);
  await confirm(id);
  await db.exec('reset role');
  await db.exec(sql);
  await db.exec('set role service_role');
  assert.deepEqual(await rows('select id,token from interview_bookings'), [{id,token}]);
  assert.equal((await holds(id)).length,2);
  await reserve(id,60);
  assert.equal((await holds(id)).length,4);
});

test('all participants are protected across roles and case, while independent panels may overlap', async () => {
  const first = await invite(1,{panel:[1,2], guest:'ad@example.invalid',duration:45});
  await reserve(first.id,0);
  assert.equal((await holds(first.id)).length,4);
  const sharedStaff = await invite(2,{panel:[2]});
  const sharedCandidate = await invite(3,{panel:[3],email:'Candidate1@example.invalid'});
  const sharedGuest = await invite(4,{panel:[3],guest:'AD@example.invalid'});
  const distinct = await invite(5,{panel:[4]});
  for (const other of [sharedStaff,sharedCandidate,sharedGuest]) {
    await assert.rejects(reserve(other.id,30), {code:'23P01'});
    assert.deepEqual(await holds(other.id),[]);
  }
  await reserve(distinct.id,0);
  await confirm(first.id);
  await assert.rejects(reserve(sharedStaff.id,0),{code:'23P01'});
  await reserve(sharedStaff.id,45); // adjacent to first
  assert.equal((await holds(sharedStaff.id)).length,2);
});

test('pending reschedule protects both slots and success releases only the original', async () => {
  const a = await invite(1), b = await invite(2);
  await reserve(a.id,0);
  await confirm(a.id);
  await reserve(a.id,60);
  await assert.rejects(reserve(b.id,0),{code:'23P01'});
  await assert.rejects(reserve(b.id,60),{code:'23P01'});
  await confirm(a.id);
  await reserve(b.id,0);
  await confirm(b.id);
  // A rejected move must also restore the previous hold atomically.
  await assert.rejects(reserve(b.id,60),{code:'23P01'});
  assert.deepEqual((await holds(b.id)).map(r=>r.starts_at.toISOString()), [time(0),time(0)]);
  await rows("update interview_bookings set status='pending', pending_action='cancel', pending_since=now() where id=$1", [a.id]);
  await assert.rejects(reserve(b.id,60),{code:'23P01'});
  await rows("update interview_bookings set status='cancelled', pending_since=null, pending_action=null where id=$1", [a.id]);
  assert.deepEqual(await holds(a.id),[]);
  await reserve(b.id,60);
});

test('unoffered times are rejected and a candidate/stage admits one active invitation', async () => {
  const {id} = await invite(1);
  await assert.rejects(invite(1), {code:'23505'});
  await assert.rejects(reserve(id,17), {code:'23514'});
  await reserve(id,0);
  await assert.rejects(invite(1), {code:'23505'});
  await confirm(id);
  await assert.rejects(invite(1), {code:'23505'});
  await invite(1,{stage:'second'});
  await rows("update interview_bookings set status='cancelled' where id=$1", [id]);
  await invite(1);
});

test('interviewer tokens are independent, and one response per person survives a re-run', async () => {
  const {id,token} = await invite(1,{panel:[1,2]});
  const [first] = await feedback(id,1), [second] = await feedback(id,2);
  assert.equal(new Set([token,first.token,second.token]).size,3);
  await assert.rejects(feedback(id,1),{code:'23505'});
  const submit = notes => rows(`
    update interview_responses set recommendation='Advance', notes=$2, submitted_at=now()
      where token=$1 and submitted_at is null returning staff_id`, [first.token,notes]);
  await assert.rejects(submit(''),{code:'23514'});
  await assert.rejects(submit('x'.repeat(2001)),{code:'23514'});
  assert.deepEqual(await submit('Specific example'),[{staff_id:staff(1)}]);
  assert.deepEqual(await submit('Second submission'),[]);
  assert.deepEqual(await rows('select notes from interview_responses where token=$1',[second.token]),[{notes:null}]);
  await rows('delete from interview_bookings where id=$1',[id]);
  assert.deepEqual(await rows('select * from interview_responses'),[]);
});

test('browser roles have no direct access to private links, participant holds, or feedback', async () => {
  const {id} = await invite(1);
  await reserve(id,0);
  await feedback(id,1);
  const tables = ['interview_bookings','interview_holds','interview_responses'];
  for (const role of ['anon','authenticated']) {
    await db.exec('reset role; set role '+role);
    for (const table of tables) {
      await assert.rejects(rows('select * from '+table),{code:'42501'});
      await assert.rejects(rows('delete from '+table),{code:'42501'});
    }
    await assert.rejects(rows("update interview_responses set notes='overwritten'"),{code:'42501'});
    // Simulate a broad grant on this test database to independently verify RLS.
    await db.exec('reset role; begin; grant select on '+tables.join(',')+' to '+role+'; set local role '+role);
    try {
      for (const table of tables) assert.deepEqual(await rows('select * from '+table),[]);
    } finally { await db.exec('rollback'); }
  }
});
