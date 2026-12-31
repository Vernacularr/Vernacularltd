// Responses: everything people sent through one campaign form, like the 13th Month challenge.
// Overview (the totals), Responses (go through people one by one) and All data (every answer, side by side).
// It reads the same enquiries as the Enquiries page, so the two always agree.
import { useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { ago, fmtDate, waLink, who } from './shared.js';
import { FilterPopover, SearchIcon } from './Filters.jsx';
import { ChromeEmblem, EmptyState, SlidingTabs } from './BrandArt.jsx';
import {
  DECISIONS, DECISION_NAME, FOLLOWER_BANDS, NOT_CLEAR, answerTo, bandOf, campaignOf, campaignsIn, decisionOf, followersOf,
  isChoice, onePerPerson, perDay, picksOf, profileText, profileUrl, questionsFor, tally, toSheet, withDecision,
} from './responses.js';
import './responses.css';

const TABS = [['overview', 'Overview'], ['people', 'Responses'], ['data', 'All data']];
const fmt = (n) => Number(n || 0).toLocaleString('en-GB');
const share = (a, b) => (b ? `${Math.round((a / b) * 100)}%` : '–');
const dayLabel = (d, long) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-GB', { ...(long ? { weekday: 'short' } : {}), day: 'numeric', month: 'short' });
const param = (k) => new URLSearchParams(window.location.search).get(k);
const Decision = ({ r }) => { const d = decisionOf(r); return <span className={`tm-status rs-d-${d.replace(/ /g, '-')}`}>{DECISION_NAME[d]}</span>; };

export default function Responses({ api, me, rows, error, statusName, onChange, onReload, onSeen, onEnquiry, download }) {
  const [form, setForm] = useState(() => param('campaign'));
  const [tab, setTab] = useState(() => (TABS.some(([k]) => k === param('show')) ? param('show') : 'overview'));
  const [openId, setOpenId] = useState(() => param('id'));
  const [q, setQ] = useState('');
  const [decision, setDecision] = useState('any');
  const [picked, setPicked] = useState({}); // question wording: the answer to show
  const [band, setBand] = useState('any');
  const [sort, setSort] = useState('newest');
  const [doc, setDoc] = useState(undefined); // the live form: undefined while it loads, null if it is gone

  const campaigns = useMemo(() => campaignsIn(rows), [rows]);
  const current = campaigns.find((c) => c.name === form) || campaigns[0];
  const name = current?.name;

  useEffect(() => {
    const u = new URL(window.location.href);
    if (form) u.searchParams.set('campaign', form); else u.searchParams.delete('campaign');
    if (tab === 'overview') u.searchParams.delete('show'); else u.searchParams.set('show', tab);
    if (openId) u.searchParams.set('id', openId); else u.searchParams.delete('id');
    window.history.replaceState(null, '', u);
  }, [form, tab, openId]);

  const slug = current?.slug;
  useEffect(() => {
    let on = true;
    setDoc(undefined);
    if (!slug) { setDoc(null); return undefined; }
    api.forms.live(slug).then((d) => on && setDoc(d || null)).catch(() => on && setDoc(null));
    return () => { on = false; };
  }, [api, slug]);

  const all = useMemo(() => (rows || []).filter((r) => name && campaignOf(r) === name && r.status !== 'spam'), [rows, name]);
  const questions = useMemo(() => questionsFor(doc, all), [doc, all]);
  const choices = questions.filter((x) => isChoice(x) && !x.old);
  const hasFollowers = all.some((r) => r.followers);
  const times = useMemo(() => {
    const n = {};
    for (const r of all) if (r.email) { const e = r.email.toLowerCase(); n[e] = (n[e] || 0) + 1; }
    return n;
  }, [all]);
  const sent = (r) => (r.email ? times[r.email.toLowerCase()] : 1);

  const shown = useMemo(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    const list = all.filter((r) => {
      if (decision !== 'any' && decisionOf(r) !== decision) return false;
      if (band !== 'any' && bandOf(r) !== band) return false;
      for (const [label, want] of Object.entries(picked)) {
        const x = questions.find((y) => y.label === label);
        if (x && !picksOf(answerTo(r, label), x).includes(want)) return false;
      }
      if (!words.length) return true;
      const hay = [r.name, r.email, ...(r.tags || []), ...(r.fields || []).map((f) => f.value)].join(' ').toLowerCase();
      return words.every((w) => hay.includes(w));
    });
    if (sort === 'followers') list.sort((a, b) => (followersOf(b.followers) ?? -1) - (followersOf(a.followers) ?? -1));
    if (sort === 'oldest') list.reverse();
    return list;
  }, [all, questions, q, decision, band, picked, sort]);

  const filtered = !!(q || decision !== 'any' || band !== 'any' || Object.keys(picked).length);
  const reset = () => { setQ(''); setDecision('any'); setBand('any'); setPicked({}); };
  const choose = (n) => { setForm(n); setOpenId(null); reset(); };
  const pick = (label, v) => setPicked((p) => { const n = { ...p }; if (v === 'any') delete n[label]; else n[label] = v; return n; });
  // from a bar on the overview to the people behind it
  const see = (fn) => { reset(); fn(); setTab('people'); window.scrollTo(0, 0); };
  const open = (r) => { setOpenId(r.id); onSeen(r.id); };
  const exportCsv = () => {
    const list = tab === 'overview' ? all : shown;
    const file = (slug || name).toLowerCase().replace(/[^a-z0-9]+/g, '-');
    download(`vernacular-${file}-responses-${new Date().toISOString().slice(0, 10)}.csv`, toSheet(list, questions, statusName));
  };

  const at = shown.findIndex((r) => r.id === openId);
  const row = all.find((r) => r.id === openId);
  // the people Previous and Next go through stay put while you decide, even if a filter would now hide someone
  const [queue, setQueue] = useState([]);
  useEffect(() => { setQueue(openId ? (cur) => (cur.includes(openId) ? cur : (at >= 0 ? shown : all).map((r) => r.id)) : []); }, [openId]); // eslint-disable-line react-hooks/exhaustive-deps
  const spot = queue.indexOf(openId);
  const step = (by) => { const r = all.find((x) => x.id === queue[spot + by]); if (r) open(r); };

  const waiting = all.filter((r) => decisionOf(r) === 'review').length;

  return (
    <main className="tm-main">
      <section className="tm-chrome">
        <div className="tm-chrome-inner">
          <div className="tm-chrome-top">
            <div className="tm-chrome-title">
              <h1>{name || 'Responses'}</h1>
              <p className="tm-chrome-sub">
                {!rows ? 'Loading responses…' : tab === 'overview' || !filtered
                  ? <span><b>{fmt(all.length)}</b> {all.length === 1 ? 'response' : 'responses'}, {fmt(waiting)} to review</span>
                  : <span><b>{fmt(shown.length)}</b> of {fmt(all.length)} responses</span>}
              </p>
            </div>
            <div className="tm-chrome-actions">
              <button type="button" className="tm-btn" onClick={onReload}>Refresh</button>
              <button type="button" className="tm-btn tm-btn-dark" onClick={exportCsv} disabled={doc === undefined || !(tab === 'overview' ? all : shown).length}>Export CSV</button>
              <ChromeEmblem illo="clipboard" accent="#F75115" label="Responses" />
            </div>
          </div>
          <div className="tm-well rs-well">
            <SlidingTabs label="Show" value={tab} onChange={setTab} items={TABS.map(([key, label]) => ({ key, label }))} />
            {tab !== 'overview' && (<>
              <span className="tm-well-div" />
              <div className="tm-well-search">
                <SearchIcon />
                <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search names and answers…" aria-label="Search responses" />
              </div>
            </>)}
            <div className="tm-well-popovers">
              {tab !== 'overview' && (<>
                <FilterPopover heading="Decision" value={decision} defaultValue="any" onChange={setDecision}
                  options={[{ value: 'any', label: 'Any decision' }, ...Object.entries(DECISION_NAME).map(([value, label]) => ({ value, label, count: all.filter((r) => decisionOf(r) === value).length }))]} />
                {choices.map((x) => (
                  <FilterPopover key={x.id} heading={x.label} icon="none" value={picked[x.label] || 'any'} defaultValue="any" onChange={(v) => pick(x.label, v)}
                    options={[{ value: 'any', label: { platform: 'Any platform', content_type: 'Any content', location: 'Anywhere' }[x.key] || (/available|availability/i.test(x.label) ? 'Any availability' : 'Any answer') },
                      ...tally(all, x).list.filter((o) => o.count || picked[x.label] === o.name).map((o) => ({ value: o.name, label: o.name, count: o.count }))]} />
                ))}
                {hasFollowers && (
                  <FilterPopover heading="Followers" icon="none" value={band} defaultValue="any" onChange={setBand}
                    options={[{ value: 'any', label: 'Any following' }, ...[...FOLLOWER_BANDS.map(([l]) => l), NOT_CLEAR].map((l) => ({ value: l, label: l, count: all.filter((r) => bandOf(r) === l).length }))]} />
                )}
                <FilterPopover heading="Order" icon="none" value={sort} defaultValue="newest" onChange={setSort}
                  options={[{ value: 'newest', label: 'Newest first' }, { value: 'oldest', label: 'Oldest first' }, ...(hasFollowers ? [{ value: 'followers', label: 'Most followers' }] : [])]} />
              </>)}
              {campaigns.length > 1 && (
                <FilterPopover heading="Form" value={name} defaultValue={campaigns[0].name} onChange={choose}
                  options={campaigns.map((c) => ({ value: c.name, label: c.name, count: c.count }))} />
              )}
            </div>
          </div>
        </div>
      </section>

      <div className="tm-body-wrap">
        {error && <p className="tm-error" role="alert">Couldn't load responses: {error}</p>}
        {(!rows && !error) || (name && doc === undefined) ? <p className="tm-empty">Loading responses…</p> : null}
        {rows && !name && (
          <EmptyState illo="clipboard" title="No responses yet"
            text="When someone fills in a campaign form, like the 13th Month challenge, their answers show here." />
        )}
        {name && doc !== undefined && tab === 'overview' && (
          <Overview all={all} questions={choices} hasFollowers={hasFollowers}
            onDecision={(d) => see(() => setDecision(d))} onPick={(label, v) => see(() => pick(label, v))} onBand={(b) => see(() => setBand(b))} />
        )}
        {name && doc !== undefined && tab !== 'overview' && !shown.length && (
          <EmptyState illo="magnifier" accent="#FDC319" title="Nobody matches these filters" text="Clear the search and filters to see everyone again."
            action={<button type="button" className="tm-btn" onClick={reset}>Reset filters</button>} />
        )}
        {name && doc !== undefined && tab === 'people' && shown.length > 0 && <People rows={shown} openId={openId} sent={sent} onOpen={open} />}
        {name && doc !== undefined && tab === 'data' && shown.length > 0 && <Sheet rows={shown} questions={questions} openId={openId} onOpen={open} />}
      </div>

      {row && doc !== undefined && (
        <Review key={row.id} api={api} me={me} row={row} questions={questions} sent={sent(row)} spot={spot} total={queue.length}
          onChange={onChange} onStep={step} onClose={() => setOpenId(null)} onEnquiry={() => onEnquiry(row.id)} />
      )}
    </main>
  );
}

// ── Overview ────────────────────────────────────────────────────────────────────────────────
function Overview({ all, questions, hasFollowers, onDecision, onPick, onBand }) {
  const count = (d) => all.filter((r) => decisionOf(r) === d).length;
  const people = onePerPerson(all);
  const clear = people.map((r) => followersOf(r.followers)).filter((n) => n !== null);
  const week = all.filter((r) => Date.now() - new Date(r.created_at) < 7 * 864e5).length;
  const bands = [...FOLLOWER_BANDS.map(([l]) => l), NOT_CLEAR].map((l) => ({ name: l, count: all.filter((r) => bandOf(r) === l).length }))
    .filter((b) => b.name !== NOT_CLEAR || b.count);
  return (
    <div className="rs-over">
      <dl className="rs-totals">
        <div><dt>Responses</dt><dd>{fmt(all.length)}</dd><small>{people.length < all.length ? `From ${fmt(people.length)} people, ` : ''}{fmt(week)} in the last 7 days</small></div>
        <div><dt>To review</dt><dd>{fmt(count('review'))}</dd>{count('review') > 0 && <button type="button" className="tm-link" onClick={() => onDecision('review')}>Start reviewing</button>}</div>
        <div><dt>Shortlisted</dt><dd>{fmt(count('shortlisted'))}</dd><small>{fmt(count('maybe'))} maybe, {fmt(count('not a fit'))} not a fit</small></div>
        {hasFollowers && <div><dt>Followers combined</dt><dd>{clear.length ? short(clear.reduce((a, b) => a + b, 0)) : '–'}</dd><small>From what {fmt(clear.length)} {clear.length === 1 ? 'person' : 'people'} typed</small></div>}
      </dl>

      <section className="rs-sec">
        <h2>Responses per day</h2>
        <Days series={perDay(all)} />
      </section>

      <div className="rs-pair">
        {questions.map((q) => {
          const t = tally(all, q);
          return (
            <section key={q.id} className="rs-sec">
              <h2>{q.label}</h2>
              {q.type === 'many' && <p className="rs-hint">People could pick more than one.</p>}
              <Bars list={t.list} total={t.answered} onPick={(v) => onPick(q.label, v)} />
            </section>
          );
        })}
        {hasFollowers && (
          <section className="rs-sec">
            <h2>Followers</h2>
            <p className="rs-hint">Read from what people typed. If they gave more than one number, the biggest is used.</p>
            <Bars list={bands} total={all.length} onPick={onBand} />
          </section>
        )}
      </div>
    </div>
  );
}

const short = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(n >= 1e7 ? 0 : 1).replace(/\.0$/, '')}M` : n >= 1e4 ? `${Math.round(n / 1e3)}k` : fmt(n));

function Bars({ list, total, onPick }) {
  const max = Math.max(1, ...list.map((x) => x.count));
  if (!list.length) return <p className="rs-hint">No answers yet.</p>;
  return (
    <ul className="rs-bars">
      {list.map((x) => (
        <li key={x.name}>
          <button type="button" disabled={!x.count} onClick={() => onPick(x.name)} title={x.count ? 'See these people' : undefined}>
            <span className="rs-bar-name">{x.name}</span>
            <span className="rs-bar-n">{fmt(x.count)}</span>
            <span className="rs-bar-pct">{share(x.count, total)}</span>
            <span className="rs-bar-line" aria-hidden="true"><i style={{ width: `${(x.count / max) * 100}%` }} /></span>
          </button>
        </li>
      ))}
    </ul>
  );
}

function Days({ series }) {
  const max = Math.max(1, ...series.map((d) => d.n));
  const every = Math.ceil(series.length / 7);
  return (
    <div className="rs-days-wrap">
      <ol className={`rs-days${series.length > 14 ? ' many' : ''}`} style={{ '--n': series.length }}>
        {series.map((d, i) => (
          <li key={d.day} tabIndex={0} aria-label={`${dayLabel(d.day, true)}: ${d.n} ${d.n === 1 ? 'response' : 'responses'}`} className={i > series.length / 2 ? 'late' : ''}>
            <span className="rs-day-tip" aria-hidden="true"><b>{fmt(d.n)}</b> {dayLabel(d.day, true)}</span>
            <span className="rs-day-col" aria-hidden="true"><i style={{ height: `${(d.n / max) * 100}%` }}>{d.n === max && d.n > 0 && <em>{fmt(d.n)}</em>}</i></span>
            <span className="rs-day-label" aria-hidden="true">{(series.length - 1 - i) % every === 0 ? dayLabel(d.day) : ''}</span>
          </li>
        ))}
      </ol>
    </div>
  );
}

// ── Responses: one line per person ──────────────────────────────────────────────────────────
function Profile({ value }) {
  const url = profileUrl(value);
  if (!value) return <span className="fx-none">—</span>;
  return url
    ? <a className="rs-link" href={url} target="_blank" rel="noopener noreferrer" onClick={(e) => e.stopPropagation()} title={value}>{profileText(value)}</a>
    : <span className="rs-handle">{value}</span>;
}

function People({ rows, openId, sent, onOpen }) {
  const none = <span className="fx-none">—</span>;
  return (
    <div className="tm-table-wrap">
      <table className="tm-table">
        <thead><tr><th scope="col">Received</th><th scope="col">Name</th><th scope="col">Profile</th><th scope="col">Platforms</th><th scope="col">Content</th><th scope="col">Followers</th><th scope="col">Decision</th></tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id} className={r.id === openId ? 'on' : ''} onClick={() => onOpen(r)}>
              <td className="tm-when" title={fmtDate(r.created_at)}>{ago(r.created_at)}</td>
              <td className="tm-name">
                <button type="button" onClick={(e) => { e.stopPropagation(); onOpen(r); }}>{r.name || 'No name'}</button>
                <small title={r.email || r.phone || ''}>{r.email || r.phone || ''}</small>
                {sent(r) > 1 && <small className="rs-again">Sent {sent(r)} times</small>}
              </td>
              <td className="rs-profile"><Profile value={r.handle} /></td>
              <td>{r.platform || none}</td>
              <td>{r.content_type || none}</td>
              <td>{r.followers || none}</td>
              <td><Decision r={r} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// ── All data: every question is a column ────────────────────────────────────────────────────
function Sheet({ rows, questions, openId, onOpen }) {
  const first = questions.find((q) => q.key === 'name');
  const rest = questions.filter((q) => q !== first);
  return (
    <div className="rs-sheet" tabIndex={0} role="region" aria-label="Every answer, scroll sideways for more">
      <table>
        <thead><tr><th scope="col">{first?.label || 'Name'}</th><th scope="col">Received</th><th scope="col">Decision</th>{rest.map((q) => <th key={q.id} scope="col" className={q.type}>{q.label}{q.old && <small>Earlier version of the form</small>}</th>)}</tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id} className={r.id === openId ? 'on' : ''} onClick={() => onOpen(r)}>
              <th scope="row"><button type="button" onClick={(e) => { e.stopPropagation(); onOpen(r); }}>{r.name || 'No name'}</button></th>
              <td className="rs-nowrap">{fmtDate(r.created_at)}</td>
              <td><Decision r={r} /></td>
              {rest.map((q) => {
                const v = answerTo(r, q.label);
                return <td key={q.id}>{!v ? <span className="fx-none">—</span> : q.type === 'link' ? <Profile value={v} /> : <span className="rs-clip" title={v}>{v}</span>}</td>;
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// ── The review panel ────────────────────────────────────────────────────────────────────────
function Review({ api, me, row, questions, sent, spot, total, onChange, onStep, onClose, onEnquiry }) {
  const [notes, setNotes] = useState(null);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const closeRef = useRef(null);
  const live = useRef({});
  live.current = { onStep, onClose };

  const loadNotes = () => api.notes(row.id).then(setNotes).catch((e) => { setNotes([]); setErr(`Couldn't load the notes: ${e.message}`); });
  useEffect(() => {
    loadNotes();
    closeRef.current?.focus();
    const onKey = (e) => {
      if (e.key === 'Escape') { live.current.onClose(); return; }
      if (/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === 'ArrowRight') live.current.onStep(1);
      if (e.key === 'ArrowLeft') live.current.onStep(-1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const now = decisionOf(row);
  const decide = async (d) => {
    const next = d === now ? 'review' : d; // pressing the same one again takes it back
    setBusy(true); setErr('');
    try {
      onChange(await api.update(row.id, { tags: withDecision(row.tags, next) }));
      toast.success(next === 'review' ? `${row.name || 'This person'} is back in To review` : `${row.name || 'This person'}: ${DECISION_NAME[next].toLowerCase()}`);
    } catch (e) { setErr(`Couldn't save the decision: ${e.message}`); }
    setBusy(false);
  };
  const addNote = async (e) => {
    e.preventDefault();
    const body = draft.trim();
    if (!body) return;
    setBusy(true); setErr('');
    try { await api.addNote(row.id, body, me.email); setDraft(''); await loadNotes(); } catch (e2) { setErr(`Couldn't add the note: ${e2.message}`); }
    setBusy(false);
  };
  const wa = waLink(row.phone);
  const profile = profileUrl(row.handle);
  const answered = questions.map((q) => ({ q, v: answerTo(row, q.label) })).filter((x) => x.v || !x.q.old);

  return (
    <>
      <div className="tm-panel-backdrop" onClick={onClose} aria-hidden="true" />
      <aside className="tm-panel fx-panel rs-panel" aria-label={`Response from ${row.name || 'someone'}`}>
        <header className="fx-panel-hero">
          <div className="fx-panel-top">
            <span className="fx-panel-eyebrow">{spot >= 0 ? `${spot + 1} of ${total}` : 'Response'}</span>
            <div className="rs-steps">
              <button type="button" className="fx-panel-x" onClick={() => onStep(-1)} disabled={spot <= 0} aria-label="Previous person" title="Previous (left arrow)">←</button>
              <button type="button" className="fx-panel-x" onClick={() => onStep(1)} disabled={spot < 0 || spot >= total - 1} aria-label="Next person" title="Next (right arrow)">→</button>
              <button ref={closeRef} type="button" className="fx-panel-x" onClick={onClose} aria-label="Close">×</button>
            </div>
          </div>
          <h2>{row.name || 'No name'}</h2>
          <p className="fx-panel-meta">{[row.followers && (/follow/i.test(row.followers) ? row.followers : `${row.followers} followers`), row.content_type, fmtDate(row.created_at)].filter(Boolean).join(', ')}</p>
          {sent > 1 && <p className="fx-panel-meta">This email sent the form {sent} times.</p>}
        </header>

        <div className="rs-decide" role="group" aria-label="Your decision">
          {DECISIONS.map(([k, label]) => (
            <button key={k} type="button" className={`rs-d-${k.replace(/ /g, '-')}${now === k ? ' on' : ''}`} aria-pressed={now === k} disabled={busy} onClick={() => decide(k)}>{label === 'Shortlisted' && now !== k ? 'Shortlist' : label}</button>
          ))}
        </div>

        <div className="tm-actions">
          {profile && <a className="tm-btn" href={profile} target="_blank" rel="noopener noreferrer">Open profile</a>}
          {row.email && <a className="tm-btn" href={`mailto:${encodeURIComponent(row.email).replace(/%40/g, '@')}?subject=${encodeURIComponent(campaignOf(row))}`}>Email</a>}
          {wa && <a className="tm-btn" href={wa} target="_blank" rel="noopener noreferrer">WhatsApp</a>}
        </div>

        {err && <p className="tm-error" role="alert">{err}</p>}

        <section className="tm-answers" aria-label="Their answers">
          <h3>Their answers</h3>
          <dl>
            {answered.map(({ q, v }) => (<div key={q.id} className={q.type === 'long' ? 'rs-long' : ''}><dt>{q.label}</dt><dd>{v || <span className="fx-none">No answer</span>}</dd></div>))}
          </dl>
          <p className="tm-meta">{row.assigned_to ? `Owner: ${who(row.assigned_to)}. ` : ''}<button type="button" className="tm-link" onClick={onEnquiry}>Open in Enquiries</button> to set a status or owner.</p>
        </section>

        <section className="tm-notes" aria-label="Notes">
          <h3>Notes</h3>
          {notes === null ? <p className="tm-meta">Loading…</p> : (
            <ol>
              {notes.length === 0 && <li className="tm-meta">No notes yet.</li>}
              {notes.map((n) => <li key={n.id} className={n.kind === 'event' ? 'ev' : ''}><p>{n.body}</p><small>{who(n.author)}, {fmtDate(n.created_at)}</small></li>)}
            </ol>
          )}
          <form onSubmit={addNote} className="tm-compose">
            <textarea value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="What did you think? The team can read this." rows={3} maxLength={5000} aria-label="Add a note"
              onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) addNote(e); }} />
            <button className="tm-btn" type="submit" disabled={busy || !draft.trim()}>Add note</button>
          </form>
        </section>
      </aside>
    </>
  );
}
