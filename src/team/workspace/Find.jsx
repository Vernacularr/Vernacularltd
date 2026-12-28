// Searching messages, the quick search box, a group's details with its files, and closed projects.
import { useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Av, Dialog, Icon, Steps, Time, WsIllo, cx, dayName, linksIn, list, stamp, useLink, useStore } from './kit.jsx';
import { Nav } from './nav.js';
import { KIND, KIND_ICON, about, googlePreviewUrl, linkCard } from './files.js';
import { LinkPreview, Look, Sound, closedLine, openFile, subOf } from './Chat.jsx';

// Accents and the dots under Yoruba letters do not have to be typed.
const base = (c) => { const b = c.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase(); return b === '’' ? "'" : b; };
function flat(t) { let s = ''; const at = []; let i = 0; for (const c of t) { for (const x of base(c)) { s += x; at.push(i); } i += c.length; } at.push(t.length); return { s, at }; }
const words = (q) => flat(q.trim()).s.split(/\s+/).filter(Boolean);
function spots(t, ws) {
  const { s, at } = flat(t), a = [];
  for (const w of ws) { let i = -1; while ((i = s.indexOf(w, i + 1)) >= 0) a.push([at[i], at[i + w.length]]); }
  a.sort((x, y) => x[0] - y[0]); const o = [];
  for (const r of a) { const l = o.at(-1); if (l && r[0] <= l[1]) l[1] = Math.max(l[1], r[1]); else o.push([...r]); }
  return o.map(([x, y]) => { let e = y; while (/\p{M}/u.test(t[e] || '')) e++; return [x, e]; });
}
export function Mark({ t, ws, max = 230 }) {
  const a = spots(t, ws); let from = 0, to = t.length;
  if (t.length > max) { const c = a[0]?.[0] || 0; from = Math.max(0, c - 70); if (from) from = t.indexOf(' ', from) + 1 || from; to = Math.min(t.length, from + max); if (to < t.length) to = Math.max(t.lastIndexOf(' ', to), a[0]?.[1] || 0); }
  const out = []; let p = from;
  a.forEach(([x, y], i) => { if (x < from || y > to) return; out.push(t.slice(p, x), <mark key={i}>{t.slice(x, y)}</mark>); p = y; });
  return <>{from ? '… ' : ''}{out}{t.slice(p, to)}{to < t.length ? ' …' : ''}</>;
}
const asText = (s, x) => x.replace(/@\[([^\]]+)\]/g, (_, e) => `@${s.person(e).name}`);
function Where({ m }) {
  const s = useStore(), g = s.groups[m.g];
  if (g.kind === 'dm') return m.u === s.me ? `to ${s.first(s.other(g).e)}` : 'to you';
  return <>in <b>{g.name}</b>{m.p ? ', in a thread' : ''}{g.closed ? ', closed' : ''}</>;
}
// looks things up a moment after the typing stops, and ignores answers that arrive late
function useSearch(q, from, group, limit) {
  const s = useStore(), [out, set] = useState({ n: 0, list: [], for: '' });
  const key = [q.trim(), from, group].join('|'), long = words(q).join('').length >= 2;
  useEffect(() => {
    if (!long) { set({ n: 0, list: [], for: key }); return undefined; }
    let on = true;
    const t = setTimeout(() => s.rpc('ws_search', { p_q: q, ...(from && { p_from: from }), ...(group && { p_group: group }), p_limit: limit }).then((r) => on && set({ ...r, list: r.list.filter((m) => s.groups[m.g]), for: key }), (e) => on && set({ n: 0, list: [], for: key, err: e.message })), 180);
    return () => { on = false; clearTimeout(t); };
  }, [key, long]); // eslint-disable-line react-hooks/exhaustive-deps
  return { ...out, busy: out.for !== key };
}

