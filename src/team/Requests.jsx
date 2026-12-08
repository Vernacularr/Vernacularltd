// Money requests: anyone on the team asks for a payment (vendor, influencer, other) or a refund of
// money they spent, with receipts or invoices as evidence. Finance reviews, approves or rejects,
// then marks it paid. Everything is logged on the request.
import { useEffect, useMemo, useRef, useState } from 'react';
import { CURRENCIES, money, fmtDate, fmtDay, ago, who, useUrlId } from './shared.js';

const STATUS = { pending: 'Pending', approved: 'Approved', rejected: 'Rejected', paid: 'Paid', cancelled: 'Cancelled' };
const PAYEE = { vendor: 'Vendor', influencer: 'Influencer', other: 'Other' };
const typeLabel = (r) => (r.type === 'refund' ? 'Refund' : `${PAYEE[r.payee_type] || 'Other'} payment`);
const refLabel = (r) => `R-${String(r.ref).padStart(4, '0')}`;
const MAX_FILE = 10 * 1024 * 1024;
const ACCEPT = 'image/jpeg,image/png,image/webp,image/heic,image/heif,application/pdf';

const FINANCE_FILTERS = [['review', 'Needs approval'], ['topay', 'To pay'], ['paid', 'Paid'], ['rejected', 'Rejected'], ['mine', 'My requests'], ['all', 'All']];
const STAFF_FILTERS = [['open', 'Open'], ['paid', 'Paid'], ['rejected', 'Rejected'], ['all', 'All']];

function totalsByCurrency(list) {
  const t = {};
  for (const r of list) t[r.currency] = (t[r.currency] || 0) + Number(r.amount);
  return Object.entries(t).map(([c, v]) => money(v, c)).join(' + ');
}

// how many requests are waiting on this person: approvers approve pending ones (not their own),
// finance pays approved ones, everyone else is waiting on their own pending requests
export const waitingOn = (rows, a, me) => rows.filter((r) => (a.approve && r.status === 'pending' && r.requested_by !== me)
  || (a.pay && r.status === 'approved') || (!a.approve && !a.pay && r.status === 'pending')).length;

