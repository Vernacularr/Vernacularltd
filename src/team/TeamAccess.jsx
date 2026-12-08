// Team access: the list of people who can sign in to /team, with any Google account.
// Only admins see this screen; the database enforces the same rule and keeps at least one admin.
import { useEffect, useState } from 'react';
import { fmtDate, who } from './shared.js';

export default function TeamAccess({ api, me, menuButton }) {
  const [list, setList] = useState(null);
  const [email, setEmail] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState('');

  const load = () => api.team.list().then(setList).catch((e) => setErr(e.message));
  useEffect(() => { load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const add = async (e) => {
    e.preventDefault();
    const v = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) { setErr('Enter their Google account email, like name@gmail.com or name@vernacularltd.com.'); return; }
    if (list?.some((a) => a.email === v)) { setErr('They are already on the team.'); return; }
    setErr(''); setBusy('add');
    try { await api.team.add(v); setEmail(''); await load(); } catch (e2) { setErr(e2.message); }
    setBusy('');
  };
  const toggleAdmin = async (a) => {
    setErr(''); setBusy(a.email);
    try { const next = await api.team.update(a.email, { is_admin: !a.is_admin }); setList((l) => l.map((x) => (x.email === a.email ? next : x))); } catch (e) { setErr(e.message); }
    setBusy('');
  };
  const remove = async (a) => {
    if (!window.confirm(`Remove ${a.email} from the team? They won't be able to sign in to the dashboard any more.`)) return;
    setErr(''); setBusy(a.email);
    try { await api.team.remove(a.email); await load(); } catch (e) { setErr(e.message); }
    setBusy('');
  };

  return (
    <main className="tm-main">
      <header className="tm-head">
        {menuButton}
        <h1>Team access</h1>
        <span className="tm-count">{list ? `${list.length} ${list.length === 1 ? 'person' : 'people'}` : ''}</span>
      </header>

      <p className="tm-intro">Only the people listed here can sign in to the dashboard, with the Google account for that email. Admins can add and remove people.</p>

      <form className="tm-filters tm-add-person" onSubmit={add}>
        <input className="tm-search" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Their Google account email" aria-label="Email to add" />
        <button className="tm-btn tm-btn-dark" type="submit" disabled={!email.trim() || busy === 'add'}>{busy === 'add' ? 'Adding…' : 'Give access'}</button>
      </form>
      {err && <p className="tm-error" role="alert">{err}</p>}

      {!list && !err && <p className="tm-empty">Loading…</p>}
      {list && (
        <div className="tm-table-wrap">
          <table className="tm-table tm-access-table">
            <thead>
              <tr>
                <th scope="col">Person</th>
                <th scope="col">Added</th>
                <th scope="col">Admin</th>
                <th scope="col"><span className="tm-sr">Remove</span></th>
              </tr>
            </thead>
            <tbody>
              {list.map((a) => (
                <tr key={a.email}>
                  <td className="tm-name"><b>{who(a.email)}{a.email === me.email ? ' (you)' : ''}</b><small>{a.email}</small></td>
                  <td className="tm-when">{fmtDate(a.added_at)}<small>{a.added_by && a.added_by !== 'setup' ? `by ${who(a.added_by)}` : ''}</small></td>
                  <td>
                    <label className="tm-check">
                      <input type="checkbox" checked={!!a.is_admin} disabled={busy === a.email} onChange={() => toggleAdmin(a)} />
                      <span>{a.is_admin ? 'Admin' : 'Member'}</span>
                    </label>
                  </td>
                  <td className="tm-end"><button type="button" className="tm-link" disabled={busy === a.email} onClick={() => remove(a)}>Remove</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </main>
  );
}
