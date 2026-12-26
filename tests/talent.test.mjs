// Run with Node 22.15+ and --experimental-strip-types. All data is fictional.
import { registerHooks } from 'node:module';
import { after, mock, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  businessDay, emptyProfile, isReady, TalentValidation, validateProfile, validateTouch
} from '../src/data/talentPool.ts';

const network = mock.method(globalThis, 'fetch', async () => { throw Error('Unexpected network request'); });
after(() => {
  assert.equal(network.mock.callCount(), 0);
  mock.restoreAll();
});
const hook = registerHooks({
  resolve(spec, context, next) {
    return next(/^\.\.\/(?:src\/)?(?:data\/talentPool|server\/(?:talentService|shared))$/.test(spec)
      ? spec + '.ts' : spec, context);
  }
});
const { default: handler } = await import('../api/talent.ts');
const { PoolError, talentAction } = await import('../src/server/talentService.ts');
hook.deregister();

test('follow-up days change at Central midnight in winter and summer', () => {
  assert.equal(businessDay(new Date('2027-01-06T05:59:59Z')), '2027-01-05');
  assert.equal(businessDay(new Date('2027-01-06T06:00:00Z')), '2027-01-06');
  assert.equal(businessDay(new Date('2027-07-02T04:59:59Z')), '2027-07-01');
  assert.equal(businessDay(new Date('2027-07-02T05:00:00Z')), '2027-07-02');
});

const id = n => 'a1111111-2222-4333-8444-' + String(n).padStart(12, '0');
const manager = { id:id(1), active:true, roles:['manager'] };
const profile = { ...emptyProfile(manager.id), name:'Example Prospect', email:'prospect@example.invalid' };
const touch = { kind:'Call', note:'Discussed a future opening', date:'2026-03-10',
  nextAction:'Check availability', nextDate:'2026-04-15' };
const versioned = { id:id(2), version:4 };
const status = code => err => err instanceof PoolError && err.status === code;

test('a prospect can have just one contact method, with normalized and validated details', () => {
  const clean = validateProfile({...profile, email:' EXAMPLE@Example.Invalid ', name:' Example ',
    markets:[' North ', 'north', 'South'], roles:['Internship', 'Internship'], unknown:'discard'});
  assert.deepEqual(clean, {...profile, name:'Example', email:'example@example.invalid',
    markets:['north','South'], roles:['Internship']});
  assert.equal(validateProfile({...profile, email:'', linkedin:'linkedin.com/in/sample/?ref=abc'}).linkedin,
    'https://www.linkedin.com/in/sample');
  assert.equal(validateProfile({...profile, email:'', phone:'+1 (555) 010-1111'}).phone, '+1 (555) 010-1111');
  for (const invalid of [{name:' '}, {email:''}, {email:'invalid'}, {phone:'000'}, {ownerId:''},
    {linkedin:'https://example.invalid/in/sample'}, {linkedin:'https://www.linkedin.com/company/sample'},
    {roles:['Unlisted']}, {notes:'x'.repeat(2001)}, {markets:Array(31).fill('Market')}]) {
    assert.throws(() => validateProfile({...profile, ...invalid}), TalentValidation);
  }
});

test('qualification requires human evidence, aligned pay, a role, market, availability and recent confirmation', () => {
  const qualified = validateProfile({...profile, roles:['Director of Sales'], markets:['Example City'],
    pay:'Aligned', availability:'Two weeks', status:'Qualified', confirmedOn:'2026-01-01', evidence:'Specific example'});
  assert.equal(isReady(qualified, '2026-04-01'), true); // Day 90 is included.
  assert.equal(isReady(qualified, '2026-04-02'), false);
  assert.equal(isReady(qualified, '2025-12-31'), false);
  assert.equal(isReady({...qualified,status:'On hold'}, '2026-01-02'), false);
  for (const missing of [{roles:[]}, {markets:[' ']}, {availability:''}, {pay:'Not discussed'},
    {evidence:'  '}, {confirmedOn:''}, {confirmedOn:'2026-02-30'}, {confirmedOn:'2999-01-01'}]) {
    assert.throws(() => validateProfile({...qualified,...missing}), TalentValidation);
  }
});

