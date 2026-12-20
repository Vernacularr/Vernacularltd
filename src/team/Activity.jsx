// Activity log: everything people did in the dashboard, written by the database and readable by
// approvers only. Entries can't be edited or deleted by anyone.
import { useEffect, useMemo, useState } from 'react';
import { who, initialOf } from './shared.js';

const AREAS = [['all', 'Everything'], ['request', 'Payment requests'], ['invoice', 'Invoices'], ['access', 'Access'], ['enquiry', 'Enquiries']];
const TAG = {
  requested: ['Requested', 'f-manager'], manager_approved: ['Line manager approved', 'f-pending'], reopened: ['Review asked again', 'f-manager'], approved: ['Approved', 'f-approved'], rejected: ['Rejected', 'f-rejected'], paid: ['Paid', 'f-paid'],
  cancelled: ['Cancelled', 'f-cancelled'], edited: ['Changed', 'i-late'], file_added: ['File', ''], note: ['Note', ''],
  invoice_created: ['Created', ''], invoice_edited: ['Edited', ''], invoice_sent: ['Sent', 'i-sent'], invoice_paid: ['Paid', 'f-paid'],
  invoice_void: ['Void', 'f-cancelled'], invoice_draft: ['Draft', ''], invoice_deleted: ['Deleted', 'f-rejected'], invoice_downloaded: ['Downloaded', 'i-sent'],
  access_added: ['Access given', 'f-approved'], access_changed: ['Access changed', 'f-pending'], access_removed: ['Access removed', 'f-rejected'],
  enquiry_received: ['Received', ''], enquiry_status: ['Status', ''], enquiry_assigned: ['Assigned', ''], enquiry_deleted: ['Deleted', 'f-rejected'],
};
const GONE = ['invoice_deleted', 'enquiry_deleted'];
const time = (iso) => new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
function dayLabel(iso) {
  const d = new Date(iso), t = new Date();
  const key = (x) => x.toDateString();
  if (key(d) === key(t)) return 'Today';
  t.setDate(t.getDate() - 1);
  if (key(d) === key(t)) return 'Yesterday';
  return d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
}
const actorName = (a) => (a === 'website' ? 'Website' : who(a));

function toCsv(rows) {
  const cell = (v) => { const s = v == null ? '' : String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const head = ['When', 'Who', 'Area', 'Action', 'Item', 'What happened'];
  return '﻿' + [head, ...rows.map((r) => [new Date(r.at).toLocaleString('en-GB'), r.actor, r.area, TAG[r.action]?.[0] || r.action, r.subject, r.summary])]
    .map((l) => l.map(cell).join(',')).join('\r\n');
}

export default function Activity({ api, menuButton, onOpen }) {
  const [rows, setRows] = useState(null);
  const [error, setError] = useState('');
  const [more, setMore] = useState(false);
  const [area, setArea] = useState('all');
  const [actor, setActor] = useState('anyone');
  const [q, setQ] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');

  const load = async (older) => {
    try {
      const page = await api.audit.list(older ? rows[rows.length - 1].id : null, 300);
      setRows((rs) => (older ? [...rs, ...page] : page));
      setMore(page.length === 300);
      setError('');
    } catch (e) { setError(e.message); }
  };
  useEffect(() => { load(false); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const actors = useMemo(() => [...new Set((rows || []).map((r) => r.actor))].sort(), [rows]);
  const shown = useMemo(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    return (rows || []).filter((r) => {
      if (area !== 'all' && r.area !== area) return false;
      if (actor !== 'anyone' && r.actor !== actor) return false;
      const day = r.at.slice(0, 10);
      if (from && day < from) return false;
      if (to && day > to) return false;
      const hay = [r.actor, r.subject, r.summary, TAG[r.action]?.[0]].join(' ').toLowerCase();
      return words.every((w) => hay.includes(w));
    });
  }, [rows, area, actor, q, from, to]);

  const groups = [];
  for (const r of shown) {
    const label = dayLabel(r.at);
    if (groups[groups.length - 1]?.label !== label) groups.push({ label, items: [] });
    groups[groups.length - 1].items.push(r);
  }
  const exportCsv = () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([toCsv(shown)], { type: 'text/csv;charset=utf-8' }));
    a.download = `vernacular-activity-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  const target = { request: 'requests', invoice: 'invoices', enquiry: 'enquiries' };

  return (
    <main className="tm-main">
      <header className="tm-head">
        {menuButton}
        <h1>Activity log</h1>
        <span className="tm-count">{rows ? `${shown.length} ${shown.length === 1 ? 'entry' : 'entries'}` : ''}</span>
        <div className="tm-head-actions">
          <button type="button" className="tm-btn" onClick={() => load(false)}>Refresh</button>
          <button type="button" className="tm-btn tm-btn-dark" onClick={exportCsv} disabled={!shown.length}>Export CSV</button>
        </div>
      </header>
      <p className="ac-intro">Every request, approval, payment, invoice, access change and enquiry change, with who did it. Entries can't be edited or deleted.</p>

      <div className="tm-filters">
        <input className="tm-search" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search names, references, amounts…" aria-label="Search the log" />
        <div className="tm-chips" role="group" aria-label="Area">
          {AREAS.map(([k, label]) => (
            <button key={k} type="button" className={`tm-chip${area === k ? ' on' : ''}`} aria-pressed={area === k} onClick={() => setArea(k)}>{label}</button>
          ))}
        </div>
        <label className="tm-owner"><span>Who</span>
          <select value={actor} onChange={(e) => setActor(e.target.value)}>
            <option value="anyone">Anyone</option>
            {actors.map((a) => <option key={a} value={a}>{actorName(a)}</option>)}
          </select>
        </label>
        <label className="tm-owner"><span>From</span><input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="ac-date" /></label>
        <label className="tm-owner"><span>To</span><input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="ac-date" /></label>
      </div>

      {error && <p className="tm-error" role="alert">Couldn't load the log: {error}</p>}
      {!rows && !error && <p className="tm-empty">Loading…</p>}
      {rows && !shown.length && <p className="tm-empty">{rows.length ? 'Nothing matches these filters.' : 'Nothing has happened yet. Actions appear here as soon as people use the dashboard.'}</p>}

      {groups.map((g) => (
        <section key={g.label} className="ac-day" aria-label={g.label}>
          <h2>{g.label}</h2>
          <ol className="ac-list">
            {g.items.map((r) => {
              const [tag, cls] = TAG[r.action] || [r.action, ''];
              const canOpen = target[r.area] && r.subject_id && !GONE.includes(r.action);
              return (
                <li key={r.id}>
                  <time dateTime={r.at} title={new Date(r.at).toLocaleString('en-GB')}>{time(r.at)}</time>
                  <span className={`ac-who${r.actor === 'website' ? ' web' : ''}`} aria-hidden="true">{initialOf(actorName(r.actor))}</span>
                  <div className="ac-body">
                    <p><b title={r.actor}>{actorName(r.actor)}</b> <span className={`tm-status ${cls}`}>{tag}</span></p>
                    <p className="ac-sum">{r.summary}</p>
                    {r.subject && (canOpen
                      ? <button type="button" className="tm-link ac-subject" onClick={() => onOpen(target[r.area], r.subject_id)}>{r.subject}</button>
                      : <span className="ac-subject">{r.subject}</span>)}
                  </div>
                </li>
              );
            })}
          </ol>
        </section>
      ))}
      {more && <button type="button" className="tm-btn ac-more" onClick={() => load(true)}>Load older entries</button>}
    </main>
  );
}
