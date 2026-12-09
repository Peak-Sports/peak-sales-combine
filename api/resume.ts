// @ts-nocheck
// POST /api/resume — advisory reads that help humans decide, and never decide anything themselves.
//   { action: 'screen', candidateId }   read this candidate's résumé against their job's role profile
//   { action: 'case',   candidateId }   put every source we hold on this candidate beside each other
// Neither action changes a stage, moves a card, or rejects anyone. Both are stored on the candidate and
// can be re-run. Requires ANTHROPIC_API_KEY; without it the buttons report that it is not configured.
//
// A note on why this is shaped the way it is: a tool that ranks applicants to decide who advances is a
// regulated category in several states. Keeping a human on every decision, quoting the evidence behind
// every claim, and refusing to produce a single verdict is what keeps this advisory.
import { admin, staffFromRequest, readBody, send } from '../src/server/shared';
import { PEAK_BANK } from '../src/data/bank';
import { DEFAULT_RESUME_PROMPT, DEFAULT_CASE_PROMPT, RESUME_RULES } from '../src/data/defaults';
import { PEAK_DATA } from '../src/data/seed';
import zlib from 'zlib';

const MODEL = process.env.ANTHROPIC_MODEL || 'claude-sonnet-4-6';
const BUCKET = 'candidate-files';
const apiKey = () => String(process.env.ANTHROPIC_API_KEY || '').trim().replace(/^ANTHROPIC_API_KEY\s*=\s*/i, '').replace(/^["'`]+|["'`,;]+$/g, '').trim();
const ext = name => (String(name || '').split('.').pop() || '').toLowerCase();

// ---- reading the file ----
// PDFs go to the model as documents, so columns, dates and layout survive. .txt is sent as text.
// .docx is a zip of XML: pull word/document.xml out and strip the tags — no dependency needed.
function unzipEntry(buf, wanted) {
  // Walk the local file headers. Good enough for a .docx, which is a small, flat, uncompressed-or-deflated zip.
  let i = 0;
  while (i < buf.length - 4) {
    if (buf.readUInt32LE(i) !== 0x04034b50) { i++; continue; }
    const method = buf.readUInt16LE(i + 8);
    const compSize = buf.readUInt32LE(i + 18);
    const nameLen = buf.readUInt16LE(i + 26);
    const extraLen = buf.readUInt16LE(i + 28);
    const name = buf.slice(i + 30, i + 30 + nameLen).toString('utf8');
    const start = i + 30 + nameLen + extraLen;
    if (name === wanted && compSize > 0) {
      const data = buf.slice(start, start + compSize);
      try { return method === 0 ? data : zlib.inflateRawSync(data); } catch (e) { return null; }
    }
    i = start + (compSize > 0 ? compSize : 1);
  }
  return null;
}
function docxText(buf) {
  const xml = unzipEntry(buf, 'word/document.xml');
  if (!xml) return '';
  return String(xml)
    .replace(/<w:p[ >]/g, '\n<w:p ').replace(/<\/w:p>/g, '\n')
    .replace(/<w:tab[^>]*\/>/g, '\t').replace(/<w:br[^>]*\/>/g, '\n')
    .replace(/<[^>]+>/g, '')
    // Entities, numeric ones included: résumé date ranges are full of &#8211; en dashes. &amp; is decoded
    // last, so an escaped entity such as &amp;lt; stays text rather than turning into a tag.
    .replace(/&#x([0-9a-f]+);/gi, (m, h) => { try { return String.fromCodePoint(parseInt(h, 16)); } catch (e) { return m; } })
    .replace(/&#(\d+);/g, (m, d) => { try { return String.fromCodePoint(Number(d)); } catch (e) { return m; } })
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/[ \t]{2,}/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
}
// Returns the content block(s) that carry the résumé, or an explanation of why it cannot be read.
async function resumeBlocks(sb, cand) {
  const path = cand.resume_path;
  if (!path) return { error: 'No résumé on file for ' + cand.name + '. Upload one on their profile first.' };
  const { data: file, error } = await sb.storage.from(BUCKET).download(path);
  if (error || !file) return { error: 'Could not open the résumé file: ' + ((error && error.message) || 'not found') };
  const buf = Buffer.from(await file.arrayBuffer());
  const e = ext(cand.resume_name || path);
  if (e === 'pdf') {
    return { blocks: [{ type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: buf.toString('base64') } }] };
  }
  if (e === 'txt' || e === 'md') {
    const t = buf.toString('utf8').trim();
    if (t.length < 50) return { error: 'That résumé file looks empty.' };
    return { blocks: [{ type: 'text', text: 'RÉSUMÉ:\n\n' + t.slice(0, 60000) }] };
  }
  if (e === 'docx') {
    const t = docxText(buf);
    if (t.length < 50) return { error: 'Could not read any text out of that .docx. Ask for a PDF instead, or open it and save as PDF.' };
    return { blocks: [{ type: 'text', text: 'RÉSUMÉ (text extracted from a Word file, so layout is lost):\n\n' + t.slice(0, 60000) }] };
  }
  return { error: 'Résumés in .' + e + ' format cannot be read automatically. PDF, .docx and .txt work. Open the file and save it as a PDF, then upload that.' };
}

// ---- the model call ----
async function ask(system, content, maxTokens) {
  let r;
  try {
    r = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'x-api-key': apiKey(), 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
      body: JSON.stringify({ model: MODEL, max_tokens: maxTokens || 3000, system, messages: [{ role: 'user', content }] }),
    });
  } catch (e) { throw new Error('Could not reach the AI service: ' + ((e && e.message) || e)); }
  const text = await r.text();
  let data = null; try { data = JSON.parse(text); } catch (e) { data = null; }
  if (!r.ok) {
    const detail = (data && data.error && data.error.message) ? data.error.message : text.slice(0, 200).replace(/\s+/g, ' ');
    const hint = (r.status === 401 || r.status === 403) ? ' The key was rejected — check ANTHROPIC_API_KEY in Vercel.'
      : r.status === 404 ? ' The model name was not found — set ANTHROPIC_MODEL in Vercel to a current model.'
      : (r.status === 429 || r.status === 529) ? ' The service is busy or the account is out of credit — try again in a minute.'
      : (r.status === 413 || /too large|exceed/i.test(detail)) ? ' That résumé file is too large or too long to read in one go.' : '';
    console.error('anthropic ' + r.status + ': ' + text.slice(0, 500));
    throw new Error('AI service error (HTTP ' + r.status + '): ' + detail + hint);
  }
  if (!data) throw new Error('The AI service returned something unreadable (HTTP ' + r.status + ').');
  const raw = (data.content || []).map(b => b.text || '').join('');
  const s = String(raw || '').trim().replace(/^```(?:json)?/i, '').replace(/```$/, '').trim();
  const a = s.indexOf('{'), b = s.lastIndexOf('}');
  if (a < 0 || b <= a) { console.error('reply not JSON: ' + s.slice(0, 500)); throw new Error('The read came back in an unexpected format. Try running it again.'); }
  const body = s.slice(a, b + 1);
  try { return JSON.parse(body); }
  catch (e) { return JSON.parse(body.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, ' ').replace(/,\s*([}\]])/g, '$1').replace(/[“”]/g, '"').replace(/[‘’]/g, "'")); }
}

