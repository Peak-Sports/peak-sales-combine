// Server-only. The host must be able to see each panel member's availability.
// Never fetch or return attendees' event titles, notes, or individual schedules.
import { accessToken, calendarOwnerId, googleConfigured } from './google';

type Window = { start: string; end: string };
type Interview = {
  id: string;
  eventId?: string | null;
  title: string;
  start: string;
  durationMin: number;
  emails: string[];
  meetingUrl?: string | null;
};

const api = 'https://www.googleapis.com/calendar/v3';
const busyError = 'Unable to verify every interviewer’s availability. Please contact the hiring team.';

// Timestamps exchanged with browsers, Google and Postgres must identify an
// instant. In particular, reject bare local times and normalized invalid dates.
function instant(value: string) {
  if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d(?::\d\d(?:\.\d+)?)?(?:Z|[+-]\d\d:\d\d)$/.test(value)) return NaN;
  const day = value.slice(0, 10);
  const date = new Date(day);
  if (!Number.isFinite(+date) || date.toISOString().slice(0, 10) !== day) return NaN;
  return Date.parse(value);
}

function interval(w: Window) {
  const start = instant(w?.start), end = instant(w?.end);
  if (!(start < end)) throw new Error(busyError);
  return { start, end };
}

function recipients(emails: string[]) {
  const unique = [...new Set(emails.map(e => e.trim().toLowerCase()))];
  if (!unique.length || unique.some(e => !/^[^@\s]+@[^@\s]+$/.test(e))) {
    throw new Error('Provide an email for every attendee.');
  }
  return unique;
}

export function openSlots(slots: string[], durationMin: number, busy: Window[], nowMs = Date.now()): string[] {
  if (!Number.isInteger(durationMin) || durationMin < 1 || !Number.isFinite(nowMs)) return [];
  const ranges = busy.map(interval);
  const duration = durationMin * 60_000;
  return [...new Set(slots.map(instant))]
    .filter(t => t > nowMs && !ranges.some(r => t < r.end && t + duration > r.start))
    .sort((a, b) => a - b)
    .map(t => new Date(t).toISOString());
}

async function connection(freeBusy: boolean) {
  if (!googleConfigured()) throw new Error('Google Calendar is not configured.');
  const token = await accessToken(freeBusy);
  return (url: string, method = 'GET', body?: object) => fetch(url, {
    method,
    headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' },
    body: body && JSON.stringify(body),
    signal: AbortSignal.timeout(8000)
  });
}

export async function busyTimes(emails: string[], from: string, to: string): Promise<Window[]> {
  try {
    const ids = recipients(emails);
    const {start, end} = interval({start: from, end: to});
    if (ids.length > 50) throw new Error(busyError);
    const request = await connection(true);
    const response = await request(api + '/freeBusy', 'POST', {
      timeMin: new Date(start).toISOString(), timeMax: new Date(end).toISOString(),
      items: ids.map(id => ({ id }))
    });
    if (!response.ok) throw new Error(busyError);
    const { calendars } = await response.json();
    return ids.flatMap(id => {
      const c = calendars?.[id];
      // A 200 response can include per-calendar errors or missing calendars.
      if (!c || (c.errors && c.errors.length !== 0) || !Array.isArray(c.busy)) throw new Error(busyError);
      return c.busy.map((w: Window) => {
        interval(w);
        return { start: w.start, end: w.end };
      });
    });
  } catch {
    // The candidate-facing API must not reveal which calendar was unavailable.
    throw new Error(busyError);
  }
}

export async function upsertInterviewEvent(input: Interview): Promise<{eventId: string; meetingUrl: string}> {
  const start = instant(input.start);
  if (!Number.isFinite(start) || !Number.isInteger(input.durationMin) || input.durationMin < 1) {
    throw new Error('Invalid interview time.');
  }
  const end = start + input.durationMin * 60_000;
  const attendees = recipients(input.emails).map(email => ({email}));
  // Google permits lowercase base32hex IDs. The stable ID keeps retries of a
  // timed-out insert from creating a second event or another set of invitations.
  const id = input.id.replace(/-/g, '').toLowerCase();
  const eventId = 'peak' + id;
  if (!/^[0-9a-f]{32}$/.test(id) || (input.eventId && input.eventId !== eventId)) {
    throw new Error('Invalid interview event ID.');
  }
  const request = await connection(false);
  const events = api + '/calendars/' + encodeURIComponent(calendarOwnerId()) + '/events';
  const item = events + '/' + eventId;
  const options = '?conferenceDataVersion=1&sendUpdates=all';
  const times = { start: { dateTime: new Date(start).toISOString() }, end: { dateTime: new Date(end).toISOString() } };
  // PATCH only the times, keeping the original Google Meet conference and guests.
  let response = input.eventId
    ? await request(item + options, 'PATCH', times)
    : await request(events + options, 'POST', {
        id: eventId, summary: input.title, ...times, attendees,
        visibility: 'private', guestsCanInviteOthers: false, guestsCanSeeOtherGuests: false,
        conferenceData: { createRequest: { requestId: eventId, conferenceSolutionKey: {type: 'hangoutsMeet'} } }
      });
  if (!input.eventId && response.status === 409) response = await request(item);
  if (!response.ok) throw new Error('Google Calendar could not confirm the interview (' + response.status + ').');
  const event = await response.json();
  if (event.id !== eventId || event.status === 'cancelled' ||
      instant(event.start?.dateTime) !== start || instant(event.end?.dateTime) !== end) {
    throw new Error('The existing Google Calendar event does not match this interview.');
  }
  // Meet creation can finish after insert. Keep the confirmed event in that case.
  let meetingUrl = event.hangoutLink || (input.eventId && input.meetingUrl) || '';
  if (!meetingUrl && event.conferenceData?.createRequest?.status?.statusCode === 'pending') {
    try {
      await new Promise(resolve => setTimeout(resolve, 400));
      const check = await request(item);
      if (check.ok) meetingUrl = (await check.json()).hangoutLink || '';
    } catch { /* The invitation will receive the link as Google finishes. */ }
  }
  return {eventId, meetingUrl};
}
