// Fictional prospects kept apart from live accounts, jobs and candidate records.
import { businessDay, emptyProfile, isReady, today, validateProfile, validateTouch,
  type Person, type Pool, type Profile, type Request } from './talentPool';

const storageKey = 'peak.talent.demo.v1';
const at = (days:number) => new Date(Date.now()+days*86400000).toISOString();
const on = (days:number) => new Date(Date.parse(today())+days*86400000).toISOString().slice(0,10);
const phone = (p:Profile) => !p.email && !p.linkedin && p.phone.replace(/\D/g,'').replace(/^1(\d{10})$/,'$1');
let reset = typeof window!=='undefined' && new URLSearchParams(window.location.search).get('reset')==='1';

function samples():Pool {
  const me='demo-owner', teammate='demo-manager';
  const staff=[{id:me,name:'Avery Cole'},{id:teammate,name:'Taylor Reed'}];
  const jobs=[
    {id:'demo-dos',title:'Director of Sales',program:'Cedar Valley University',location:'Dallas, TX',comp:'$60,000 plus commission',shareEnabled:true},
    {id:'demo-ae',title:'Account Executive',program:'Summit Ridge College',location:'Charlotte, NC',comp:'$45,000 plus commission',shareEnabled:false}
  ];
  const people:Person[]=[];
  function add(name:string, profile:Partial<Profile>, days=-35) {
    const p = validateProfile({...emptyProfile(me),name,email:name.split(' ')[0].toLowerCase()+'@example.invalid',
      roles:['Director of Sales'],...profile});
    people.push({id:'profile-'+people.length,version:1,createdAt:at(days),updatedAt:at(days),
      profile:p,qualifiedAt:p.status==='Qualified'?at(days):null});
  }
  add('Alex Mercer', {location:'Plano, TX',markets:['Dallas, TX','Fort Worth, TX'],relocation:'Local only',
    status:'Qualified',source:'Program referral',sourceDetail:'Metro sport management program',pay:'Aligned',
    availability:'Two weeks’ notice',confirmedOn:on(-14),nextDate:today(),nextAction:'Call to discuss the Dallas market and check timing.',
    evidence:'Built a list of local sponsors from scratch. Explained how feedback changed the pitch and helped win a first meeting.',
    notes:'Prefers a call after 3 PM Central.'});
  add('Cameron Ellis', {location:'Charlotte, NC',markets:['Charlotte, NC'],roles:['Account Executive'],
    source:'Staff referral',status:'In touch',nextAction:'Ask about the compensation range and start date.',nextDate:on(-2)});
  add('Jordan Rivera', {location:'Richmond, VA',markets:['Richmond, VA','Charlotte, NC'],relocation:'Open to relocation',
    status:'Qualified',source:'Former applicant',ownerId:teammate,pay:'Aligned',confirmedOn:on(-98),availability:'One month',
    evidence:'Described earning a second meeting with a local business after an initial rejection.',
    nextDate:on(-1),nextAction:'Recheck location, pay expectations and interest.'},-110);
  add('Mika Patel',{location:'Arlington, TX',markets:['Dallas, TX'],roles:['Director of Service'],source:'School referral',
    nextDate:on(3),nextAction:'Introduce the team and ask which roles are of interest.'});
  add('Riley Chen',{location:'Charlotte, NC',markets:['Charlotte, NC'],roles:['Account Executive'],relocation:'Local only',
    status:'Qualified',source:'Direct outreach',pay:'Aligned',availability:'After graduation',confirmedOn:on(-4),
    evidence:'Ran outreach for a campus event and gave a clear example of following up with a sponsor after a missed deadline.',
    nextDate:on(10),nextAction:'Check availability for a campus visit.',ownerId:teammate});
  add('Quinn Brooks',{location:'Richmond, VA',markets:['Richmond, VA'],source:'Staff referral',sourceDetail:'Regional sales team'});
  add('Sam North',{status:'On hold',roles:['Internship'],markets:['Richmond, VA'],source:'Job fair',notes:'Waiting for a new class schedule.'});
  add('Terry Lee',{status:'Do not contact',roles:[],notes:'Requested no further outreach.'});
  const events=people.map(({id,profile:p,createdAt})=>({id:'new-'+id,personId:id,actorId:p.ownerId,kind:'Created',
    note:'Added to the talent pool as '+p.status+'.',createdAt,happenedOn:businessDay(new Date(createdAt))}));
  events.unshift({id:'call',personId:people[0].id,actorId:me,kind:'Call',note:'Confirmed local availability and pay range. Interested in leading sponsorship sales.',happenedOn:on(-14),createdAt:at(-14)});
  return {me,staff,jobs,people,links:[],events};
}

