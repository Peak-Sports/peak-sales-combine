# Interview scheduling

The **Interviews** tab is for hiring managers and administrators. **Schedule** still handles the scored Combine exercise. An interview booking never advances or rejects an applicant.

## Try it without sending anything

1. Use Node 22.15 or newer in the 22.x line. Run `npm install`, then `npm run dev`.
2. Open `/?demo=1&role=manager&reset=1` on the local site and select **Interviews**. Demo data stays in the browser. The reset option resets local demo progress.
3. Choose a fictional applicant, interview stage, duration and interviewers. Try two windows on different days. The demo simulates one daily conflict from 9:30 to 10 a.m. in the browser's time zone.
4. Preview the available times, deselect any you want to hold back, then send the simulated invitation. Open the candidate view. Book a time, change it, and refresh the staff tracker. Use **Try feedback** for a separate completed sample.
5. Run `npm run test:interviews`, `npx tsc --noEmit`, `npx tsc --noEmit -p api/tsconfig.json` and `npm run build`. Tests use generated records, simulated APIs and in-memory Postgres.

## How scheduling works

- Managers can offer up to 80 starts within 28 days, lasting 15, 30, 45 or 60 minutes. Each interview has one to six active Peak staff and at most one school guest. Use the existing candidate record for internship interviews.
- Check shared free/busy for Peak staff or explicitly confirm windows manually. For school guests, confirm their windows separately. Managers and candidates see dates in their own browser's time zone. Emails use Central time. Times are stored as absolute instants.
- Booking links let a candidate choose or change a time before the interview begins. The server rechecks the offer, identities, availability and booking version. Postgres holds the slot for all attendees. A different, nonoverlapping time must be available to reschedule. Original holds last until the new time is confirmed.
- One active invitation per candidate and stage is allowed. A cancelled invitation releases that stage. Cancel expired invitations before offering replacement times. The scored mock pitch continues to have its own separate workflow.
- Google mode creates one private Calendar event with a Meet link and updates it on a change. Without Google, attendees receive individual calendar files. The recruiter supplies call details separately in that mode. If a Google sync times out, the tracker shows a pending state while the worker retries. The app does not silently fall back to unchecked times.
- The hourly job sends a reminder in the last 24 hours before the appointment. After the scheduled end it requests feedback separately from each active Peak interviewer. Each link accepts one response within seven days. Tracking a scheduled end does not verify attendance. External guests receive calendar details only, never private feedback links. Use **Refresh** to see new bookings or responses.

## Enable in an isolated environment before rollout

The production release on peaksportscareers.com enables scheduling after the database and email readiness checks. Other environments require explicit opt-in. The new API will not run on Vercel preview deployments. Preview with demo mode. For end-to-end integration testing use a separate test deployment or local Vercel functions with a test Supabase project, sandbox calendar and controlled mailboxes.

1. Run [the scheduling migration](supabase/interview_scheduling.sql) in the target Supabase project after the existing schema. This uses pgcrypto and btree_gist. It adds three tables protected with row-level security, a trigger and indexes. Keep the service role server-side.
2. Configure the existing Supabase and Resend settings in [SETUP.md](SETUP.md). Set `APP_URL` to this environment's HTTPS origin. Disable email click tracking for these personal links. Keep `CRON_SECRET` set on the server. Verify the deployment supports the hourly schedule for `/api/interviews`.
3. Optional Google integration uses the Calendar owner and service account from SETUP, part 7. In addition to calendar.events, authorize [calendar.events.freebusy](https://developers.google.com/workspace/calendar/api/v3/reference/freebusy/query) for the same service account. The host must be able to see free/busy for all selected Peak calendars. Set `INTERVIEW_GOOGLE_ENABLED=true` only after configuration. Test one unavailable calendar and one shared time. Verify Meet generation and guest invitations in the test calendar.
4. For a separate test host, set `INTERVIEW_SCHEDULING_ENABLED=true` on the server. The browser discovers the feature after a manager signs in. Set `VITE_INTERVIEW_SCHEDULING=false` at build time to hide the tab or `INTERVIEW_SCHEDULING_ENABLED=false` on the server to suspend the feature. Leave all secrets out of the repository.
5. Test invitation delivery, booking, a concurrent booking conflict, a change of time, cancellation, reminders and feedback with test mailboxes. Check the calendar and mail provider logs before using live data. Never paste personal links or applicant details into issue reports.

## Operations

The tracker flags missing email confirmation, expired invitations, pending calendar updates and missing feedback. Provider acceptance means the send was accepted, not proof of inbox delivery. Inspect failed sends before using **Resend**. Retries use [Resend idempotency keys](https://resend.com/docs/dashboard/emails/idempotency-keys). The worker skips stale pending starts. For a stuck sync, verify Google access and the event, then allow the next run to retry. To withdraw the entire appointment after at least two minutes, use **Cancel interview** and verify its removal. Calendar deletion also requires working access.

Cancel outstanding interviews before archiving an applicant, deactivating interviewers or changing calendar accounts. External changes to calendar events are not imported automatically. To pause new manager invitations, turn off the browser flag and rebuild. Keep the server available for existing links until outstanding appointments are handled. To stop all processing, disable the server flag too. The migration is additive and can remain in place.
