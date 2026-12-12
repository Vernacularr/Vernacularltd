// Team access: who can sign in to /team (with any Google account) and what each person can use.
// Enquiries, Line manager and Admin live on the team list; the money rights live in finance_access.
// Only admins see this screen; the database enforces the same rules (one admin, one approver,
// one person who pays must always remain).
import { useEffect, useState } from 'react';
import { fmtDate, who } from './shared.js';

const FIN = ['can_request', 'can_approve', 'can_pay', 'can_invoice'];
const TEAM = ['can_enquiries', 'can_write_insights', 'can_approve_insights', 'can_edit_links', 'is_line_manager', 'is_admin'];
const COLS = [
  ['can_enquiries', 'Enquiries', 'Sees and answers website enquiries'],
  ['can_write_insights', 'Writes articles and news', 'Writes articles and news stories, sends them for review and publishes them once approved'],
  ['can_approve_insights', 'Approves articles and news', 'Approves them or asks for changes. Nothing is published without this'],
  ['can_edit_links', 'Edits links', 'Edits and publishes the links page in the social bios (vernacularltd.com/links). Admins can too'],
  ['can_request', 'Request payment', 'Asks for payments and refunds, sees their own requests'],
  ['is_line_manager', 'Line manager', 'Approves the requests sent to them before finance sees them. Their own requests go straight to finance'],
  ['can_approve', 'Approve', 'Sees every request, approves or rejects'],
  ['can_pay', 'Pay', 'Finance: pays approved requests and uploads the receipt'],
  ['can_invoice', 'Invoices', 'Makes and sees invoices'],
  ['is_admin', 'Admin', 'Adds people and changes what they can use'],
];

