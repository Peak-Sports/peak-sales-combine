import { useId, useRef, useState, type ReactNode } from 'react';
import {
  confirmationDays, emptyProfile, isReady, payOptions, relocationOptions, roles, sources,
  statuses, today, touchKinds, validateProfile, validateTouch, type Person, type Pool,
  type Profile, type Save, type Touch
} from '../data/talentPool';
import './talentForms.css';

type Props = {pool: Pool; person: Person | null; save: Save; cancel: () => void; demo: boolean};

function Sheet({ title, intro, action, demo, submit, cancel, children }: {
  title: string; intro: string; action?: string; demo: boolean; submit: () => Promise<void>;
  cancel: () => void; children: ReactNode;
}) {
  const titleId = useId();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const message = useRef<HTMLParagraphElement>(null);

  return <form className="tf-form" aria-labelledby={titleId} aria-busy={busy} autoComplete="off"
    onSubmit={async e => {
      e.preventDefault();
      if (lock.current || !action) return;
      lock.current = true;
      setBusy(true);
      setError('');
      try {
        await submit();
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Could not save. Please try again.');
        requestAnimationFrame(() => message.current?.focus());
      } finally {
        setBusy(false);
        lock.current = false;
      }
    }}>
    {demo && <div className="tf-demo">Demo · Use fictional information only</div>}
    <h2 id={titleId}>{title}</h2>
    <p>{intro}</p>
    <fieldset disabled={busy}>
      {children}
      {error && <p ref={message} tabIndex={-1} className="tf-error" role="alert">{error}</p>}
      <div className="tf-actions">
        <button type="button" onClick={cancel}>{action ? 'Cancel' : 'Back'}</button>
        {action && <button className="tf-primary" type="submit">{busy ? 'Saving…' : action}</button>}
      </div>
    </fieldset>
  </form>;
}

type Next = Pick<Profile, 'nextDate' | 'nextAction'>;
function FollowUp({ value, update }: {value: Next; update: (fields: Partial<Next>) => void}) {
  return <div className="tf-section">
    <div className="tf-row">
      <h3>Follow-up</h3>
      {(value.nextDate || value.nextAction) && <button type="button" className="tf-quiet"
        onClick={() => update({nextDate:'', nextAction:''})}>Clear follow-up</button>}
    </div>
    <div className="tf-grid">
      <label>Next action<input value={value.nextAction} maxLength={300} required={!!value.nextDate}
        onChange={e => update({nextAction:e.target.value})} placeholder="Arrange a conversation about the role"/></label>
      <label>Due date<input type="date" value={value.nextDate} required={!!value.nextAction.trim()}
        onChange={e => update({nextDate:e.target.value})}/></label>
    </div>
    <small>Set both fields to track the next step, or leave both blank.</small>
  </div>;
}

