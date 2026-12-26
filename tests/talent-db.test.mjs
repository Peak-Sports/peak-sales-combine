// Run with node --test tests/talent-db.test.mjs. Load the actual Combine SQL in
// disposable in-memory Postgres, substituting only the Supabase system objects.
import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { btree_gist } from '@electric-sql/pglite/contrib/btree_gist';

const sql = name => readFile(new URL('../supabase/' + name, import.meta.url),'utf8');
const base = (await sql('schema.sql')).split('-- ---------- starter staff')[0];
const migration = await sql('talent_pool.sql');
const db = new PGlite({extensions:{pgcrypto,btree_gist}});
const query = async (sql,params=[]) => (await db.query(sql,params)).rows;
const one = async (sql,params) => (await query(sql,params))[0];
const central = new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Chicago'});
const day = (offset=0) => new Date(Date.parse(central.format(new Date()))+offset*86400000).toISOString().slice(0,10);
let manager, admin, inactive, evaluator, job, second, merged, closed;

before(async () => {
  await db.exec(`
    create role anon;
    create role authenticated;
    create role service_role bypassrls;
    create schema auth;
    create table auth.users(email text, last_sign_in_at timestamptz);
    create function auth.jwt() returns jsonb language sql as $$ select '{}'::jsonb $$;
    create schema storage;
    create table storage.buckets(id text primary key, name text, public boolean, file_size_limit bigint);
    create table storage.objects(name text, bucket_id text);
  `);
  await db.exec(base);
  await db.exec(migration);
  [manager,admin,inactive,evaluator] = (await query(`
    insert into staff(name,short,email,roles,active) values
      ('Manager','M','m@example.invalid','{manager}',true),
      ('Admin','A','a@example.invalid','{admin}',true),
      ('Inactive','I','i@example.invalid','{manager}',false),
      ('Evaluator','E','e@example.invalid','{evaluator}',true)
    returning id`)).map(row=>row.id);
  [job,second,merged,closed] = await query(`
    insert into jobs(title,program,status) values
      ('Director of Sales','Example University','Open'),
      ('Account Executive','Demo College','Open'),
      ('Account Executive','Old College','Open'),
      ('Account Executive','Closed College','Closed')
    returning id,share_token,title,program`);
  await db.query('update jobs set merged_into=$1 where id=$2',[second.id,merged.id]);
});
beforeEach(async () => {
  await db.exec('reset role; truncate talent_people, candidates cascade; set role service_role');
});
after(() => db.close());

const profile = (changes={}) => ({
  name:'Taylor Example', email:'prospect@example.invalid', phone:'', linkedin:'', location:'Demo City',
  source:'Program referral', sourceDetail:'Private referrer', status:'Prospect', roles:['Account Executive'],
  markets:['Demo City'], relocation:'Open to relocation', pay:'Aligned', availability:'May',
  evidence:'Private evidence', confirmedOn:day(), ownerId:manager, nextDate:'', nextAction:'',
  notes:'Private recruiting notes', ...changes
});
const save = async (changes={},id=null,version=null,actor=manager,resume=false) =>
  (await one('select talent_save($1,$2,$3,$4,$5) as id',[actor,id,version,profile(changes),resume])).id;
const log = (id,version,kind='Note',actor=manager) =>
  one('select talent_log($1,$2,$3,$4,$5,$6,$7,$8) as id',[actor,id,version,kind,'Private touch',day(),day(5),'Review']);
const convert = async (id,version,target=job,approve=true,actor=manager) =>
  (await one('select talent_promote($1,$2,$3,$4,$5) as id',[actor,id,version,target.id,approve])).id;
const read = id => one('select * from talent_people where id=$1',[id]);
const history = id => query('select * from talent_events where person_id=$1 order by created_at',[id]);
const qualified = {status:'Qualified'};

