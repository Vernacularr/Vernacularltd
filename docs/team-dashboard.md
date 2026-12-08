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

## Trying the dashboard locally

`npm run dev`, then open http://localhost:5173/team?demo for sample data (dev server only).

## Finance (Money requests and Invoices)

Run `supabase/finance.sql` once in the Supabase SQL editor (after `schema.sql`). It adds the tables, the
private `finance` file bucket and the approval rules.

- **Money requests**: anyone on the team asks to pay a vendor, influencer or other payee, or to be refunded,
  with photos or PDFs as evidence (10 MB each). Finance approves or rejects (a reason is required to
  reject), then marks it paid with an optional transfer reference and payment receipt. Nobody can approve
  their own request, and requests are cancelled rather than deleted.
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
