# Team dashboard (/team)

Every form on the website is saved to a Supabase database and emailed to contact@vernacularltd.com.
The team reads and works through them at https://www.vernacularltd.com/team.

## How it fits together

- `api/enquiry.js` (Vercel function) saves each enquiry with the Supabase service-role key, then emails it
  through Resend with an "Open in the team dashboard" link. Either half keeps working if the other is down.
- `src/team/` is the dashboard. It loads only on /team, and signs people in with Google.
- `supabase/schema.sql` creates the tables, the activity log and the access rules. Only people signed in
  with Google on a @vernacularltd.com account can read or change anything.

## Settings

Vercel → Project → Settings → Environment Variables:

| Name | What it is |
|---|---|
| `RESEND_API_KEY` | Sends the enquiry emails |
| `SUPABASE_URL` | Supabase project URL (Supabase → Project Settings → API) |
| `SUPABASE_SERVICE_ROLE_KEY` | Secret key that lets the website save enquiries. Never put it in the browser code. |
| `VITE_SUPABASE_URL` | Optional: overrides the URL set in src/config.js |
| `VITE_SUPABASE_ANON_KEY` | Optional: overrides the publishable key set in src/config.js |

Supabase → Authentication:
- Providers → Google: on, with the OAuth client ID and secret from Google Cloud.
- Providers → Email: sign-ups off (the team only signs in with Google).
- URL Configuration → Site URL `https://www.vernacularltd.com`, redirect URLs `https://www.vernacularltd.com/team`
  and `http://localhost:5173/team`.

Google Cloud (signed in as a @vernacularltd.com admin): an OAuth consent screen set to **Internal**, and an
OAuth client (Web application) whose redirect URI is `https://<project-ref>.supabase.co/auth/v1/callback`.

## Campaign form responses (/responses)

A private page, separate from /team, for the answers to a campaign form (13th Month first): totals, one-by-one review
and every answer in one table. People get in by typing an email that is on the page's own list. That proves nothing about who is typing, so
anyone who knows a listed email can get in. The user asked for no code.

- Admins add and remove those emails in Team access, Form responses, form by form. Being an admin doesn't open the page:
  an admin adds their own email like anyone else.
- `supabase/responses.sql`: the list, sign-ins and every rule. Only `api/responses.js` can read responses with it.
- `src/team/ResponsesPage.jsx`: sign-in. `ResponseViewers.jsx`: the list. `Responses.jsx`: the screens. `responses.js`: the counting.
- The answers are the same rows as in Enquiries. Decisions (`shortlisted`, `maybe`, `not a fit`) are saved as tags on them.
- `node scripts/responses-test.mjs` checks the counting; `node scripts/responses-access-test.mjs` tries to get in without
  permission. `node scripts/responses-local.mjs` opens it locally with made-up people.

## Workspace (/team?view=workspace)

The team's own chat: groups, threads, tags, files, voice notes, online status and history, Activity, search,
and Holler (group calls with cameras and screen sharing). Only people with Workspace turned on
under Team access can open it; it starts off for everyone, admins included.

- `supabase/workspace.sql`: tables and every rule (who sees what, who may do what). Safe to run again. Run it
  in the Supabase SQL editor before the code goes live. It also starts a check that runs each minute: days that
  were never finished, "can't reach" prompts, the email after 30 minutes.
- `api/workspace.js`: phone and computer alerts, the emails, and connection details for calls. The keys for
  alerts are made by themselves the first time and kept in the locked `ws_secrets` table.
- `src/team/workspace/`: the screens. `workspace.css` came from the approved design.
- `public/team-sw.js` shows the alerts. On an iPhone, alerts only work after Add to Home Screen.
- Line managers and the app admin come from Team access.
- Needed for calls between different networks (mobile data, some offices): `CLOUDFLARE_TURN_KEY_ID` and
  `CLOUDFLARE_TURN_TOKEN` in Vercel (Cloudflare → Realtime → TURN). Without them such calls never connect:
  no sound, no screen. The app says so and keeps trying.
- Alerts go out straight away, also to people who have not marked in. Only people who finished for today or are
  on leave wait for the email. Each person has to press Turn on once per device.
- Files can be 50 MB each (`MAX_MB` in `files.js`), the most Supabase's free plan takes; it holds 1 GB in total.
- Chat inside a Holler is the group's own chat, so what is sent there stays in the group.
- Calls go straight between people, so up to 8 can join; 4 to 6 is comfortable with cameras on.

To try it without touching live data: `node scripts/workspace-local.mjs`, `npm run dev`, then open
`/team?view=workspace&as=chris@vernacularltd.com` (or ifeoma, tunde, zainab, samuel, kemi, tolu, ada).
`node scripts/workspace-test.mjs` checks the rules.

### Security checks

Run these after changing any database rule or anything in `api/`. They use an in-memory copy, never the live database.
- `node scripts/security-test.mjs`: tries to get into private chats, call notes, files and automations
- `node scripts/security-money-test.mjs`: tries to fake approvals, payments, reviews, links and Google sign-ins

`supabase/security-fixes.sql` is the December 2026 set of fixes for a database that already has `workspace.sql`. It
deletes nothing. `workspace.sql` already includes the workspace part; the payment and article part is only in
`security-fixes.sql`, so run it last when setting up a new database.

## Trying the dashboard locally

`npm run dev`, then open http://localhost:5173/team?demo for sample data (dev server only).

## Finance (Money requests and Invoices)

Run `supabase/finance.sql` once in the Supabase SQL editor (after `schema.sql`). It adds the tables, the
private `finance` file bucket and the approval rules.

- **Money requests**: anyone on the team asks to pay a vendor, influencer or other payee, or to be refunded,
  with photos or PDFs as evidence (10 MB each). Finance approves or rejects (a reason is required to
  reject), then marks it paid with an optional transfer reference and payment receipt. Nobody can approve
  their own request, and requests are cancelled rather than deleted. Finance can also decline to pay an
  approved request (`supabase/decline-to-pay.sql`): a reason is required, the approval stays on record, and
  the requester and the approver are emailed. It is closed after that; the requester can send a new one.
- **Who sees Finance** (`finance_access`, managed from the Finance access button by approvers): people not
  listed see no Finance section. Each listed person has three boxes: *Ask for money* (their own requests
  only), *See all and approve* (every request, approvals, payments, access), *Invoices*. It starts with
  chris@vernacularltd.com as the only approver, and there must always be at least one.
- **Emails** (`api/notify.js`):
  - new request → cowries@vernacularltd.com and every approver (except the requester), with the evidence attached
  - approved or rejected → the requester
  - paid → the requester, copied to cowries@vernacularltd.com, with the payment receipt attached. A request
    can't be marked paid until finance attaches the receipt.
  - change the finance inbox with the `FINANCE_INBOX` environment variable in Vercel.
- **Invoices** (only people with the Invoices box): built from the Vernacular invoice template, numbered VN-YYYY-NNN automatically, saved with
  status Draft, Sent, Paid or Void. Download PDF opens the print dialog with only the A4 sheet; choose
  "Save as PDF".
- **Activity log** (Admin → Activity log, approvers only): the database records every request, approval,
  rejection, payment, file, note, invoice change and PDF download, access change and enquiry change, with
  who did it and when (`audit_log`, written by triggers in `finance.sql`). Entries can't be edited or
  deleted by anyone; filter by area, person and dates, and export to CSV.
