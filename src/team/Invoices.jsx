// Invoices: made from the Vernacular invoice template (alabaster sheet, orange band, black totals),
// saved to the database, numbered VN-YYYY-NNN, and downloaded as an A4 PDF through the print dialog.
import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { CURRENCIES, money, fmtNum, num, fmtDay, today, addDays, ago, who, useUrlId, onlyAmount, onlyDigits } from './shared.js';
import { SearchIcon } from './Filters.jsx';
import { ChromeEmblem, EmptyState, SlidingTabs } from './BrandArt.jsx';
import wordmark from './wordmark.svg';
import './invoice.css';

const STATUS = { draft: 'Draft', sent: 'Sent', paid: 'Paid', void: 'Void' };
const FILTERS = [['open', 'Unpaid'], ['draft', 'Drafts'], ['paid', 'Paid'], ['void', 'Void'], ['all', 'All']];

export const INVOICE_DEFAULTS = {
  cur: 'NGN', disc: '0', fee: '5', vat: '7.5', wht: '0', showRate: false,
  po: '', period: '', project: '', cname: '', caddr: '',
  contact: 'Vernacular\nLagos, Nigeria\ncontact@vernacularltd.com',
  fname: 'Vernacular', faddr: '42/44 Ezekwesiri street, green field estate, Lagos State.\nTIN: 2622427817894\nRC: 9576918',
  bname: 'Providus Bank', b1: 'Vernacular Limited', b2: '1310236965',
  tag: 'We market through communities, not at them.',
  rows: [{ t: '', s: '', q: '1', r: '', a: '' }],
};
// VAT is charged on the subtotal (after any discount) plus the agency fee: vatOn 'both'.
// 10 to 14 December 2026 it was charged on the subtotal alone: vatOn 'sub'. Invoices that had
// already gone out keep the rule they were made with, so their totals never change.
const withDefaults = (inv) => {
  const data = { ...INVOICE_DEFAULTS, ...(inv.data || {}), rows: inv.data?.rows?.length ? inv.data.rows : INVOICE_DEFAULTS.rows };
  if (inv.status === 'draft') data.vatOn = 'both';
  else if (!data.vatOn) data.vatOn = Math.abs(calc({ ...data, vatOn: 'both' }).total - Number(inv.total)) < 0.01 ? 'both' : 'sub';
  return { ...inv, data };
};

const lineAmount = (d, r) => (d.showRate && num(r.r) > 0 ? num(r.q || 1) * num(r.r) : num(r.a));
export function calc(d) {
  const sub = d.rows.reduce((s, r) => s + lineAmount(d, r), 0);
  const disc = sub * num(d.disc) / 100;
  const net = sub - disc;
  const fee = net * num(d.fee) / 100;
  const base = net + fee;
  const vat = (d.vatOn === 'sub' ? sub : base) * num(d.vat) / 100;
  const wht = base * num(d.wht) / 100;
  return { sub, disc, fee, vat, wht, total: Math.round((base + vat - wht) * 100) / 100 };
}
const isOverdue = (r) => r.status === 'sent' && r.due_on && r.due_on < today();

