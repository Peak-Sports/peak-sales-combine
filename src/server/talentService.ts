import { TalentValidation, validateProfile, validateTouch } from '../data/talentPool';

export class PoolError extends Error {
  status: number;
  constructor(status:number, message:string) { super(message); this.status=status; }
}

function id(value:unknown) {
  if (typeof value !== 'string' || !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(value)) {
    throw new TalentValidation('Choose an existing record.');
  }
  return value;
}

async function result(request:any, action='') {
  const {data,error}=await request;
  if (!error) return data;
  switch (error.code) {
    case '42501': throw new PoolError(403,'An active hiring manager or admin is required.');
    case '40001': throw new PoolError(409,'This prospect was updated elsewhere. Refresh and try again.');
    case 'P0002': throw new PoolError(404,'Prospect not found.');
    case '23505': throw new PoolError(409,action==='promote'
      ? 'This person is already linked to the opening. Check the existing job board.'
      : 'A profile already uses those contact details. Find and update it instead.');
    // The migration raises only fixed, user-facing validation messages.
    case 'P0001': throw new PoolError(400,error.message);
    default: throw new PoolError(500,'Could not access the talent pool. Refresh and try again.');
  }
}

// Keyset pagination avoids silently losing people or follow-ups at the
// PostgREST row cap. Only send fields used in the private manager view.
const pageSize=100;
async function page(db, me, cursors:any) {
  const next:Record<string,string>={};
  async function rows(key:string, query:any) {
    if (cursors && !Object.prototype.hasOwnProperty.call(cursors,key)) return [];
    if (cursors) query=query.gt('id',id(cursors[key]));
    const records=await result(query.order('id').limit(pageSize+1));
    if (records.length>pageSize) next[key]=records[pageSize-1].id;
    return records.slice(0,pageSize);
  }
  const [people, staff, jobs, events, links]=await Promise.all([
    rows('people',db.from('talent_people').select('id,profile,version,created_at,updated_at,qualified_at')),
    rows('staff',db.from('staff').select('id,name').eq('active',true).overlaps('roles',['admin','manager'])),
    rows('jobs',db.from('jobs').select('id,title,program,location,comp,share_enabled').eq('status','Open').is('merged_into',null)),
    rows('events',db.from('talent_events').select('id,person_id,actor_id,kind,note,happened_on,created_at')),
    rows('links',db.from('talent_links').select('id,person_id,job_id,candidate_id,created_at'))
  ]);
  return {me:me.id,staff,next:Object.keys(next).length?next:null,
    people:people.map(p=>({id:p.id,version:p.version,profile:p.profile,createdAt:p.created_at,updatedAt:p.updated_at,qualifiedAt:p.qualified_at})),
    jobs:jobs.map(j=>({id:j.id,title:j.title,program:j.program,location:j.location,comp:j.comp,shareEnabled:j.share_enabled})),
    events:events.map(e=>({id:e.id,personId:e.person_id,actorId:e.actor_id,kind:e.kind,note:e.note,happenedOn:e.happened_on,createdAt:e.created_at})),
    links:links.map(l=>({id:l.id,personId:l.person_id,jobId:l.job_id,candidateId:l.candidate_id,createdAt:l.created_at}))
  };
}

export async function talentAction(db, me, data) {
  if (!me?.active || !me.roles?.some(r=>r==='manager'||r==='admin')) {
    throw new PoolError(403,'Sign in as a hiring manager or admin.');
  }
  if (data.action==='list') return page(db,me,data.cursors);
  const fresh=data.action==='save' && data.id==null;
  if (!fresh && (!Number.isInteger(data.version) || data.version<1)) {
    throw new TalentValidation('Refresh the profile before making changes.');
  }
  const base={p_actor:me.id,p_id:fresh?null:id(data.id),p_version:fresh?null:data.version};
  switch (data.action) {
    case 'save': {
      const p=validateProfile(data.profile);
      id(p.ownerId);
      const personId=await result(db.rpc('talent_save',{...base,p_profile:p,p_resume_contact:data.resumeContact===true}));
      return {id:personId};
    }
    case 'log': {
      const t=validateTouch(data.touch);
      await result(db.rpc('talent_log',{...base,p_kind:t.kind,p_note:t.note,p_date:t.date,
        p_next_date:t.nextDate,p_next_action:t.nextAction}));
      return {id:base.p_id};
    }
    case 'promote': {
      if (data.confirmed!==true) throw new TalentValidation('Confirm interest in this specific opening.');
      const candidateId=await result(db.rpc('talent_promote',{...base,p_job:id(data.jobId),p_confirmed:true}),'promote');
      return {id:base.p_id,candidateId};
    }
    default: throw new TalentValidation('Unknown talent pool action.');
  }
}
