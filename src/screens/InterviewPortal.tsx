import { useEffect, useRef, useState } from 'react';
import './interviewPortal.css';

type PortalProps = {
  token: string;
  feedback: boolean;
  demo: boolean;
  request: (payload: any) => Promise<any>;
};

type Details = { stage: string; role: string; program: string; durationMin: number };
type Invitation = Details & {
  version?: number;
  start: string | null;
  slots: string[];
  meetingUrl: string | null;
  status: 'invited' | 'booked' | 'cancelled' | 'pending';
  expiresAt: string;
};
type Feedback = Details & { start: string; submitted: boolean; candidateName: string };

const day = new Intl.DateTimeFormat('en-US', { dateStyle: 'full' });
const shortDay = new Intl.DateTimeFormat('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
const time = new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit', timeZoneName: 'short' });
const zone = day.resolvedOptions().timeZone.replace(/_/g, ' ');
const stamp = (iso: string) => [day, time].map(f => f.format(new Date(iso))).join(' · ');
const errorText = (e: unknown) => e instanceof Error && e.message ? e.message : 'Could not reach Peak. Please refresh.';

export function InterviewPortal(props: PortalProps) {
  // Clear private data if a new link is opened while the portal is mounted.
  return <Portal key={String(props.feedback) + ':' + props.token} {...props} />;
}

function Portal({ token, feedback, request, demo }: PortalProps) {
  const [details, setDetails] = useState<Invitation | Feedback>();
  const [error, setError] = useState('');
  const [warning, setWarning] = useState('');
  const [busy, setBusy] = useState(true);
  const [now, setNow] = useState(Date.now);
  const lock = useRef(false);
  const heading = useRef<HTMLHeadingElement>(null);

  async function run(change?: { action: 'book'; start: string } | { action: 'feedback'; recommendation: string; notes: string }) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError('');
    if (change) setWarning('');
    try {
      if (change?.action === 'feedback') {
        await request({ ...change, token });
        setDetails({ ...(details as Feedback), submitted: true });
      } else {
        // Recheck the actual booking after a conflict or lost response before allowing another choice.
        let bookingError = '';
        if (change) {
          try {
            const result = await request({ ...change, token, version: (details as Invitation)?.version });
            setWarning(result.warning || '');
          } catch (e) {
            bookingError = errorText(e);
          }
        }
        const current = await request({ action: feedback ? 'feedbackView' : 'view', token });
        setDetails(current);
        if (change && current.status !== 'pending' &&
            !(current.status === 'booked' && Date.parse(current.start) === Date.parse(change.start))) {
          setError(bookingError || 'This time was not confirmed. Please review the current availability.');
        }
      }
      setNow(Date.now());
    } catch (e) {
      // Preserve unsent notes, but never offer stale slots when the server is unreachable.
      if (!feedback) setDetails(undefined);
      setError(change?.action === 'book' ? 'We could not verify your booking. Refresh to check before trying again.' : errorText(e));
    } finally {
      lock.current = false;
      setBusy(false);
      if (change) requestAnimationFrame(() => heading.current?.focus());
    }
  }

  useEffect(() => {
    void run();
    const timer = window.setInterval(() => setNow(Date.now()), 30000);
    return () => window.clearInterval(timer);
  }, []);

  return (
    <main className="ip-root" data-theme="dark">
      <div className="ip-shell">
        <header>
          <div className="ip-brand">PEAK SALES <span>COMBINE</span></div>
          {demo && <strong className="ip-demo">Demo · No emails or calendar changes</strong>}
        </header>
        <article aria-busy={busy}>
          <div className="ip-top">
            <div className="ip-kicker">{feedback ? 'Interviewer feedback' : 'Interview scheduling'}</div>
            <button type="button" className="ip-link" onClick={() => run()} disabled={busy}>
              {busy ? 'Working…' : 'Refresh'}
            </button>
          </div>
          <h1 ref={heading} tabIndex={-1}>
            {details?.stage || (busy ? 'Loading interview…' : 'Unable to open this link')}
          </h1>
          {details && <p className="ip-meta">{[details.role, details.program, details.durationMin + '\u00a0minutes'].filter(Boolean).join(' · ')}</p>}
          {error && <p role="alert" className="ip-alert">{error}</p>}
          {warning && <p role="status" className="ip-alert">{warning}</p>}
          {details && ('submitted' in details
            ? <FeedbackForm info={details} busy={busy} now={now}
                submit={(recommendation, notes) => run({ action: 'feedback', recommendation, notes })} />
            : <Booking info={details} busy={busy} now={now} confirm={start => run({ action: 'book', start })} />)}
        </article>
        <footer>Keep this link private. For help, contact the Peak recruiting team.</footer>
      </div>
    </main>
  );
}

