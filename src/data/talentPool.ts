// Portable types for the private pool, demo adapter and staff-only API.
export const statuses = ['Prospect','In touch','Qualified','On hold','Do not contact'] as const;
export const roles = ['Director of Sales','Director of Service','Account Executive','Internship','Other'];
export const sources = ['Program referral','Staff referral','School referral','Direct outreach','Former applicant','Job fair','Inbound','Other'];
export const relocationOptions = ['Unknown','Local only','Open to relocation'];
export const payOptions = ['Not discussed','Aligned','Not aligned'];
export const touchKinds = ['Call','Email','LinkedIn','Meeting','Note'];
export const confirmationDays = 90;
export type Profile = {
  name:string; email:string; phone:string; linkedin:string; location:string;
  source:string; sourceDetail:string; status:typeof statuses[number]; roles:string[]; markets:string[];
  relocation:string; pay:string; availability:string; evidence:string; confirmedOn:string;
  ownerId:string; nextDate:string; nextAction:string; notes:string;
};
export type Person = {
  id:string; version:number; profile:Profile; createdAt:string; updatedAt:string; qualifiedAt:string|null;
};
export type TalentEvent = {
  id:string; personId:string; actorId:string; kind:string; note:string; happenedOn:string; createdAt:string;
};
export type TalentLink = {
  id:string; personId:string; jobId:string; candidateId:string|null; createdAt:string;
};
export type Staff = {id:string; name:string};
export type Job = {id:string; title:string; program:string; location:string; comp:string; shareEnabled:boolean};
export type Pool = {me:string; people:Person[]; staff:Staff[]; jobs:Job[]; events:TalentEvent[]; links:TalentLink[]};
export type Touch = {kind:string; note:string; date:string; nextDate:string; nextAction:string};
export type Request = (data:any)=>Promise<any>;
export type Save = (data:any)=>Promise<void>;
export function emptyProfile(ownerId:string):Profile {
  return {name:'',email:'',phone:'',linkedin:'',location:'',source:'Direct outreach',sourceDetail:'',
    status:'Prospect',roles:[],markets:[],relocation:'Unknown',pay:'Not discussed',availability:'',
    evidence:'',confirmedOn:'',ownerId,nextDate:'',nextAction:'',notes:''};
}

