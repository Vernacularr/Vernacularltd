// Payment requests: anyone on the team asks for a payment (vendor, influencer, other) or a refund of
// money they spent, with receipts or invoices as evidence. Their line manager approves it first
// (a line manager's own requests skip that step), then an approver approves or rejects it, then
// finance pays it, or declines to and says why. Everything is logged on the request.
import { useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { CURRENCIES, money, fmtDate, fmtDay, ago, who, useUrlId, onlyAmount, onlyDigits, withCommas, noDigits } from './shared.js';
import { SearchIcon } from './Filters.jsx';
import { ChromeEmblem, EmptyState, HoldButton, SlidingTabs } from './BrandArt.jsx';

const STATUS = { manager: 'With line manager', pending: 'With finance', approved: 'Approved', rejected: 'Rejected', paid: 'Paid', cancelled: 'Cancelled', declined: 'Declined by finance' };
const PAYEE = { vendor: 'Vendor', influencer: 'Influencer', other: 'Other' };
const typeLabel = (r) => (r.type === 'refund' ? 'Refund' : `${PAYEE[r.payee_type] || 'Other'} payment`);
const refLabel = (r) => `R-${String(r.ref).padStart(4, '0')}`;
const MAX_FILE = 10 * 1024 * 1024;
const MAX_FILES = 10; // evidence files, and payment receipts, on one request
const MAX_ACCOUNTS = 10;
const blankAccount = () => ({ bank_name: '', account_name: '', account_number: '', amount: '', save: false });
const toNumber = (v) => Number(String(v ?? '').replace(/[^\d.]/g, '')) || 0;
// the accounts on a request; older requests only have the one in bank_name / account_name / account_number
const accountsOf = (r) => (r.accounts?.length ? r.accounts
  : r.bank_name || r.account_number ? [{ bank_name: r.bank_name, account_name: r.account_name, account_number: r.account_number, amount: r.amount }] : []);
const ACCEPT = 'image/jpeg,image/png,image/webp,image/heic,image/heif,application/pdf';

const FINANCE_FILTERS = [['review', 'Needs approval'], ['topay', 'To pay'], ['withmanager', 'With line managers'], ['paid', 'Paid'], ['rejected', 'Rejected or declined'], ['mine', 'My requests'], ['all', 'All']];
const STAFF_FILTERS = [['open', 'Open'], ['paid', 'Paid'], ['rejected', 'Rejected or declined'], ['all', 'All']];
const MANAGER_FILTER = ['team', 'To approve'];
const OPEN = ['manager', 'pending', 'approved'];

function totalsByCurrency(list) {
  const t = {};
  for (const r of list) t[r.currency] = (t[r.currency] || 0) + Number(r.amount);
  return Object.entries(t).map(([c, v]) => money(v, c)).join(' + ');
}

// how many requests are waiting on this person: line managers approve the ones sent to them,
// approvers approve pending ones (not their own), finance pays approved ones,
// everyone else is waiting on their own requests
const waitsOnMe = (r, me) => r.status === 'manager' && r.line_manager === me;
export const waitingOn = (rows, a, me) => rows.filter((r) => waitsOnMe(r, me)
  || (a.approve && r.status === 'pending' && r.requested_by !== me)
  || (a.pay && r.status === 'approved')
  || (!a.approve && !a.pay && r.requested_by === me && ['manager', 'pending'].includes(r.status))).length;

export default function Requests({ api, me, access, onCount, menuButton }) {
  const finance = access.approve || access.pay; // both see every request
  const firstFilter = access.approve ? 'review' : access.pay ? 'topay' : access.manager ? 'team' : 'open';
  const [rows, setRows] = useState(null);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState(firstFilter);
  const pickedInitial = useRef(false);
  const [q, setQ] = useState('');
  const [openId, setOpenId] = useUrlId();
  // reopen the new-request form after a reload in the same tab
  const [creating, setCreatingState] = useState(() => sessionStorage.getItem('tm-creating') === '1');
  const setCreating = (on) => { if (on) sessionStorage.setItem('tm-creating', '1'); else sessionStorage.removeItem('tm-creating'); setCreatingState(on); };

  const matchFilter = (r, k) => ({
    review: r.status === 'pending', topay: r.status === 'approved', withmanager: r.status === 'manager', paid: r.status === 'paid', rejected: ['rejected', 'declined'].includes(r.status),
    mine: r.requested_by === me.email, open: r.requested_by === me.email && OPEN.includes(r.status), team: waitsOnMe(r, me.email), all: true,
  }[k]);

  const load = async () => {
    try {
      const list = await api.requests.list();
      setRows(list);
      setError('');
      // Avoid landing on an empty "To approve" tab when the user has active open requests
      if (!pickedInitial.current && list.length > 0 && !list.some((r) => matchFilter(r, firstFilter))) {
        const fallback = ['review', 'topay', 'open', 'all'].find((k) => filters.some(([fk]) => fk === k) && list.some((r) => matchFilter(r, k)));
        if (fallback) setFilter(fallback);
      }
      pickedInitial.current = true;
    } catch (e) { setError(e.message); }
  };
  useEffect(() => {
    load();
    const onFocus = () => load();
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { setFilter(firstFilter); }, [firstFilter]);
  useEffect(() => { if (rows) onCount(waitingOn(rows, access, me.email)); }, [rows, access]); // eslint-disable-line react-hooks/exhaustive-deps

  const shown = useMemo(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    return (rows || []).filter((r) => {
      const ok = {
        review: r.status === 'pending', topay: r.status === 'approved', withmanager: r.status === 'manager', paid: r.status === 'paid', rejected: ['rejected', 'declined'].includes(r.status),
        mine: r.requested_by === me.email, open: r.requested_by === me.email && OPEN.includes(r.status), team: waitsOnMe(r, me.email), all: true,
      }[filter];
      if (!ok) return false;
      if (words.length) {
        const hay = [refLabel(r), r.payee_name, r.purpose, r.project, r.requested_by, typeLabel(r), ...accountsOf(r).flatMap((a) => [a.account_name, a.bank_name, a.account_number])].join(' ').toLowerCase();
        if (!words.every((w) => hay.includes(w))) return false;
      }
      return true;
    });
  }, [rows, filter, q, me.email]);

  const pending = (rows || []).filter((r) => r.status === 'pending');
  const toPay = (rows || []).filter((r) => r.status === 'approved');
  const open = rows?.find((r) => r.id === openId);
  const patchRow = (next) => setRows((rs) => rs.map((r) => (r.id === next.id ? next : r)));
  const filters = [...(access.manager ? [MANAGER_FILTER] : []), ...(finance ? FINANCE_FILTERS : STAFF_FILTERS)];
  const others = finance || access.manager; // sees other people's requests

  return (
    <>
      <main className="tm-main">
        <section className="tm-chrome">
          <div className="tm-chrome-inner">
            <div className="tm-chrome-top">
              <div className="tm-chrome-title">
                <h1>{others ? 'Payment requests' : 'My requests'}</h1>
                <p className="tm-chrome-sub">
                  {finance && rows && (pending.length > 0 || toPay.length > 0) ? (
                    <>
                      {pending.length > 0 && <span><b>{totalsByCurrency(pending)}</b> waiting for approval ({pending.length})</span>}
                      {toPay.length > 0 && <span><b>{totalsByCurrency(toPay)}</b> approved, ready to pay ({toPay.length})</span>}
                    </>
                  ) : rows ? (
                    <span><b>{shown.length}</b> of {rows.length} requests</span>
                  ) : 'Loading requests…'}
                </p>
              </div>
              <div className="tm-chrome-actions">
                {access.ask && <button type="button" className="tm-btn tm-btn-dark" onClick={() => { setCreating(true); setOpenId(null); }}>New request</button>}
                <ChromeEmblem illo="coins" accent="#07A11C" label="Payment requests" />
              </div>
            </div>

            <div className="tm-well">
              <div className="tm-well-search">
                <SearchIcon />
                <input
                  type="search"
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                  placeholder="Search payee, purpose, project, reference…"
                  aria-label="Search requests"
                />
              </div>
              <span className="tm-well-div" />
              <SlidingTabs
                label="Show"
                value={filter}
                onChange={setFilter}
                items={filters.map(([k, label]) => ({
                  key: k,
                  label,
                  count: rows ? rows.filter((r) => matchFilter(r, k)).length : null,
                }))}
              />
            </div>
          </div>
        </section>

        <div className="tm-body-wrap">
          {error && <p className="tm-error" role="alert">Couldn't load requests: {error}</p>}
          {!rows && !error && <p className="tm-empty">Loading requests…</p>}
          {rows && !shown.length && (
            <EmptyState
              illo={rows.length ? 'magnifier' : 'coins'}
              accent={rows.length ? '#FDC319' : '#07A11C'}
              title={rows.length ? 'Nothing here right now' : 'No payment requests yet'}
              text={rows.length
                ? 'Switch tabs or clear your search to see other payment requests.'
                : access.ask
                  ? 'Ask for a vendor payout, creator transfer, or refund — your line manager approves it first, then finance.'
                  : 'No payment requests have been sent your way yet.'}
              action={rows.length ? (
                <button type="button" className="tm-btn" onClick={() => { setQ(''); setFilter('all'); }}>Show all requests</button>
              ) : access.ask ? (
                <button type="button" className="tm-btn tm-btn-dark" onClick={() => setCreating(true)}>New request</button>
              ) : null}
            />
          )}
          {rows && shown.length > 0 && (
            <div className="tm-table-wrap">
              <table className="tm-table fx-table">
                <thead>
                  <tr>
                    <th scope="col">Requested</th>
                    <th scope="col">Pay to</th>
                    <th scope="col" className="tm-col-wide">For</th>
                    <th scope="col" className="fx-num">Amount</th>
                    {others && <th scope="col">Asked by</th>}
                    <th scope="col">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {shown.map((r) => (
                    <tr key={r.id} className={`${r.id === openId ? 'on' : ''}${(finance && r.status === 'pending') || waitsOnMe(r, me.email) ? ' is-new' : ''}`} onClick={() => { setOpenId(r.id); setCreating(false); }}>
                      <td className="tm-when" title={fmtDate(r.created_at)}>{ago(r.created_at)}<small>{refLabel(r)}</small></td>
                      <td className="tm-name">
                        <button type="button" onClick={(e) => { e.stopPropagation(); setOpenId(r.id); setCreating(false); }}>{r.payee_name}</button>
                        <small><span className={`tm-kind t-${r.type === 'refund' ? 'refund' : r.payee_type}`}>{typeLabel(r)}</span></small>
                      </td>
                      <td className="tm-about"><span>{r.purpose}</span></td>
                      <td className="fx-num fx-amt">{money(r.amount, r.currency)}</td>
                      {others && <td className="tm-own">{who(r.requested_by)}</td>}
                      <td><span className={`tm-status f-${r.status}`}>{STATUS[r.status]}</span>{overdue(r) && <small className="fx-late">Needed {fmtDay(r.needed_by)}</small>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </main>

      {creating && (
        <>
          <div className="tm-panel-backdrop" onClick={() => setCreating(false)} aria-hidden="true" />
          <NewRequest api={api} me={me} access={access} onClose={() => setCreating(false)} onCreated={(r) => { setRows((rs) => [r, ...(rs || [])]); setCreating(false); setOpenId(r.id); }} />
        </>
      )}
      {open && !creating && (
        <>
          <div className="tm-panel-backdrop" onClick={() => setOpenId(null)} aria-hidden="true" />
          <RequestPanel key={open.id} api={api} row={open} me={me} access={access} onChange={patchRow} onClose={() => setOpenId(null)} />
        </>
      )}
    </>
  );
}

const overdue = (r) => r.needed_by && OPEN.includes(r.status) && r.needed_by < new Date().toISOString().slice(0, 10);

function usePanelKeys(onClose) {
  const ref = useRef(null);
  useEffect(() => {
    ref.current?.focus();
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return ref;
}

function checkFiles(list) {
  const bad = list.find((f) => f.size > MAX_FILE);
  if (bad) return `${bad.name} is over 10 MB. Take a smaller photo or compress the PDF.`;
  const odd = list.find((f) => f.type && !ACCEPT.split(',').includes(f.type));
  if (odd) return `${odd.name} isn't a photo or PDF.`;
  return '';
}

// ── New request ─────────────────────────────────────────────────────────────────────────────
const BLANK_REQUEST = { type: 'payment', payee_type: 'influencer', payee_name: '', amount: '', currency: 'NGN', purpose: '', project: '', needed_by: '', line_manager: '' };
// what someone has typed into a new request, kept in this browser so a reload or a closed tab doesn't lose it
const draftKey = (email) => `tm-request-draft:${email}`;
function readDraft(email) {
  try {
    const d = JSON.parse(localStorage.getItem(draftKey(email)) || 'null');
    return d && d.f && Array.isArray(d.accounts) && d.accounts.length ? d : null;
  } catch { return null; }
}
const hasContent = (f, accounts) => ['payee_name', 'amount', 'purpose', 'project', 'needed_by'].some((k) => String(f[k] || '').trim())
  || accounts.some((a) => Object.values(a).some((v) => String(v).trim()));

function NewRequest({ api, me, access, onClose, onCreated }) {
  const myName = me.user_metadata?.full_name || '';
  const [restored, setRestored] = useState(() => readDraft(me.email));
  const [f, setF] = useState(() => ({ ...BLANK_REQUEST, ...(restored?.f || {}) }));
  const [accounts, setAccounts] = useState(() => (restored?.accounts || [blankAccount()]).map((a) => ({ ...blankAccount(), ...a })).slice(0, MAX_ACCOUNTS));
  const keepDraft = useRef(true);
  useEffect(() => {
    if (!keepDraft.current) return;
    if (hasContent(f, accounts)) localStorage.setItem(draftKey(me.email), JSON.stringify({ f, accounts, fileCount: files.length }));
    else localStorage.removeItem(draftKey(me.email));
  }); // runs after every change, which is cheap for a form this size
  const startOver = () => {
    localStorage.removeItem(draftKey(me.email));
    setF(BLANK_REQUEST); setAccounts([blankAccount()]); setFiles([]); setRestored(null); setErr('');
  };
  const split = accounts.length > 1; // several accounts: each has its own amount, the request is their total
  const setAcct = (i, k, clean) => (e) => setAccounts((l) => l.map((a, j) => (j === i ? { ...a, [k]: clean ? clean(e.target.value) : e.target.value } : a)));
  const addAccount = () => setAccounts((l) => {
    const first = l.length === 1 ? [{ ...l[0], amount: l[0].amount || f.amount }] : l;
    return [...first, blankAccount()].slice(0, MAX_ACCOUNTS);
  });
  const removeAccount = (i) => setAccounts((l) => {
    const next = l.filter((_, j) => j !== i);
    if (next.length === 1) setF((o) => ({ ...o, amount: next[0].amount || o.amount }));
    return next;
  });
  const total = split ? accounts.reduce((t, a) => t + toNumber(a.amount), 0) : toNumber(f.amount);
  const [saved, setSaved] = useState([]); // this person's own saved accounts
  useEffect(() => { api.savedAccounts.list().then(setSaved).catch(() => {}); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const sameAccount = (a, s) => s.account_number === onlyDigits(a.account_number) && s.bank_name.toLowerCase() === a.bank_name.trim().toLowerCase();
  const useSaved = (i, id) => { const s = saved.find((x) => x.id === id); if (s) setAccounts((l) => l.map((a, j) => (j === i ? { ...a, bank_name: s.bank_name, account_name: s.account_name, account_number: s.account_number, save: false } : a))); };
  const forget = async (s) => {
    if (!window.confirm(`Remove ${s.account_name} (${s.bank_name}) from your saved accounts?`)) return;
    try { await api.savedAccounts.remove(s.id); setSaved((l) => l.filter((x) => x.id !== s.id)); } catch (e) { setErr(e.message); }
  };
  const [managers, setManagers] = useState(null);
  const skip = access.manager; // a line manager's own requests go straight to finance
  useEffect(() => {
    if (skip) return;
    api.lineManagers().then((l) => setManagers(l.filter((m) => m.email !== me.email))).catch((e) => setErr(e.message));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const [files, setFiles] = useState([]);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const closeRef = usePanelKeys(onClose);
  const set = (k, clean) => (e) => setF((o) => ({ ...o, [k]: clean ? clean(e.target.value) : e.target.value }));
  const refund = f.type === 'refund';

  const addFiles = (e) => {
    const list = [...e.target.files];
    e.target.value = '';
    const problem = checkFiles(list);
    if (problem) { setErr(problem); return; }
    if (files.length + list.length > MAX_FILES) setErr(`You can attach up to ${MAX_FILES} files. The first ${MAX_FILES} were kept.`); else setErr('');
    setFiles((fs) => [...fs, ...list].slice(0, MAX_FILES));
  };

  const submit = async (e) => {
    e.preventDefault();
    const toSave = accounts.filter((a) => a.save && !saved.some((s) => sameAccount(a, s)));
    const list = accounts.map((a) => ({ bank_name: a.bank_name.trim(), account_name: a.account_name.trim(), account_number: onlyDigits(a.account_number),
      amount: (split ? toNumber(a.amount) : toNumber(f.amount)).toFixed(2) }));
    if (list.some((a) => /\d/.test(a.bank_name + a.account_name))) return setErr('Bank and account names can only have letters, not numbers.');
    if (!(total > 0)) return setErr('Enter the amount.');
    if (split && list.some((a) => !(Number(a.amount) > 0))) return setErr('Enter an amount for every account.');
    if (list.some((a) => a.account_number.length !== 10)) return setErr('Check the account numbers. Each must be exactly 10 digits.');
    if (!skip && !f.line_manager) return setErr('Choose your line manager. They approve it before it goes to finance.');
    if (refund && !files.length) return setErr('Attach the receipt for what you paid, so finance can check it.');
    setBusy(true); setErr('');
    let row;
    try {
      row = await api.requests.create({
        type: f.type, payee_type: refund ? 'staff' : f.payee_type, payee_name: (refund ? f.payee_name || myName || who(me.email) : f.payee_name).trim(),
        amount: total, currency: f.currency, purpose: f.purpose.trim(), project: f.project.trim() || null, needed_by: f.needed_by || null,
        accounts: list, bank_name: list[0].bank_name, account_name: list[0].account_name, account_number: list[0].account_number, requested_by: me.email,
        line_manager: skip ? null : f.line_manager,
      });
    } catch (e2) { setErr(e2.message); setBusy(false); return; }
    keepDraft.current = false; // it's saved now, so the draft goes
    // accounts ticked to save for next time; a failure here never stops the request
    for (const a of toSave) await api.savedAccounts.save({ bank_name: a.bank_name.trim(), account_name: a.account_name.trim(), account_number: onlyDigits(a.account_number) }).catch(() => {});
    localStorage.removeItem(draftKey(me.email));
    const failed = [];
    for (const file of files) { try { await api.requests.upload(row.id, file, 'evidence'); } catch { failed.push(file.name); } }
    // wait for the email, so it isn't lost if the phone is locked or the app is switched straight away
    setBusy('email');
    let emailed = true;
    try { await api.notify('submitted', row.id); } catch { emailed = false; }
    setBusy(false);
    const problems = [];
    if (failed.length) problems.push(`${failed.join(', ')} didn't upload. Open the request and add ${failed.length > 1 ? 'them' : 'it'} again.`);
    if (!emailed) problems.push(`The email to ${skip ? 'finance' : 'your line manager'} didn't go out. Open the request and tap "Send the email again".`);
    if (problems.length) window.alert(`Your request was saved, but: ${problems.join(' ')}`);
    onCreated(row);
  };

  return (
    <aside className="tm-panel fx-panel" aria-label="New payment request">
      <div className="fx-panel-hero fx-panel-hero-compact">
        <div className="fx-panel-top">
          <span className="fx-panel-eyebrow">Payment request</span>
          <button ref={closeRef} type="button" className="fx-panel-x" onClick={onClose} aria-label="Close">×</button>
        </div>
        <h2>New request</h2>
        <p className="fx-panel-meta">{skip ? 'You are a line manager, so this goes straight to finance.' : 'Your line manager gets an email and approves it first. Then it goes to finance.'}</p>
      </div>

      {restored && (
        <p className="fx-draft" role="status">
          <span>We kept what you filled in before.{restored.fileCount ? ' Add your photos and PDFs again.' : ''}</span>
          <button type="button" className="tm-link" onClick={startOver}>Start over</button>
        </p>
      )}

      <form className="fx-form" onSubmit={submit}>
        <fieldset className="fx-seg">
          <legend className="tm-label">What do you need?</legend>
          <label className={!refund ? 'on' : ''}><input type="radio" name="type" value="payment" checked={!refund} onChange={set('type')} /><b>Pay someone</b><small>A vendor, influencer or supplier</small></label>
          <label className={refund ? 'on' : ''}><input type="radio" name="type" value="refund" checked={refund} onChange={set('type')} /><b>Refund me</b><small>For money you spent on work</small></label>
        </fieldset>

        {!refund && (
          <fieldset className="fx-chips">
            <legend className="tm-label">Who are we paying?</legend>
            {Object.entries(PAYEE).map(([k, l]) => (
              <label key={k} className={`tm-chip${f.payee_type === k ? ' on' : ''}`}><input type="radio" name="payee_type" value={k} checked={f.payee_type === k} onChange={set('payee_type')} />{l}</label>
            ))}
          </fieldset>
        )}

        {!refund && (
          <label className="fx-field"><span>{split ? 'Who is being paid' : f.payee_type === 'influencer' ? 'Influencer name' : f.payee_type === 'vendor' ? 'Vendor or company name' : 'Pay to'}</span>
            <input value={f.payee_name} onChange={set('payee_name')} required maxLength={200} autoComplete="off" /></label>
        )}

        <div className="fx-row">
          <label className="fx-field fx-cur"><span>Currency</span>
            <select value={f.currency} onChange={set('currency')}>{Object.entries(CURRENCIES).map(([c, s]) => <option key={c} value={c}>{s} {c}</option>)}</select></label>
          {split ? (
            <div className="fx-field fx-grow"><span>Total</span><output className="fx-total fx-money">{money(total, f.currency)}</output></div>
          ) : (
            <label className="fx-field fx-grow"><span>Amount</span>
              <input value={f.amount} onChange={set('amount', withCommas)} inputMode="decimal" required placeholder="0.00" className="fx-money" /></label>
          )}
        </div>

        <label className="fx-field"><span>{refund ? 'What did you pay for?' : 'What is it for?'}</span>
          <textarea value={f.purpose} onChange={set('purpose')} required maxLength={2000} rows={3}
            placeholder={refund ? 'e.g. Uber to the GlowCo shoot and back' : 'e.g. 2 TikToks for the Acme launch, first half of the fee'} /></label>

        <div className="fx-row">
          <label className="fx-field fx-grow"><span>Project or campaign <i>optional</i></span><input value={f.project} onChange={set('project')} maxLength={200} /></label>
          <label className="fx-field"><span>Needed by <i>optional</i></span><input type="date" value={f.needed_by} onChange={set('needed_by')} /></label>
        </div>

        {accounts.map((a, i) => (
          <fieldset key={i} className="fx-group fx-account">
            <legend className="tm-label">{split ? `Account ${i + 1}` : refund ? 'Your bank details' : 'Their bank details'}</legend>
            {split && <button type="button" className="tm-link fx-account-x" onClick={() => removeAccount(i)} aria-label={`Remove account ${i + 1}`}>Remove</button>}
            {saved.length > 0 && (() => {
              const picked = saved.find((s) => sameAccount(a, s));
              return (
                <div className="fx-row fx-saved">
                  <label className="fx-field fx-grow"><span>Saved accounts <i>only you see these</i></span>
                    <select value={picked?.id || ''} onChange={(e) => useSaved(i, e.target.value)}>
                      <option value="">Choose one, or fill in below</option>
                      {saved.map((s) => <option key={s.id} value={s.id}>{s.account_name}, {s.bank_name}, {s.account_number}</option>)}
                    </select></label>
                  {picked && <button type="button" className="tm-link" onClick={() => forget(picked)}>Remove from saved</button>}
                </div>
              );
            })()}
            <label className="fx-field"><span>Bank</span><input value={a.bank_name} onChange={setAcct(i, 'bank_name', noDigits)} required maxLength={120} /></label>
            <div className="fx-row">
              <label className="fx-field fx-grow"><span>Account name</span><input value={a.account_name} onChange={setAcct(i, 'account_name', noDigits)} required maxLength={200} /></label>
              <label className="fx-field fx-grow"><span>Account number <i>{a.account_number.length ? `${a.account_number.length} of 10 digits` : '10 digits'}</i></span><input value={a.account_number} onChange={setAcct(i, 'account_number', (v) => onlyDigits(v).slice(0, 10))} required inputMode="numeric" pattern="[0-9]{10}" minLength={10} maxLength={10} className="fx-money" /></label>
            </div>
            {!saved.some((s) => sameAccount(a, s)) && (
              <label className="fx-save-acct"><input type="checkbox" checked={!!a.save} onChange={(e) => setAccounts((l) => l.map((x, j) => (j === i ? { ...x, save: e.target.checked } : x)))} /> Save this account for my next requests</label>
            )}
            {split && <label className="fx-field"><span>Amount to this account</span><input value={a.amount} onChange={setAcct(i, 'amount', withCommas)} required inputMode="decimal" placeholder="0.00" className="fx-money" /></label>}
          </fieldset>
        ))}
        {accounts.length < MAX_ACCOUNTS && (
          <button type="button" className="tm-btn fx-add-account" onClick={addAccount}>{split ? 'Add another account' : 'Pay into more than one account'}</button>
        )}

        <fieldset className="fx-group">
          <legend className="tm-label">Evidence {refund ? '' : <i>an invoice, quote or agreement</i>}</legend>
          {refund && <p className="fx-hint">Photos or PDFs of your receipts.</p>}
          {files.length > 0 && (
            <ul className="fx-picked">
              {files.map((file, i) => (
                <li key={i}><span>{file.name}</span><small>{Math.max(1, Math.round(file.size / 1024))} KB</small>
                  <button type="button" aria-label={`Remove ${file.name}`} onClick={() => setFiles((fs) => fs.filter((_, j) => j !== i))}>×</button></li>
              ))}
            </ul>
          )}
          <label className="fx-drop">
            <input type="file" accept={ACCEPT} multiple onChange={addFiles} disabled={files.length >= MAX_FILES} />
            <b>Add photos or PDFs</b><small>Up to {MAX_FILES} files, 10 MB each. On a phone you can take a photo.</small>
          </label>
        </fieldset>

        {!skip && (
          <label className="fx-field"><span>Your line manager</span>
            <select value={f.line_manager} onChange={set('line_manager')} required disabled={!managers}>
              <option value="">{managers ? (managers.length ? 'Choose who approves it first' : 'No line managers yet') : 'Loading…'}</option>
              {(managers || []).map((m) => <option key={m.email} value={m.email}>{m.name} ({m.email})</option>)}
            </select>
            {managers && !managers.length && <small className="fx-hint">An admin needs to tick "Line manager" for someone under Team access.</small>}
          </label>
        )}

        {err && <p className="tm-error" role="alert">{err}</p>}
        <button className="tm-btn tm-btn-dark fx-submit" type="submit" disabled={busy}>{busy === 'email' ? `Emailing ${skip ? 'finance' : 'your line manager'}…` : busy ? 'Sending…' : skip ? 'Send to finance' : 'Send to line manager'}</button>
      </form>
    </aside>
  );
}

// ── One request ─────────────────────────────────────────────────────────────────────────────
function approvalSteps(row) {
  const hasManager = Boolean(row.line_manager);
  const steps = hasManager
    ? [{ id: 'manager', label: 'Line manager' }, { id: 'pending', label: 'Finance' }, { id: 'paid', label: 'Paid' }]
    : [{ id: 'pending', label: 'Finance' }, { id: 'paid', label: 'Paid' }];

  if (row.status === 'cancelled') return steps.map((s) => ({ ...s, state: 'muted' }));
  if (row.status === 'paid') return steps.map((s) => ({ ...s, state: 'paid' }));
  if (row.status === 'declined') return steps.map((s) => ({ ...s, state: s.id === 'paid' ? 'rejected' : 'done', label: s.id === 'paid' ? 'Not paid' : s.label }));
  if (row.status === 'rejected') {
    const failedAt = hasManager && !row.manager_at ? 'manager' : 'pending';
    return steps.map((s) => (
      s.id === failedAt ? { ...s, state: 'rejected' }
        : failedAt === 'pending' && s.id === 'manager' ? { ...s, state: 'done' }
        : { ...s, state: 'todo' }
    ));
  }
  const activeIdx = row.status === 'manager' ? 0
    : row.status === 'pending' ? (hasManager ? 1 : 0)
    : row.status === 'approved' ? (hasManager ? 2 : 1)
    : 0;
  return steps.map((s, i) => ({ ...s, state: i < activeIdx ? 'done' : i === activeIdx ? 'active' : 'todo' }));
}

function RequestPanel({ api, row, me, access, onChange, onClose }) {
  const finance = access.approve || access.pay;
  const [notes, setNotes] = useState(null);
  const [files, setFiles] = useState(null);
  const [draft, setDraft] = useState('');
  const [reason, setReason] = useState('');
  const [decisionMode, setDecisionMode] = useState('idle'); // 'idle' | 'note' | 'reject' | 'decline'
  const [payRef, setPayRef] = useState('');
  const [receipts, setReceipts] = useState([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [copied, setCopied] = useState(false);
  const closeRef = usePanelKeys(onClose);
  const reasonRef = useRef(null);

  const loadNotes = () => api.requests.notes(row.id).then(setNotes).catch((e) => setErr(e.message));
  const loadFiles = () => api.requests.files(row.id).then(setFiles).catch((e) => setErr(e.message));
  useEffect(() => { loadNotes(); loadFiles(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (decisionMode !== 'idle') {
      requestAnimationFrame(() => reasonRef.current?.focus());
    }
  }, [decisionMode]);

  const mine = row.requested_by === me.email;
  const canManage = waitsOnMe(row, me.email); // the line manager's step
  const canDecide = access.approve && row.status === 'pending' && !mine; // approvers approve or reject
  const canPay = access.pay && row.status === 'approved'; // only finance pays, and only once it is approved
  // whoever took the last step can send its email again (the server checks this too)
  const reopened = mine && row.reopened_at && ['manager', 'pending'].includes(row.status) && !(row.status === 'pending' && row.line_manager && !row.manager_at);
  const resendEvent = reopened && (row.status === 'manager' || !row.reviewed_by) ? 'reopened'
    : mine && (row.status === 'manager' || (row.status === 'pending' && !row.manager_at)) ? 'submitted'
    : (row.status === 'pending' && row.line_manager === me.email && row.manager_at)
      || (['approved', 'rejected'].includes(row.status) && row.reviewed_by === me.email)
      || (row.status === 'declined' && row.declined_by === me.email)
      || (row.status === 'paid' && row.paid_by === me.email) ? 'decided' : null;
  const [resent, setResent] = useState('');
  const resend = async () => {
    setBusy(true); setErr(''); setResent('');
    try { await api.notify(resendEvent, row.id); setResent('Email sent.'); toast.success('Email sent'); } catch { setErr("The email still didn't go out. Try again in a minute."); }
    setBusy(false);
  };
  const canAddEvidence = (mine && ['manager', 'pending'].includes(row.status)) || finance;

  const act = async (patch, email, successMsg) => {
    setBusy(true); setErr('');
    try {
      const next = await api.requests.update(row.id, patch);
      onChange(next);
      await loadNotes();
      if (email) await api.notify('decided', row.id).catch(() => setErr('Saved, but the email did not go out. Tap "Send the email again" below.'));
      setReason('');
      setDecisionMode('idle');
      if (successMsg) toast.success(successMsg);
    } catch (e) { setErr(e.message); }
    setBusy(false);
  };
  const upload = async (e, kind) => {
    const list = [...e.target.files];
    e.target.value = '';
    const problem = checkFiles(list);
    if (problem) { setErr(problem); return; }
    setBusy(true); setErr('');
    try { for (const file of list) await api.requests.upload(row.id, file, kind); await loadFiles(); toast.success(list.length > 1 ? 'Files attached' : 'File attached'); } catch (e2) { setErr(e2.message); }
    setBusy(false);
  };
  const pickReceipts = (e) => {
    const list = [...e.target.files];
    e.target.value = '';
    const problem = checkFiles(list);
    if (problem) { setErr(problem); return; }
    setErr('');
    if (receipts.length + list.length > MAX_FILES) setErr(`You can attach up to ${MAX_FILES} receipts at a time.`);
    setReceipts((rs) => [...rs, ...list].slice(0, MAX_FILES));
  };
  // upload the receipt first, then mark paid: the requester's email goes out with the receipt attached
  const markPaid = async () => {
    const alreadyHasProof = (files || []).some((f) => f.kind === 'proof');
    if (!receipts.length && !alreadyHasProof) { setErr('Attach the payment receipt first. It is emailed to the person who asked.'); return; }
    setBusy(true); setErr('');
    try {
      for (const file of receipts) await api.requests.upload(row.id, file, 'proof');
      setReceipts([]);
      await loadFiles();
    } catch (e) { setErr(`The receipt didn't upload: ${e.message}`); setBusy(false); return; }
    setBusy(false);
    await act({ status: 'paid', payment_ref: payRef.trim() || null }, true, 'Marked as paid');
  };
  // after a rejection: the requester answers with a note, then sends it back to whoever rejected it
  const backTo = row.line_manager && !row.manager_at ? 'manager' : 'pending';
  const answered = row.status === 'rejected' && (notes || []).some((n) => n.kind === 'note' && n.author === me.email && n.created_at > row.reviewed_at);
  const askAgain = async () => {
    setBusy(true); setErr('');
    try {
      const next = await api.requests.update(row.id, { status: backTo });
      onChange(next);
      await loadNotes();
      await api.notify('reopened', row.id).catch(() => setErr('Sent back, but the email did not go out. Tap "Send the email again" below.'));
      toast.success('Sent back for review');
    } catch (e) { setErr(e.message); }
    setBusy(false);
  };
  const addNote = async (e) => {
    e.preventDefault();
    const body = draft.trim();
    if (!body) return;
    setBusy(true); setErr('');
    try { await api.requests.addNote(row.id, body, me.email); setDraft(''); await loadNotes(); toast.success('Note added'); } catch (e2) { setErr(e2.message); }
    setBusy(false);
  };
  const accts = accountsOf(row);
  const copyAccount = async (n, i) => {
    try {
      await navigator.clipboard.writeText(n);
      setCopied(i);
      toast.success('Copied account number');
      setTimeout(() => setCopied(false), 1600);
    } catch { /* clipboard blocked */ }
  };

  const evidence = (files || []).filter((f) => f.kind === 'evidence');
  const proof = (files || []).filter((f) => f.kind === 'proof');
  const steps = approvalSteps(row);

  return (
    <aside className="tm-panel fx-panel" aria-label={`Request ${refLabel(row)}`}>
      <header className="fx-panel-hero">
        <div className="fx-panel-top">
          <span className={`fx-panel-eyebrow t-${row.type === 'refund' ? 'refund' : row.payee_type}`}>
            <i aria-hidden="true" />
            {typeLabel(row)} · {refLabel(row)}
          </span>
          <button ref={closeRef} type="button" className="fx-panel-x" onClick={onClose} aria-label="Close">×</button>
        </div>

        <h2>{row.payee_name}</h2>
        <p className="fx-panel-meta">Asked by {mine ? 'you' : who(row.requested_by)} · {fmtDate(row.created_at)}</p>

        <div className="fx-panel-amount">
          <span className="fx-big">{money(row.amount, row.currency)}</span>
          <span className={`fx-badge f-${row.status}`}>{STATUS[row.status]}</span>
        </div>

        <ol className="fx-steps" aria-label="Approval progress">
          {steps.map((s) => (
            <li key={s.id} className={`is-${s.state}`}>
              <span className="fx-step-bar" aria-hidden="true"><i className="fx-step-fill" /></span>
              <span className="fx-step-label">
                {(s.state === 'done' || s.state === 'paid') && (
                  <svg className="fx-step-check" width="11" height="11" viewBox="0 0 12 12" fill="none" aria-hidden="true">
                    <path d="M2.2 6.4 4.8 9 9.8 3.2" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                )}
                {s.label}
              </span>
            </li>
          ))}
        </ol>
      </header>

      {(canManage || canDecide) && (
        <section className="fx-decision" aria-label="Your decision">
          <p className="fx-decision-prompt">
            {canManage
              ? `${who(row.requested_by)} named you as their line manager. Approve to send to finance, or reject with a reason.`
              : `Waiting on your finance approval for ${who(row.requested_by)}'s request.`}
          </p>

          {decisionMode !== 'idle' && (
            <div className="fx-decision-reveal">
              <label className="fx-field">
                <span>
                  {decisionMode === 'reject'
                    ? `Reason for ${who(row.requested_by)}`
                    : `Optional note for ${canManage ? 'finance' : who(row.requested_by)}`}
                </span>
                <textarea
                  ref={reasonRef}
                  value={reason}
                  onChange={(e) => { setReason(e.target.value); if (err) setErr(''); }}
                  rows={2}
                  maxLength={1000}
                  placeholder={decisionMode === 'reject' ? 'Say why this cannot be approved…' : 'Add context or instructions…'}
                />
              </label>
            </div>
          )}

          <div className="fx-decision-bar">
            {decisionMode === 'reject' ? (
              <>
                <button
                  type="button"
                  className="tm-btn fx-btn-danger"
                  disabled={busy || !reason.trim()}
                  onClick={() => (reason.trim()
                    ? act({ status: 'rejected', review_note: reason.trim() }, true, 'Request rejected')
                    : setErr('Add a note saying why, then reject.'))}
                >
                  Confirm rejection
                </button>
                <button type="button" className="tm-btn" disabled={busy} onClick={() => { setDecisionMode('idle'); setErr(''); }}>
                  Cancel
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  className="tm-btn tm-btn-dark"
                  disabled={busy}
                  onClick={() => (canManage
                    ? act({ status: 'pending', manager_note: reason.trim() || null }, true, 'Approved and sent to finance')
                    : act({ status: 'approved', review_note: reason.trim() || null }, true, 'Request approved'))}
                >
                  {canManage ? 'Approve, send to finance' : 'Approve'}
                </button>
                <button
                  type="button"
                  className="tm-btn"
                  disabled={busy}
                  onClick={() => { setDecisionMode('reject'); setErr(''); }}
                >
                  Reject
                </button>
                {decisionMode === 'idle' && (
                  <button
                    type="button"
                    className="fx-note-toggle"
                    disabled={busy}
                    onClick={() => setDecisionMode('note')}
                  >
                    + Add note
                  </button>
                )}
              </>
            )}
          </div>
        </section>
      )}

      {row.status === 'manager' && !canManage && (
        <p className="fx-callout">Waiting for {mine ? 'your line manager' : 'the line manager'}, {who(row.line_manager)}, to approve it. Then it goes to finance.</p>
      )}

      {mine && row.status === 'rejected' && (
        <section className="fx-decision fx-decision-rejected">
          <p className="fx-decision-prompt">{answered
            ? `Ready to send it back. ${who(row.reviewed_by)} gets an email with your note and can approve or reject it again.`
            : `${who(row.reviewed_by)} rejected it. Answer their reason in a note below, then ask them to review it again.`}</p>
          <div className="fx-decision-bar">
            <button type="button" className="tm-btn tm-btn-dark" disabled={busy || !answered} onClick={askAgain}>{busy ? 'Sending…' : 'Ask for review again'}</button>
          </div>
        </section>
      )}
      {access.approve && row.status === 'pending' && mine && <p className="fx-callout">This is your own request, so another approver has to approve it.</p>}
      {!access.approve && row.status === 'pending' && <p className="fx-callout">{row.manager_at ? `Approved by ${who(row.line_manager)}. ` : ''}Waiting for finance to approve it. It can only be paid once it is approved.</p>}
      {!access.pay && row.status === 'approved' && <p className="fx-callout">Approved by {who(row.reviewed_by)}. Waiting for finance to pay it and upload the receipt.</p>}

      {canPay && (
        <section className="fx-decision" aria-label={decisionMode === 'decline' ? 'Decline to pay' : 'Mark as paid'}>
          {decisionMode === 'decline' ? (
            <>
              <p className="fx-decision-prompt">Don't want to pay it? It leaves the To pay list and can't be paid after this. The request and its approval stay on record.</p>
              <div className="fx-decision-reveal">
                <label className="fx-field">
                  <span>Why finance won't pay it</span>
                  <textarea ref={reasonRef} value={reason} onChange={(e) => { setReason(e.target.value); if (err) setErr(''); }} rows={2} maxLength={1000}
                    placeholder={`${who(row.requested_by)} and ${who(row.reviewed_by)} get this by email…`} />
                </label>
              </div>
              <div className="fx-decision-bar">
                <button type="button" className="tm-btn fx-btn-danger" disabled={busy || !reason.trim()}
                  onClick={() => act({ status: 'declined', decline_note: reason.trim() }, true, 'Request declined')}>{busy ? 'Saving…' : 'Decline to pay'}</button>
                <button type="button" className="tm-btn" disabled={busy} onClick={() => { setDecisionMode('idle'); setReason(''); setErr(''); }}>Go back</button>
              </div>
            </>
          ) : (
            <>
              <p className="fx-decision-prompt">Paid it? Attach the transfer receipt and mark it paid. {who(row.requested_by)} gets an email with the receipt, copied to the finance inbox.</p>
              <div className="fx-group">
                <span className="tm-label">Payment receipt</span>
                {(receipts.length > 0 || proof.length > 0) && (
                  <ul className="fx-picked">
                    {proof.map((f) => <li key={f.id}><span>{f.name}</span><small>uploaded</small></li>)}
                    {receipts.map((file, i) => (
                      <li key={i}><span>{file.name}</span><small>{Math.max(1, Math.round(file.size / 1024))} KB</small>
                        <button type="button" aria-label={`Remove ${file.name}`} onClick={() => setReceipts((rs) => rs.filter((_, j) => j !== i))}>×</button></li>
                    ))}
                  </ul>
                )}
                <label className="fx-drop fx-drop-sm">
                  <input type="file" accept={ACCEPT} multiple onChange={pickReceipts} disabled={busy || receipts.length >= MAX_FILES} />
                  <b>{receipts.length || proof.length ? 'Add more receipts' : 'Add the receipts'}</b><small>{accts.length > 1 ? `One for each transfer, up to ${MAX_FILES}` : `Screenshots or PDFs of the transfer, up to ${MAX_FILES}`}</small>
                </label>
              </div>
              <label className="fx-field"><span>Transfer reference <i>optional</i></span>
                <input value={payRef} onChange={(e) => setPayRef(e.target.value)} maxLength={120} className="fx-money" autoComplete="off" /></label>
              <div className="fx-decision-bar">
                <button type="button" className="tm-btn tm-btn-dark" disabled={busy || (!receipts.length && !proof.length)} onClick={markPaid}>{busy ? 'Saving…' : 'Mark as paid'}</button>
                <button type="button" className="tm-btn" disabled={busy} onClick={() => { setDecisionMode('decline'); setErr(''); }}>Don't pay this</button>
              </div>
            </>
          )}
        </section>
      )}

      {row.status === 'declined' && (
        <p className="fx-callout">Finance declined to pay this, so it's closed.{mine ? ' If you still need it, send a new request.' : ''}</p>
      )}

      {err && <p className="tm-error" role="alert">{err}</p>}
      {resendEvent && (
        <p className="fx-hint fx-resend">
          <button type="button" className="tm-link" disabled={busy} onClick={resend}>Send the email again</button>
          {resent && <span role="status"> {resent}</span>}
        </p>
      )}

      {accts.length > 0 && (
        <section className="fx-payouts" aria-label="Payout accounts">
          <div className="fx-section-head">
            <h3>{accts.length > 1 ? 'Payout accounts' : 'Payout account'}</h3>
            {accts.length > 1 && <span className="fx-section-meta">{accts.length} splits</span>}
          </div>
          <ul className="fx-payout-list">
            {accts.map((a, i) => (
              <li key={i} className="fx-payout-card">
                <div className="fx-payout-top">
                  <strong className="fx-payout-name">{a.account_name}</strong>
                  {accts.length > 1 && <span className="fx-payout-amt">{money(a.amount, row.currency)}</span>}
                </div>
                <div className="fx-payout-sub">
                  <span className="fx-payout-bank">
                    {a.bank_name}
                    {a.account_number && <span className="fx-payout-num"> · {a.account_number}</span>}
                  </span>
                  {a.account_number && (
                    <button
                      type="button"
                      className={`fx-copy-btn${copied === i ? ' is-copied' : ''}`}
                      onClick={() => copyAccount(a.account_number, i)}
                    >
                      {copied === i ? 'Copied' : 'Copy'}
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="tm-answers" aria-label="Details">
        <h3>Details</h3>
        <dl>
          <div><dt>{row.type === 'refund' ? 'What they paid for' : 'What it is for'}</dt><dd>{row.purpose}</dd></div>
          {row.project && <div><dt>Project</dt><dd>{row.project}</dd></div>}
          {row.needed_by && (
            <div>
              <dt>Needed by</dt>
              <dd>
                {fmtDay(row.needed_by)}
                {overdue(row) && <span className="fx-overdue-pill">Overdue</span>}
              </dd>
            </div>
          )}
          {row.line_manager && <div><dt>Line manager</dt><dd>{who(row.line_manager)}{row.manager_at ? `, approved ${fmtDate(row.manager_at)}` : row.status === 'manager' ? ', not approved yet' : ''}{row.manager_note ? <><br />“{row.manager_note}”</> : ''}</dd></div>}
          {row.reviewed_by && <div><dt>{row.status === 'rejected' ? 'Rejected by' : 'Approved by'}</dt><dd>{who(row.reviewed_by)}, {fmtDate(row.reviewed_at)}{row.review_note ? <><br />“{row.review_note}”</> : ''}</dd></div>}
          {row.reopened_at && <div><dt>Review asked again</dt><dd>{fmtDate(row.reopened_at)}, after {who(row.reopened_from)} rejected it</dd></div>}
          {row.declined_at && <div><dt>Declined by</dt><dd>{who(row.declined_by)}, {fmtDate(row.declined_at)}<br />“{row.decline_note}”</dd></div>}
          {row.paid_at && <div><dt>Paid</dt><dd>{fmtDate(row.paid_at)} by {who(row.paid_by)}{row.payment_ref ? `, ref ${row.payment_ref}` : ''}</dd></div>}
        </dl>
      </section>

      <section aria-label="Evidence">
        <div className="fx-section-head">
          <h3>Evidence</h3>
          {evidence.length > 0 && <span className="fx-section-meta">{evidence.length} {evidence.length === 1 ? 'file' : 'files'}</span>}
        </div>
        {files === null ? <p className="tm-meta">Loading…</p> : (
          <>
            {evidence.length ? <FileGrid files={evidence} /> : <p className="tm-meta">No files attached.</p>}
            {canAddEvidence && !['paid', 'declined'].includes(row.status) && (
              <label className="tm-btn fx-file-btn fx-add">Add a file<input type="file" accept={ACCEPT} multiple onChange={(e) => upload(e, 'evidence')} disabled={busy} /></label>
            )}
          </>
        )}
      </section>

      {proof.length > 0 && (
        <section aria-label="Proof of payment">
          <div className="fx-section-head">
            <h3>Proof of payment</h3>
            <span className="fx-section-meta">{proof.length} {proof.length === 1 ? 'receipt' : 'receipts'}</span>
          </div>
          <FileGrid files={proof} />
        </section>
      )}

      <section className="tm-notes" aria-label="Notes and activity">
        <h3>Notes and activity</h3>
        {notes === null ? <p className="tm-meta">Loading…</p> : (
          <ol>
            <li className="ev"><p>Asked for {money(row.amount, row.currency)}</p><small>{who(row.requested_by)} · {fmtDate(row.created_at)}</small></li>
            {notes.map((n) => (
              <li key={n.id} className={n.kind === 'event' ? 'ev' : ''}>
                <p>{n.body}</p>
                <small>{who(n.author)} · {fmtDate(n.created_at)}
                  {n.kind === 'note' && n.author === me.email && (
                    <button type="button" className="tm-link" onClick={async () => { await api.requests.removeNote(n.id); loadNotes(); }}>Delete</button>
                  )}
                </small>
              </li>
            ))}
          </ol>
        )}
        <form onSubmit={addNote} className="tm-compose">
          <textarea value={draft} onChange={(e) => setDraft(e.target.value)} placeholder={!mine ? `Ask ${who(row.requested_by)} a question or leave a note…` : 'Add a note for finance…'} rows={2} maxLength={5000} aria-label="Add a note"
            onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) addNote(e); }} />
          <button className="tm-btn tm-btn-dark" type="submit" disabled={busy || !draft.trim()}>Add note</button>
        </form>
      </section>

      {mine && ['manager', 'pending'].includes(row.status) && (
        <HoldButton
          label="Cancel request"
          holdingLabel="Keep holding to cancel…"
          disabled={busy}
          onConfirm={() => act({ status: 'cancelled' }, false, 'Request cancelled')}
        />
      )}
    </aside>
  );
}

function FileGrid({ files }) {
  return (
    <ul className="fx-files">
      {files.map((f) => {
        const img = (f.mime || '').startsWith('image/') && !/hei[cf]/.test(f.mime);
        return (
          <li key={f.id}>
            <a href={f.url} target="_blank" rel="noreferrer" title={`Open ${f.name}`}>
              {img ? <img src={f.url} alt="" loading="lazy" /> : <span className="fx-doc">{(f.name.split('.').pop() || 'file').toUpperCase().slice(0, 4)}</span>}
              <small>{f.name}</small>
            </a>
          </li>
        );
      })}
    </ul>
  );
}
