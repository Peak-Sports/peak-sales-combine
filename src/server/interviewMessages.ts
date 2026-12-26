import { appUrl, button, emailShell, esc, ics, icsAttachment, sendEmail, whenText } from './shared';

export type InterviewRow = {
  id: string; created_at?: string; candidate_id: string; token: string; version: number;
  stage: string; staff_ids: string[]; panel_emails: string[];
  candidate_email: string; guest_email?: string; duration_min: number;
  use_google: boolean; check_calendar: boolean; slots: string[]; expires_at: string;
  status: 'invited'|'pending'|'booked'|'cancelled'; starts_at?: string;
  pending_action?: 'book'|'cancel'; pending_start?: string; pending_since?: string;
  event_id?: string; meeting_url?: string; notified_at?: string;
  reminded_at?: string; feedback_requested_at?: string;
};

export const recipients = (b: InterviewRow) =>
  [...new Set([...b.panel_emails, b.guest_email, b.candidate_email].filter(Boolean))];

async function message(to: string, title: string, body: string, key: string,
                       url = '', label = '', attachment?: any) {
  // Fragment links are never included in GET requests, calendar events or logs.
  await sendEmail({
    to, subject: title, cc: undefined, idempotencyKey: key,
    text: body + (url ? '\n\n' + label + ': ' + url : ''),
    html: emailShell(title, '<p style="line-height:1.6">' + esc(body) + '</p>' +
      (url ? button(url, label) : '')),
    attachments: attachment ? [attachment] : undefined
  });
}

function calendarAttachment(b: InterviewRow) {
  const start = new Date(b.starts_at);
  const end = new Date(+start + b.duration_min * 60000);
  const cancellation = b.status === 'cancelled';
  const content = ics({
    uid: 'interview-' + b.id + '@peaksportscareers.com', start, end,
    summary: 'Peak Sports | ' + b.stage, description: 'Contact the recruiting team to make changes.',
    location: '', organizer: '', attendees: []
  }).replace(/DTSTAMP:[^\r\n]+/, 'DTSTAMP:' + new Date(b.created_at || b.starts_at).toISOString().replace(/[-:]/g,'').slice(0,15) + 'Z')
    .replace('METHOD:REQUEST', cancellation ? 'METHOD:CANCEL' : 'METHOD:PUBLISH')
    .replace('SEQUENCE:0', 'SEQUENCE:' + b.version)
    .replace('STATUS:CONFIRMED', cancellation ? 'STATUS:CANCELLED' : 'STATUS:CONFIRMED');
  return icsAttachment('peak-interview.ics', content);
}

// Never cc the panel on personal booking links. Google sends its own calendar
// changes. For a manual panel each attendee gets a separate calendar file.
export async function sendInterviewNotice(b: InterviewRow, kind: 'notice'|'reminder', keySuffix = '') {
  const key = [b.id, b.version, kind, keySuffix].join('-');
  const link = appUrl() + '/#interview=' + b.token;
  if (b.status === 'invited') {
    return message(b.candidate_email, 'Choose your interview time',
      'Peak Sports invites you to schedule your ' + b.stage + ' (' + b.duration_min +
      ' minutes). Choose an available time in your time zone. Please keep this link private.',
      key, link, 'Choose a time');
  }
  const cancelled = b.status === 'cancelled';
  const title = 'Peak Sports interview ' + (cancelled ? 'cancelled' : kind === 'reminder' ? 'reminder' : 'confirmed');
  const when = b.starts_at ? ' on ' + whenText(new Date(b.starts_at), 'America/Chicago') : '';
  const info = cancelled ? 'This invitation has been cancelled.' :
    b.meeting_url ? 'Join at ' + b.meeting_url :
    b.use_google ? 'Check your Google Calendar invitation for meeting details.' :
    'The recruiting team will coordinate how to connect with you.';
  const body = b.stage + when + ' (' + b.duration_min + ' minutes). ' + info;
  const attachment = !b.use_google && b.starts_at && kind === 'notice' ? calendarAttachment(b) : undefined;
  await message(b.candidate_email, title, body, key + '-candidate', cancelled ? '' : link, 'View or change time', attachment);
  if (attachment || kind === 'reminder') {
    for (const [i, address] of [...b.panel_emails, b.guest_email].filter(Boolean).entries()) {
      await message(address, title, body, key + '-panel-' + i, '', '', attachment);
    }
  }
}

export async function requestFeedback(b: InterviewRow, staffId: string, address: string, token: string) {
  return message(address, 'Interview feedback requested',
    'Please record your own recommendation and the evidence for it after the ' + b.stage +
    ' on ' + whenText(new Date(b.starts_at), 'America/Chicago') + '. This link is private to you.',
    b.id + '-feedback-' + staffId, appUrl() + '/#interviewFeedback=' + token, 'Submit feedback');
}