const list = x => Array.isArray(x) ? x.map(v => typeof v === 'string' ? v : String(v || '')).filter(Boolean) : [];
function profileFor(cand) {
  const pid = (PEAK_DATA.profileByRole || {})[cand.role] || 'entry';
  return PEAK_BANK.ROLES[pid] || PEAK_BANK.ROLES.entry;
}
function profileText(prof, cand) {
  const comps = Object.entries(prof.competencies || {}).map(([, c]) => '- ' + c.name + (c.critical ? ' (critical)' : '') + ' — weight ' + c.weight + '%').join('\n');
  return 'ROLE PROFILE — ' + prof.name + (prof.version ? ' (' + prof.version + ')' : '') + '. ' + prof.tag + ' ' + prof.blurb
    + ' Experience weighting: ' + prof.experienceWeighting + '\nCompetencies:\n' + comps
    + (cand.program ? '\nHiring for: ' + cand.program + '.' : '');
}

// ---- action: screen one résumé ----
async function screen(sb, cand, instructions) {
  const got = await resumeBlocks(sb, cand);
  if (got.error) throw new Error(got.error);
  const prof = profileFor(cand);
  const system = (instructions || DEFAULT_RESUME_PROMPT).trim() + '\n\n' + profileText(prof, cand)
    + '\n\nOUTPUT — a JSON object with exactly this shape:\n'
    + '{"summary": string (2-3 sentences on what this résumé actually shows, not what it claims), '
    + '"facts": {"recentRole": string, "yearsSelling": string (or "not shown"), "sportsBackground": string (or "not shown"), "tenurePattern": string (how long they stay, from the dates), "location": string (or "not shown")}, '
    + '"competencies": [{"name": string (from the role profile above), "read": "clear"|"partial"|"none", "evidence": [{"quote": string (verbatim, <=25 words), "note": string}], "note": string}], '
    + '"strengths": [string], "questions": [string (what this résumé makes worth asking, each with why in a few words)], '
    + '"suggestion": "interview"|"worth a call"|"not on this evidence", "suggestionReason": string (one sentence, naming the evidence), '
    + '"score": integer 0-100 (how much evidence this résumé carries for THIS role profile — a measure of evidence present, not a prediction of performance), '
    + '"scoreBasis": string (one sentence on what moved the number), "caution": string (what a résumé cannot show about this person)}\n\n' + RESUME_RULES;
  const user = [...got.blocks, { type: 'text', text: 'CANDIDATE: ' + cand.name + ' · applying for ' + cand.role + (cand.program ? ' at ' + cand.program : '') + '\n\nRead the résumé above against the role profile and return the JSON.' }];
  const parsed = await ask(system, user, 3000);
  const names = Object.values(prof.competencies || {}).map(c => c.name);
  const score = Number(parsed.score);
  return {
    mode: 'resume',
    summary: String(parsed.summary || ''),
    facts: (parsed.facts && typeof parsed.facts === 'object') ? parsed.facts : {},
    competencies: (Array.isArray(parsed.competencies) ? parsed.competencies : []).filter(c => c && names.includes(c.name)),
    strengths: list(parsed.strengths), questions: list(parsed.questions),
    suggestion: ['interview', 'worth a call', 'not on this evidence'].includes(parsed.suggestion) ? parsed.suggestion : null,
    suggestionReason: String(parsed.suggestionReason || ''),
    score: Number.isFinite(score) ? Math.max(0, Math.min(100, Math.round(score))) : null,
    scoreBasis: String(parsed.scoreBasis || ''),
    caution: String(parsed.caution || ''),
    sourceFile: cand.resume_name || '', model: MODEL, at: new Date().toISOString(),
  };
}