// ── the quick box (Ctrl K) ──
let lastFind = '';
export function Jump({ onClose }) {
  const s = useStore(), nav = useContext(Nav), [q, setQ] = useState(''), [i, setI] = useState(0), box = useRef(null);
  const ws = words(q), found = useSearch(q, '', '', 4);
  const groups = Object.values(s.groups).filter((g) => ws.every((w) => flat(s.title(g)).s.includes(w))).sort((a, b) => !!a.closed - !!b.closed || new Date(b.last || b.at) - new Date(a.last || a.at));
  const known = new Set(s.dms().map((g) => s.other(g).e)), people = s.team.filter((p) => p.e !== s.me && !known.has(p.e) && ws.every((w) => flat(p.name).s.includes(w)));
  const go = (r) => { onClose(); nav.go(r); };
  const quickActions = [
    { k: 'act:in', label: 'Set status to In', sub: 'Status', do: () => { onClose(); s.status('in', false); s.say('Marked as In'); } },
    { k: 'act:site', label: 'Set status to On site', sub: 'Status', do: () => { onClose(); s.status('in', true); s.say('Marked as On site'); } },
    { k: 'act:busy', label: 'Set status to In a meeting', sub: 'Status', do: () => { onClose(); s.status('busy', false); s.say('Marked as In a meeting'); } },
    { k: 'act:brk', label: 'Set status to On a break', sub: 'Status', do: () => { onClose(); s.status('brk', false); s.say('Marked as On a break'); } },
    { k: 'act:todo', label: 'Open Activity', sub: 'Workspace', do: () => go({ v: 'act' }) },
    { k: 'act:hq', label: 'Open Vernacular HQ (Home)', sub: 'Workspace', do: () => go({ v: 'hq' }) },
    { k: 'act:office', label: 'Open Office (My Desk)', sub: 'Tasks', do: () => go({ v: 'office' }) },
    { k: 'act:projects', label: 'Open Projects & Deliverables', sub: 'Projects', do: () => go({ v: 'projects' }) },
    { k: 'act:docs', label: 'Open Playbook & Docs', sub: 'Pages', do: () => go({ v: 'docs' }) },
    { k: 'act:meetings', label: 'Open Meeting Notes', sub: 'Pages', do: () => go({ v: 'docs', scope: 'meeting' }) },
    ...(s.allTasks ? [{ k: 'act:tasks', label: 'Open All Tasks', sub: 'Tasks', do: () => go({ v: 'tasks' }) }] : []),
  ].filter((a) => ws.length > 0 && ws.every((w) => flat(`${a.label} ${a.sub}`).s.includes(w)));
  const taskHits = ws.length ? (s.tasks || []).filter((t) => ws.every((w) => flat(`${t.title} ${t.desc}`).s.includes(w))).slice(0, 4) : [];
  const delivHits = ws.length ? (s.deliverables || []).filter((d) => ws.every((w) => flat(`${d.subject} ${d.deliv} ${d.update}`).s.includes(w))).slice(0, 4) : [];
  const pageHits = ws.length ? (s.pages || []).filter((p) => ws.every((w) => flat(p.title).s.includes(w))).slice(0, 4) : [];
  const rows = [
    ...groups.slice(0, ws.length ? 5 : 8).map((g) => ({ k: g.id, do: () => go({ g: g.id }), el: <>{g.kind === 'dm' && <Av p={s.other(g)} />}<span className="trunc">{s.title(g)}</span><small>{g.kind === 'dm' ? s.other(g).job : g.closed ? 'Closed project' : g.kind === 'project' ? 'Project' : 'Team'}</small></> })),
    ...people.slice(0, ws.length ? 5 : 8).map((p) => ({ k: p.e, do: async () => { onClose(); const id = await s.dm(p.e); if (id) nav.go({ g: id }); }, el: <><Av p={p} /><span className="trunc">{p.name}</span><small>{p.job}</small></> })),
    ...taskHits.map((t, n) => ({ k: `tk:${t.id}`, head: n === 0 ? 'Tasks' : null, do: () => { onClose(); nav.go({ v: s.allTasks ? 'tasks' : 'office', t: t.id }); }, el: <><Icon n="check-square" /><span className="trunc">{t.title}</span><small>{t.g && s.groups[t.g] ? s.groups[t.g].name : t.status.replace('_', ' ')}</small></> })),
    ...delivHits.map((d, n) => ({ k: `dl:${d.id}`, head: n === 0 ? 'Deliverables' : null, do: () => { onClose(); nav.go({ g: d.g, tab: 'deliverables' }); }, el: <><Icon n="squares-four" /><span className="trunc">{d.subject}</span><small>{s.groups[d.g]?.name || 'Project'}</small></> })),
    ...pageHits.map((p, n) => ({ k: `pg:${p.id}`, head: n === 0 ? 'Pages & Docs' : null, do: () => { onClose(); nav.go(p.g && p.scope === 'project' ? { g: p.g, tab: 'docs', pg: p.id } : { v: 'docs', scope: p.scope, pg: p.id }); }, el: <><Icon n="file-text" /><span className="trunc">{p.title}</span><small>{p.scope}</small></> })),
    ...quickActions.map((a, n) => ({ k: a.k, head: n === 0 ? 'Quick actions' : null, do: a.do, el: <><span className="trunc">{a.label}</span><small>{a.sub}</small></> })),
    ...found.list.map((m, n) => ({ k: m.id, head: n === 0 ? 'Messages' : null, c: 'jmsg', do: () => { onClose(); nav.message({ g: m.g, id: m.id, p: m.p }); }, el: <><Av p={s.person(m.u)} status={false} /><span className="jm"><span className="trunc">{s.person(m.u).name} <Where m={m} /></span><span className="jt"><Mark t={asText(s, m.x) || (m.files || []).map((f) => f.name).join(', ')} ws={ws} max={90} /></span></span><small>{stamp(m.at)}</small></> })),
    ...(found.n > found.list.length ? [{ k: 'all', c: 'more', do: () => go({ v: 'find', q }), el: <span>See all {found.n} messages</span> }] : []),
    ...(!ws.length && lastFind ? [{ k: 'again', c: 'more', do: () => go({ v: 'find', q: lastFind }), el: <span>Search again for “{lastFind}”</span> }] : []),
  ];
  const at = Math.min(i, Math.max(0, rows.length - 1));
  useEffect(() => { box.current?.querySelector('.cur')?.scrollIntoView({ block: 'nearest' }); }, [at]);
  const keys = (e) => { const d = { ArrowDown: 1, ArrowUp: -1 }[e.key]; if (d && rows.length) { e.preventDefault(); setI((at + d + rows.length) % rows.length); } if (e.key === 'Enter' && rows[at]) { e.preventDefault(); rows[at].do(); } };
  return (
    <Dialog className="jump" aria-label="Search" onClose={onClose}>
      <div className="jh"><input autoFocus placeholder="Search messages, tasks, groups, or people…" aria-label="Search messages, tasks, groups and people" autoComplete="off" enterKeyHint="search" value={q} onChange={(e) => { setQ(e.target.value); setI(0); }} onKeyDown={keys} /><button type="button" className="x" aria-label="Close search" onClick={onClose}><Icon n="x" /></button></div>
      <div className="res" ref={box}>{rows.map((r, n) => <div key={r.k}>{r.head && <h3>{r.head}</h3>}<button type="button" className={cx('opt', r.c, n === at && 'cur')} onClick={r.do}>{r.el}</button></div>)}
        {!rows.length && <p>{found.busy ? 'Searching…' : found.err || `Nothing found for “${q}”. Check the spelling, or try one word.`}</p>}</div>
    </Dialog>
  );
}

