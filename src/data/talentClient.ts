import { LIVE_ENABLED, sb } from './live';
import { talentDemo } from './talentDemo';
import type { Pool, Request } from './talentPool';

export const talentRequest:Request = !LIVE_ENABLED ? talentDemo : async (payload:any) => {
  const {data} = await sb.auth.getSession();
  if (!data.session) throw Error('Please sign in again to view prospects.');
  const post = async body => {
    const response = await fetch('/api/talent', {
      method:'POST', referrerPolicy:'no-referrer', credentials:'omit', cache:'no-store',
      headers:{'content-type':'application/json', authorization:'Bearer '+data.session.access_token},
      body: JSON.stringify(body)
    });
    const page = await response.json().catch(() => null);
    if (!response.ok || !page) throw Error(page?.error || 'Unable to access the talent pool. Refresh and try again.');
    return page;
  };
  const pool = await post(payload);
  if (payload.action!=='list') return pool;
  while (pool.next) {
    const page = await post({action:'list',cursors:pool.next});
    for (const key of ['people','events','links','staff','jobs']) pool[key].push(...page[key]);
    pool.next = page.next;
  }
  const {people,staff,jobs,events,links,me}:Pool = pool;
  staff.sort((a,b)=>a.name.localeCompare(b.name));
  jobs.sort((a,b)=>(a.program||a.title).localeCompare(b.program||b.title));
  links.sort((a,b)=>b.createdAt.localeCompare(a.createdAt));
  return {people,staff,jobs,events,links,me};
};
