import { registerHooks } from 'node:module';
import { test } from 'node:test';
import assert from 'node:assert/strict';

const hook = registerHooks({
  resolve(spec, context, next) {
    return next(/^\.{1,2}\/(?:src\/server\/)?(?:google|shared|interviewService|interviewMessages|interviewCalendar)$/.test(spec)
      ? spec + '.ts' : spec, context);
  }
});
const { default:handler } = await import('../api/interviews.ts');
hook.deregister();

async function attempt(method, body = {}, headers = {}) {
  const response = { headers:{}, setHeader(key,value) { this.headers[key] = value; },
    end(s) { this.body = JSON.parse(s); }};
  await handler({method, body,headers:{'content-type':'application/json',...headers}},response);
  assert.match(response.headers['Cache-Control'],/no-store/);
  return response.statusCode;
}

test('disabled and preview deployments cannot send an invitation or run the worker',async t => {
  t.mock.method(globalThis,'fetch',async () => {throw Error('Network not allowed')});
  delete process.env.INTERVIEW_SCHEDULING_ENABLED;
  assert.equal(await attempt('POST',{action:'invite'}),503);
  process.env.INTERVIEW_SCHEDULING_ENABLED='true';
  process.env.VERCEL_ENV='preview';
  assert.equal(await attempt('POST',{action:'invite'}),503);
  assert.equal(await attempt('GET'),200);
  assert.equal(fetch.mock.callCount(),0);
});

test('live route requires a cron secret, JSON and a manager for privileged actions',async t => {
  process.env.INTERVIEW_SCHEDULING_ENABLED='true';
  process.env.VERCEL_ENV='production';
  process.env.SUPABASE_URL='https://example.invalid';
  process.env.SUPABASE_SERVICE_ROLE_KEY='mock';
  delete process.env.CRON_SECRET;
  t.mock.method(globalThis,'fetch',async () => {throw Error('Network not allowed')});
  assert.equal(await attempt('GET'),401);
  process.env.CRON_SECRET='test-only';
  assert.equal(await attempt('GET',{}, {authorization:'Bearer wrong'}),401);
  assert.equal(await attempt('PUT'),405);
  assert.equal(await attempt('POST',{action:'invite'},{'content-type':'text/plain'}),415);
  assert.equal(await attempt('POST',{action:'invite'}),403);
  assert.equal(await attempt('POST',{action:'list'}),403);
  assert.equal(await attempt('POST',{action:'feedbackView',token:'invalid'}),410);
  assert.equal(await attempt('POST',{action:'book',token:'invalid'}),410);
  assert.equal(fetch.mock.callCount(),0);
});