test('activity dates and paired follow-ups are enforced, and do-not-contact clears the next action', () => {
  for (const bad of [{nextAction:''}, {nextDate:''}, {nextDate:'2026-02-30'}]) {
    assert.throws(() => validateTouch({...touch,...bad}), TalentValidation);
    assert.throws(() => validateProfile({...profile, nextAction:touch.nextAction, nextDate:touch.nextDate, ...bad}), TalentValidation);
  }
  for (const bad of [{kind:'Promote'}, {date:'2999-01-01'}, {note:' '}, {note:'x'.repeat(2001)}]) {
    assert.throws(() => validateTouch({...touch,...bad}), TalentValidation);
  }
  assert.deepEqual(validateProfile({...profile, status:'Do not contact',
    nextAction:touch.nextAction,nextDate:touch.nextDate}), {...profile,status:'Do not contact'});
});

test('live API enforces feature flag, deployment, JSON, payload size and staff sign-in before any access', async t => {
  const settings = { TALENT_POOL_ENABLED:'false', VERCEL_ENV:'production',
    SUPABASE_URL:'https://example.invalid', SUPABASE_SERVICE_ROLE_KEY:'test-only' };
  for (const [k,value] of Object.entries(settings)) {
    const previous = process.env[k];
    process.env[k] = value;
    t.after(() => { if (previous === undefined) delete process.env[k]; else process.env[k] = previous; });
  }
  async function attempt(method='POST', body={action:'list'}, type='application/json') {
    const res = {headers:{}, setHeader(k,v) { this.headers[k]=v; }, end(s) { this.body=JSON.parse(s); }};
    await handler({method,body,headers:{'content-type':type}},res);
    assert.match(res.headers['Cache-Control'],/no-store/);
    return res.statusCode;
  }
  assert.equal(await attempt(),503);
  process.env.TALENT_POOL_ENABLED='true';
  process.env.VERCEL_ENV='preview';
  assert.equal(await attempt('POST',{action:'save',profile}),503);
  process.env.VERCEL_ENV='production';
  assert.equal(await attempt('GET'),405);
  assert.equal(await attempt('POST',{},'text/plain'),415);
  assert.equal(await attempt('POST',{}),400);
  assert.equal(await attempt('POST',{action:'log',note:'x'.repeat(20001)}),400);
  assert.equal(await attempt(),403);
});

test('active recruiting staff are required, and an invalid version or unchecked confirmation never writes', async () => {
  const db = {rpc:assert.fail};
  for (const me of [null, {...manager,active:false}, {...manager,roles:['evaluator','leadership']}]) {
    for (const action of ['list','save','log','promote']) await assert.rejects(talentAction(db,me,{action}),status(403));
  }
  const run = data => talentAction(db,manager,{...versioned, action:'promote',jobId:id(3),confirmed:true,...data});
  for (const version of [null, undefined, 0, -1, '4', 1.1]) await assert.rejects(run({version}), TalentValidation);
  for (const bad of [{confirmed:'true'}, {confirmed:false}, {jobId:'unknown'}, {id:'bad'},
    {action:'save',profile:{...profile,ownerId:'bad'}}, {action:'delete'}]) {
    await assert.rejects(run(bad),TalentValidation);
  }
});