export default function TeamAccess({ api, me, menuButton, onChanged }) {
  const [team, setTeam] = useState(null);
  const [fin, setFin] = useState({});
  const [email, setEmail] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState('');

  const load = async () => {
    try {
      const [t, f] = await Promise.all([api.team.list(), api.access.list()]);
      setTeam(t);
      setFin(Object.fromEntries(f.map((a) => [a.email, a])));
    } catch (e) { setErr(e.message); }
  };
  useEffect(() => { load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const add = async (e) => {
    e.preventDefault();
    const v = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) { setErr('Enter their Google account email, like name@gmail.com or name@vernacularltd.com.'); return; }
    if (team?.some((a) => a.email === v)) { setErr('They are already on the team. Change their boxes below.'); return; }
    setErr(''); setBusy('add');
    try { await api.team.add(v); setEmail(''); await load(); } catch (e2) { setErr(e2.message); }
    setBusy('');
  };

  // the value a box shows: approvers and finance can always request payment
  const value = (a, k) => {
    if (TEAM.includes(k)) return !!a[k];
    const f = fin[a.email];
    if (k === 'can_request') return !!(f && (f.can_request || f.can_approve || f.can_pay));
    return !!f?.[k];
  };
  const locked = (a, k) => k === 'can_request' && !!(fin[a.email]?.can_approve || fin[a.email]?.can_pay);

  const toggle = async (a, k) => {
    setErr(''); setBusy(a.email + k);
    try {
      if (TEAM.includes(k)) {
        const next = await api.team.update(a.email, { [k]: !a[k] });
        setTeam((l) => l.map((x) => (x.email === a.email ? next : x)));
      } else {
        const f = fin[a.email];
        const turnOn = !value(a, k);
        if (!f) {
          // first money right: give them Finance
          const next = await api.access.add(a.email, { can_request: true, can_approve: false, can_pay: false, can_invoice: false, [k]: true, ...(k === 'can_invoice' ? { can_request: false } : {}) });
          setFin((m) => ({ ...m, [a.email]: next }));
        } else {
          const patch = { [k]: turnOn };
          if ((k === 'can_approve' || k === 'can_pay') && turnOn) patch.can_request = true;
          const after = { ...f, ...patch };
          if (!FIN.some((x) => after[x])) {
            // no money rights left: take Finance away completely
            await api.access.remove(a.email);
            setFin((m) => { const n = { ...m }; delete n[a.email]; return n; });
          } else {
            const next = await api.access.update(a.email, patch);
            setFin((m) => ({ ...m, [a.email]: next }));
          }
        }
      }
      onChanged?.();
    } catch (e) { setErr(e.message); }
    setBusy('');
  };

  const remove = async (a) => {
    if (!window.confirm(`Remove ${a.email} from the team? They won't be able to sign in to the dashboard any more.`)) return;
    setErr(''); setBusy(a.email);
    try {
      if (fin[a.email]) await api.access.remove(a.email);
      await api.team.remove(a.email);
      await load();
    } catch (e) { setErr(e.message); await load(); }
    setBusy('');
  };

  const approvers = Object.values(fin).filter((f) => f.can_approve).length;
  const payers = Object.values(fin).filter((f) => f.can_pay).length;
  const managers = (team || []).filter((a) => a.is_line_manager).length;

  return (
    <main className="tm-main">
      <header className="tm-head">
        {menuButton}
        <h1>Team access</h1>
        <span className="tm-count">{team ? `${team.length} ${team.length === 1 ? 'person' : 'people'}` : ''}</span>
      </header>

      <p className="tm-intro">Only the people listed here can sign in, with the Google account for that email. Tick what each person can use. Someone with no boxes ticked can sign in but sees nothing.</p>

      <form className="tm-filters tm-add-person" onSubmit={add}>
        <input className="tm-search" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Their Google account email" aria-label="Email to add" />
        <button className="tm-btn tm-btn-dark" type="submit" disabled={!email.trim() || busy === 'add'}>{busy === 'add' ? 'Adding…' : 'Give access'}</button>
      </form>
      {err && <p className="tm-error" role="alert">{err}</p>}

      {!team && !err && <p className="tm-empty">Loading…</p>}
      {team && (
        <div className="tm-table-wrap">
          <table className="tm-table tm-access-table">
            <thead>
              <tr>
                <th scope="col">Person</th>
                {COLS.map(([k, label, hint]) => <th key={k} scope="col" className="tm-right-col" title={hint}>{label}</th>)}
                <th scope="col"><span className="tm-sr">Remove</span></th>
              </tr>
            </thead>
            <tbody>
              {team.map((a) => (
                <tr key={a.email}>
                  <td className="tm-name">
                    <b>{who(a.email)}{a.email === me.email ? ' (you)' : ''}</b>
                    <small>{a.email}</small>
                    <small>Added {fmtDate(a.added_at)}{a.added_by && a.added_by !== 'setup' ? ` by ${who(a.added_by)}` : ''}</small>
                  </td>
                  {COLS.map(([k, label]) => {
                    const lock = locked(a, k);
                    return (
                      <td key={k} className="tm-right-col">
                        <input type="checkbox" className="tm-tick" checked={value(a, k)} disabled={lock || busy === a.email + k || busy === a.email}
                          onChange={() => toggle(a, k)} aria-label={`${label} for ${a.email}`} title={lock ? 'Approvers and finance can always request payment' : undefined} />
                      </td>
                    );
                  })}
                  <td className="tm-end"><button type="button" className="tm-link" disabled={busy === a.email} onClick={() => remove(a)}>Remove</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {team && approvers === 0 && <p className="fx-hint">Nobody can approve payment requests yet. Tick "Approve" for someone.</p>}
      {team && approvers === 1 && <p className="fx-hint">With one approver, their own requests can't be approved. Tick "Approve" for a second person.</p>}
      {team && managers === 0 && <p className="fx-hint">Nobody is a line manager yet, so nobody else can request payment. Tick "Line manager" for the people who approve requests first.</p>}
      {team && payers === 0 && <p className="fx-hint">Nobody can pay approved requests yet. Tick "Pay" for the person in finance.</p>}

      <dl className="fx-legend tm-legend">
        {COLS.map(([k, label, hint]) => <div key={k}><dt>{label}</dt><dd>{hint}</dd></div>)}
      </dl>
    </main>
  );
}
