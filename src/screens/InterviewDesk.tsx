import React, { useEffect, useRef, useState } from 'react';
import './interviewDesk.css';

type Request = (payload: Record<string, unknown>) => Promise<any>;
type Candidate = { id: string; name: string; program: string; role: string; email: string };
type Staff = { id: string; name: string; email: string };
type Interview = {
  id: string; candidateId: string; stage: string; staffIds: string[]; guestEmail?: string;
  slots: string[]; durationMin: number; checkCalendar: boolean;
  status: 'invited' | 'booked' | 'cancelled' | 'pending';
  start: string | null; meetingUrl: string | null; expiresAt: string;
  feedback: { staffId: string; recommendation: string; notes: string }[];
  notified: boolean; reminded: boolean; feedbackRequested: boolean;
};
type Desk = { google: boolean; reminders?: boolean; candidates: Candidate[]; staff: Staff[]; interviews: Interview[] };
type Window = { day: string; from: string; to: string };
type Result = { warning?: string; demoUrl?: string };

const stages = ['Initial phone screen', 'Chief of Staff + RSD', 'Heart to Heart', 'AD interview', 'VP conversation', 'Internship interview', 'Other interview'];
const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
const dates = new Intl.DateTimeFormat('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
const times = new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit' });
const date = (iso: string) => dates.format(new Date(iso));
const time = (iso: string) => times.format(new Date(iso));
const matches = (values: (string | undefined)[], search: string) =>
  values.join(' ').toLowerCase().includes(search.trim().toLowerCase());
const localDay = (d: Date) => [d.getFullYear(), String(d.getMonth()+1).padStart(2,'0'), String(d.getDate()).padStart(2,'0')].join('-');
const dayLimit = () => localDay(new Date(Date.now() + 28 * 86400000));

function nextWindow(last?: Window): Window {
  const d = last ? new Date(last.day + 'T12:00') : new Date();
  do { d.setDate(d.getDate() + 1); } while ([0, 6].includes(d.getDay()));
  return { day: localDay(d), from: last?.from || '09:00', to: last?.to || '11:00' };
}

// Dates and times come from local input controls. Only UTC instants leave the browser.
function makeSlots(windows: Window[], minutes: number) {
  const slots = new Set<string>();
  for (const w of windows) {
    const start = new Date(w.day + 'T' + w.from);
    const end = new Date(w.day + 'T' + w.to);
    const step = minutes * 60000;
    if (!(end.getTime() - start.getTime() >= step)) throw Error('Allow enough time for at least one interview in each window.');
    if (start.toTimeString().slice(0,5) !== w.from || end.toTimeString().slice(0,5) !== w.to || start.getTimezoneOffset() !== end.getTimezoneOffset()) throw Error('Choose a window outside the daylight saving transition.');
    if (start.getTime() <= Date.now() || end.getTime() > Date.now() + 28 * 86400000) throw Error('Choose future times within the next 28 days.');
    for (let t = start.getTime(); t + step <= end.getTime(); t += step) slots.add(new Date(t).toISOString());
  }
  if (slots.size > 80) throw Error('Shorten the windows to offer up to 80 times.');
  return [...slots].sort();
}

function Invitation({ data, request, busy, send, demo }: {
  demo: boolean;
  data: Desk; request: Request; busy: boolean; send: (payload: Record<string, unknown>) => Promise<boolean>;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  const [query, setQuery] = useState('');
  const [candidateId, setCandidateId] = useState('');
  const [stage, setStage] = useState(stages[0]);
  const [staffIds, setPanel] = useState<string[]>([]);
  const [guest, setGuest] = useState('');
  const [durationMin, setDuration] = useState(30);
  const [windows, setWindows] = useState<Window[]>(() => [nextWindow()]);
  const [sync, setSync] = useState(data.google);
  const [preview, setPreview] = useState<string[] | null>(null);
  const [choices, setChoices] = useState<string[]>([]);
  const [error, setError] = useState('');
  const [checking, setChecking] = useState(false);
  const checkLock = useRef(false);
  const recipient = data.candidates.find(c => c.id === candidateId);
  const people = data.staff.filter(s => staffIds.includes(s.id));
  const checkCalendar = data.google && sync;
  const params = { candidateId, staffIds, durationMin, guestEmail: guest.trim(), checkCalendar };
  const toggle = (xs: string[], x: string) => xs.includes(x) ? xs.filter(s => s !== x) : [...xs, x];

  async function check(e: React.FormEvent) {
    e.preventDefault();
    if (checkLock.current || busy) return;
    setError('');
    checkLock.current = true;
    setChecking(true);
    try {
      if (!recipient?.email) throw Error('Choose a candidate with an email address.');
      if (!people.length || people.length !== staffIds.length) throw Error('Choose at least one active interviewer.');
      const { slots } = await request({ action: 'availability', ...params, slots: makeSlots(windows, durationMin) });
      if (!slots.length) throw Error('No shared times are available. Try another window.');
      setPreview(slots);
      setChoices(slots);
      requestAnimationFrame(() => heading.current?.focus());
    } catch (e) { setError(e instanceof Error ? e.message : 'Unable to check these times.'); }
    finally { checkLock.current = false; setChecking(false); }
  }

  async function invite() {
    if (await send({ action: 'invite', ...params, stage, slots: choices })) {
      setCandidateId('');
      setGuest('');
      setQuery('');
      setPreview(null);
    }
  }

  return <section className="id-card id-composer" aria-label="New invitation">
    <h2 ref={heading} tabIndex={-1}>{preview ? 'Review invitation' : 'Invite a candidate'}</h2>
    {preview ? <>
      <div className="id-recipient"><strong>{recipient?.name}</strong><br/>{recipient?.email}<br/>{[recipient?.program, recipient?.role].filter(Boolean).join(' · ')}<br/>{stage} · {durationMin} min</div>
      <p>With {[...people.map(s => s.name), guest].filter(Boolean).join(', ')}</p>
      <p>{checkCalendar ? 'Staff calendars checked.' : 'Using manually confirmed times.'} Select the times to offer in {zone}.</p>
      {Array.from(new Set(preview.map(date))).map(day => <fieldset key={day} className="id-slots" disabled={busy}>
        <legend>{day}</legend>
        {preview.filter(s => date(s) === day).map(s =>
          <button key={s} type="button" aria-pressed={choices.includes(s)} onClick={() => setChoices(toggle(choices, s).sort())}>{time(s)}</button>)}
      </fieldset>)}
      <p>{demo ? 'Open the candidate preview after sending. Only simulated times will change.' : data.google ? 'Booking creates a Google Meet and sends calendar invitations.' : 'Booking emails calendar files. Your team will need to send call or video details separately.'}</p>
      <div className="id-actions">
        <button disabled={busy} onClick={() => setPreview(null)}>Edit</button>
        <button className="id-primary" disabled={busy || !choices.length || !recipient?.email || people.length !== staffIds.length} onClick={invite}>
          Send invitation · {choices.length} {choices.length === 1 ? 'time' : 'times'}
        </button>
      </div>
    </> : <form onSubmit={check} onChange={() => setError('')}>
      <fieldset disabled={busy || checking}>
        {data.candidates.length > 12 &&
          <input type="search" aria-label="Filter candidates" placeholder="Filter by name, role, school or email…"
            value={query} onChange={e => { setQuery(e.target.value); setCandidateId(''); }}/>}
        <label>Candidate
          <select aria-label="Candidate" required value={candidateId} onChange={e => setCandidateId(e.target.value)}>
            <option value="">Choose a candidate</option>
            {data.candidates.filter(c => matches([c.name, c.program, c.role, c.email], query)).map(c => <option key={c.id} value={c.id} disabled={!c.email}>
              {[c.name, c.program, c.role, c.email || 'No email'].filter(Boolean).join(' · ')}
            </option>)}
          </select>
        </label>
        <div className="id-line">
          <label>Interview<select value={stage} onChange={e => setStage(e.target.value)}>{stages.map(s => <option key={s}>{s}</option>)}</select></label>
          <label>Duration<select value={durationMin} onChange={e => setDuration(+e.target.value)}>{[15,30,45,60].map(m => <option key={m} value={m}>{m} min</option>)}</select></label>
        </div>
        <fieldset>
          <legend>Peak interviewers · {staffIds.length} of 6 selected</legend>
          <div className="id-people">
            {data.staff.map(s => <label key={s.id} className="id-check" title={s.email}>
              <input type="checkbox" checked={staffIds.includes(s.id)} disabled={!s.email || (staffIds.length >= 6 && !staffIds.includes(s.id))}
                onChange={() => setPanel(toggle(staffIds, s.id))}/>{s.name || s.email}
            </label>)}
            {!data.staff.length && <p>No active interviewers available.</p>}
          </div>
        </fieldset>
        <label>School guest email · optional
          <input type="email" autoComplete="off" placeholder="name@school.edu" value={guest} onChange={e => setGuest(e.target.value)}/>
        </label>
        {data.google && <label className="id-check"><input type="checkbox" checked={sync} onChange={e => setSync(e.target.checked)}/>Check Peak calendars for conflicts</label>}
        <fieldset>
          <legend>Availability · {zone}</legend>
          {windows.map((w, i) => <div key={i} className="id-range">
            {(['day', 'from', 'to'] as const).map((k, j) => <label key={k}>{['Date','Start','End'][j]}
              <input required aria-label={['Date','Start','End'][j] + ' ' + (i + 1)} value={w[k]} type={j ? 'time' : 'date'}
                min={j ? undefined : localDay(new Date())} max={j ? undefined : dayLimit()}
                onChange={e => setWindows(windows.map((row, n) => n === i ? {...w, [k]: e.target.value} : row))}/>
            </label>)}
            {windows.length > 1 && <button type="button" aria-label={'Remove window ' + (i+1)} onClick={() => setWindows(windows.filter((_, n) => n !== i))}>×</button>}
          </div>)}
          <button type="button" className="id-add" disabled={!windows[windows.length - 1].day || nextWindow(windows[windows.length-1]).day > dayLimit()}
            onClick={() => setWindows([...windows, nextWindow(windows[windows.length-1])])}>+ Add a window</button>
        </fieldset>
        {(!checkCalendar || guest.trim()) && <label key={JSON.stringify([checkCalendar, guest, windows, staffIds, durationMin])} className="id-check">
          <input type="checkbox" required/>I confirmed the times above with {checkCalendar ? 'the school guest' : guest.trim() ? 'everyone, including the school guest' : 'all interviewers'}.
        </label>}
        {error && <p className="id-danger" role="alert">{error}</p>}
        <button type="submit" className="id-primary">{checking ? 'Checking times…' : 'Preview available times'}</button>
      </fieldset>
    </form>}
  </section>;
}

function progress(item: Interview, now: number) {
  const start = Date.parse(item.start || '');
  const booked = item.status === 'booked';
  const done = booked && start + item.durationMin * 60000 <= now;
  const due = done && item.feedback.length < item.staffIds.length;
  const expired = item.status === 'invited' && (Date.parse(item.expiresAt) <= now || !item.slots.some(s => Date.parse(s) > now));
  const active = item.status === 'pending' || item.status === 'invited' || (booked && start > now);
  const state = item.status === 'pending' ? 'Check calendar sync' : item.status === 'cancelled' ? 'Cancelled'
    : expired ? 'Expired' : active && !item.notified ? 'Check delivery' : due ? 'Feedback due'
    : done ? 'Complete' : booked ? (start <= now ? 'In progress' : 'Booked') : 'Awaiting booking';
  return { state, active, expired, done, needsReview: ['Check calendar sync','Check delivery','Feedback due','Expired'].includes(state) };
}

export function InterviewDesk({ request, demo }: { request: Request; demo: boolean }) {
  const [data, setData] = useState<Desk>();
  const [filter, setFilter] = useState('All');
  const [search, setSearch] = useState('');
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [demoUrl, setDemoUrl] = useState('');
  const [now, setNow] = useState(Date.now);
  const lock = useRef(false);
  const message = useRef<HTMLDivElement>(null);
  const [confirm, setConfirm] = useState('');

  async function refresh() {
    setData(await request({ action: 'list' }));
    setNow(Date.now());
    setConfirm('');
  }

  async function run(payload?: Record<string, unknown>) {
    if (lock.current) return false;
    lock.current = true;
    setBusy(true);
    setNotice('');
    setError('');
    setDemoUrl('');
    let done = false;
    try {
      if (payload) {
        const result: Result = await request(payload);
        done = true;
        if (demo && result.demoUrl) setDemoUrl(result.demoUrl);
        if (result.warning) setError(result.warning);
        else setNotice(payload.action === 'cancel' ? 'Interview cancelled.' : payload.action === 'invite' ? 'Invitation created.' : 'Invitation resent.');
        if (payload.action === 'invite') { setSearch(''); setFilter('All'); }
      }
      await refresh();
    } catch (e) {
      const issue = e instanceof Error ? e.message : 'Unable to reach the scheduler.';
      setError(done ? 'Change saved. Refresh to see the latest schedule. ' + issue : issue);
    } finally {
      lock.current = false;
      setBusy(false);
      if (payload) requestAnimationFrame(() => message.current?.focus());
    }
    return done;
  }

  useEffect(() => {
    void run();
    const timer = window.setInterval(() => setNow(Date.now()), 30000);
    return () => window.clearInterval(timer);
  }, []);

  const candidates = new Map(data?.candidates.map(c => [c.id, c]));
  const rows = (data?.interviews || []).map(item => ({
    item, ...progress(item, now), candidate: candidates.get(item.candidateId)
  }));
  const filters: Record<string, typeof rows> = {
    All: rows,
    'Needs attention': rows.filter(r => r.needsReview),
    Invited: rows.filter(r => r.item.status === 'invited' && !r.expired),
    Upcoming: rows.filter(r => r.item.status === 'booked' && !r.done)
  };
  const visible: typeof rows = filters[filter].filter(({ candidate, item }) =>
    matches([candidate?.name, candidate?.email, candidate?.program, candidate?.role, item.stage], search));
  const staffName = (id: string) => data?.staff.find(s => s.id === id)?.name || 'Former interviewer';

  return <div className="id-desk">
    <div className="id-title">
      <div><h1>Interviews</h1><p>Schedule hiring conversations here. Use Schedule for scored mock pitches.</p></div>
      <button disabled={busy} onClick={() => run()}>{busy ? 'Working…' : 'Refresh'}</button>
    </div>
    {!demo && data?.reminders === false && <div className="id-demo" role="status">Automatic reminders and feedback requests are paused. Confirm follow-ups manually until the scheduled worker is configured.</div>}
    {demo && <div className="id-demo">Demo · No invitations, events or messages leave this browser. <a href="/?demo=1#interviewFeedback=sample-feedback" target="_blank" rel="noreferrer">Try feedback ↗</a></div>}
    <div ref={message} tabIndex={-1} className="id-message" aria-live="polite">
      {notice} {demo && demoUrl && <a href={demoUrl} target="_blank" rel="noreferrer">Open candidate view ↗</a>}
      {error && <span className="id-danger" role="alert">{error}</span>}
    </div>
    {data && <div className="id-grid">
      <Invitation key={String(data.google)} data={data} busy={busy} send={run} request={request} demo={demo}/>
      <section aria-label="Interview tracker">
        <div className="id-title"><h2>Interview tracker</h2><span>{zone}</span></div>
        <div className="id-filters">
          {Object.entries(filters).map(([label, group]) => <button key={label} aria-pressed={filter === label} onClick={() => setFilter(label)}>
            {label} <b>{group.length}</b>
          </button>)}
        </div>
        <input type="search" aria-label="Search interviews" placeholder="Find a candidate, school or interview…" value={search} onChange={e => setSearch(e.target.value)}/>
        {!visible.length && <div className="id-card id-empty">
          <h3>{rows.length ? 'No matching interviews' : 'No invitations yet'}</h3>
          <p>{rows.length ? 'Try another filter or search.' : 'Send a candidate a choice of times to start tracking invitations and feedback.'}</p>
        </div>}
        {visible.map(({ item, candidate: c, state, active, expired, needsReview, done }) =>
          <details key={item.id} className="id-card id-entry" onToggle={e => { if (!e.currentTarget.open && confirm === item.id) setConfirm(''); }}>
            <summary>
              <div className="id-title">
                <h3>{c?.name || 'Unavailable candidate'}</h3>
                <span className={needsReview ? 'id-warn' : ''}>{state}</span>
              </div>
              <p>{[c?.program, c?.role].filter(Boolean).join(' · ')}</p>
              <strong>{item.stage} · {item.durationMin} min</strong>
              <p>{item.start ? date(item.start) + ' at ' + time(item.start)
                : item.status === 'invited' ? 'No time booked · Link expires ' + date(item.expiresAt) : 'No time booked'}</p>
            </summary>
            <div className="id-extra">
              <p>{item.staffIds.map(staffName).concat(item.guestEmail || []).join(', ')}</p>
              {item.status === 'pending' && <p className="id-warn">Check the calendar before taking further action. Allow two minutes for sync. Cancelling will remove the entire interview.</p>}
              {expired && <p className="id-warn">Cancel this invitation and offer a new set of times.</p>}
              {item.status === 'invited' && <p>Offered {item.slots.map(s => date(s) + ' at ' + time(s)).join(' · ')}</p>}
              {item.status !== 'cancelled' && <>
                <p>{item.notified ? 'Candidate notified' : 'Delivery unconfirmed'} · {item.reminded ? 'Reminder sent' : 'No reminder sent'}</p>
                {item.status === 'booked' && !done && (item.meetingUrl?.startsWith('https://') ?
                  <a href={item.meetingUrl} target="_blank" rel="noreferrer">Join meeting ↗</a> : <p>No meeting link. Confirm call details separately.</p>)}
                {done && <p>Feedback · {item.feedback.length} of {item.staffIds.length} received · {item.feedbackRequested ? 'Requested' : 'Request pending'}</p>}
                {item.feedback.map(f => <div className="id-note" key={f.staffId}>
                  <strong>{staffName(f.staffId)} · {f.recommendation}</strong>
                  <p>{f.notes}</p>
                </div>)}
              </>}
              {active && <div className="id-actions">{confirm === item.id ? <>
                <button disabled={busy} onClick={() => setConfirm('')}>Keep interview</button>
                <button className="id-danger" disabled={busy} onClick={() => run({action:'cancel', id:item.id})}>Confirm cancellation</button>
              </> : <>
                {!expired && item.status !== 'pending' && <button disabled={busy} onClick={() => run({action:'resend', id:item.id})}>Resend invitation</button>}
                <button disabled={busy} className="id-danger" onClick={() => setConfirm(item.id)}>Cancel interview</button>
              </>}</div>}
            </div>
          </details>)}
      </section>
    </div>}
  </div>;
}
