// Interview booking and panel feedback are separate from scored Combine sessions.
// Deploying a branch alone never enables email, calendar writes or the worker.
import { admin, readBody, send, staffFromRequest } from '../src/server/shared';
import { publicAction, staffAction, runInterviewJobs, InterviewError } from '../src/server/interviewService';

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('Referrer-Policy', 'no-referrer');
  if (process.env.INTERVIEW_SCHEDULING_ENABLED !== 'true' || process.env.VERCEL_ENV === 'preview') {
    return send(res, req.method === 'GET' ? 200 : 503, {error:'Live interview scheduling is disabled.'});
  }
  try {
    if (req.method === 'GET') {
      const secret = process.env.CRON_SECRET;
      if (!secret || req.headers.authorization !== 'Bearer ' + secret) return send(res,401,{error:'Unauthorized'});
      return send(res,200,await runInterviewJobs(admin()));
    }
    if (req.method !== 'POST') return send(res,405,{error:'POST required.'});
    if (String(req.headers['content-type'] || '').split(';')[0] !== 'application/json') {
      return send(res,415,{error:'JSON required.'});
    }
    const data = readBody(req);
    if (!data || typeof data.action !== 'string' || JSON.stringify(data).length > 16000) {
      return send(res,400,{error:'Invalid interview request.'});
    }
    const db = admin();
    const result = ['view','book','feedbackView','feedback'].includes(data.action)
      ? await publicAction(db,data)
      : await staffAction(db,await staffFromRequest(req,db),data);
    return send(res,200,result);
  } catch (err) {
    if (err instanceof InterviewError) return send(res,err.status,{error:err.message});
    return send(res,500,{error:'Could not complete the interview request. Refresh to check its status.'});
  }
}
