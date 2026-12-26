import { LIVE_ENABLED, sb } from './live';
import { demoRequest } from './interviewDemo';

async function post(payload: any, accessToken?: string) {
  const response = await fetch('/api/interviews', {
    method:'POST', referrerPolicy:'no-referrer', credentials:'omit',
    headers:{'content-type':'application/json', ...(accessToken ? {authorization:'Bearer '+accessToken} : {})},
    body: JSON.stringify(payload)
  });
  const data = await response.json().catch(() => null);
  if (!response.ok || !data) throw Error(data?.error || 'Interview scheduling is unavailable. Please try again.');
  return data;
}

export const managerRequest = !LIVE_ENABLED ? demoRequest : async (payload: any) => {
  const {data} = await sb.auth.getSession();
  if (!data.session) throw Error('Please sign in again to schedule interviews.');
  return post(payload,data.session.access_token);
};

export const portalRequest = !LIVE_ENABLED ? demoRequest : (payload: any) => post(payload);
