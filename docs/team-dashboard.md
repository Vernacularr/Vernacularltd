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