// ---- action: the case file ----
async function caseFile(sb, cand, instructions) {
  const [{ data: trs }, { data: evals }] = await Promise.all([
    sb.from('transcripts').select('kind,grade,review,notes,created_at').eq('candidate_id', cand.id).order('created_at', { ascending: false }),
    sb.from('evaluations').select('r1,r2,rec,notes,submitted_at').eq('candidate_id', cand.id).not('submitted_at', 'is', null),
  ]);
  const have = [];
  const parts = [];
  if (cand.resume_read) {
    have.push('Résumé read');
    parts.push('SOURCE — RÉSUMÉ READ (advisory, from the résumé only):\n' + JSON.stringify(cand.resume_read).slice(0, 12000));
  }
  (trs || []).filter(t => t.review).slice(0, 4).forEach(t => {
    have.push(t.kind + (t.grade ? ' (grade ' + t.grade + ')' : ''));
    parts.push('SOURCE — ' + t.kind.toUpperCase() + (t.grade ? ', GRADE ' + t.grade : '') + ' (advisory read of a transcript; the screener’s own notes are inside):\n' + JSON.stringify({ review: t.review, screenerNotes: t.notes }).slice(0, 14000));
  });
  if (cand.report) {
    have.push('Sales Decisions assessment');
    parts.push('SOURCE — SALES DECISIONS ASSESSMENT (scored on the server from the candidate’s answers):\n' + JSON.stringify(cand.report).slice(0, 14000));
  }
  if ((evals || []).length) {
    have.push((evals || []).length + ' evaluator scorecard' + ((evals || []).length === 1 ? '' : 's'));
    parts.push('SOURCE — LIVE COMBINE EVALUATOR SCORES (humans who watched the session):\n' + JSON.stringify(evals).slice(0, 10000));
  }
  if (parts.length < 2) throw new Error('A case file needs at least two sources. ' + cand.name + ' has ' + (parts.length ? 'only one: ' + have[0] + '.' : 'none yet.') + ' Screen their résumé or submit a transcript first.');

  const prof = profileFor(cand);
  const system = (instructions || DEFAULT_CASE_PROMPT).trim() + '\n\n' + profileText(prof, cand)
    + '\n\nOUTPUT — a JSON object with exactly this shape:\n'
    + '{"summary": string (3-5 sentences: what the sources together show about this person), '
    + '"sources": [{"name": string, "says": string (one line on what this source alone says), "weight": string (how far it should be trusted, and why)}], '
    + '"agree": [string (something two or more sources independently support, naming them)], '
    + '"disagree": [string (where sources conflict, naming them, and what could explain it)], '
    + '"missing": [string (what we do not have that would settle this)], '
    + '"focus": [string (what the next conversation should settle, most important first)], '
    + '"confidence": "low"|"medium"|"high", "confidenceReason": string (one sentence), '
    + '"caution": string}\n\nDo not include an overall score, a rank, or a hire/no-hire recommendation of any kind. ' + RESUME_RULES;
  const parsed = await ask(system, [{ type: 'text', text: 'CANDIDATE: ' + cand.name + ' · ' + cand.role + (cand.program ? ' at ' + cand.program : '') + '\n\n' + parts.join('\n\n---\n\n') }], 3000);
  return {
    mode: 'case',
    summary: String(parsed.summary || ''),
    sources: (Array.isArray(parsed.sources) ? parsed.sources : []).slice(0, 8),
    agree: list(parsed.agree), disagree: list(parsed.disagree), missing: list(parsed.missing), focus: list(parsed.focus),
    confidence: ['low', 'medium', 'high'].includes(parsed.confidence) ? parsed.confidence : null,
    confidenceReason: String(parsed.confidenceReason || ''),
    caution: String(parsed.caution || ''),
    sourcesUsed: have, model: MODEL, at: new Date().toISOString(),
  };
}