const day = 86400000;
// Use one recruiting day across all properties and database checks.
const central = new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Chicago',year:'numeric',month:'2-digit',day:'2-digit'});
export const businessDay = (at:Date) => central.format(at);
export const today = () => businessDay(new Date());
export class TalentValidation extends Error {}
function requireField(condition: unknown, message: string): asserts condition {
  if (!condition) throw new TalentValidation(message);
}
function string(value: unknown, label: string, max=240): string {
  if (value == null) return '';
  requireField(typeof value === 'string' && !value.includes('\0'), 'Check '+label+'.');
  const s = value.trim();
  requireField(s.length <= max, label+' must be '+max+' characters or fewer.');
  return s;
}
function dateField(value: unknown, label:string, past=false) {
  const date = string(value,label,10);
  if (!date) return '';
  const time = Date.parse(date);
  requireField(/^\d{4}-\d{2}-\d{2}$/.test(date) && Number.isFinite(time) &&
    new Date(time).toISOString().slice(0,10) === date, 'Enter a valid '+label+'.');
  if (past) requireField(date <= today(), label+' cannot be in the future.');
  return date;
}
function list(value: unknown, label:string, options?:string[]):string[] {
  if (value == null) return [];
  requireField(Array.isArray(value) && value.length<=30,'Use up to 30 '+label+'.');
  const items = value.map(v=>string(v,label,100)).filter(Boolean);
  if (options) requireField(items.every(v=>options.includes(v)), 'Choose valid '+label+'.');
  const seen = new Map<string,string>();
  items.forEach(s=>seen.set(s.toLowerCase(),s));
  return [...seen.values()];
}
function nextStep(input:{nextDate:string;nextAction:string}) {
  const nextDate = dateField(input.nextDate,'follow-up date');
  const nextAction = string(input.nextAction,'Next action',300);
  requireField(Boolean(nextDate) === Boolean(nextAction),'Enter both a follow-up date and an action, or leave both blank.');
  return {nextDate,nextAction};
}
function profileLink(input: unknown) {
  const s = string(input,'LinkedIn URL',700);
  if (!s) return '';
  let url: URL;
  try { url = new URL(/^https?:\/\//i.test(s) ? s : 'https://'+s); }
  catch { throw new TalentValidation('Enter a LinkedIn profile URL.'); }
  requireField(!url.username && !url.password && !url.port &&
    /^(?:[a-z]{2,3}\.)?linkedin\.com$/i.test(url.hostname) &&
    /^\/in\/[^/\s]+\/?$/i.test(url.pathname),'Use a LinkedIn profile like linkedin.com/in/name.');
  return 'https://www.linkedin.com'+url.pathname.replace(/\/$/,'');
}

export function validateProfile(p:Profile):Profile {
  requireField(p && typeof p==='object','Missing prospect information.');
  const name = string(p.name,'Name',150);
  const email = string(p.email,'Email',254).toLowerCase();
  const phone = string(p.phone,'Phone',40);
  const linkedin = profileLink(p.linkedin);
  requireField(name,'Enter a name.');
  requireField(email || phone || linkedin,'Enter an email, phone number or LinkedIn profile.');
  requireField(!email || /^[^\s@,;<>]+@[a-z0-9.-]+\.[a-z]{2,}$/i.test(email),'Enter a valid email address.');
  requireField(!phone || (/^[0-9()+.\s-]+$/.test(phone) && /^\d{7,15}$/.test(phone.replace(/\D/g,''))),
    'Enter a valid phone number, including area code.');
  requireField(statuses.includes(p.status) && sources.includes(p.source) &&
    relocationOptions.includes(p.relocation) && payOptions.includes(p.pay),'Check the profile selections.');
  const ownerId = string(p.ownerId,'Owner',70);
  requireField(ownerId,'Select an owner.');
  const clean:Profile = {
    name,email,phone,linkedin,ownerId,location:string(p.location,'Location'),status:p.status,
    source:p.source,sourceDetail:string(p.sourceDetail,'Source detail',300),
    roles:list(p.roles,'roles',roles),markets:list(p.markets,'markets'),
    relocation:p.relocation,pay:p.pay,availability:string(p.availability,'Availability',300),
    confirmedOn:dateField(p.confirmedOn,'Confirmation date',true),
    evidence:string(p.evidence,'Evidence',2000),notes:string(p.notes,'Notes',2000),
    ...(p.status==='Do not contact' ? {nextDate:'',nextAction:''} : nextStep(p))
  };
  if (clean.status==='Qualified') {
    requireField(clean.roles.length && clean.markets.length,'Confirm at least one role and market.');
    requireField(clean.pay==='Aligned','Confirm compensation alignment before qualifying.');
    requireField(clean.availability && clean.confirmedOn,'Record availability and when interest was confirmed.');
    requireField(clean.evidence,'Record the evidence behind your qualification decision.');
  }
  return clean;
}

export function isReady(p:Profile, asOf=today()) {
  const age=Date.parse(asOf)-Date.parse(p.confirmedOn);
  return p.status==='Qualified' && age>=0 && age<=confirmationDays*day && p.pay==='Aligned' &&
    Boolean(p.roles.length && p.markets.length && p.availability.trim() && p.evidence.trim());
}

export function validateTouch(t:Touch):Touch {
  requireField(t && touchKinds.includes(t.kind),'Choose an activity type.');
  const note = string(t.note,'Activity note',2000);
  const date = dateField(t.date,'Activity date',true);
  requireField(note && date, 'Record an activity date and note.');
  return {kind:t.kind,note,date,...nextStep(t)};
}
