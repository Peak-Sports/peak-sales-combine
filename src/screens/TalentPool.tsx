import { useEffect, useRef, useState } from 'react';
import {
  businessDay, confirmationDays, isReady, roles, sources, today,
  type Pool, type Person, type Profile, type Request, type Save,
} from '../data/talentPool';
import { ProfileForm, TouchForm, PromoteForm } from './TalentForms';
import './talentPool.css';

type Props = { request: Request; demo: boolean; onOpenJob?: (jobId: string) => void };
const forms = { add: ProfileForm, edit: ProfileForm, touch: TouchForm, promote: PromoteForm };
type Mode = keyof typeof forms;
const paused = (p: Profile) => p.status === 'Do not contact' || p.status === 'On hold';
const stale = (p: Profile) => p.status === 'Qualified' && !isReady(p);
const due = (p: Profile) => !paused(p) && p.nextDate && p.nextDate <= today();
const nameOf = (pool: Pool, id: string) => pool.staff.find(s => s.id === id)?.name || (id ? 'Former staff member' : 'Unassigned');
const shortDate = new Intl.DateTimeFormat('en-US', { month:'short',day:'numeric',year:'numeric',timeZone:'UTC' });
const date = (value: string) => value ? shortDate.format(new Date(value.length===10?value:businessDay(new Date(value)))) : 'Not set';
const upcoming = (value: string) => value === today() ? 'Today' : (value < today() ? 'Overdue · ' : '') + date(value);
const text = (value: unknown) => value instanceof Error ? value.message : 'Unable to load the talent pool.';
const initial = { group:'All prospects', q:'', role:'', source:'', owner:'', market:'' };

function Badge({ p }: {p: Profile}) {
  const tone = p.status === 'Do not contact' ? 'tp-negative' : stale(p) ? 'tp-warn' : isReady(p) ? 'tp-positive' : '';
  return <span className={'tp-pill ' + tone}>{stale(p) ? 'Reconfirm' : p.status}</span>;
}