function Booking({ info, busy, now, confirm }: {
  info: Invitation; busy: boolean; now: number; confirm: (start: string) => void;
}) {
  const [changing, setChanging] = useState(false);
  const [date, setDate] = useState('');
  const [selected, setSelected] = useState('');
  const booked = info.status === 'booked' ? info.start : null;
  const started = booked && Date.parse(booked) <= now;
  const expired = Date.parse(info.expiresAt) <= now;
  const slots = Array.from(new Set(info.slots || []))
    .filter(s => Date.parse(s) > now && Date.parse(s) !== Date.parse(booked || ''))
    .sort((a, b) => Date.parse(a) - Date.parse(b));
  const dates = Array.from(new Set(slots.map(s => shortDay.format(new Date(s)))));
  const activeDay = dates.includes(date) ? date : dates[0];
  const times = slots.filter(s => shortDay.format(new Date(s)) === activeDay);
  const chosen = times.includes(selected) && selected;

  if (info.status === 'cancelled') return <p role="status">This interview was cancelled. Contact the recruiting team for a new invitation.</p>;
  if (info.status === 'pending') return <p role="status">We’re updating the calendar. Refresh in a moment to check your booking. Please don’t submit another request.</p>;

  function reset(editing: boolean) {
    setDate('');
    setSelected('');
    setChanging(editing);
  }

  return <>
    {booked && <section className="ip-confirmed" role="status">
      <div className="ip-kicker">{started ? 'Scheduled interview' : 'Interview confirmed'}</div>
      <strong>{stamp(booked)}</strong>
      <div className="ip-row">
        {info.meetingUrl?.startsWith('https://') && <a href={info.meetingUrl} target="_blank" rel="noreferrer">Join meeting</a>}
        {!started && !expired && !changing &&
          <button className="ip-link" type="button" onClick={() => reset(true)} disabled={busy}>Change time</button>}
      </div>
    </section>}
    {!started && expired && <p>This scheduling link has expired. Ask the recruiting team for a new link.</p>}
    {!started && !expired && (!booked || changing) && <>
      <h2>{booked ? 'Choose a new time' : 'Choose an interview time'}</h2>
      {booked && <p>Your current time stays booked until a new time is confirmed.</p>}
      {!dates.length ? <p role="status">No times are available. Refresh to check again or contact the recruiting team for more options.</p> :
        <fieldset disabled={busy}>
          <legend>Local time · {zone}</legend>
          <label className="ip-label">Date
            <select value={activeDay} onChange={e => { setDate(e.target.value); setSelected(''); }}>
              {dates.map(d => <option key={d}>{d}</option>)}
            </select>
          </label>
          <div className="ip-options" role="group" aria-label="Available start times">
            {times.map(s => <label key={s}>
              <input type="radio" value={s} name="time" checked={chosen === s} onChange={() => setSelected(s)} />
              <span>{time.format(new Date(s))}</span>
            </label>)}
          </div>
          <p className="ip-choice" aria-live="polite">{chosen ? stamp(chosen) : 'Select a time above to confirm your booking.'}</p>
          <button className="ip-primary" type="button" disabled={!chosen} onClick={() => {
            if (chosen) { reset(false); confirm(chosen); }
          }}>{booked ? 'Confirm new time' : 'Confirm interview'}</button>
        </fieldset>}
      {booked && <button className="ip-link" type="button" onClick={() => reset(false)} disabled={busy}>Keep current time</button>}
    </>}
  </>;
}

function FeedbackForm({ info, now, busy, submit }: {
  info: Feedback; now: number; busy: boolean; submit: (recommendation: string, notes: string) => void;
}) {
  const [recommendation, setRecommendation] = useState('');
  const [notes, setNotes] = useState('');
  const end = Date.parse(info.start) + info.durationMin * 60000;
  const ready = now >= end && !!recommendation && !!notes.trim();
  if (info.submitted) return <p className="ip-confirmed" role="status">Feedback received. Thank you for sharing your assessment.</p>;
  return <>
    <h2>{info.candidateName}</h2>
    <p>{stamp(info.start)}</p>
    {now < end ? <p role="status">Feedback opens when the interview ends at {time.format(end)}.</p> :
      <form onSubmit={e => { e.preventDefault(); if (ready && !busy) submit(recommendation, notes.trim()); }}>
        <fieldset disabled={busy}>
          <legend>Your recommendation</legend>
          <div className="ip-options">
            {['Advance', 'Discuss', 'Pass'].map(r => <label key={r}>
              <input type="radio" name="recommendation" required checked={recommendation === r} onChange={() => setRecommendation(r)} />
              <span>{r}</span>
            </label>)}
          </div>
          <label className="ip-label">What did the candidate say or do that supports your recommendation?
            <textarea rows={5} maxLength={2000} required value={notes} onChange={e => setNotes(e.target.value)} />
          </label>
          <p className="ip-choice">{notes.length} / 2,000 characters · You can submit feedback once.</p>
          <button className="ip-primary" disabled={!ready}>Submit feedback</button>
        </fieldset>
      </form>}
  </>;
}