test('migration can be repeated without resetting people, qualification dates, history or links', async () => {
  const id = await save(qualified);
  const before = await read(id);
  assert.equal(before.version,1);
  assert.ok(before.qualified_at);
  await save({...qualified,notes:'Updated'},id,1);
  assert.deepEqual((await read(id)).qualified_at,before.qualified_at);
  const cid = await convert(id,2);
  await db.exec('reset role');
  await db.exec(migration);
  await db.exec('set role service_role');
  assert.equal((await read(id)).version,3);
  assert.deepEqual((await history(id)).map(h=>h.kind),['Created','Updated','Converted']);
  assert.equal((await one('select * from talent_links')).candidate_id,cid);
  await save({status:'On hold'},id,3);
  assert.equal((await read(id)).qualified_at,null);
  await save(qualified,id,4);
  assert.ok((await read(id)).qualified_at > before.qualified_at);
});

test('duplicate email, public profile URL and phone-only contacts are rejected', async () => {
  await save({linkedin:'https://www.linkedin.com/in/example-profile/'});
  await assert.rejects(save({email:' PROSPECT@EXAMPLE.INVALID '}),{code:'23505'});
  await assert.rejects(save({email:'',linkedin:'linkedin.com/in/Example-Profile?ref=example'}),{code:'23505'});
  await save({email:'',phone:'+1 (555) 010-1234'});
  await assert.rejects(save({email:'',phone:'5550101234'}),{code:'23505'});
  await assert.rejects(save({email:''}),{code:'23514'});
  await assert.rejects(save({name:' '}),{code:'23514'});
  assert.equal((await query('select id from talent_events')).length,2);
});

test('stale edits, touch logs and conversions cannot overwrite recent edits or create side effects', async () => {
  const id = await save(qualified);
  await log(id,1,'Call',admin);
  for (const operation of [()=>save({},id,1),()=>log(id,1),()=>convert(id,1),()=>convert(id,null)]) {
    await assert.rejects(operation(),{code:'40001'});
  }
  const row = await read(id);
  assert.equal(row.version,2);
  assert.equal(row.updated_by,admin);
  assert.equal(row.profile.nextDate,day(5));
  assert.equal(row.profile.nextAction,'Review');
  const events = await history(id);
  assert.deepEqual(events.map(h=>h.kind),['Created','Call']);
  assert.equal(events[1].actor_id,admin);
  assert.deepEqual(await query('select id from talent_links'),[]);
  await db.exec('reset role');
  assert.deepEqual(await query('select id from candidates'),[]);
});

test('Do not contact needs explicit resumption, and both paused statuses block outreach', async () => {
  const id = await save({status:'Do not contact'});
  for (const kind of ['Call','Email','Meeting','LinkedIn']) await assert.rejects(log(id,1,kind),/internal notes/);
  await assert.rejects(save(qualified,id,1),/resume contact/);
  await assert.rejects(convert(id,1),/qualification/);
  await log(id,1);
  assert.equal((await read(id)).profile.nextDate,'');
  assert.equal((await read(id)).profile.nextAction,'');
  await save({status:'On hold'},id,2,manager,true);
  await assert.rejects(log(id,3,'Email'),/internal notes/);
  await log(id,3);
  assert.equal((await read(id)).profile.nextDate,day(5));
  assert.deepEqual((await history(id)).map(h=>h.kind),['Created','Note','On hold','Note']);
});

test('conversion requires specific interest, qualification, recent confirmation, email and an open unmerged job', async () => {
  for (const patch of [{roles:[]},{markets:[]},{evidence:''},{availability:''},{pay:'Not discussed'},{confirmedOn:''},{confirmedOn:day(1)}]) {
    await assert.rejects(save({...qualified,...patch}),{code:'P0001'});
  }
  const id = await save();
  await assert.rejects(convert(id,1),/qualification/);
  await save({...qualified,email:'',phone:'5550101245'},id,1);
  await assert.rejects(convert(id,2),/qualification/);
  await save({...qualified,confirmedOn:day(-91)},id,2);
  await assert.rejects(convert(id,3),/qualification/);
  await save({...qualified,confirmedOn:day(-90)},id,3);
  await assert.rejects(convert(id,4,job,false),/interest/);
  await assert.rejects(convert(id,4,job,null),/interest/);
  await assert.rejects(convert(id,4,closed),/open, unmerged/);
  await assert.rejects(convert(id,4,merged),/open, unmerged/);
  assert.equal((await history(id)).length,4);
  await convert(id,4);
});