export default async function handler(req, res) {
  if (req.method !== 'POST') return send(res, 405, { error: 'POST only' });
  try {
    const body = readBody(req);
    const sb = admin();
    const me = await staffFromRequest(req, sb);
    if (!me || !(me.roles || []).some(r => r === 'manager' || r === 'admin')) return send(res, 401, { error: 'Sign in as a hiring manager or admin.' });
    if (!apiKey()) return send(res, 400, { error: 'AI reading is not switched on (ANTHROPIC_API_KEY is not set in Vercel).' });

    const { data: cand } = await sb.from('candidates').select('*').eq('id', String(body.candidateId || '')).maybeSingle();
    if (!cand) return send(res, 404, { error: 'Candidate not found.' });

    const isCase = body.action === 'case';
    const key = isCase ? 'casePrompt' : 'resumePrompt';
    const { data: s } = await sb.from('settings').select('value').eq('key', key).maybeSingle();
    const instructions = s && typeof s.value === 'string' && s.value.trim() ? s.value : null;

    const out = isCase ? await caseFile(sb, cand, instructions) : await screen(sb, cand, instructions);
    const patch = isCase ? { case_file: out, case_file_at: out.at } : { resume_read: out, resume_read_at: out.at };
    await sb.from('candidates').update(patch).eq('id', cand.id);
    await sb.from('audit').insert({ who: me.short, what: (isCase ? 'Built a case file for ' : 'Screened the résumé of ') + cand.name + ' · ' + cand.role });
    return send(res, 200, { ok: true, kind: isCase ? 'case' : 'resume', read: out });
  } catch (e) {
    return send(res, 500, { error: e && e.message ? e.message : 'Something went wrong.' });
  }
}