test('create, edit, contact resumption, log and placement use authenticated actor and versioned RPC arguments', async () => {
  const calls = [];
  const db = {rpc(name,args) { calls.push([name,args]); return {data:name==='talent_promote'?id(4):id(2)}; }};
  const run = data => talentAction(db,{...manager,roles:['admin']},{actor:id(99),...data});
  assert.deepEqual(await run({action:'save',profile:{...profile,name:' Example Prospect '}}),{id:id(2)});
  await run({...versioned,action:'save',profile,resumeContact:'true'});
  await run({...versioned,action:'save',profile,resumeContact:true});
  await run({...versioned,action:'log',touch:{...touch,note:' '+touch.note}});
  assert.deepEqual(await run({...versioned,action:'promote',jobId:id(3),confirmed:true}), {id:id(2),candidateId:id(4)});
  const base = {p_actor:manager.id,p_id:id(2),p_version:4};
  assert.deepEqual(calls, [
    ['talent_save',{...base,p_id:null,p_version:null,p_profile:profile,p_resume_contact:false}],
    ['talent_save',{...base,p_profile:profile,p_resume_contact:false}],
    ['talent_save',{...base,p_profile:profile,p_resume_contact:true}],
    ['talent_log',{...base,p_kind:touch.kind,p_note:touch.note,p_date:touch.date,
      p_next_date:touch.nextDate,p_next_action:touch.nextAction}],
    ['talent_promote',{...base,p_job:id(3),p_confirmed:true}]
  ]);
});

test('conflicts, stale versions and denied writes translate to actionable errors without leaking database detail', async () => {
  for (const [code,expected] of [['23505',409],['40001',409],['42501',403],['P0002',404],['unknown',500]]) {
    const db = {rpc:() => ({error:{code,message:'internal SQL detail'}})};
    await assert.rejects(talentAction(db,manager,{action:'save',profile}),
      e => status(expected)(e) && !e.message.includes('internal SQL detail'));
  }
});

// Simulate PostgREST filtering, sorting and limiting. Different result sets run
// out on different pages, so a single cursor would drop or repeat records.
function pages(tables) {
  return {from(name) {
    let rows = tables[name], fields;
    return {
      select(keys) { fields=keys.split(','); return this; },
      gt(k,v) { rows=rows.filter(r=>r[k]>v); return this; },
      eq(k,v) { rows=rows.filter(r=>r[k]===v); return this; },
      is(k,v) { return this.eq(k,v); },
      overlaps(k,v) { rows=rows.filter(r=>r[k].some(value=>v.includes(value))); return this; },
      order(k) { rows=[...rows].sort((a,b)=>a[k].localeCompare(b[k])); return this; },
      limit(n) {
        return {data:rows.slice(0,n).map(r=>Object.fromEntries(fields.map(k=>[k,r[k]])))};
      }
    };
  }};
}

test('cursor pages preserve 201 people, 101 events and 100 links without repeating finished collections', async () => {
  const rows = n => Array.from({length:n},(_,i)=>({id:id(i+1)}));
  const job = {id:id(8),status:'Open',merged_into:null,share_enabled:true};
  const db = pages({
    talent_people:rows(201).reverse(),talent_events:rows(101),talent_links:rows(100),
    staff:[{...manager,name:'Manager',email:'private@example.invalid'},
      {...manager,id:id(9),active:false},{...manager,id:id(10),roles:['evaluator']}],
    jobs:[job,{...job,id:id(9),status:'Closed'},{...job,id:id(10),merged_into:job.id}]
  });
  const list = cursors => talentAction(db,manager,{action:'list',cursors});
  const first = await list();
  assert.deepEqual(first.staff,[{id:manager.id,name:'Manager'}]);
  assert.equal(first.jobs.length,1);
  assert.equal(first.jobs[0].shareEnabled,true);
  assert.deepEqual(first.next,{people:id(100),events:id(100)});
  const second = await list(first.next);
  assert.deepEqual(second.next,{people:id(200)});
  const third = await list(second.next);
  assert.equal(third.next,null);
  const all = key => [first,second,third].flatMap(page=>page[key].map(row=>row.id));
  for (const [key,n] of [['people',201],['events',101],['links',100],['staff',1]]) {
    assert.deepEqual(all(key),rows(n).map(r=>r.id));
  }
  assert.deepEqual(all('jobs'),[job.id]);
  await assert.rejects(list({people:'bad cursor'}),TalentValidation);
});
