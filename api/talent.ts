import { admin, readBody, send, staffFromRequest } from '../src/server/shared';
import { PoolError, talentAction } from '../src/server/talentService';
import { TalentValidation } from '../src/data/talentPool';

export default async function handler(req, res) {
  res.setHeader('Cache-Control','private, no-store');
  if (process.env.TALENT_POOL_ENABLED!=='true' || process.env.VERCEL_ENV==='preview') {
    return send(res,503,{error:'Live talent pool access is disabled.'});
  }
  if (req.method!=='POST') return send(res,405,{error:'POST required.'});
  if (String(req.headers['content-type']||'').split(';')[0]!=='application/json') {
    return send(res,415,{error:'JSON required.'});
  }
  try {
    const body=readBody(req);
    if (!body || typeof body.action!=='string' || JSON.stringify(body).length>20000) {
      throw new TalentValidation('Check the request and try again.');
    }
    const db=admin();
    const me=await staffFromRequest(req,db);
    const data=await talentAction(db,me,body);
    return send(res,200,data);
  } catch (err) {
    if (err instanceof TalentValidation) return send(res,400,{error:err.message});
    if (err instanceof PoolError) return send(res,err.status,{error:err.message});
    return send(res,500,{error:'Could not complete your request. Refresh before retrying.'});
  }
}