export function ProfileForm({ pool, person, save, cancel, demo }: Props) {
  const [p, setProfile] = useState<Profile>(() => person?.profile ?? emptyProfile(pool.me));
  const [open, setOpen] = useState(false);
  const [resume, setResume] = useState(false);
  const qualified = p.status === 'Qualified';
  const blocked = p.status === 'Do not contact';
  const resuming = person?.profile.status === 'Do not contact' && !blocked;
  const expanded = qualified || open;
  const change = (fields: Partial<Profile>) => setProfile(current => ({...current, ...fields}));

  async function submit() {
    if (resuming && !resume) throw Error('Confirm permission before restoring contact.');
    const profile = validateProfile(p);
    await save({action:'save', id:person?.id, version:person?.version, profile, ...(resuming && {resumeContact:true})});
  }

  return <Sheet title={person ? 'Edit profile' : 'Add a prospect'} cancel={cancel} demo={demo} submit={submit}
    intro="Enter a name and at least one way to reach this person. No job opening is required."
    action={person ? 'Save changes' : 'Save prospect'}>
    <div className="tf-grid tf-section">
      <label>Full name<input value={p.name} required maxLength={150} onChange={e => change({name:e.target.value})}/></label>
      <label>Email<input type="email" value={p.email} maxLength={254} onChange={e => change({email:e.target.value})}/></label>
      <label>Phone<input type="tel" value={p.phone} maxLength={40} onChange={e => change({phone:e.target.value})}/></label>
      <label>LinkedIn URL<input inputMode="url" autoCapitalize="off" placeholder="https://www.linkedin.com/in/…" value={p.linkedin}
        maxLength={700} onChange={e => change({linkedin:e.target.value})}/></label>
      <label>Source<select value={p.source} onChange={e => change({source:e.target.value})}>
        {sources.map(s => <option key={s}>{s}</option>)}
      </select></label>
      <label>Source details<input value={p.sourceDetail} maxLength={300} placeholder="Referrer, program or event"
        onChange={e => change({sourceDetail:e.target.value})}/></label>
      <label>Owner<select required value={p.ownerId} onChange={e => change({ownerId:e.target.value})}>
        <option value="">Choose an owner</option>
        {!pool.staff.some(s => s.id === p.ownerId) && p.ownerId && <option value={p.ownerId} disabled>Reassign owner</option>}
        {pool.staff.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
      </select></label>
      <label>Status<select value={p.status} onChange={e => {
        setResume(false);
        change({status:e.target.value as Profile['status']});
      }}>{statuses.map(s => <option key={s}>{s}</option>)}</select></label>
      {blocked && <div className="tf-wide tf-note">Saving clears the follow-up and pauses contact. You can still add private notes.</div>}
      {resuming && <label className="tf-check tf-wide tf-note"><input type="checkbox" required checked={resume}
        onChange={e => setResume(e.target.checked)}/>I confirmed that this person has agreed to be contacted again.</label>}
    </div>

    <div className="tf-section">
      {qualified ? <h3>Qualification review</h3> :
        <button type="button" className="tf-quiet" aria-expanded={expanded} onClick={() => setOpen(!open)}>
          {open ? '− Hide' : '+ Show'} role, market and qualification details
        </button>}
      {expanded && <>
        {qualified && <p>Review the evidence yourself. Only mark a prospect qualified after confirming their interest, pay and availability. Reconfirm every {confirmationDays} days.</p>}
        <div className="tf-grid tf-details">
          <fieldset className="tf-wide">
            <legend>Roles of interest</legend>
            <div className="tf-roles">{roles.map(role => <label key={role} className="tf-check">
              <input type="checkbox" checked={p.roles.includes(role)} onChange={e => change({
                roles:e.target.checked ? [...p.roles, role] : p.roles.filter(r => r !== role)
              })}/>{role}
            </label>)}</div>
          </fieldset>
          <label>Current location<input value={p.location} maxLength={240} onChange={e => change({location:e.target.value})}/></label>
          <label>Relocation<select value={p.relocation} onChange={e => change({relocation:e.target.value})}>
            {relocationOptions.map(r => <option key={r}>{r}</option>)}
          </select></label>
          <label className="tf-wide">Markets of interest<textarea rows={2} required={qualified} value={p.markets.join('\n')}
            onChange={e => change({markets:e.target.value.split('\n')})} placeholder="One market per line"/>
            <small>One city and state or school per line, up to 30 markets.</small>
          </label>
          <label>Pay expectations<select value={p.pay} onChange={e => change({pay:e.target.value})}>
            {payOptions.map(v => <option key={v}>{v}</option>)}
          </select></label>
          <label>Interest last confirmed<input type="date" required={qualified} value={p.confirmedOn} max={today()}
            onChange={e => change({confirmedOn:e.target.value})}/></label>
          <label className="tf-wide">Availability<input value={p.availability} maxLength={300} required={qualified}
            placeholder="Start window or notice period" onChange={e => change({availability:e.target.value})}/></label>
          <label className="tf-wide">Qualification evidence<textarea rows={3} maxLength={2000} required={qualified} value={p.evidence}
            placeholder="Describe a specific example of ownership, resourcefulness or applying coaching."
            onChange={e => change({evidence:e.target.value})}/></label>
        </div>
      </>}
    </div>
    {!blocked && <FollowUp value={p} update={change}/>}
    <div className="tf-section">
      <label>Private notes<textarea rows={2} maxLength={2000} value={p.notes} onChange={e => change({notes:e.target.value})}/></label>
      <small>Keep notes job-related. Saving a profile does not send a message.</small>
    </div>
  </Sheet>;
}

export function TouchForm({ person, save, cancel, demo }: Props) {
  const p = person?.profile;
  const blocked = p?.status === 'Do not contact';
  const notesOnly = blocked || p?.status === 'On hold';
  const [touch, setTouch] = useState<Touch>(() => ({
    kind:notesOnly ? 'Note' : touchKinds[0], date:today(), note:'',
    nextDate:blocked ? '' : p?.nextDate ?? '', nextAction:blocked ? '' : p?.nextAction ?? ''
  }));
  if (!person) return null;
  const change = (fields: Partial<Touch>) => setTouch(current => ({...current, ...fields}));
  return <Sheet title={notesOnly ? 'Add a note' : 'Log a touchpoint'} cancel={cancel} demo={demo}
    action={notesOnly ? 'Save note' : 'Save touchpoint'}
    intro={[person.profile.name, person.profile.status].join(' · ')}
    submit={() => save({action:'log', id:person.id, version:person.version, touch:validateTouch(touch)})}>
    <div className="tf-grid tf-section">
      {!notesOnly && <label>Type<select value={touch.kind} onChange={e => change({kind:e.target.value})}>
        {touchKinds.map(k => <option key={k}>{k}</option>)}
      </select></label>}
      <label>Date<input type="date" required max={today()} value={touch.date} onChange={e => change({date:e.target.value})}/></label>
      <label className="tf-wide">{touch.kind === 'Note' ? 'Private note' : 'What happened?'}
        <textarea rows={4} required maxLength={2000} value={touch.note} onChange={e => change({note:e.target.value})}/>
      </label>
    </div>
    {!blocked && <FollowUp value={touch} update={change}/>}
  </Sheet>;
}

export function PromoteForm({ person, pool, save, cancel, demo }: Props) {
  const [jobId, setJobId] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  if (!person) return null;
  const p = person.profile;
  const linked = new Set(pool.links.filter(l => l.personId === person.id).map(l => l.jobId));
  const jobs = pool.jobs.filter(j => !linked.has(j.id));
  const job = jobs.find(j => j.id === jobId);
  const blocked = !isReady(p) ? 'Update the qualification review before adding this person to a role.' :
    !p.email ? 'Add an email address to this profile first.' :
    !jobs.length ? 'No additional open roles are available for this person.' : '';
  async function submit() {
    if (!person || !job || blocked || !confirmed) throw Error('Choose an open role and confirm the match.');
    await save({action:'promote', id:person.id, version:person.version, jobId:job.id, confirmed:true});
  }
  return <Sheet title="Add to an open role" intro={p.name} demo={demo} cancel={cancel} submit={submit}
    action={blocked ? undefined : 'Add to role'}>
    <div className="tf-section">
      {blocked ? <p className="tf-note">{blocked}</p> : <div className="tf-grid">
        <label className="tf-wide">Open role<select required value={jobId}
          onChange={e => { setConfirmed(false); setJobId(e.target.value); }}>
          <option value="">Choose a role and school</option>
          {jobs.map(j => <option key={j.id} value={j.id}>{j.title} · {j.program} {j.location && '· ' + j.location}</option>)}
        </select></label>
        {job && <>
          <div className="tf-note">
            <strong>Prospect preferences</strong>
            <p>{p.roles.join(' · ')}</p><p>{p.markets.join(' · ')}</p>
            <p>{p.availability}</p><p>{p.email}</p>
          </div>
          <div className="tf-note">
            <strong>{job.title}</strong>
            <p>{job.program}</p><p>{job.location || 'Confirm the work location'}</p>
            <p>{job.comp || 'Confirm the pay range'}</p>
          </div>
          <p className="tf-wide">This copies contact details to the job pipeline. Recruiting notes stay in the pool. No invitation will be sent.</p>
          {!job.shareEnabled && <p className="tf-wide">If this job board is shared later, people with the link may see the prospect’s name and location.</p>}
          {job.shareEnabled && <div role="alert" className="tf-wide tf-warning">
            This job has a shared board. The prospect’s name and location may be visible to anyone with its link.
          </div>}
          <label className="tf-wide tf-check">
            <input type="checkbox" required checked={confirmed} onChange={e => setConfirmed(e.target.checked)}/>
            I confirmed this person wants to be considered for this role at this school and agrees to the work location and pay.
          </label>
        </>}
      </div>}
    </div>
  </Sheet>;
}