test('conversion uses the job snapshot, keeps history private and starts no automated invitations', async () => {
  const id = await save(qualified);
  await log(id,1,'Meeting');
  const cid = await convert(id,2,job,true,admin);
  await assert.rejects(convert(id,3),{code:'23505'});
  const link = await one('select * from talent_links');
  assert.equal(link.person_id,id);
  assert.equal(link.created_by,admin);
  assert.equal(link.candidate_id,cid);
  assert.equal(link.job_id,job.id);
  await db.exec('reset role');
  const c = await one('select * from candidates where id=$1',[cid]);
  assert.equal(c.source,'talent_pool');
  assert.equal(c.role,job.title);
  assert.equal(c.program,job.program);
  assert.equal(c.ta_stage,'Initial interview');
  assert.equal(c.invite_sent_at,null);
  assert.equal(c.notes,'');
  assert.doesNotMatch(JSON.stringify(c),/Private/);
  await db.exec('set role anon');
  const board = await one('select board_open($1) as board',[job.share_token]);
  assert.equal(board.board.candidates.length,1);
  assert.doesNotMatch(JSON.stringify(board),/Private|prospect@example/);
});

test('an archived match blocks promotion to that same job without overwriting or adding a duplicate', async () => {
  const id = await save(qualified);
  await db.exec('reset role');
  await db.query("insert into candidates(name,email,role,job_id,archived) values ('Earlier','Prospect@Example.Invalid','Account Executive',$1,true)",[job.id]);
  await db.exec('set role service_role');
  await assert.rejects(convert(id,1),{code:'23505'});
  assert.equal((await read(id)).version,1);
  await convert(id,1,second);
  await db.exec('reset role');
  assert.deepEqual(await query('select name from candidates where job_id=$1',[job.id]),[{name:'Earlier'}]);
});

test('only active managers and admins may make changes, and browser roles cannot access the pool', async () => {
  const id = await save(qualified);
  for (const nonManager of [evaluator,inactive]) {
    await assert.rejects(save({ownerId:nonManager},id,1),/owner/);
    await assert.rejects(save({},id,1,nonManager),{code:'42501'});
    await assert.rejects(log(id,1,'Note',nonManager),{code:'42501'});
    await assert.rejects(convert(id,1,job,true,nonManager),{code:'42501'});
  }
  await assert.rejects(query('delete from talent_events'),{code:'42501'});
  assert.equal((await history(id)).length,1);
  for (const role of ['anon','authenticated']) {
    await db.exec('reset role; set role '+role);
    for (const table of ['talent_people','talent_events','talent_links']) {
      await assert.rejects(query('select * from '+table),{code:'42501'});
    }
    await assert.rejects(save({},id,1),{code:'42501'});
    await assert.rejects(log(id,1),{code:'42501'});
    await assert.rejects(convert(id,1),{code:'42501'});
  }
});

test('a private prospect reaches interview scheduling only after a manager adds them to a job', async () => {
  await db.exec('reset role');
  await db.exec(await sql('interview_scheduling.sql'));
  await db.exec('set role service_role');
  const id = await save(qualified);
  await db.exec('reset role');
  assert.equal((await query('select id from candidates')).length,0);
  await db.exec('set role anon');
  assert.deepEqual((await one('select board_open($1) as board',[job.share_token])).board.candidates,[]);
  await db.exec('set role service_role');
  const candidateId = await convert(id,1);
  assert.equal((await query('select id from interview_bookings')).length,0);
  const booking = await one(`
    insert into interview_bookings(candidate_id,created_by,stage,staff_ids,candidate_email,panel_emails,
      slots,duration_min,expires_at,check_calendar,use_google)
    values ($1,$2,'Initial phone screen',array[$2::uuid],$3,array['m@example.invalid'],
      array[now()+interval '1 day'],30,now()+interval '5 days',false,false)
    returning candidate_id, status, notified_at`,[candidateId,manager,profile().email]);
  assert.deepEqual(booking,{candidate_id:candidateId,status:'invited',notified_at:null});
  assert.equal((await history(id)).length,2);
});
