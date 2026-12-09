# Going live — one-time setup (about 30 minutes)

You already have the site on Vercel at **www.peaksportscareers.com**. These steps add the shared database, real logins, and email. Do them in order. Nothing here needs code.

Until the database keys are added, the site keeps running in **demo mode** (fake candidates, any password). After they are added, it switches to **live mode** automatically. Demo mode stays available at `www.peaksportscareers.com/?demo=1` for training.

---

## Part 1 — Database (Supabase, free)

1. Go to **supabase.com** → Start your project → sign up (GitHub or email).
2. **New project**
   - Name: `peak-sales-combine`
   - Database password: click **Generate** and save it somewhere safe (you rarely need it)
   - Region: **East US** (closest to Vercel's default)
   - Click **Create new project**, wait ~2 minutes.
3. Left sidebar → **SQL Editor** → **New query**.
4. Open the file `supabase/schema.sql` from this project in a text editor, copy **everything**, paste it into the query box, click **Run**. It should say "Success". (Safe to run again later.)
5. Left sidebar → **Authentication → URL Configuration**
   - Site URL: `https://www.peaksportscareers.com`
   - Redirect URLs → Add both `https://www.peaksportscareers.com/**` and `https://peaksportscareers.com/**`
   - Save.
6. Left sidebar → **Authentication → Sign In / Providers → Email**: leave **Email** enabled. Turn **off** "Confirm email" (invites are sent by the app itself, not by Supabase). Save.
7. Left sidebar → **Project Settings → API Keys**. Keep this tab open — you'll copy from it in Part 3:
   - **Project URL** (looks like `https://abcdefgh.supabase.co`)
   - **Publishable key** (`sb_publishable_…`) — or under "Legacy API keys", the **anon public** key
   - **Secret key** (`sb_secret_…`) — or the legacy **service_role** key. This one is private.

## Part 2 — Email (Resend, free up to 3,000/month)

1. Go to **resend.com** → Sign up.
2. **Domains → Add domain** → `www.peaksportscareers.com` → Add. Resend shows 3 DNS records (MX, TXT, TXT).
3. In **Vercel** → your project → **Settings → Domains** → click `www.peaksportscareers.com` → **DNS Records** (or Vercel → Domains → www.peaksportscareers.com). Add each record exactly as Resend shows (Type, Name, Value). Back in Resend click **Verify** — usually green within a few minutes.
4. Resend → **API Keys → Create API Key** → name `peak-combine`, permission **Sending access** → Create. Copy the key (`re_…`) now; it's shown once.

## Part 3 — Connect Vercel to both

1. Vercel → your project → **Settings → Environment Variables**. Add these six, one at a time (Environment: leave all three checked):

   | Key | Value |
   | --- | --- |
   | `VITE_SUPABASE_URL` | Project URL from Part 1 step 7 |
   | `VITE_SUPABASE_ANON_KEY` | Publishable (or anon) key |
   | `SUPABASE_SERVICE_ROLE_KEY` | Secret (or service_role) key |
   | `RESEND_API_KEY` | `re_…` from Part 2 |
   | `APP_URL` | `https://www.peaksportscareers.com` |
   | `MAIL_FROM` | `Peak Sales Combine <combine@peaksportscareers.com>` |

2. Upload the new project files to GitHub (see Part 4) — or, if the files are already there, go to **Deployments → ⋯ on the latest → Redeploy**. Environment variables only take effect on a new build.

## Part 4 — Put the new code on GitHub

1. Open **github.com/wesleypeak43/peak-sales-combine** → **Add file → Upload files**.
2. From the unzipped project folder, drag in: the **`src`**, **`api`**, **`public`** and **`supabase`** folders, plus **`package.json`**, **`vercel.json`**, **`README.md`**, **`SETUP.md`**. (Dragging folders keeps the structure; existing files are replaced.)
3. **Commit changes**. Vercel builds automatically (~1–2 min). Open www.peaksportscareers.com — the sign-in card no longer shows "Prototype shortcuts". That means live mode is on.

## Part 5 — First logins

The database starts with three staff records: **Wesley (Admin + Hiring manager + Evaluator)**, **Greyson** and **Max (Hiring manager + Evaluator)**. They still need passwords:

1. Open **www.peaksportscareers.com**, type `wesley@peaksportsmgmt.com`, click **Forgot password?** → check email → **Choose a new password** → you land signed in.
2. Greyson and Max do the same with their emails. (Or: Users tab → "Invite a staff member" re-sends a set-password email.)

Any other staff member: Admin → **Users** → Invite a staff member → they get an email to create a password.

## Part 6 — Run a real candidate

1. **Pipeline → Add a candidate** → name, email, one of the three roles (**Account Executive / Director of Sales / Director of Service**), and the **school / property** the role is for (this is what the candidate sees in the email and portal). Attach a résumé if you already have one. Then either:
   - **Add & email assessment link** — the full assessment (job preview, details & résumé, Sales Decisions · 20–30 minutes, all multiple choice), or
   - **Details-only link** — the candidate only shares contact details and a résumé (about two minutes). Use **Send assessment link** on their row later, or
   - **Add without sending a link** — a manual record (for people you already screened). **Email assessment link** on the row whenever you're ready.
2. The candidate opens their link and finishes Stage 3. The assessment ends there — no scheduling on their side. Answers are scored on the server; the scouting report on their profile shows every red flag, positive signal, and follow-up **with the question and the answer that caused it**, plus the full answer trail.
3. **Schedule** tab → pick any candidate without a session (those who finished the assessment sort first), date, time, time zone, two evaluators. Leave the join link blank to get a Google Meet link (Part 7), or paste your own. **Save & send invites**: the candidate gets an email with their **own combine link** (separate from the assessment link) and a calendar file; with Google Calendar connected, the candidate and both evaluators get calendar invitations too.
4. The candidate opens the combine link before the session: reads the brief, submits Exercise B (written, or uploads a deck / video), confirms the recording notice.
5. Each evaluator: header role chip **Evaluator** → **Run live session** → score → submit. Scores stay hidden from the other evaluator until both submit. The brief shows the résumé, the Exercise B file, and any transcripts.
6. Ran the mock pitch or an interview elsewhere? **Profile → Submit a transcript for evaluation** — paste or upload the .txt/.vtt. Evaluators can read it; with Part 8 switched on, an advisory summary with verbatim quotes appears alongside.
7. Hiring manager: **Profile → Record decision**. The decision log and the candidate's portal update.

Assessment links expire 3 days after sending; **Resend link** / **Copy link** on the pipeline row issue a fresh one, and a candidate with an expired link can email themselves a new one. Combine links stay open until two weeks after the session.

## Part 7 — Google Calendar for combine sessions (optional, ~15 minutes, Google Workspace admin needed)

With this, scheduling a combine creates the event on a Peak calendar, invites the candidate and both evaluators, and generates a Google Meet link. Without it, everyone still gets an email with an .ics calendar file.

1. **console.cloud.google.com** → create a project (e.g. `peak-combine`) → **APIs & Services → Enable APIs** → enable **Google Calendar API**.
2. **IAM & Admin → Service Accounts → Create** → name `peak-combine` → Done. Open it → **Keys → Add key → JSON** → download. Also copy the **Unique ID** (a long number) from the service account's details.
3. **admin.google.com** (Workspace admin) → **Security → Access and data control → API controls → Manage Domain Wide Delegation → Add new** → Client ID = the Unique ID from step 2; OAuth scope = `https://www.googleapis.com/auth/calendar.events` → Authorize.
4. Vercel → **Settings → Environment Variables**, add:
   - `GOOGLE_SERVICE_ACCOUNT_EMAIL` — `client_email` from the JSON file
   - `GOOGLE_PRIVATE_KEY` — `private_key` from the JSON file (paste it whole, including the BEGIN/END lines)
   - `GOOGLE_CALENDAR_OWNER` — the Workspace user whose calendar hosts the sessions, e.g. `wesley@peaksportsmgmt.com`
5. **Deployments → Redeploy**. Schedule a test session with yourself as a candidate: you should see a Google Calendar invitation and a Meet link within a minute.

## Part 8 — AI-assisted transcript evaluation (optional)

1. **console.anthropic.com** → API Keys → Create key. **Scope must be a workspace (Default), not Organization** — an Organization-scoped admin key is rejected by the evaluation. Copy only the key itself (starts `sk-ant-api…`).
2. Vercel → Settings → Environment Variables → `ANTHROPIC_API_KEY` = the key (no quotes, no spaces) → Save → Deployments → ⋯ → Redeploy.
3. **First calls:** on a candidate's profile, **Submit a transcript for evaluation** → kind *First call (phone screen)* → paste the transcript, add **your initial read** → **Submit & evaluate the call**. You get an executive summary for the next round, “Already covered — don’t re-ask”, “Ask next”, strengths/concerns against the role profile, and a grade **A+ – F**. The grade shows on the pipeline row and the Jobs board.
4. **If an evaluation fails**, the card says why (key rejected, model name, out of credit, unreadable reply) and every saved transcript has a **Run evaluation** / **Run evaluation again** button — fix the cause, click it, no re-pasting. Transcripts saved before the key was set can be evaluated the same way.
5. **The instructions it follows** are plain English and editable: **Edit the evaluation instructions** under the transcript form, or **Settings → First-call evaluation instructions**. Any hiring manager can rewrite them; they save automatically and apply to the next run.
6. Mock-pitch and interview transcripts still get the competency read with verbatim quotes. Everything is labelled advisory; evaluators score and the panel decides. Keep counsel in the loop — some jurisdictions regulate automated tools in hiring even when advisory.

## Part 8b — Résumé reads and case files (optional, same API key as Part 8)

Two advisory reads, switched on by the same `ANTHROPIC_API_KEY`. Neither moves a candidate, changes a stage, or rules anyone out, and every claim comes back with the line it came from.

- **Résumé read** — profile → **Read this résumé**. Reads the résumé against that job's role profile and returns what it shows, the competencies it carries evidence for with verbatim quotes, what is worth asking, a suggestion (*interview* / *worth a call* / *not on this evidence*) with the reason, and an evidence score out of 100. The score measures **how much evidence the résumé carries**, not how the person will perform.
- **The whole stack at once** — the Jobs tab shows a **Résumés** panel above the board for the selected job, ordered by that score, with **Read N unread résumés**. They are read one at a time so a big stack cannot time out, and progress shows on the button. Nobody is filtered out and nothing is decided there.
- **Case file** — profile → **Build the case file**. Puts every source held on one person beside each other (résumé read, first-call grade, assessment report, evaluator scorecards): where they agree, where they **disagree**, what is missing, and what the next conversation should settle. It names no winner and gives no overall score — the disagreement is the useful part. Needs at least two sources.
- **File formats** — PDF is read as the document, so dates and columns survive. `.docx` and `.txt` work. `.doc` and `.rtf` cannot be read automatically; ask for a PDF.
- **The instructions both follow** are plain English and editable in **Settings → How résumés and case files are read**. Any hiring manager can rewrite them.

**Before this screens a real applicant.** Ranking applicants by a computed score to decide who advances is a regulated category: New York City requires an annual independent bias audit, public results and advance notice; Illinois has required notice and barred discriminatory effect since January 2026; California's rules reach any automated system that helps make an employment decision. Candidates are told on both the application form and the first page of the assessment that an AI tool assists the review and that people make every decision, with an address to ask for another route. Keep a person on every rejection, keep the evidence quotes, and have counsel review this before it runs at scale — you hire across several states.

**One honest limit.** The assessment banks are pilots and the Validate / Below thresholds have not been calibrated against Peak's own sellers yet, so a combine score in a case file has no reference point. Run the assessment on two or three of your sellers and two or three careful non-salespeople, set the thresholds between the two groups, and the case files get materially better.

## Part 9 — Jobs board, application links, reminders

- **Jobs tab** — one pipeline per role + school. Pick the job from the searchable dropdown (grouped by school, open jobs by default, tick *Show closed & filled* for the rest). New candidates land in **Initial interview**; the stages are Peak's real ones: Initial interview → 2nd round (RSD / Chief of Staff) → Mock pitch (optional — *Skip mock pitch → VP interview*) → VP interview → Heart-to-heart → AD interview → Offer letter → Hired, plus Not moving forward.
- **Decisions wait until the candidate is told.** On a card pick *Move forward* or *Not moving forward*: the card turns amber and stays put until you tick *I let them know*; only then does it move. The header counts how many people still need to hear from you. At Offer letter, *Accepted* + a start date + *I confirmed their start date* moves them to Hired and flips the job to **Filled** automatically.
- **Nothing is ever stuck.** Every card has a **Move to…** picker at its bottom-right, so a candidate can go back to any earlier stage — including out of **Not moving forward** or **Hired** when a decision was recorded by mistake or an offer was revived. The move clears the old decision, the "told them" record and any start date, so the card asks fresh rather than showing something stale; moving someone out of Hired puts the job back to Open. Every move is in the audit log.
- **Telling someone they aren't moving forward.** Pick *Not moving forward* and the card offers two ways to close it out: **Send them the email →** opens your standard message as a draft with their name, role and school already filled in — read it, change anything, then **Send and close out** — or **I called them**, which records the call and sends nothing. Either way the card then moves and the profile shows which it was. Nothing is sent and the card stays put until you send: if the email fails, the draft is still there. A candidate with no email address on file can only be closed out as a call. The two versions of the wording (one for candidates who interviewed, a shorter one for those cut before an interview) live in **Settings → "Not moving forward" email** — the draft opens with whichever fits, and you can switch versions inside the draft. At the offer stage a "no" means the candidate turned *us* down, so no email is offered there.
- **Stranded candidates** (stuck in a stage that no longer exists, like the old "Assessment") get a banner on the job with *Move all to…*.
- **Likely duplicates** — jobs with the same role and the same school under a different spelling ("Charleston Southern" / "Charleston Southern University") are flagged in the picker. **Job settings → Likely duplicates → Merge** moves every candidate onto the job you keep; the old application links keep working and land on it. Add alternate names in **Settings → Schools** ("Incarnate Word Athletics | UIW | University of the Incarnate Word") so typed variations are recognised; the Add-a-candidate form checks typed schools against saved properties and existing jobs (including acronyms like UIW) before letting you add a new one.
- **Job settings** (collapsed under the picker) hold status, links, the careers-page posting, tracking links, sources, and merging — so the pipeline sits right under the picker.
- **Location** on the Add-a-candidate form suggests places used before first, then a built-in US city list. For live place search add VITE_MAPBOX_TOKEN (a Mapbox public token) in Vercel and redeploy.
- **Light mode** — the ☀ Light / ☾ Dark button in the header switches the whole staff app; the choice is remembered per browser.
- **Copy application link** — a public page where candidates enter their own details and go straight into the assessment; no staff step. Switch it off per job with *applications off*.
- **Copy external board link** — a read-only view of that job’s board (names, stages, progress chips; no scores or flags) for people outside the team. Switch it off with *sharing off*.
- **Reminders** — a candidate who hasn’t finished their link gets an email 48 hours after it was sent and a final one at 72 hours (which refreshes the link). Vercel runs `/api/remind` hourly from `vercel.json` (Pro plan; Hobby runs cron once a day). Set `CRON_SECRET` in Vercel to any long random string so only Vercel can trigger it. **Settings → Send due reminders now** runs the same check on demand.
- **Schools** — the list candidates choose from in Stage 2 (and staff use when adding candidates or jobs) lives in **Settings → Schools / properties**.
- **Question bank** — every scenario and worst-move item shows the score behind each option and the reasoning in plain words; admins can change scores, flag labels, wording, and the rationale. Changes apply to everyone scored from then on; re-score existing reports from the profile.

## Part 10 — Careers page and ad tracking

- **peaksportscareers.com/careers** lists every job that is *posted* and open. Nothing is posted by default.
- **Jobs tab → Job posting**: fill in location, compensation, type, and a plain-text description → **Save posting** → **Post on careers page**. Remove it the same way; the application link keeps working either way.
- **Tracking links (one per channel)**: *Copy Facebook / Instagram ad link*, *Copy Teamworks posting link*, *Copy LinkedIn link*. Each is the job's application link tagged with `utm_source`, `utm_medium`, and this job's `utm_campaign`. In **Facebook Ads Manager** paste the Facebook link as the ad's destination URL (or add its parameters under *URL parameters*). Facebook's own `fbclid` is also recognised, so even an untagged Facebook link is attributed.
- Every self-applied candidate shows **Applied via Facebook ad · campaign** (or Teamworks, LinkedIn, Careers page) on the pipeline row and profile. The Jobs tab shows the per-job breakdown and per-campaign counts; the Funnel tab shows the totals.
- Candidates who arrive from the careers page keep their attribution through the job page and into the application (kept for the browser session).

## Account Executive V1.2 and Director of Service V1.2

The entry-level role is now called **Account Executive** everywhere (existing candidates and jobs are renamed by the schema update; the old title still maps for scoring). It takes the **Account Executive V1.2** bank: 34 single-pick scenarios across six categories (Coachability, Hunger & Drive, Resilience, Resourcefulness, Accountability, Early Sales Instinct), experience-neutral, with eight unscored Manager Insight questions. **Director of Service V1.2**: 36 two-pick scenarios (most / least likely) across six categories, quality-based scores, least-likely picks normalized so ruling out the riskiest option always earns 100, five unscored insights. Both banks carry **failure-profile reads** (Uncoachable, Excuse Maker, Comfort-Seeker, People Pleaser, Reactive Account Manager…) that appear on the report as *Patterns to probe in interview* with the answers that fired them — they never change a score. Items marked *Calibrate before launch* in the briefs are shown in the Question bank; review them with leadership before the first real candidates. Candidates who answered the previous Entry Level / Director of Service banks keep scoring and reading against them (shown as *v4, retired*). The Director of Sales bank was not touched.

## Director of Sales assessment — V5.1

Director of Sales candidates take the **V5.1** bank: Peak's September 2026 redesign (32 scenarios, six independent categories, one construct per item, industry-neutral) hardened in October after the employee pilot clustered at 90–100:

- **Two picks per scenario.** The candidate chooses the move they would *most* likely make and the one they would *least* likely make. Both score — the least-likely pick earns 100 minus that option's value — so all four options have to be weighed. Ruling out the benchmark move shows up as a red flag.
- **Options re-written** so sentence structure and length are balanced across all four: about half the benchmarks are single-clause and about half the distractors are two-part, with no cue words — so neither a “do both” structure nor length points at the answer.
- **Steeper scale.** Second-best is 78 (was 88), “effective” 55 (was 75); a material-risk pick is 0.
- **Pace check.** The browser times every item. Finishing faster than anyone could read (median under ~9 s per scenario) marks the report **unreliable** rather than scoring it.

Items are interleaved and answer-shuffled per candidate, followed by three **non-scored** working-style questions shown on the profile for onboarding only. The report labels V5.1 a **pilot**: the six category scores are what matter; the overall and band are provisional composites, and **V5 employee-pilot scores are not comparable with V5.1**. Every answer in the trail carries the interpretation (Benchmark / Very strong / Effective / Reasonable / Weak / Material risk), its “why it is graded this way”, each item's “why this question is asked” and “how to interpret a miss”, and both picks. Exercise B for Director of Sales is V5's finalist work sample ($200K goal, $80K sold, 8 questions). Candidates who answered the previous Director of Sales bank keep scoring and reading against it (shown as *v4, retired*).

**Setting the bar.** Run the test on two or three careful non-salespeople and on your sellers; set the Validate / Below thresholds (Weights tab) between the two groups once you have those scores.

## Upgrading an existing database

After uploading a new version of the code: Supabase → **SQL Editor** → paste the whole `supabase/schema.sql` → **Run** again. It adds new tables and columns without touching existing data (v3.6 adds the record of how a candidate was told they weren't moving forward, plus the stored résumé reads and case files; v3.5 adds the pending-decision columns, start dates, job merging, and renames the entry role to Account Executive; v3.3 adds job-posting fields, application-source tracking, and the public careers listing; v3.2 added jobs, pipeline stages, reminder tracking, transcript grades, and the public board / application functions). Existing scouting reports show a **Re-score with evidence** button on the profile — click it once to attach the answer-level evidence to reports scored before this version.

---

## If something looks wrong

- Sign-in says **"Could not load the workspace"** → the SQL in Part 1 step 4 didn't run, or the Supabase keys in Vercel are wrong. Fix, then Redeploy.
- **"Email is not configured yet"** when sending an invite → `RESEND_API_KEY` missing or domain not verified. Use **Copy link** meanwhile.
- Scheduling says **"Google Calendar: … an .ics file was emailed instead"** → Part 7 isn't finished (usually the domain-wide delegation scope, or the private key pasted without its line breaks). The session is still saved and emailed.
- **Résumé upload fails** → `schema.sql` hasn't been re-run since this version (the `candidate-files` bucket is created by it).
- Set-password link says invalid → Part 1 step 5 (Redirect URLs) is missing `https://www.peaksportscareers.com/**`.
- Site still shows "Prototype shortcuts" → `VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY` weren't set before the last build. Redeploy.

## What is and isn't protected yet

- Staff need a real password; roles are enforced by the database, not just hidden in the interface. Evaluators can only read candidates assigned to them and never see the other evaluator's scores before submitting.
- Candidates never log in; their personal link is a 48-character random token, and every save goes through a server function that checks it.
- Sales Decisions scoring runs on the server and is stored with the candidate. The item bank (with option weights) still ships inside the website code; a determined candidate could dig it out of the browser. Moving the bank fully server-side is the next hardening step before large-scale use.
- Candidate data lives in your Supabase project (US East). Have counsel review consent, retention, and the recording notice before real hiring runs.