export default function Invoices({ api, me, menuButton }) {
  const [rows, setRows] = useState(null);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState('open');
  const [q, setQ] = useState('');
  const [openId, setOpenId] = useUrlId();
  const [busy, setBusy] = useState(false);

  const load = async () => { try { setRows(await api.invoices.list()); setError(''); } catch (e) { setError(e.message); } };
  useEffect(() => { load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const create = async (from) => {
    setBusy(true); setError('');
    try {
      const day = today();
      const data = { ...(from ? from.data : INVOICE_DEFAULTS), vatOn: 'both' };
      const r = await api.invoices.create({ number: '', status: 'draft', issued_on: day, due_on: addDays(day, 14), currency: data.cur, total: calc(data).total, client_name: data.cname || null, project: data.project || null, data });
      setRows((rs) => [r, ...(rs || [])]);
      setOpenId(r.id);
    } catch (e) { setError(e.message); }
    setBusy(false);
  };

  const shown = useMemo(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    return (rows || []).filter((r) => {
      const ok = { open: r.status === 'draft' || r.status === 'sent', draft: r.status === 'draft', paid: r.status === 'paid', void: r.status === 'void', all: true }[filter];
      if (!ok) return false;
      const hay = [r.number, r.client_name, r.project].join(' ').toLowerCase();
      return words.every((w) => hay.includes(w));
    });
  }, [rows, filter, q]);

  if (openId) {
    return (
      <Editor key={openId} api={api} id={openId} menuButton={menuButton}
        onBack={() => { setOpenId(null); load(); }}
        onSaved={(next) => setRows((rs) => (rs || []).map((r) => (r.id === next.id ? next : r)))}
        onDeleted={() => { setRows((rs) => (rs || []).filter((r) => r.id !== openId)); setOpenId(null); }}
        onDuplicate={create} />
    );
  }

  const unpaid = (rows || []).filter((r) => r.status === 'sent');
  const sums = {};
  for (const r of unpaid) sums[r.currency] = (sums[r.currency] || 0) + Number(r.total);
  const late = unpaid.filter(isOverdue).length;

  return (
    <main className="tm-main">
      <section className="tm-chrome">
        <div className="tm-chrome-inner">
          <div className="tm-chrome-top">
            <div className="tm-chrome-title">
              <h1>Invoices</h1>
              <p className="tm-chrome-sub">
                {unpaid.length > 0 ? (
                  <>
                    <span><b>{Object.entries(sums).map(([c, v]) => money(v, c)).join(' + ')}</b> sent and unpaid ({unpaid.length})</span>
                    {late > 0 && <span className="tm-late-pill">{late} past due date</span>}
                  </>
                ) : rows ? (
                  <span><b>{shown.length}</b> of {rows.length} invoices</span>
                ) : 'Loading invoices…'}
              </p>
            </div>
            <div className="tm-chrome-actions">
              <button type="button" className="tm-btn tm-btn-dark" onClick={() => create()} disabled={busy}>New invoice</button>
              <ChromeEmblem illo="contract" accent="#025BE0" label="Invoices" />
            </div>
          </div>

          <div className="tm-well">
            <div className="tm-well-search">
              <SearchIcon />
              <input
                type="search"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Search number, client, project…"
                aria-label="Search invoices"
              />
            </div>
            <span className="tm-well-div" />
            <SlidingTabs
              label="Show"
              value={filter}
              onChange={setFilter}
              items={FILTERS.map(([k, label]) => ({ key: k, label }))}
            />
          </div>
        </div>
      </section>

      <div className="tm-body-wrap">
        {error && <p className="tm-error" role="alert">{error}</p>}
        {!rows && !error && <p className="tm-empty">Loading invoices…</p>}
        {rows && !shown.length && (
          <EmptyState
            illo={rows.length ? 'magnifier' : 'contract'}
            accent={rows.length ? '#FDC319' : '#025BE0'}
            title={rows.length ? 'Nothing matches this filter' : 'No invoices yet'}
            text={rows.length
              ? 'Switch tabs or clear your search to see other invoices.'
              : 'Draft client invoices on the Vernacular A4 template, number them automatically, and export clean PDFs.'}
            action={rows.length ? (
              <button type="button" className="tm-btn" onClick={() => { setQ(''); setFilter('all'); }}>Show all invoices</button>
            ) : (
              <button type="button" className="tm-btn tm-btn-dark" onClick={() => create()} disabled={busy}>Make the first invoice</button>
            )}
          />
        )}
        {rows && shown.length > 0 && (
          <div className="tm-table-wrap">
            <table className="tm-table fx-table">
              <thead>
                <tr>
                  <th scope="col">Number</th><th scope="col">Client</th><th scope="col">Issued</th><th scope="col">Due</th>
                  <th scope="col" className="fx-num">Total</th><th scope="col">Status</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((r) => (
                  <tr key={r.id} onClick={() => setOpenId(r.id)}>
                    <td className="tm-name"><button type="button" onClick={(e) => { e.stopPropagation(); setOpenId(r.id); }}>{r.number}</button><small>{who(r.created_by)} · {ago(r.updated_at)}</small></td>
                    <td><span className="fx-client">{r.client_name || <i className="fx-none">No client yet</i>}</span>{r.project && <small className="fx-sub">{r.project}</small>}</td>
                    <td className="tm-when">{fmtDay(r.issued_on)}</td>
                    <td className="tm-when">{fmtDay(r.due_on)}</td>
                    <td className="fx-num fx-amt">{money(r.total, r.currency)}</td>
                    <td><span className={`tm-status i-${isOverdue(r) ? 'late' : r.status}`}>{isOverdue(r) ? 'Overdue' : STATUS[r.status]}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </main>
  );
}

// ── Editor: form on the left, the real sheet on the right ──────────────────────────────────
function Editor({ api, id, menuButton, onBack, onSaved, onDeleted, onDuplicate }) {
  const [inv, setInv] = useState(null);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [note, setNote] = useState('');
  const [overflow, setOverflow] = useState(false);

  useEffect(() => { api.invoices.get(id).then((r) => setInv(withDefaults(r))).catch((e) => setErr(e.message)); }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!dirty) return undefined;
    const warn = (e) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const save = async (extra = {}) => {
    setBusy(true); setErr('');
    try {
      const d = (extra.status || inv.status) === 'draft' ? { ...inv.data, vatOn: 'both' } : inv.data;
      const next = await api.invoices.update(inv.id, {
        number: inv.number.trim(), status: inv.status, issued_on: inv.issued_on || null, due_on: inv.due_on || null,
        client_name: d.cname.trim() || null, project: d.project.trim() || null, currency: d.cur, total: calc(d).total, data: d, ...extra,
      });
      setInv(withDefaults(next)); setDirty(false); onSaved(next);
      setNote('Saved'); setTimeout(() => setNote(''), 2000);
      setBusy(false);
      return true;
    } catch (e) {
      setErr(/duplicate|unique/i.test(e.message) ? 'Another invoice already has that number.' : e.message);
      setBusy(false);
      return false;
    }
  };
  useEffect(() => {
    const onKey = (e) => { if ((e.ctrlKey || e.metaKey) && e.key === 's') { e.preventDefault(); if (inv && dirty) save(); } };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  if (!inv) {
    return (
      <main className="tm-main tm-padded">
        <header className="tm-head">{menuButton}<button type="button" className="tm-btn" onClick={onBack}>All invoices</button></header>
        {err ? <p className="tm-error" role="alert">{err}</p> : <p className="tm-empty">Loading invoice…</p>}
      </main>
    );
  }

  const d = inv.data;
  const setTop = (k) => (e) => { setInv((o) => ({ ...o, [k]: e.target.value })); setDirty(true); };
  const setD = (k, v) => { setInv((o) => ({ ...o, data: { ...o.data, [k]: v } })); setDirty(true); };
  const bind = (k, clean) => ({ value: d[k], onChange: (e) => setD(k, clean ? clean(e.target.value) : e.target.value) });
  const setRow = (i, k, v) => setD('rows', d.rows.map((r, j) => (j === i ? { ...r, [k]: v } : r)));
  const t = calc(d);

  const back = () => { if (!dirty || window.confirm('Leave without saving your changes?')) onBack(); };
  const printIt = async () => {
    if (dirty && !(await save())) return;
    setBusy(true); setErr(''); setNote('Building PDF…');
    try {
      await exportPdf(document.querySelector('.iv-preview .iv-sheet'), `Vernacular-Invoice-${inv.number.replace(/[^\w-]+/g, '-')}.pdf`);
      setNote('PDF downloaded');
      api.invoices.logDownload(inv.id).catch(() => {});
    } catch (e) { setErr(`Couldn't build the PDF: ${e.message}`); setNote(''); }
    setBusy(false);
    setTimeout(() => setNote(''), 2500);
  };
  const remove = async () => {
    if (!window.confirm(`Delete draft ${inv.number}? It can't be undone.`)) return;
    try { await api.invoices.remove(inv.id); onDeleted(); } catch (e) { setErr(e.message); }
  };
  const setStatus = async (e) => {
    const status = e.target.value;
    setInv((o) => ({ ...o, status }));
    await save({ status });
  };

  return (
    <main className="tm-main tm-padded iv-main">
      <header className="tm-head">
        {menuButton}
        <button type="button" className="tm-btn" onClick={back}>All invoices</button>
        <h1>{inv.number}</h1>
        <span className={`tm-status i-${isOverdue(inv) ? 'late' : inv.status}`}>{isOverdue(inv) ? 'Overdue' : STATUS[inv.status]}</span>
        <span className="tm-count" aria-live="polite">{busy ? 'Saving…' : dirty ? 'Unsaved changes' : note}</span>
        <div className="tm-head-actions">
          <button type="button" className="tm-btn" onClick={() => save()} disabled={busy || !dirty}>Save</button>
          <button type="button" className="tm-btn tm-btn-dark" onClick={printIt} disabled={busy}>Download PDF</button>
        </div>
      </header>
      {err && <p className="tm-error" role="alert">{err}</p>}

      <div className="iv-layout">
        <div className="iv-form">
          <fieldset>
            <legend>Invoice</legend>
            <div className="fx-row">
              <label className="fx-field fx-grow"><span>Number</span><input value={inv.number} onChange={setTop('number')} maxLength={40} /></label>
              <label className="fx-field iv-status"><span>Status</span>
                <select value={inv.status} onChange={setStatus} disabled={busy}>{Object.entries(STATUS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
            </div>
            <div className="fx-row">
              <label className="fx-field fx-grow"><span>Issued</span><input type="date" value={inv.issued_on || ''} onChange={setTop('issued_on')} /></label>
              <label className="fx-field fx-grow"><span>Due</span><input type="date" value={inv.due_on || ''} onChange={setTop('due_on')} /></label>
            </div>
            <div className="iv-quick">Due in
              {[7, 14, 30].map((n) => <button key={n} type="button" className="tm-chip" onClick={() => setTop('due_on')({ target: { value: addDays(inv.issued_on || today(), n) } })}>{n} days</button>)}
            </div>
            <label className="fx-field"><span>Project or campaign</span><input {...bind('project')} maxLength={200} /></label>
            <div className="fx-row">
              <label className="fx-field fx-grow"><span>Service period</span><input {...bind('period')} maxLength={60} placeholder="December 2026" /></label>
              <label className="fx-field fx-grow"><span>PO number</span><input {...bind('po')} maxLength={60} /></label>
            </div>
          </fieldset>

          <fieldset>
            <legend>Billed to</legend>
            <label className="fx-field"><span>Client company name</span><input {...bind('cname')} maxLength={200} /></label>
            <label className="fx-field"><span>Address, registration no., TIN or VAT ID</span><textarea {...bind('caddr')} rows={3} maxLength={600} /></label>
          </fieldset>

          <fieldset>
            <legend>Lines</legend>
            <label className="iv-check"><input type="checkbox" checked={!!d.showRate} onChange={(e) => setD('showRate', e.target.checked)} /> Work out amounts from quantity and rate</label>
            <ol className="iv-lines">
              {d.rows.map((r, i) => (
                <li key={i}>
                  <div className="iv-line-head">
                    <input value={r.t} onChange={(e) => setRow(i, 't', e.target.value)} placeholder="Service or creator name" aria-label={`Line ${i + 1} description`} maxLength={200} />
                    {d.rows.length > 1 && <button type="button" className="tm-x" aria-label={`Remove line ${i + 1}`} onClick={() => setD('rows', d.rows.filter((_, j) => j !== i))}>×</button>}
                  </div>
                  <textarea value={r.s} onChange={(e) => setRow(i, 's', e.target.value)} placeholder="Deliverables, e.g. 1 x Instagram Reel" rows={1} aria-label={`Line ${i + 1} details`} maxLength={600} />
                  <div className="fx-row">
                    {d.showRate ? (<>
                      <label className="fx-field iv-qty"><span>Qty</span><input value={r.q} onChange={(e) => setRow(i, 'q', onlyAmount(e.target.value))} inputMode="decimal" className="fx-money" /></label>
                      <label className="fx-field fx-grow"><span>Rate</span><input value={r.r} onChange={(e) => setRow(i, 'r', onlyAmount(e.target.value))} inputMode="decimal" className="fx-money" placeholder="0.00" /></label>
                      <span className="iv-line-amt">{money(lineAmount(d, r), d.cur)}</span>
                    </>) : (
                      <label className="fx-field fx-grow"><span>Amount</span><input value={r.a} onChange={(e) => setRow(i, 'a', onlyAmount(e.target.value))} inputMode="decimal" className="fx-money" placeholder="0.00" /></label>
                    )}
                  </div>
                </li>
              ))}
            </ol>
            <button type="button" className="tm-btn" onClick={() => setD('rows', [...d.rows, { t: '', s: '', q: '1', r: '', a: '' }])}>Add a line</button>
          </fieldset>

          <fieldset>
            <legend>Fees and tax</legend>
            <div className="iv-rates">
              <label className="fx-field"><span>Currency</span>
                <select value={d.cur} onChange={(e) => setD('cur', e.target.value)}>{Object.entries(CURRENCIES).map(([c, s]) => <option key={c} value={c}>{s} {c}</option>)}</select></label>
              <label className="fx-field"><span>Discount %</span><input {...bind('disc', onlyAmount)} inputMode="decimal" className="fx-money" /></label>
              <label className="fx-field"><span>Agency fee %</span><input {...bind('fee', onlyAmount)} inputMode="decimal" className="fx-money" /></label>
              <label className="fx-field"><span>VAT %</span><input {...bind('vat', onlyAmount)} inputMode="decimal" className="fx-money" /></label>
              <label className="fx-field"><span>WHT %</span><input {...bind('wht', onlyAmount)} inputMode="decimal" className="fx-money" /></label>
            </div>
            {d.vatOn === 'sub' && num(d.fee) > 0 && num(d.vat) > 0 && <p className="fx-hint">This invoice went out with VAT on the subtotal only, so it keeps that total.</p>}
            <p className="iv-total">Total due <b>{money(t.total, d.cur)}</b></p>
          </fieldset>

          <details className="iv-more">
            <summary>Our details, bank and tagline</summary>
            <label className="fx-field"><span>From</span><input {...bind('fname')} maxLength={120} /></label>
            <label className="fx-field"><span>Our address, TIN and RC</span><textarea {...bind('faddr')} rows={3} maxLength={600} /></label>
            <label className="fx-field"><span>Contact block (top right)</span><textarea {...bind('contact')} rows={3} maxLength={300} /></label>
            <label className="fx-field"><span>Bank</span><input {...bind('bname')} maxLength={120} /></label>
            <div className="fx-row">
              <label className="fx-field fx-grow"><span>Account name</span><input {...bind('b1')} maxLength={120} /></label>
              <label className="fx-field fx-grow"><span>Account number</span><input {...bind('b2', onlyDigits)} inputMode="numeric" pattern="[0-9]*" maxLength={40} className="fx-money" /></label>
            </div>
            <label className="fx-field"><span>Tagline on the orange band</span><input {...bind('tag')} maxLength={120} /></label>
          </details>

          <div className="iv-form-foot">
            <button type="button" className="tm-btn" onClick={() => onDuplicate(inv)} disabled={busy}>Duplicate as new invoice</button>
            {inv.status === 'draft' && <button type="button" className="tm-delete" onClick={remove}>Delete draft</button>}
          </div>
        </div>

        <div className="iv-preview" aria-label="Invoice preview">
          {overflow && <p className="tm-error iv-note">One line is too long to fit on a page. Shorten its details, or split it into two lines.</p>}
          <InvoiceSheet inv={inv} totals={t} onOverflow={setOverflow} />
        </div>
      </div>
    </main>
  );
}

// Builds the PDF from a copy of the sheet's pages, each laid out at 794 x 1122 px (A4 at 96 dpi) and stacked,
// on pages of exactly that size, so every page fills the paper edge to edge with no browser margins.
async function exportPdf(sheet, filename) {
  const host = document.createElement('div');
  host.style.cssText = 'position:fixed;left:-10000px;top:0;width:794px;pointer-events:none';
  const wrap = document.createElement('div');
  wrap.className = sheet.className; // keeps "tight" spacing if the preview needed it
  wrap.style.cssText = 'width:794px;box-shadow:none;display:block';
  const pages = [...sheet.querySelectorAll('.iv-page')].map((p) => {
    const page = p.cloneNode(true);
    page.style.cssText = '--u:1px;width:794px;height:1122px;box-shadow:none;margin:0';
    page.querySelectorAll('tr:has(.iv-ph)').forEach((el) => el.remove()); // on-screen hints, not part of the invoice
    page.querySelectorAll('.iv-ph').forEach((el) => el.remove());
    wrap.appendChild(page);
    return page;
  });
  host.className = 'tm iv-export';
  host.appendChild(wrap);
  document.body.appendChild(host);
  try {
    // the canvas renderer draws SVG unreliably, so the wordmark goes in as a sharp PNG
    await Promise.all([...wrap.querySelectorAll('img')].map((img) => new Promise((resolve) => {
      const src = new Image();
      src.onload = () => {
        const c = document.createElement('canvas');
        c.width = 2400; c.height = Math.round(2400 * src.naturalHeight / src.naturalWidth);
        c.getContext('2d').drawImage(src, 0, 0, c.width, c.height);
        img.onload = () => resolve(); img.onerror = () => resolve();
        img.src = c.toDataURL('image/png');
      };
      src.onerror = () => resolve();
      src.src = img.src;
    })));
    if (document.fonts) await document.fonts.ready;
    const { default: html2pdf } = await import('html2pdf.js');
    const height = 1122 * pages.length;
    await html2pdf().set({
      margin: 0, filename, image: { type: 'jpeg', quality: 0.98 }, pagebreak: { mode: [] },
      html2canvas: { scale: 2, useCORS: true, backgroundColor: '#F2EEE3', width: 794, height, windowWidth: 794, windowHeight: height, scrollX: 0, scrollY: 0 },
      jsPDF: { unit: 'px', format: [794, 1122], orientation: 'portrait', hotfixes: ['px_scaling'] }, // 210 x 296.8 mm
    }).from(wrap).save();
  } finally {
    host.remove();
  }
}

const ml = (s) => String(s || '').split('\n').map((l, i) => <Fragment key={i}>{i > 0 && <br />}{l}</Fragment>);
const pct = (v) => `${num(v)}%`;

// The invoice as A4 pages. Everything fits on one page when it can (with tighter spacing if
// needed); when it can't, lines carry over to further pages, each with the table heading
// repeated, and the totals and orange band sit on the last page.
export function InvoiceSheet({ inv, totals: t, onOverflow }) {
  const d = inv.data;
  const sheetRef = useRef(null);
  const cur = (n) => money(n, d.cur);
  const showQR = d.showRate && d.rows.some((r) => num(r.r) > 0);
  const lines = d.rows.filter((r) => r.t.trim() || r.s.trim() || lineAmount(d, r));

  // layout = { key, tight, counts }: counts[i] is how many lines page i holds; the totals go on the last page
  const key = JSON.stringify([d, inv.number, inv.issued_on, inv.due_on]);
  const [layout, setLayout] = useState({ key: '', tight: false, counts: [lines.length] });
  const current = layout.key === key ? layout : { key, tight: false, counts: [lines.length] };
  const counts = current.counts;

  useLayoutEffect(() => {
    if (layout.key !== key) { setLayout(current); return; }
    const pages = [...(sheetRef.current?.querySelectorAll('.iv-inner') || [])];
    const over = pages.findIndex((el) => el.scrollHeight > el.clientHeight + 1);
    if (over < 0) { onOverflow?.(false); return; }
    if (!layout.tight && counts.length === 1) { setLayout({ ...layout, tight: true }); return; } // try tighter spacing first
    const next = [...counts];
    const last = over === next.length - 1;
    if (next[over] > 1) { next[over] -= 1; if (last) next.push(1); else next[over + 1] += 1; } // carry a line over
    else if (last && next[over] === 1 && over === 0) next.push(0); // the totals go on a page of their own
    else if (last && next[over] === 1) { next[over] = 0; next.push(1); }
    else { onOverflow?.(true); return; } // a single line is taller than a page
    setLayout({ ...layout, counts: next });
  });

  const meta = [
    ['Invoice no.', inv.number], ['Issued', fmtDay(inv.issued_on)], ['Due', fmtDay(inv.due_on)],
    ['PO no.', d.po], ['Service period', d.period], ['Project', d.project],
  ].filter(([, v]) => v && String(v).trim());

  const starts = counts.map((_, i) => counts.slice(0, i).reduce((a, b) => a + b, 0));
  const total = counts.length;

  const table = (rows, first) => (
    <table className="iv-table">
      <thead><tr><th>Description</th>{showQR && <><th className="n">Qty</th><th className="n">Rate</th></>}<th className="n">Amount</th></tr></thead>
      <tbody>
        {first && lines.length === 0 && <tr><td colSpan={showQR ? 4 : 2} className="iv-ph">Add a line on the left</td></tr>}
        {rows.map((r, i) => {
          const rated = showQR && num(r.r) > 0;
          return (
            <tr key={i}>
              <td className="d"><span className="t">{r.t}</span>{r.s && <span className="s">{r.s}</span>}</td>
              {showQR && <><td className="n">{rated ? num(r.q || 1) : ''}</td><td className="n">{rated ? fmtNum(num(r.r)) : ''}</td></>}
              <td className="n">{cur(lineAmount(d, r))}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );

  return (
    <div className={`iv-sheet${current.tight ? ' tight' : ''}${total > 1 ? ' multi' : ''}`} ref={sheetRef}>
      {counts.map((n, p) => {
        const rows = lines.slice(starts[p], starts[p] + n);
        const first = p === 0, last = p === total - 1;
        return (
          <div className="iv-page" key={p}>
            <div className="iv-inner">
              {first ? (
                <>
                  <div className="iv-top">
                    <img className="iv-mark" src={wordmark} alt="Vernacular" />
                    <div className="iv-contact">{ml(d.contact)}</div>
                  </div>
                  <div className="iv-head">
                    <h1 className="iv-word">Invoice<b>.</b></h1>
                    <div className="iv-meta">
                      {meta.map(([k, v]) => <Fragment key={k}><span className="iv-lbl">{k}</span><span className="iv-v">{v}</span></Fragment>)}
                    </div>
                  </div>
                  <div className="iv-parties">
                    <div><span className="iv-lbl">Billed to</span>{d.cname.trim() ? <strong>{d.cname}</strong> : <strong className="iv-ph">Client company name</strong>}<span>{ml(d.caddr)}</span></div>
                    <div><span className="iv-lbl">From</span><strong>{d.fname}</strong><span>{ml(d.faddr)}</span></div>
                    <div><span className="iv-lbl">Pay to</span><strong>{d.bname}</strong>
                      <div className="iv-bank"><span>Account name</span><span>{d.b1}</span><span>Account no.</span><span>{d.b2}</span><span>Reference</span><span>{inv.number}</span></div>
                    </div>
                  </div>
                </>
              ) : (
                <div className="iv-top iv-cont">
                  <img className="iv-mark" src={wordmark} alt="Vernacular" />
                  <div className="iv-contact"><strong>Invoice {inv.number}</strong><br />Page {p + 1} of {total}</div>
                </div>
              )}

              {(n > 0 || first) && table(rows, first)}

              {last ? (
                <div className="iv-foot">
                  <div />
                  <div className="iv-sums">
                    <div className="r"><span>Subtotal</span><span>{cur(t.sub)}</span></div>
                    {num(d.disc) > 0 && <div className="r"><span>Discount ({pct(d.disc)})</span><span>−{cur(t.disc)}</span></div>}
                    {num(d.fee) > 0 && <div className="r"><span>Agency fee ({pct(d.fee)})</span><span>{cur(t.fee)}</span></div>}
                    {num(d.vat) > 0 && <div className="r"><span>VAT ({pct(d.vat)})</span><span>{cur(t.vat)}</span></div>}
                    {num(d.wht) > 0 && <div className="r"><span>WHT deducted ({pct(d.wht)})</span><span>−{cur(t.wht)}</span></div>}
                    <div className="r due"><span className="iv-lbl">Total due</span><span className="a">{cur(t.total)}</span></div>
                  </div>
                </div>
              ) : (
                <p className="iv-more-note">Continued on page {p + 2}</p>
              )}
            </div>

            {last ? (
              <div className="iv-band">
                <div className="iv-tag">{d.tag}</div>
                <img className="iv-big" src={wordmark} alt="" />
              </div>
            ) : (
              <div className="iv-band iv-band-thin" />
            )}
          </div>
        );
      })}
    </div>
  );
}
