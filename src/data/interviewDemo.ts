// Browser-only sandbox. These fictional records never touch staff or candidate APIs.
const key = 'peak.interviews.demo.v1';
const staff = ['Avery Example', 'Taylor Sample', 'Finley Demo'].map((name, i) => ({
  name, id: 'staff-' + i, email: 'interviewer' + i + '@example.invalid'
}));
const candidates = ['Robin Example', 'Jules Sample', 'Casey Demo', 'Blair Example', 'Drew Sample'].map((name, i) => ({
  name, id: 'candidate-' + i, email: 'applicant' + i + '@example.invalid',
  role: ['Account Executive', 'Director of Sales', 'Sales Intern'][i % 3],
  program: i % 2 ? 'Example University' : 'Demo College'
}));

function sampleInterviews() {
  const at = (days: number, hour: number) => {
    const date = new Date();
    date.setDate(date.getDate() + days);
    date.setHours(hour, 0, 0, 0);
    return date.toISOString();
  };
  const base = {
    durationMin: 30, checkCalendar: true, status: 'booked', meetingUrl: null, guestEmail: '',
    notified: true, reminded: false, feedbackRequested: false, expiresAt: at(7, 12), feedback: []
  };
  return [
    { ...base, id:'sample-invited', candidateId:candidates[2].id, stage:'Internship interview',
      staffIds:[staff[0].id], slots:[at(1,11), at(2,13), at(2,14)], start:null, status:'invited' },
    { ...base, id:'sample-booked', candidateId:candidates[1].id, stage:'Chief of Staff + RSD',
      staffIds:[staff[1].id, staff[2].id], slots:[at(1,14), at(2,15)], start:at(1,14) },
    { ...base, id:'sample-review', candidateId:candidates[3].id, stage:'Initial phone screen',
      staffIds:[staff[0].id], slots:[at(-1,10)], start:at(-1,10), reminded:true, feedbackRequested:true },
    { ...base, id:'sample-complete', candidateId:candidates[4].id, stage:'Heart to Heart',
      staffIds:[staff[1].id], slots:[at(-2,15)], start:at(-2,15), reminded:true, feedbackRequested:true,
      feedback:[{staffId:staff[1].id, recommendation:'Advance', notes:'Explained how they adjusted their outreach after coaching.'}] }
  ];
}

function available(interviews: any[], offer: any) {
  return offer.slots.filter((iso: string) => {
    const start = Date.parse(iso), end = start + offer.durationMin * 60000;
    if (!(start > Date.now())) return false;
    // Simulate a daily 9:30–10:00 local calendar conflict.
    const busy = new Date(start).setHours(9, 30, 0, 0);
    if (offer.checkCalendar && start < busy + 30 * 60000 && end > busy) return false;
    return !interviews.some(item => {
      if (item.status !== 'booked') return false;
      const t = Date.parse(item.start);
      const shared = item.candidateId === offer.candidateId ||
        item.staffIds.some((id: string) => offer.staffIds.includes(id)) ||
        (offer.guestEmail && offer.guestEmail === item.guestEmail);
      return shared && start < t + item.durationMin * 60000 && end > t;
    });
  });
}

let initialized = false;
export async function demoRequest(payload: any): Promise<any> {
  if (!initialized) {
    const url = new URL(location.href);
    if (url.searchParams.get('demo') === '1' && url.searchParams.get('reset') === '1') {
      localStorage.removeItem(key);
      url.searchParams.delete('reset');
      history.replaceState(history.state, '', url);
    }
    initialized = true;
  }
  // Always read the latest state, including actions in another demo tab.
  const stored = localStorage.getItem(key);
  const interviews: any[] = stored ? JSON.parse(stored) : sampleInterviews();
  const save = () => localStorage.setItem(key, JSON.stringify(interviews));
  if (!stored) save();
  const { action, token, id, candidateId, stage, start } = payload;
  const preview = (id: string) => ({ id, demoUrl: location.origin + '/?demo=1#interview=' + id });
  if (action === 'list') return { google: true, candidates, staff, interviews };
  if (action === 'availability') return { slots: available(interviews, payload) };
  if (action === 'invite') {
    if (interviews.some(i => i.candidateId === candidateId && i.stage === stage && i.status !== 'cancelled')) {
      throw Error('This candidate already has an interview for that stage.');
    }
    const guestEmail = payload.guestEmail ? 'guest@example.invalid' : '';
    const slots = available(interviews, { ...payload, guestEmail });
    if (!slots.length) throw Error('No times remain. Choose another window.');
    const id = 'demo-' + crypto.randomUUID();
    interviews.unshift({ id, candidateId, stage, staffIds:payload.staffIds, guestEmail, slots,
      durationMin:payload.durationMin, checkCalendar:payload.checkCalendar, start:null,
      status:'invited', meetingUrl:null, expiresAt:new Date(Date.parse(slots[slots.length - 1])+86400000).toISOString(),
      notified:true, reminded:false, feedbackRequested:false, feedback:[] });
    save();
    return preview(id);
  }

  const feedback = action === 'feedbackView' || action === 'feedback';
  const item = interviews.find(i => i.id === (feedback ? 'sample-review' : token || id));
  if (!item || (feedback && token !== 'sample-feedback')) throw Error('Unknown demo link. Try a new invitation.');
  const person = candidates.find(c => c.id === item.candidateId)!;
  const details = {stage:item.stage, role:person.role, program:person.program, durationMin:item.durationMin, start:item.start};
  if (feedback) {
    const submitted = item.feedback.length > 0;
    if (action === 'feedbackView') return { ...details, submitted, candidateName:person.name };
    if (submitted) throw Error('Feedback already submitted.');
    const notes = payload.notes?.trim();
    if (!notes || notes.length > 2000 || !['Advance','Discuss','Pass'].includes(payload.recommendation)) {
      throw Error('Provide your recommendation and supporting notes.');
    }
    item.feedback.push({staffId:item.staffIds[0], recommendation:payload.recommendation, notes});
    save();
    return { submitted:true };
  }
  if (action === 'view') return { ...details, status:item.status, slots:available(interviews, item),
    meetingUrl:null, expiresAt:item.expiresAt };
  if (item.status === 'cancelled' || Date.parse(item.start) <= Date.now()) throw Error('This interview has closed.');
  if (action === 'cancel') {
    item.status = 'cancelled';
    save();
    return {id:item.id};
  }
  if (Date.parse(item.expiresAt) <= Date.now()) throw Error('This invitation has expired.');
  if (action === 'resend') return preview(item.id);
  if (action !== 'book') throw Error('Unknown demo action.');
  if (!available(interviews, item).includes(start)) throw Error('That time is no longer available.');
  item.start = start;
  item.status = 'booked';
  save();
  return { id:item.id, start };
}