export const talentDemo:Request = async data => {
  if (reset) { localStorage.removeItem(storageKey); reset=false; }
  const saved=localStorage.getItem(storageKey);
  const pool:Pool=saved?JSON.parse(saved):samples();
  if (data.action==='list') {
    if (!saved) localStorage.setItem(storageKey,JSON.stringify(pool));
    return pool;
  }
  const person=pool.people.find(p=>p.id===data.id);
  if (data.id!=null && (!person || person.version!==data.version)) throw Error('This profile changed. Refresh and try again.');
  const id=person?.id || crypto.randomUUID();
  const now=at(0);
  const event=(kind:string,note:string,happenedOn=today())=>pool.events.unshift({
    id:crypto.randomUUID(),kind,note,happenedOn,personId:id,actorId:pool.me,createdAt:now
  });
  let candidateId:string|undefined;
  if (data.action==='save') {
    const p=validateProfile(data.profile);
    if (!pool.staff.some(s=>s.id===p.ownerId)) throw Error('Choose a manager.');
    if (pool.people.some(({id:other,profile:q})=>other!==id && ((p.email && p.email===q.email) ||
      (p.linkedin && p.linkedin.toLowerCase()===q.linkedin.toLowerCase()) || (phone(p) && phone(p)===phone(q))))) {
      throw Error('A profile already uses those contact details. Find and update it instead.');
    }
    if (person?.profile.status==='Do not contact' && p.status!=='Do not contact' && data.resumeContact!==true)
      throw Error('Confirm permission to resume contact.');
    const qualifiedAt=p.status==='Qualified' ? person?.qualifiedAt||now : null;
    if (person) {
      const before=person.profile.status;
      event(before===p.status?'Updated':p.status,before===p.status?'Updated profile.':'Status changed from '+before+' to '+p.status+'.');
      person.profile=p;
      person.qualifiedAt=qualifiedAt;
    } else {
      pool.people.unshift({id,profile:p,qualifiedAt,version:1,createdAt:now,updatedAt:now});
      event('Created','Added to the talent pool as '+p.status+'.');
    }
  } else if (data.action==='log' && person) {
    const t=validateTouch(data.touch), p=person.profile;
    const blocked=p.status==='Do not contact';
    if ((blocked || p.status==='On hold') && t.kind!=='Note') throw Error('Only internal notes are allowed.');
    p.nextDate=blocked?'':t.nextDate;
    p.nextAction=blocked?'':t.nextAction;
    event(t.kind,t.note,t.date);
  } else if (data.action==='promote' && person) {
    const job=pool.jobs.find(j=>j.id===data.jobId);
    if (data.confirmed!==true || !job || !isReady(person.profile) || !person.profile.email)
      throw Error('Check qualification, email and interest in this opening.');
    if (pool.links.some(l=>l.jobId===job.id && l.personId===id)) throw Error('Already added to this job.');
    candidateId=crypto.randomUUID();
    pool.links.unshift({id:crypto.randomUUID(),personId:id,candidateId,jobId:job.id,createdAt:now});
    event('Converted',job.title+' · '+job.program);
  } else throw Error('Unknown action or prospect.');
  if (person) { person.version++; person.updatedAt=now; }
  localStorage.setItem(storageKey,JSON.stringify(pool));
  return {id,candidateId};
};