// ── the full results page ──
export default function Find({ start }) {
  const s = useStore(), nav = useContext(Nav), [q, setQ] = useState(start || ''), [from, setFrom] = useState(''), [group, setGroup] = useState('');
  useEffect(() => { setQ(start || ''); }, [start]);
  const ws = words(q), r = useSearch(q, from, group, 200), long = ws.join('').length >= 2;
  useEffect(() => { if (long) lastFind = q.trim(); }, [q, long]);
  const groups = Object.values(s.groups).sort((a, b) => !!a.closed - !!b.closed || s.title(a).localeCompare(s.title(b)));
  return (
    <div className="log"><div className="hi fnd"><div className="fb">
      <label className="sl sq2">Search for<input className="inp" value={q} autoComplete="off" enterKeyHint="search" onChange={(e) => setQ(e.target.value)} /></label>
      <label className="sl">From<select className="inp" value={from} onChange={(e) => setFrom(e.target.value)}><option value="">Anyone</option>{Object.values(s.people).sort((a, b) => a.name.localeCompare(b.name)).map((p) => <option key={p.e} value={p.e}>{p.name}{p.e === s.me ? ' (you)' : ''}</option>)}</select></label>
      <label className="sl">In<select className="inp" value={group} onChange={(e) => setGroup(e.target.value)}><option value="">Everywhere</option>{groups.map((g) => <option key={g.id} value={g.id}>{s.title(g)}{g.closed ? ' (closed)' : ''}</option>)}</select></label></div>
      <div className="sr" aria-live="polite">{!long ? <p className="none">Type at least two letters.</p> : r.busy && !r.list.length ? <p className="none">Searching…</p> : r.err ? <p className="none">{r.err}</p>
        : !r.list.length ? <p className="none">No messages with “{q.trim()}”{from ? ` from ${s.person(from).name}` : ''}{group ? ` in ${s.title(s.groups[group])}` : ''}.{from || group ? <> <button type="button" onClick={() => { setFrom(''); setGroup(''); }}>Search everywhere</button></> : ' Check the spelling, or try one word.'}</p>
          : <><h2>{r.n} {r.n > 1 ? 'messages' : 'message'}{r.n > r.list.length ? `, newest ${r.list.length} shown` : ''}</h2><div className="acs">{r.list.map((m) => <button type="button" className="ac sres" key={m.id} onClick={() => nav.message({ g: m.g, id: m.id, p: m.p })}><Av p={s.person(m.u)} status={false} /><span className="tx"><span className="wh"><strong>{s.person(m.u).name}{m.u === s.me ? ' (you)' : ''}</strong> <Where m={m} /><Time at={m.at} day /></span>{m.x && <span className="bd"><Mark t={asText(s, m.x)} ws={ws} /></span>}{(m.files || []).map((f, i) => <span className="fn" key={i}><Icon n="file-text" /><span className="trunc"><Mark t={f.name} ws={ws} /></span></span>)}</span></button>)}</div></>}</div></div></div>
  );
}

