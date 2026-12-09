// @ts-nocheck
// POST /api/notify — tell a candidate they are not moving forward.
//   { candidateId, mode: 'email', subject, body }   send the message (staff edited it in the preview before sending)
//   { candidateId, mode: 'called' }                 record that staff phoned them; nothing is sent
// The pipeline move itself still happens client-side through applyDecision, so a failed send never
// moves a card. Both modes are recorded on the candidate and in the audit log.
import { admin, staffFromRequest, readBody, send, sendEmail, emailShell, esc } from '../src/server/shared';

const P = s => '<p style="font-size:15px;line-height:1.6;color:#D5DED7">' + s + '</p>';
// The staff member typed plain text. Blank lines separate paragraphs; single line breaks stay line breaks.
const toHtml = txt => String(txt || '').trim().split(/\n{2,}/).map(p => P(esc(p).replace(/\n/g, '<br>'))).join('');

export default async function handler(req, res) {
  if (req.method !== 'POST') return send(res, 405, { error: 'POST only' });
  try {
    const body = readBody(req);
    const sb = admin();
    const me = await staffFromRequest(req, sb);
    if (!me || !(me.roles || []).some(r => r === 'manager' || r === 'admin')) return send(res, 401, { error: 'Sign in as a hiring manager or admin.' });

    const { data: cand } = await sb.from('candidates').select('id,name,email,role,program').eq('id', String(body.candidateId || '')).maybeSingle();
    if (!cand) return send(res, 404, { error: 'Candidate not found.' });

    const mode = body.mode === 'called' ? 'called' : 'email';

    if (mode === 'email') {
      const to = String(cand.email || '').trim();
      if (!/@/.test(to)) return send(res, 400, { error: 'No email address on file for ' + cand.name + '. Use “I called them” instead, or add their email on the profile.' });
      const subject = String(body.subject || '').trim();
      const text = String(body.body || '').trim();
      if (!subject) return send(res, 400, { error: 'The subject line is empty.' });
      if (text.length < 20) return send(res, 400, { error: 'The message is empty.' });
      // Any bracketed token left in the text means the draft was sent before it was filled in.
      const leftover = text.match(/\[[A-Za-z][^\]\n]{0,30}\]/);
      if (leftover) return send(res, 400, { error: 'The message still contains ' + leftover[0] + '. Fill it in or delete it before sending.' });
      await sendEmail({ to, subject, html: emailShell(subject, toHtml(text)), text });
    }

    await sb.from('candidates').update({ nmf_contact: mode, nmf_contact_at: new Date().toISOString(), nmf_contact_by: me.id }).eq('id', cand.id);
    await sb.from('audit').insert({
      who: me.short,
      what: (mode === 'email' ? 'Emailed the not-moving-forward note to ' : 'Called to tell ') + cand.name + ' · ' + cand.role + (cand.program ? ' · ' + cand.program : ''),
    });

    return send(res, 200, { ok: true, mode, to: mode === 'email' ? cand.email : null });
  } catch (e) {
    return send(res, 500, { error: e && e.message ? e.message : 'Something went wrong.' });
  }
}
