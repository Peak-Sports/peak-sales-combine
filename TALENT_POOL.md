# Talent Pool

Hiring managers and admins can recruit before a job exists. A prospect has no application, assessment, invitation or shared board entry. The pool is shared among active hiring managers and admins. Assigning an owner helps with follow-up and does not restrict other managers' access.

## Try it locally

Use Node 22.15 or later in the 22.x series. Install the project dependencies and run `npm run dev`. Visit `/?demo=1&role=manager&reset=1` and choose **Talent Pool**. Remove `reset=1` to keep the sample changes across page loads. Demo profiles and simulated job links stay in browser storage. Use fictional details only.

1. Select **Add prospect**. Enter a name and at least one email address, phone number or LinkedIn profile. Choose the source and owner. A job is optional throughout sourcing.
2. Use **Follow-ups due** to see active prospects due today or earlier. **No next step** finds active prospects without scheduled follow-up. Log a contact or a private note and record a date and action together. Dates follow America/Chicago.
3. Use the desired market and role filters to see current coverage. The market filter checks where people say they will work. It excludes matches based solely on where they live. Keep market names consistent across the team. Counts reflect the filters and may overlap.
4. A manager marks someone **Qualified** after confirming role, market, pay alignment, availability and interest, and recording evidence. After 90 days without renewed confirmation the profile moves to **Reconfirm** until the manager updates it. Ordinary notes do not renew interest. Qualification means a person is worth considering for a matching opening. Final hiring decisions remain separate.
5. When a matching job opens, confirm the specific role, school, work location and pay with the person. Choose **Add to open role** and review the job before confirming. This step requires a current qualified profile with an email. In live mode it creates a linked candidate at **Initial interview**. It sends no invitation. In demo mode it only records a sample link and activity.

## Privacy and controls

- The server verifies the signed-in staff member on every request. Browser database roles have no direct access to the pool. All profile changes, activity and job transfers are version checked and recorded transactionally.
- **On hold** and **Do not contact** pause outreach and job placement in the pool. Internal notes remain available. Do not contact clears future actions and requires explicit permission to resume. If a person has already entered a job pipeline, handle any contact restrictions there separately.
- A job transfer copies name, email, phone, LinkedIn and current location, and uses the selected job's program and role. The candidate source is Talent pool. Existing pipeline permissions apply. People with a shared board link may see the candidate's name, location and hiring progress. The private source details, qualification evidence, pay preferences, notes and activity history remain in the pool.
- Matching emails, LinkedIn profiles and duplicate phone-only entries are blocked within the pool. Use the existing record when updating a contact. A previous link or an existing candidate with the same email in a job blocks a second transfer to that job.
- Accessing the pool sends no messages. Email and phone links open the user's own apps. There is no automated scoring, mass outreach, sourcing service or automatic referral import. The directory shows current coverage. It does not calculate historical search or hiring KPIs.

## Enable live access

This module can be enabled independently of interview scheduling. The production release on peaksportscareers.com enables it once the private schema is available. Other environments require explicit opt-in.

1. Use a project with the current Combine schema, Supabase authentication and existing backend credentials. Apply `supabase/talent_pool.sql` after `supabase/schema.sql`. Do not re-seed an existing database. Keep the service-role key on the server.
2. For other hosts, set `TALENT_POOL_ENABLED=true` on the server. Manager sign-in discovers the feature from the server. Rebuild and deploy. The live endpoint rejects Vercel preview traffic regardless of the flags.
3. Verify access using a manager and a restricted user in an isolated test deployment with test data. Verify an unlinked profile is absent from the pipeline and any shared board. Check a transfer to a test opening and verify the private profile history remains restricted.
4. To turn access off, set `TALENT_POOL_ENABLED=false` on the server. To hide just the tab, rebuild with `VITE_TALENT_POOL=false`. This preserves existing records and job links.

Run `npm test` for the full test suite including the in-memory Postgres tests. Run `npx tsc --noEmit`, `npx tsc --noEmit -p api/tsconfig.json` and `npm run build` to check both TypeScript targets and build the client.