// ── closed projects ──
export function Closed() {
  const s = useStore(), nav = useContext(Nav), a = Object.values(s.groups).filter((g) => g.closed).sort((x, y) => new Date(y.closed.at) - new Date(x.closed.at));
  return (
    <div className="log"><div className="hi fnd">
      {a.length ? (
        <div className="acs">{a.map((g) => <button type="button" className="cl" key={g.id} onClick={() => nav.go({ g: g.id })}><span><strong>{g.name}</strong><small>{subOf(g, s)}</small></span><span className="when">{closedLine(g, s)}</span></button>)}</div>
      ) : (
        <section className="ws-empty-card">
          <div className="ws-empty-stage" aria-hidden="true">
            <Steps />
            <WsIllo name="clipboard" accent="#FDC319" size={84} />
          </div>
          <h2>No closed projects</h2>
          <p>When a line manager closes a finished project, its messages and files move here so you can still read and search them.</p>
        </section>
      )}
    </div></div>
  );
}

// ── a group's details and everything shared in it ──
const DOCS = ['pdf', 'doc', 'sheet', 'slides', 'file'];
const FK = [['all', 'All', () => true], ['image', 'Photos', (x) => x.kind === 'image'], ['video', 'Videos', (x) => x.kind === 'video'], ['audio', 'Audio', (x) => x.kind === 'audio'], ['doc', 'Documents', (x) => DOCS.includes(x.kind)], ['link', 'Links', (x) => !!x.url]];
const Thumb = ({ f }) => { const u = useLink(f.thumb || f.path); return u ? <img src={u} alt="" loading="lazy" /> : null; };
export function Info({ g }) {
  const s = useStore(), nav = useContext(Nav), [msgs, setMsgs] = useState(null), [kind, setKind] = useState('all'), [q, setQ] = useState(''), [look, setLook] = useState(null), [previewFile, setPreviewFile] = useState(null), [ask, setAsk] = useState(false), [played, setPlayed] = useState(null);
  useEffect(() => { let on = true; s.rpc('ws_files', { p_group: g.id }).then((m) => on && setMsgs(m), (e) => { if (on) { setMsgs([]); s.say(e.message); } }); return () => { on = false; }; }, [g.id, g.last]); // eslint-disable-line react-hooks/exhaustive-deps
  const files = useMemo(() => (msgs || []).flatMap((m) => [...(m.files || []), ...linksIn(m.x).map((u) => linkCard(u)).filter(Boolean)].map((f) => ({ ...f, m }))), [msgs]);
  const t = FK.find((x) => x[0] === kind), ws = words(q), shown = files.filter((x) => t[2](x) && ws.every((w) => flat(`${x.name} ${s.person(x.m.u).name}`).s.includes(w)));
  const pics = shown.filter((x) => x.kind === 'image'), project = g.kind === 'project', others = g.who.length - 1, waiting = s.waiting.filter((x) => x.g === g.id).length;
  const open = (x) => { if (x.kind === 'image') setLook(pics.indexOf(x)); else if (x.kind === 'audio' || x.kind === 'video') setPlayed(played === x ? null : x); else if (x.url && (x.embed || googlePreviewUrl(x.url))) setPreviewFile(x); else openFile(s, x); };
  const close = async () => { setAsk(false); if (s.call.group === g.id) s.call.leave(true); if (await s.run(s.rpc('ws_close', { p_group: g.id, p_closed: true }).then(() => s.boot()).then(() => true))) { s.say(`${g.name} is closed`); nav.go({ v: 'closed' }); } };
  return (
    <div className="log"><div className="info">
      <section className="start"><h2>{g.name}</h2><p>{subOf(g, s)}.</p><Steps /></section>
      <div className="cols"><div>
        <section><h3>About</h3><p className="ab2">{g.about || `No description yet.${s.manager ? ' Add one under Edit details.' : ' A line manager can add one.'}`}</p></section>
        <section><div className="fh"><h3>Files <span className="num">{files.length || ''}</span></h3><input className="inp" placeholder="Find a file or person" aria-label="Find a file or person" autoComplete="off" value={q} onChange={(e) => setQ(e.target.value)} /></div>
          <div className="seg fk" role="group" aria-label="Show">{FK.map(([k, l]) => <button type="button" key={k} aria-pressed={kind === k} onClick={() => setKind(k)}>{l}</button>)}</div>
          <div className="fl">{!msgs ? <p className="none">Loading…</p> : !files.length ? <p className="none">Nothing has been shared here yet. Files you add to a message show on this page.</p> : !shown.length ? <p className="none">{q.trim() ? `No file or person called “${q.trim()}” here.` : `No ${t[1].toLowerCase()} shared yet.`}</p>
            : kind === 'image' ? <div className="grid">{shown.map((x, i) => <button type="button" key={x.path} onClick={() => setLook(i)} aria-label={`Open ${x.name}`}><Thumb f={x} /><span className="trunc">{x.name}</span></button>)}</div>
              : shown.map((x, i) => <div key={(x.path || x.url) + i}><div className="fr"><button type="button" className="fo" onClick={() => open(x)}><span className="ic">{x.kind === 'image' ? <Thumb f={x} /> : <Icon n={KIND_ICON[x.kind] || 'file-text'} />}</span><span className="ft"><strong className="trunc">{x.name}</strong><small>{x.url ? x.ext : about(x) || KIND[x.kind]}</small></span></button>
                <span className="by"><span className="trunc">{s.person(x.m.u).name}</span><small>{dayName(x.m.at)}</small></span>
                <span className="fa">{!x.url && <button type="button" aria-label={`Download ${x.name}`} title="Download" onClick={() => openFile(s, x, true)}><Icon n="download-simple" /></button>}<button type="button" aria-label={`Show ${x.name} in the chat`} title="Show in chat" onClick={() => nav.message({ g: g.id, id: x.m.id, p: x.m.p })}><Icon n="chat-teardrop-text" /></button></span></div>
                {played === x && (x.kind === 'audio' ? <Sound f={x} /> : <Play f={x} />)}</div>)}</div></section></div>
      <div><section><h3>{project ? 'Project' : 'Group'}</h3><dl>{project ? <>{g.client && <><dt>Client</dt><dd>{g.client}</dd></>}<dt>Services</dt><dd>{list(g.services)}</dd></> : <><dt>Kind</dt><dd>{g.auto === 'managers' ? 'Private, only line managers can see it' : g.auto === 'all' ? 'Everyone at Vernacular' : 'Internal'}</dd></>}{g.by && <><dt>Created by</dt><dd>{s.person(g.by).name}</dd></>}<dt>Alerts</dt><dd>Every message alerts everyone</dd>{project && <><dt>Status</dt><dd>{g.closed ? closedLine(g, s) : 'Open'}</dd></>}</dl>
        <p className="hint">Only line managers can change these details{project ? ` or ${g.closed ? 'reopen' : 'close'} the project` : ''}.</p>
        {s.manager && <div className="acts2">{!g.closed && <button type="button" className="btn" onClick={() => nav.go({ g: g.id, v: 'edit' })}>Edit details</button>}{project && <button type="button" className="btn" onClick={() => (g.closed ? nav.reopen(g) : setAsk(true))}>{g.closed ? 'Reopen project' : 'Close project'}</button>}</div>}</section>
        <section><h3>People <span className="num">{g.who.length}</span></h3>{g.who.map(({ e }) => <button type="button" className="pp" key={e} onClick={() => nav.person(e)}><Av p={s.person(e)} /><div><strong className="trunc">{s.person(e).name}{e === s.me ? ' (you)' : ''}</strong><small className="trunc">{s.role(g, e)}</small></div></button>)}</section></div></div></div>
      {look !== null && <Look files={pics} start={look} onClose={() => setLook(null)} />}
      {previewFile && <LinkPreview f={previewFile} onClose={() => setPreviewFile(null)} />}
      {ask && <Dialog className="ask shutd" aria-labelledby="shT" onClose={() => setAsk(false)}><form onSubmit={(e) => { e.preventDefault(); close(); }}><header><div><h2 id="shT">Close {g.name}?</h2></div></header>
        <ul><li>It leaves the sidebar for all {others + 1} people, and the chat says you closed it.</li><li>Every message and file stays. You can still read and search them.</li><li>Nobody can send messages here until a line manager reopens it.</li></ul>
        {waiting > 0 && <p className="warn">{waiting} {waiting > 1 ? 'messages' : 'message'} here {waiting > 1 ? 'are' : 'is'} still waiting for you in Activity. Closing takes {waiting > 1 ? 'them' : 'it'} off that list.</p>}
        <footer><button type="button" className="btn" onClick={() => setAsk(false)}>Keep it open</button><button className="btn dark">Close project</button></footer></form></Dialog>}
    </div>
  );
}
function Play({ f }) { const u = useLink(f.path); return u ? <video className="vid" src={u} controls autoPlay playsInline aria-label={f.name} /> : <p className="hint">Loading…</p>; }