export default function Requests({ api, me, access, admin, onCount, menuButton }) {
  const finance = access.approve || access.pay; // both see every request
  const firstFilter = access.approve ? 'review' : access.pay ? 'topay' : 'open';
  const [rows, setRows] = useState(null);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState(firstFilter);
  const [q, setQ] = useState('');
  const [openId, setOpenId] = useUrlId();
  const [creating, setCreating] = useState(false);
  const [approvers, setApprovers] = useState(false);

  const load = async () => {
    try { setRows(await api.requests.list()); setError(''); } catch (e) { setError(e.message); }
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
        review: r.status === 'pending', topay: r.status === 'approved', paid: r.status === 'paid', rejected: r.status === 'rejected',
        mine: r.requested_by === me.email, open: r.status === 'pending' || r.status === 'approved', all: true,
      }[filter];
      if (!ok) return false;
      if (words.length) {
        const hay = [refLabel(r), r.payee_name, r.purpose, r.project, r.requested_by, typeLabel(r), r.account_name, r.bank_name].join(' ').toLowerCase();
        if (!words.every((w) => hay.includes(w))) return false;
      }
      return true;
    });
  }, [rows, filter, q, me.email]);

  const pending = (rows || []).filter((r) => r.status === 'pending');
  const toPay = (rows || []).filter((r) => r.status === 'approved');
  const open = rows?.find((r) => r.id === openId);
  const patchRow = (next) => setRows((rs) => rs.map((r) => (r.id === next.id ? next : r)));
  const filters = finance ? FINANCE_FILTERS : STAFF_FILTERS;

  return (
    <>
      <main className="tm-main">
        <header className="tm-head">
          {menuButton}
          <h1>{finance ? 'Money requests' : 'My requests'}</h1>
          <span className="tm-count">{rows ? `${shown.length} of ${rows.length}` : ''}</span>
          <div className="tm-head-actions">
            {(access.approve || admin) && <button type="button" className="tm-btn" onClick={() => { setApprovers(true); setCreating(false); setOpenId(null); }}>Finance access</button>}
            <button type="button" className="tm-btn tm-btn-dark" onClick={() => { setCreating(true); setApprovers(false); setOpenId(null); }}>New request</button>
          </div>
        </header>

        {finance && rows && (pending.length > 0 || toPay.length > 0) && (
          <div className="fx-sums">
            {pending.length > 0 && <p><b>{totalsByCurrency(pending)}</b> waiting for approval ({pending.length})</p>}
            {toPay.length > 0 && <p><b>{totalsByCurrency(toPay)}</b> approved, not paid yet ({toPay.length})</p>}
          </div>
        )}

        <div className="tm-filters">
          <input className="tm-search" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search payee, purpose, project, reference…" aria-label="Search requests" />
          <div className="tm-chips" role="group" aria-label="Show">
            {filters.map(([k, label]) => (
              <button key={k} type="button" className={`tm-chip${filter === k ? ' on' : ''}`} aria-pressed={filter === k} onClick={() => setFilter(k)}>{label}</button>
            ))}
          </div>
        </div>

        {error && <p className="tm-error" role="alert">Couldn't load requests: {error}</p>}
        {!rows && !error && <p className="tm-empty">Loading requests…</p>}
        {rows && !shown.length && (
          <div className="tm-empty">
            <p>{rows.length ? 'Nothing here right now.' : 'No requests yet. Ask for a payment or a refund and an approver will review it.'}</p>
            {!rows.length && <button type="button" className="tm-btn tm-btn-dark" onClick={() => setCreating(true)}>New request</button>}
          </div>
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
                  {finance && <th scope="col">Asked by</th>}
                  <th scope="col">Status</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((r) => (
                  <tr key={r.id} className={`${r.id === openId ? 'on' : ''}${r.status === 'pending' ? ' is-new' : ''}`} onClick={() => { setOpenId(r.id); setCreating(false); setApprovers(false); }}>
                    <td className="tm-when" title={fmtDate(r.created_at)}>{ago(r.created_at)}<small>{refLabel(r)}</small></td>
                    <td className="tm-name">
                      <button type="button" onClick={(e) => { e.stopPropagation(); setOpenId(r.id); setCreating(false); setApprovers(false); }}>{r.payee_name}</button>
                      <small><span className={`tm-kind t-${r.type === 'refund' ? 'refund' : r.payee_type}`}>{typeLabel(r)}</span></small>
                    </td>
                    <td className="tm-about"><span>{r.purpose}</span></td>
                    <td className="fx-num fx-amt">{money(r.amount, r.currency)}</td>
                    {finance && <td className="tm-own">{who(r.requested_by)}</td>}
                    <td><span className={`tm-status f-${r.status}`}>{STATUS[r.status]}</span>{overdue(r) && <small className="fx-late">Needed {fmtDay(r.needed_by)}</small>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </main>

      {creating && <NewRequest api={api} me={me} onClose={() => setCreating(false)} onCreated={(r) => { setRows((rs) => [r, ...(rs || [])]); setCreating(false); setOpenId(r.id); }} />}
      {approvers && <Approvers api={api} me={me} onClose={() => setApprovers(false)} />}
      {open && !creating && !approvers && <RequestPanel key={open.id} api={api} row={open} me={me} access={access} onChange={patchRow} onClose={() => setOpenId(null)} />}
    </>
  );
}

const overdue = (r) => r.needed_by && ['pending', 'approved'].includes(r.status) && r.needed_by < new Date().toISOString().slice(0, 10);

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
function NewRequest({ api, me, onClose, onCreated }) {
  const myName = me.user_metadata?.full_name || '';
  const [f, setF] = useState({ type: 'payment', payee_type: 'influencer', payee_name: '', amount: '', currency: 'NGN', purpose: '', project: '', needed_by: '', bank_name: '', account_name: '', account_number: '' });
  const [files, setFiles] = useState([]);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const closeRef = usePanelKeys(onClose);
  const set = (k) => (e) => setF((o) => ({ ...o, [k]: e.target.value }));
  const refund = f.type === 'refund';

  const addFiles = (e) => {
    const list = [...e.target.files];
    e.target.value = '';
    const problem = checkFiles(list);
    if (problem) { setErr(problem); return; }
    setErr('');
    setFiles((fs) => [...fs, ...list].slice(0, 10));
  };

  const submit = async (e) => {
    e.preventDefault();
    const amount = Number(String(f.amount).replace(/[^\d.]/g, ''));
    if (!(amount > 0)) return setErr('Enter the amount.');
    if (refund && !files.length) return setErr('Attach the receipt for what you paid, so finance can check it.');
    setBusy(true); setErr('');
    let row;
    try {
      row = await api.requests.create({
        type: f.type, payee_type: refund ? 'staff' : f.payee_type, payee_name: (refund ? f.payee_name || myName || who(me.email) : f.payee_name).trim(),
        amount, currency: f.currency, purpose: f.purpose.trim(), project: f.project.trim() || null, needed_by: f.needed_by || null,
        bank_name: f.bank_name.trim(), account_name: f.account_name.trim(), account_number: f.account_number.replace(/\s+/g, ''), requested_by: me.email,
      });
    } catch (e2) { setErr(e2.message); setBusy(false); return; }
    const failed = [];
    for (const file of files) { try { await api.requests.upload(row.id, file, 'evidence'); } catch { failed.push(file.name); } }
    api.notify('submitted', row.id).catch(() => {});
    setBusy(false);
    if (failed.length) window.alert(`Your request was sent, but ${failed.join(', ')} didn't upload. Open the request and add ${failed.length > 1 ? 'them' : 'it'} again.`);
    onCreated(row);
  };

  return (
    <aside className="tm-panel" aria-label="New money request">
      <div className="tm-panel-head">
        <div><h2>New request</h2><p>Finance gets an email and reviews it.</p></div>
        <button ref={closeRef} type="button" className="tm-x" onClick={onClose} aria-label="Close">×</button>
      </div>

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
          <label className="fx-field"><span>{f.payee_type === 'influencer' ? 'Influencer name' : f.payee_type === 'vendor' ? 'Vendor or company name' : 'Pay to'}</span>
            <input value={f.payee_name} onChange={set('payee_name')} required maxLength={200} autoComplete="off" /></label>
        )}

        <div className="fx-row">
          <label className="fx-field fx-cur"><span>Currency</span>
            <select value={f.currency} onChange={set('currency')}>{Object.entries(CURRENCIES).map(([c, s]) => <option key={c} value={c}>{s} {c}</option>)}</select></label>
          <label className="fx-field fx-grow"><span>Amount</span>
            <input value={f.amount} onChange={set('amount')} inputMode="decimal" required placeholder="0.00" className="fx-money" /></label>
        </div>

        <label className="fx-field"><span>{refund ? 'What did you pay for?' : 'What is it for?'}</span>
          <textarea value={f.purpose} onChange={set('purpose')} required maxLength={2000} rows={3}
            placeholder={refund ? 'e.g. Uber to the GlowCo shoot and back' : 'e.g. 2 TikToks for the Acme launch, first half of the fee'} /></label>

        <div className="fx-row">
          <label className="fx-field fx-grow"><span>Project or campaign <i>optional</i></span><input value={f.project} onChange={set('project')} maxLength={200} /></label>
          <label className="fx-field"><span>Needed by <i>optional</i></span><input type="date" value={f.needed_by} onChange={set('needed_by')} /></label>
        </div>

        <fieldset className="fx-group">
          <legend className="tm-label">{refund ? 'Your bank details' : 'Their bank details'}</legend>
          <label className="fx-field"><span>Bank</span><input value={f.bank_name} onChange={set('bank_name')} required maxLength={120} /></label>
          <div className="fx-row">
            <label className="fx-field fx-grow"><span>Account name</span><input value={f.account_name} onChange={set('account_name')} required maxLength={200} /></label>
            <label className="fx-field fx-grow"><span>Account number</span><input value={f.account_number} onChange={set('account_number')} required inputMode="numeric" maxLength={34} className="fx-money" /></label>
          </div>
        </fieldset>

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
            <input type="file" accept={ACCEPT} multiple onChange={addFiles} />
            <b>Add photos or PDFs</b><small>Up to 10 MB each. On a phone you can take a photo.</small>
          </label>
        </fieldset>

        {err && <p className="tm-error" role="alert">{err}</p>}
        <button className="tm-btn tm-btn-dark fx-submit" type="submit" disabled={busy}>{busy ? 'Sending…' : 'Send for approval'}</button>
      </form>
    </aside>
  );
}

// ── One request ─────────────────────────────────────────────────────────────────────────────
function RequestPanel({ api, row, me, access, onChange, onClose }) {
  const finance = access.approve || access.pay;
  const [notes, setNotes] = useState(null);
  const [files, setFiles] = useState(null);
  const [draft, setDraft] = useState('');
  const [reason, setReason] = useState('');
  const [payRef, setPayRef] = useState('');
  const [receipts, setReceipts] = useState([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [copied, setCopied] = useState(false);
  const closeRef = usePanelKeys(onClose);

  const loadNotes = () => api.requests.notes(row.id).then(setNotes).catch((e) => setErr(e.message));
  const loadFiles = () => api.requests.files(row.id).then(setFiles).catch((e) => setErr(e.message));
  useEffect(() => { loadNotes(); loadFiles(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const mine = row.requested_by === me.email;
  const canDecide = access.approve && row.status === 'pending' && !mine; // approvers approve or reject
  const canPay = access.pay && row.status === 'approved'; // only finance pays, and only once it is approved
  const canAddEvidence = (mine && row.status === 'pending') || finance;

  const act = async (patch, email) => {
    setBusy(true); setErr('');
    try {
      const next = await api.requests.update(row.id, patch);
      onChange(next);
      await loadNotes();
      if (email) api.notify('decided', row.id).catch(() => {});
      setReason('');
    } catch (e) { setErr(e.message); }
    setBusy(false);
  };
  const upload = async (e, kind) => {
    const list = [...e.target.files];
    e.target.value = '';
    const problem = checkFiles(list);
    if (problem) { setErr(problem); return; }
    setBusy(true); setErr('');
    try { for (const file of list) await api.requests.upload(row.id, file, kind); await loadFiles(); } catch (e2) { setErr(e2.message); }
    setBusy(false);
  };
  const pickReceipts = (e) => {
    const list = [...e.target.files];
    e.target.value = '';
    const problem = checkFiles(list);
    if (problem) { setErr(problem); return; }
    setErr('');
    setReceipts((rs) => [...rs, ...list].slice(0, 5));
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
    await act({ status: 'paid', payment_ref: payRef.trim() || null }, true);
  };
  const addNote = async (e) => {
    e.preventDefault();
    const body = draft.trim();
    if (!body) return;
    setBusy(true); setErr('');
    try { await api.requests.addNote(row.id, body, me.email); setDraft(''); await loadNotes(); } catch (e2) { setErr(e2.message); }
    setBusy(false);
  };
  const copyAccount = async () => {
    try { await navigator.clipboard.writeText(row.account_number); setCopied(true); setTimeout(() => setCopied(false), 1500); } catch { /* clipboard blocked */ }
  };

  const evidence = (files || []).filter((f) => f.kind === 'evidence');
  const proof = (files || []).filter((f) => f.kind === 'proof');

  return (
    <aside className="tm-panel" aria-label={`Request ${refLabel(row)}`}>
      <div className="tm-panel-head">
        <div>
          <span className={`tm-kind t-${row.type === 'refund' ? 'refund' : row.payee_type}`}>{typeLabel(row)}</span>
          <h2>{row.payee_name}</h2>
          <p>{refLabel(row)} · asked by {mine ? 'you' : who(row.requested_by)} · {fmtDate(row.created_at)}</p>
        </div>
        <button ref={closeRef} type="button" className="tm-x" onClick={onClose} aria-label="Close">×</button>
      </div>

      <div className="fx-hero">
        <span className="fx-big">{money(row.amount, row.currency)}</span>
        <span className={`tm-status f-${row.status}`}>{STATUS[row.status]}</span>
      </div>

      {canDecide && (
        <div className="fx-decide">
          <label className="fx-field"><span>Note to {who(row.requested_by)} <i>needed if you reject</i></span>
            <textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={2} maxLength={1000} /></label>
          <div className="tm-actions">
            <button type="button" className="tm-btn tm-btn-dark" disabled={busy} onClick={() => act({ status: 'approved', review_note: reason.trim() || null }, true)}>Approve</button>
            <button type="button" className="tm-btn" disabled={busy} onClick={() => (reason.trim() ? act({ status: 'rejected', review_note: reason.trim() }, true) : setErr('Add a note saying why, then reject.'))}>Reject</button>
          </div>
        </div>
      )}
      {access.approve && row.status === 'pending' && mine && <p className="fx-hint">This is your own request, so another approver has to approve it.</p>}
      {!access.approve && row.status === 'pending' && <p className="fx-hint">Waiting for an approver. Finance can only pay it once it is approved.</p>}
      {!access.pay && row.status === 'approved' && <p className="fx-hint">Approved by {who(row.reviewed_by)}. Waiting for finance to pay it and upload the receipt.</p>}

      {canPay && (
        <div className="fx-decide">
          <p className="fx-step">Paid it? Attach the transfer receipt and mark it paid. {who(row.requested_by)} gets an email with the receipt, copied to the finance inbox.</p>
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
              <input type="file" accept={ACCEPT} multiple onChange={pickReceipts} disabled={busy} />
              <b>{receipts.length || proof.length ? 'Add another file' : 'Add the receipt'}</b><small>Screenshot or PDF of the transfer</small>
            </label>
          </div>
          <label className="fx-field"><span>Transfer reference <i>optional</i></span>
            <input value={payRef} onChange={(e) => setPayRef(e.target.value)} maxLength={120} className="fx-money" /></label>
          <div className="tm-actions">
            <button type="button" className="tm-btn tm-btn-dark" disabled={busy || (!receipts.length && !proof.length)} onClick={markPaid}>{busy ? 'Saving…' : 'Mark as paid'}</button>
          </div>
        </div>
      )}

      {err && <p className="tm-error" role="alert">{err}</p>}

      <section className="tm-answers" aria-label="Details">
        <h3>Details</h3>
        <dl>
          <div><dt>{row.type === 'refund' ? 'What they paid for' : 'What it is for'}</dt><dd>{row.purpose}</dd></div>
          {row.project && <div><dt>Project</dt><dd>{row.project}</dd></div>}
          {row.needed_by && <div><dt>Needed by</dt><dd>{fmtDay(row.needed_by)}{overdue(row) ? ' (overdue)' : ''}</dd></div>}
          {(row.bank_name || row.account_number) && (
            <div><dt>Pay to</dt>
              <dd className="fx-bank">
                <span>{row.account_name}</span>
                <span>{row.bank_name}</span>
                {row.account_number && <span className="fx-acct">{row.account_number}<button type="button" className="tm-link" onClick={copyAccount}>{copied ? 'Copied' : 'Copy'}</button></span>}
              </dd>
            </div>
          )}
          {row.reviewed_by && <div><dt>{row.status === 'rejected' ? 'Rejected by' : 'Approved by'}</dt><dd>{who(row.reviewed_by)}, {fmtDate(row.reviewed_at)}{row.review_note ? <><br />“{row.review_note}”</> : ''}</dd></div>}
          {row.paid_at && <div><dt>Paid</dt><dd>{fmtDate(row.paid_at)} by {who(row.paid_by)}{row.payment_ref ? `, ref ${row.payment_ref}` : ''}</dd></div>}
        </dl>
      </section>

      <section aria-label="Evidence">
        <h3>Evidence</h3>
        {files === null ? <p className="tm-meta">Loading…</p> : (
          <>
            {evidence.length ? <FileGrid files={evidence} /> : <p className="tm-meta">No files attached.</p>}
            {canAddEvidence && row.status !== 'paid' && (
              <label className="tm-btn fx-file-btn fx-add">Add a file<input type="file" accept={ACCEPT} multiple onChange={(e) => upload(e, 'evidence')} disabled={busy} /></label>
            )}
          </>
        )}
      </section>

      {proof.length > 0 && (
        <section aria-label="Proof of payment">
          <h3>Proof of payment</h3>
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
          <textarea value={draft} onChange={(e) => setDraft(e.target.value)} placeholder={finance && !mine ? `Ask ${who(row.requested_by)} a question or leave a note…` : 'Add a note for finance…'} rows={2} maxLength={5000} aria-label="Add a note"
            onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) addNote(e); }} />
          <button className="tm-btn tm-btn-dark" type="submit" disabled={busy || !draft.trim()}>Add note</button>
        </form>
      </section>

      {mine && row.status === 'pending' && (
        <button type="button" className="tm-delete" disabled={busy}
          onClick={() => { if (window.confirm('Cancel this request? Finance will no longer see it as waiting.')) act({ status: 'cancelled' }); }}>Cancel request</button>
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

// ── Who can use Finance ─────────────────────────────────────────────────────────────────────
const RIGHTS = [
  ['can_request', 'Ask for money', 'Sees Finance and their own requests'],
  ['can_approve', 'Approve', 'Sees every request, approves or rejects, manages access'],
  ['can_pay', 'Pay', 'Finance: sees every request, pays approved ones, uploads the receipt'],
  ['can_invoice', 'Invoices', 'Makes and sees invoices'],
];
function Approvers({ api, me, onClose }) {
  const [list, setList] = useState(null);
  const [members, setMembers] = useState([]);
  const [email, setEmail] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState('');
  const closeRef = usePanelKeys(onClose);
  const load = () => api.access.list().then(setList).catch((e) => setErr(e.message));
  useEffect(() => { load(); api.members().then(setMembers).catch(() => {}); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const add = async (e) => {
    e.preventDefault();
    const v = email.trim().toLowerCase();
    if (!members.some((m) => m.email === v)) { setErr('Add them to the team first (Admin, Team access), then give them Finance access.'); return; }
    if (list?.some((a) => a.email === v)) { setErr('They already have access. Change their boxes below.'); return; }
    setErr('');
    try { await api.access.add(v); setEmail(''); load(); } catch (e2) { setErr(e2.message); }
  };
  const toggle = async (a, key) => {
    setBusy(a.email + key); setErr('');
    const patch = { [key]: !a[key] };
    if ((key === 'can_approve' || key === 'can_pay') && !a[key]) patch.can_request = true; // approvers and finance can always ask too
    try { const next = await api.access.update(a.email, patch); setList((l) => l.map((x) => (x.email === a.email ? next : x))); } catch (e) { setErr(e.message); }
    setBusy('');
  };
  const remove = async (a) => {
    if (!window.confirm(`Remove ${a.email} from Finance? They won't see the Finance section any more.`)) return;
    setErr('');
    try { await api.access.remove(a.email); load(); } catch (e) { setErr(e.message); }
  };
  const approvers = (list || []).filter((a) => a.can_approve).length;
  const payers = (list || []).filter((a) => a.can_pay).length;
  const others = members.filter((m) => !list?.some((a) => a.email === m.email));

  return (
    <aside className="tm-panel" aria-label="Finance access">
      <div className="tm-panel-head">
        <div><h2>Finance access</h2><p>Only the people listed here see Finance. Everyone else on the team just sees enquiries. Approvers and team admins can change this.</p></div>
        <button ref={closeRef} type="button" className="tm-x" onClick={onClose} aria-label="Close">×</button>
      </div>

      <form className="fx-row fx-add-person" onSubmit={add}>
        <input value={email} onChange={(e) => setEmail(e.target.value)} list="fx-members" type="email" placeholder="Pick someone on the team" aria-label="Give someone access" />
        <datalist id="fx-members">{others.map((m) => <option key={m.email} value={m.email}>{m.name}</option>)}</datalist>
        <button className="tm-btn tm-btn-dark" type="submit" disabled={!email.trim()}>Give access</button>
      </form>
      {err && <p className="tm-error" role="alert">{err}</p>}

      {list === null ? <p className="tm-meta">Loading…</p> : (
        <ul className="fx-access">
          {list.map((a) => (
            <li key={a.email}>
              <div className="fx-access-who">
                <b>{who(a.email)}{a.email === me.email ? ' (you)' : ''}</b><small>{a.email}</small>
                <button type="button" className="tm-link" onClick={() => remove(a)}>Remove</button>
              </div>
              <div className="fx-rights">
                {RIGHTS.map(([k, label, hint]) => {
                  const locked = k === 'can_request' && (a.can_approve || a.can_pay);
                  return (
                    <label key={k} className={a[k] || locked ? 'on' : ''} title={locked ? 'Approvers and finance can always ask for money' : hint}>
                      <input type="checkbox" checked={!!(a[k] || locked)} disabled={locked || busy === a.email + k} onChange={() => toggle(a, k)} />
                      <span>{label}</span>
                    </label>
                  );
                })}
              </div>
            </li>
          ))}
        </ul>
      )}
      {approvers === 1 && <p className="fx-hint">With one approver, their own requests can't be approved. Tick "Approve" for a second person.</p>}
      {list && payers === 0 && <p className="fx-hint">Nobody can pay approved requests yet. Tick "Pay" for the person in finance.</p>}
      <dl className="fx-legend">
        {RIGHTS.map(([k, label, hint]) => <div key={k}><dt>{label}</dt><dd>{hint}</dd></div>)}
      </dl>
    </aside>
  );
}
