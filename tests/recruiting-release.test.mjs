import { registerHooks } from 'node:module';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { recruitingEnabled, recruitingFeatures } from '../src/server/shared.ts';
const hook=registerHooks({
  resolve(spec,context,next) {
    return next(spec==='../src/server/shared'?spec+'.ts':spec,context);
  }
});
const {default:handler}=await import('../api/staff.ts');
hook.deregister();

function setup(t) {
  const overrides={
    VERCEL_ENV:'production',APP_URL:'https://www.peaksportscareers.com/',
    SUPABASE_URL:'https://test.example.invalid',SUPABASE_SERVICE_ROLE_KEY:'dummy',
    TALENT_POOL_ENABLED:undefined,INTERVIEW_SCHEDULING_ENABLED:undefined,RESEND_API_KEY:'dummy'
  };
  for (const [key,value] of Object.entries(overrides)) {
    const previous=process.env[key];
    if (value===undefined) delete process.env[key]; else process.env[key]=value;
    t.after(()=>{if(previous===undefined) delete process.env[key]; else process.env[key]=previous;});
  }
}
test('the live release honors server overrides, keeps previews off and requires opt-in for other hosts',t=>{
  setup(t);
  assert.ok(recruitingEnabled('TALENT_POOL_ENABLED'));
  assert.ok(recruitingEnabled('INTERVIEW_SCHEDULING_ENABLED'));
  process.env.TALENT_POOL_ENABLED='false';
  assert.equal(recruitingEnabled('TALENT_POOL_ENABLED'),false);
  process.env.APP_URL='https://example.invalid';
  assert.equal(recruitingEnabled('INTERVIEW_SCHEDULING_ENABLED'),false);
  process.env.INTERVIEW_SCHEDULING_ENABLED='true';
  assert.ok(recruitingEnabled('INTERVIEW_SCHEDULING_ENABLED'));
  process.env.VERCEL_ENV='preview';
  assert.equal(recruitingEnabled('INTERVIEW_SCHEDULING_ENABLED'),false);
});

test('missing mail or individual tables hide only the affected manager tool',async t=>{
  setup(t);
  const bad=new Set();
  const db={from(name){return {select(columns,options){
    assert.equal(columns,'*');
    assert.deepEqual(options,{head:true});
    return {limit:async n=>{assert.equal(n,1);return {error:bad.has(name)?{message:'private'}:null}}};
  }}}};
  assert.deepEqual(await recruitingFeatures(db),{talent:true,interviews:true});
  bad.add('talent_links');
  assert.deepEqual(await recruitingFeatures(db),{talent:false,interviews:true});
  bad.clear();
  bad.add('interview_holds');
  assert.deepEqual(await recruitingFeatures(db),{talent:true,interviews:false});
  bad.clear();
  delete process.env.RESEND_API_KEY;
  assert.deepEqual(await recruitingFeatures(db),{talent:true,interviews:false});
});

test('production health is read-only and returns only flags while private discovery requires staff',async t=>{
  setup(t);
  const requests=[];
  t.mock.method(globalThis,'fetch',async (url,options)=>{
    requests.push([String(url),options.method]);
    return new Response(null,{status:200});
  });
  const request=async (method,query={})=>{
    const res={headers:{},setHeader(k,v){this.headers[k]=v;},end(body){this.body=JSON.parse(body)}};
    await handler({method,headers:{},query,body:{action:'recruitingFeatures'}},res);
    return res;
  };
  assert.equal((await request('POST')).statusCode,403);
  assert.equal((await request('GET')).statusCode,405);
  assert.equal(requests.length,0);
  const reply=await request('GET',{health:'recruiting'});
  assert.equal(reply.statusCode,200);
  assert.deepEqual(reply.body,{talent:true,interviews:true});
  assert.equal(requests.length,6);
  assert.ok(requests.every(([url,method])=>method==='HEAD' && url.startsWith('https://test.example.invalid/rest/v1/')));
  process.env.VERCEL_ENV='preview';
  assert.equal((await request('GET',{health:'recruiting'})).statusCode,405);
});