function Details({pool, person, open, onOpenJob}: {
  pool: Pool; person: Person; open: (mode:Mode) => void; onOpenJob?: Props['onOpenJob'];
}) {
  const p = person.profile;
  const events = pool.events.filter(e => e.personId === person.id)
    .sort((a,b) => b.happenedOn.localeCompare(a.happenedOn) || b.createdAt.localeCompare(a.createdAt));
  const links = pool.links.filter(l => l.personId === person.id);
  const hasRole = pool.jobs.some(job => !links.some(l => l.jobId === job.id));
  const facts = [
    ['Desired markets', p.markets.join(' · ')], ['Relocation', p.relocation], ['Availability', p.availability],
    ['Pay alignment', p.pay], ['Source', [p.source, p.sourceDetail].filter(Boolean).join(' · ')], ['Owner', nameOf(pool,p.ownerId)],
  ];
  return <>
    <div className="tp-between">
      <div>
        <div className="tp-row"><h2>{p.name}</h2><Badge p={p}/></div>
        <p>{[p.location, ...p.roles].filter(Boolean).join(' · ') || 'No roles recorded'}</p>
      </div>
      <button className="tp-button" onClick={() => open('edit')}>Edit profile</button>
    </div>
    {paused(p) ? <div className="tp-between tp-next">
      <div><p className="tp-warn">Outreach and job placement paused.</p>
        {p.status==='On hold' && p.nextDate && <p>Internal review · {upcoming(p.nextDate)} · {p.nextAction}</p>}
      </div>
      <button className="tp-button" onClick={() => open('touch')}>Add note</button>
    </div> :
      <div className="tp-contact">
        {p.email && <a href={'mailto:' + encodeURIComponent(p.email).replace('%40','@')}>{p.email}</a>}
        {p.phone && <a href={'tel:' + p.phone.replace(/[^0-9+]/g,'')}>{p.phone}</a>}
        {/^https:\/\/(?:[\w-]+\.)?linkedin\.com\//i.test(p.linkedin) && <a href={p.linkedin} target="_blank" rel="noreferrer">LinkedIn ↗</a>}
        {!p.phone && !p.email && !p.linkedin && <span className="tp-subtle">No contact details recorded</span>}
      </div>}
    {!paused(p) && <div className="tp-between tp-next">
      <div><span className="tp-kicker">Next follow-up</span>
        <h3 className={due(p) ? 'tp-warn' : ''}>{p.nextDate ? upcoming(p.nextDate) : 'Unscheduled'}</h3>
        <p>{p.nextAction || 'Log a touchpoint to plan your next step.'}</p>
      </div>
      <button className="tp-button tp-action" onClick={() => open('touch')}>Log touchpoint</button>
    </div>}
    <dl className="tp-grid">
      {facts.map(([key,value]) => <div key={key}><dt>{key}</dt><dd>{value || 'Not recorded'}</dd></div>)}
    </dl>
    <section className="tp-section">
      <div className="tp-between">
        <h3>Qualification evidence</h3>
        {p.confirmedOn && <span className={stale(p) ? 'tp-warn' : 'tp-subtle'}>Confirmed {date(p.confirmedOn)}</span>}
      </div>
      <p className="tp-note">{p.evidence || 'No qualification evidence recorded.'}</p>
      {stale(p) && <p className="tp-warn">Reconfirm interest, market, pay and availability. Confirmation is valid for {confirmationDays} days.</p>}
      {isReady(p) && (!p.email ? <p>Add an email before moving this prospect to a role.</p> :
        hasRole ? <button className="tp-button tp-placement" onClick={() => open('promote')}>Add to open role</button> :
        <p>No other open roles available.</p>)}
    </section>
    {links.length > 0 && <section className="tp-section">
      <h3>Job history</h3>
      {links.map(l => {
        const job = pool.jobs.find(j => j.id === l.jobId);
        const label = job ? [job.title, job.program].filter(Boolean).join(' · ') : 'Previously linked job';
        return <div className="tp-between" key={l.id}>
          {job && onOpenJob ? <button className="tp-text" onClick={() => onOpenJob(l.jobId)}>{label} ↗</button> : <span>{label}</span>}
          <span className="tp-subtle">{date(l.createdAt)}</span>
        </div>;
      })}
    </section>}
    {p.notes && <section className="tp-section"><h3>Notes</h3><p className="tp-note">{p.notes}</p></section>}
    <section className="tp-section">
      <div className="tp-between"><h3>Activity history</h3><span className="tp-subtle">Added {date(person.createdAt)}</span></div>
      {events.length === 0 && <p>No activity recorded.</p>}
      <ol className="tp-history">{events.map(e =>
        <li key={e.id}>
          <div className="tp-between"><strong>{e.kind} · {nameOf(pool,e.actorId)}</strong><span className="tp-subtle">{date(e.happenedOn)}</span></div>
          <p className="tp-note">{e.note}</p>
        </li>
      )}</ol>
    </section>
  </>;
}

export function TalentPool({request, demo, onOpenJob}: Props) {
  const [pool, setPool] = useState<Pool>();
  const [selected, setSelected] = useState('');
  const [focus, setFocus] = useState(false);
  const [mode, setMode] = useState<Mode>();
  const [filters, setFilters] = useState(initial);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const lock = useRef(false);
  const profile = useRef<HTMLElement>(null);
  const directory = useRef<HTMLElement>(null);
  const form = useRef<HTMLDivElement>(null);

  async function refresh() {
    if (lock.current) return;
    lock.current = true;
    setLoading(true);
    setMessage('');
    try {
      setError('');
      setPool(await request({action:'list'}));
    } catch (e) { setPool(undefined); setError(text(e)); }
    finally { lock.current = false; setLoading(false); }
  }
  useEffect(() => { void refresh(); }, []);
  const show = (id: string) => {
    setSelected(id);
    setFocus(true);
    requestAnimationFrame(() => profile.current?.focus());
  };
  const save: Save = async payload => {
    if (lock.current) throw Error('Please wait for the current change.');
    lock.current = true;
    try {
      const result = await request(payload);
      // Never retry an accepted write on a list refresh failure.
      setError('');
      try {
        setPool(await request({action:'list'}));
        setMessage(mode === 'promote' ? 'Added to the role.' : mode === 'touch' ? 'Activity saved.' : 'Prospect saved.');
      } catch (e) {
        setPool(undefined);
        setError('Your change was saved. Refresh the directory. ' + text(e));
      }
      setFilters(initial);
      setMode(undefined);
      show(result.id);
    } finally { lock.current = false; }
  };
  const people = pool?.people || [];
  const matching = people.filter(({profile:p}) => {
    const fields = [p.name,p.location,p.source,p.sourceDetail,...p.markets,...p.roles,p.email,p.phone,p.linkedin].join(' ').toLowerCase();
    return (!filters.owner || p.ownerId===filters.owner) && (!filters.source || p.source===filters.source)
      && (!filters.role || p.roles.includes(filters.role))
      && (!filters.market || p.markets.some(m => m.toLowerCase().includes(filters.market.trim().toLowerCase())))
      && filters.q.trim().toLowerCase().split(/\s+/).every(term=>fields.includes(term));
  });
  const groups: Record<string, Person[]> = {
    'All prospects': matching,
    'Follow-ups due': matching.filter(({profile:p}) => due(p)),
    'Qualified': matching.filter(person => isReady(person.profile)),
    'Reconfirm': matching.filter(({profile:p}) => stale(p)),
    'No next step': matching.filter(({profile:p}) => !paused(p) && !p.nextDate),
    'Paused': matching.filter(({profile:p}) => paused(p)),
  };
  const visible = [...groups[filters.group]].sort(({profile:a},{profile:b}) => {
    if (filters.group === 'Follow-ups due') return a.nextDate.localeCompare(b.nextDate) || a.name.localeCompare(b.name);
    return a.name.localeCompare(b.name);
  });
  const current = visible.find(person => person.id === selected) || visible[0];
  const update = (change:Partial<typeof initial>) => {
    setMessage('');
    setFocus(false);
    setFilters({...filters,...change});
    setSelected('');
  };
  const open = (next: Mode) => {
    if (loading) return;
    setMessage('');
    setMode(next);
    requestAnimationFrame(() => form.current?.focus());
  };
  if (mode && pool) {
    const Editor = forms[mode];
    return <div ref={form} tabIndex={-1} className="tp-form-wrap">
      <Editor key={mode==='add'?'new':current?.id} pool={pool} person={mode==='add'?null:current}
        save={save} demo={demo} cancel={() => {
          setMode(undefined);
          requestAnimationFrame(() => (focus ? profile : directory).current?.focus());
        }}/>
    </div>;
  }

  return <div className={'tp-desk' + (focus && current ? ' tp-focused' : '')}>
    <div className="tp-between tp-header">
      <div>
        <div className="tp-row">
          <h1>Talent Pool</h1>
          <span className="tp-pill">{demo ? 'Demo · fictional data only' : 'Managers only'}</span>
        </div>
        <p>Keep in touch with potential hires before a role opens.</p>
      </div>
      <div className="tp-row">
        <button className="tp-button" disabled={loading} onClick={refresh}>{loading ? 'Loading…' : 'Refresh'}</button>
        <button className="tp-button tp-action" disabled={loading || !pool} onClick={() => open('add')}>+ Add prospect</button>
      </div>
    </div>
    {error && <div role="alert" className="tp-message tp-negative">{error}</div>}
    {message && <div role="status" className="tp-message tp-positive">{message}</div>}
    {pool && <>
      <div className="tp-stats" role="group" aria-label="Filter talent pool">
        {Object.entries(groups).map(([label,items]) =>
          <button key={label} className="tp-stat" aria-pressed={label===filters.group}
            onClick={() => update({group:label})}>
            <span>{label}</span>
            <strong className={label==='Qualified' ? 'tp-positive' : items.length && ['Reconfirm','Follow-ups due'].includes(label) ? 'tp-warn':''}>{items.length}</strong>
          </button>
        )}
      </div>
      <p className="tp-hint">Counts reflect your filters. Reconfirm interest after {confirmationDays} days. Follow-ups use Central time.</p>
      <div className="tp-work">
        <section className="tp-card tp-directory" aria-label="Prospect directory" tabIndex={-1} ref={directory}>
          <div className="tp-controls">
            <div className="tp-between">
              <h2>Directory</h2>
              <span className="tp-subtle" aria-live="polite">{visible.length} of {people.length}</span>
            </div>
            <input type="search" aria-label="Find a prospect" placeholder="Find a name, role, school or referral…" value={filters.q} onChange={e=>update({q:e.target.value})}/>
            <div className="tp-duo">
              <input type="search" aria-label="Desired market" placeholder="Desired market" value={filters.market} onChange={e=>update({market:e.target.value})}/>
              <select aria-label="Filter by role" value={filters.role} onChange={e=>update({role:e.target.value})}>
                <option value="">All roles</option>{roles.map(r=><option key={r}>{r}</option>)}
              </select>
              <select aria-label="Filter by source" value={filters.source} onChange={e=>update({source:e.target.value})}>
                <option value="">All sources</option>{sources.map(s=><option key={s}>{s}</option>)}
              </select>
              <select aria-label="Filter by owner" value={filters.owner} onChange={e=>update({owner:e.target.value})}>
                <option value="">All owners</option>{pool.staff.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </div>
            {(Object.keys(initial) as (keyof typeof initial)[]).some(k => filters[k] !== initial[k]) && <button className="tp-text" onClick={() => update(initial)}>Clear filters</button>}
          </div>
          {visible.length ? <div className="tp-list">{visible.map(({id,profile:p}) =>
            <button key={id} className="tp-row-button" aria-pressed={current?.id===id} onClick={() => show(id)}>
              <span className="tp-between"><strong>{p.name}</strong><Badge p={p}/></span>
              <span className="tp-subtle">{[...p.roles, ...p.markets].join(' · ') || p.location || p.source}</span>
              {!paused(p) && p.nextDate && <span className={'tp-subtle' + (due(p) ? ' tp-warn':'')}>Follow-up · {upcoming(p.nextDate)}</span>}
            </button>
          )}</div> : <div className="tp-empty">
            <h3>{people.length?'No matching prospects':'Start your directory'}</h3>
            <p>{people.length?'Try another filter.':'Add a prospect without opening a job.'}</p>
          </div>}
        </section>
        {current ? <article className="tp-card tp-detail" key={current.id} tabIndex={-1} ref={profile}>
          <button className="tp-mobile tp-text" onClick={() => {
            setFocus(false);
            requestAnimationFrame(() => directory.current?.focus());
          }}>← Back to directory</button>
          <Details pool={pool} person={current} open={open} onOpenJob={demo?undefined:onOpenJob}/>
        </article> : <div className="tp-empty"><h2>No prospect selected</h2></div>}
      </div>
    </>}
  </div>;
}
