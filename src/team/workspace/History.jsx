// Online history: the whole team by day or week, one person over time, and who may look.
// Each person can always see their own. The whole team's is for the app admin and the people they allow.
import { useContext, useEffect, useState } from 'react';
import { Av, Icon, addDays, atNoon, cx, hm, iso, mins, some, useStore, weekday } from './kit.jsx';
import { Nav } from './nav.js';

const WD = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'], T0 = 420, T1 = 1080, KIND = { in: 'In', busy: 'In a meeting', brk: 'On a break' };
const dm = (d) => { const x = atNoon(d); return `${x.getUTCDate()} ${x.toLocaleDateString('en-GB', { month: 'long', timeZone: 'Africa/Lagos' })}`; };
const pct = (m) => `${((Math.max(T0, Math.min(T1, m)) - T0) / (T1 - T0) * 100).toFixed(2)}%`;
const dur = (m) => (m < 60 ? `${m}m` : `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m`);
const monday = (d) => addDays(d, -weekday(d));
const workday = (d) => (weekday(d) > 4 ? addDays(d, 4 - weekday(d)) : d);

// turns the list of status changes into one line for each person and day
function days(data) {
  const out = {}, today = iso(), now = mins(Date.now());
  for (const r of data.log) (out[`${r.e} ${iso(r.at)}`] ||= []).push(r);
  for (const k in out) {
    const d = k.split(' ')[1], a = out[k], seg = []; let open = null, auto = false;
    for (const r of a) {
      const m = mins(r.at);
      if (open && m > open.m) seg.push([open.m, m, open.s]);
      open = r.s === 'off' ? null : { m, s: r.s }; auto = r.s === 'off' && r.auto;
    }
    const still = !!open && d === today;
    if (open) { const end = still ? now : Math.max(open.m, 1020); if (end > open.m) seg.push([open.m, end, open.s]); if (!still) auto = true; }
    const s = mins(a.find((r) => r.s !== 'off')?.at || a[0].at);
    out[k] = { s, e: seg.at(-1)?.[1] ?? s, now: still, auto, site: a.some((r) => r.site), seg, on: seg.reduce((n, c) => (c[2] === 'brk' ? n : n + Math.max(0, Math.min(c[1], 1020) - Math.max(c[0], 540))), 0) };
  }
  return (p, d) => out[`${p} ${d}`] || { note: data.leave.some((l) => l.e === p && l.from <= d && l.to >= d) ? 'Leave' : d > today ? '' : d === today ? 'Not in yet' : !data.started || d < iso(data.started) ? 'Not recorded' : 'Not in' };
}
const said = (r) => r.note ?? `In at ${hm(r.s)}, ${r.now ? 'still in' : `out at ${hm(r.e)}${r.auto ? ', ended automatically' : ''}`}`;

function Line({ r }) {
  const [tip, setTip] = useState(null);
  const show = (e, c) => { const b = e.currentTarget.getBoundingClientRect(); setTip({ x: Math.max(80, Math.min(innerWidth - 80, b.left + b.width / 2)), y: b.top, c }); };
  return (
    <div className="tl" role="img" aria-label={r.note !== undefined ? r.note : `${said(r)}. ${r.seg.filter((c) => c[2] !== 'in').map((c) => `${KIND[c[2]]} ${hm(c[0])} to ${hm(c[1])}`).join(', ')}`}>
      {r.note !== undefined ? <em>{r.note}</em> : r.seg.filter((c) => c[1] > T0 && c[0] < T1).map((c, i) => <i key={i} className={c[2]} style={{ left: pct(c[0]), width: `max(3px, calc(${pct(c[1])} - ${pct(c[0])} - 2px))` }} onPointerEnter={(e) => show(e, c)} onPointerLeave={() => setTip(null)} />)}
      {tip && <div className="tip at" style={{ left: tip.x, top: tip.y }}><strong>{hm(tip.c[0])} to {r.now && tip.c[1] === r.e ? 'now' : hm(tip.c[1])}</strong>{KIND[tip.c[2]]}</div>}
    </div>
  );
}
const Mini = ({ r }) => <div className="tl mini" aria-hidden="true"><i className="in" style={{ left: `${Math.max(0, (r.s - 480) / 6).toFixed(1)}%`, right: `${Math.max(0, (1080 - r.e) / 6).toFixed(1)}%` }} /></div>;
const Axis = () => <div className="ax num" aria-hidden="true">{[480, 540, 660, 780, 900, 1020].map((m) => <span key={m} style={{ left: pct(m) }}>{hm(m).replace(':00', '')}{m === 540 ? 'am' : m === 1020 ? 'pm' : ''}</span>)}</div>;
const Key = () => <ul className="key"><li><i className="in" />In</li><li><i className="busy" />In a meeting</li><li><i className="brk" />On a break</li></ul>;
const Cells = ({ r }) => (r.note !== undefined ? <><td /><td /><td /></> : <><td className="num" data-l="In">{hm(r.s)}</td><td className="num" data-l="Out">{r.now ? 'Still in' : hm(r.e)}{r.auto && <small>Automatic</small>}</td><td className="num on" data-l="Online">{dur(r.on)}</td></>);

export function useSeers(p) {
  const s = useStore();
  const all = [...new Set([...(p && p !== s.me ? [p] : []), ...(s.seers || [])])].filter((e) => e !== s.me).map((e) => s.first(e));
  if (!s.history) return 'You, the app admin and anyone they allow can see this';
  return all.length ? `${some(['You', ...all], 5)} can see this` : 'Only you can see this';
}

export default function History({ who }) {
  const s = useStore(), nav = useContext(Nav), today = iso(), last = workday(today);
  const p = s.history ? who : s.me;
  const [mode, setMode] = useState('day'), [day, setDay] = useState(last), [data, setData] = useState(null), [err, setErr] = useState('');
  const mon = monday(day), from = p ? addDays(monday(last), -7) : mon, to = p ? addDays(monday(last), 4) : addDays(mon, 4);
  // looked up again when someone's status changes, and every minute while today is showing
  const stampNow = Object.values(s.people).map((x) => x.since).join() + Math.floor(Date.now() / 60e3);
  useEffect(() => {
    let on = true;
    s.rpc('ws_history', { p_from: from, p_to: to, ...(p && { p_email: p }) }).then((d) => { if (!on) return; s.seers = [...new Set([...d.admins, ...d.access])]; s.allowed = d.access; s.admins = d.admins; s.bump(); setData({ ...d, rec: days(d), from }); setErr(''); }, (e) => on && setErr(e.message));
    return () => { on = false; };
  }, [from, to, p, to >= today ? stampNow : '']); // eslint-disable-line react-hooks/exhaustive-deps
  if (!data || data.from !== from) return <div className="log"><div className="hi"><p className="none">{err || 'Loading…'}</p></div></div>;
  const { rec } = data;
  return (
    <div className="log"><div className="hi">
      {p ? <Person p={p} rec={rec} last={last} today={today} onProfile={() => nav.person(p)} /> : <Team {...{ s, nav, rec, day, setDay, mode, setMode, last, today, started: data.started }} />}
      <p className="rule">Recorded Monday to Friday from the status each person sets. Time online counts 9:00 to 5:00, without breaks. If someone forgets to mark “Finished for today”, their day ends at 5:00 and shows as automatic.</p></div></div>
  );
}

function Team({ s, nav, rec, day, setDay, mode, setMode, last, today, started }) {
  const all = s.team.sort((a, b) => a.name.localeCompare(b.name)), isDay = mode === 'day', mon = monday(day), thisWeek = mon === monday(last), isToday = day === today;
  const inn = all.filter((p) => rec(p.e, day).note === undefined).length, miss = (t) => all.filter((p) => rec(p.e, day).note === t).map((p) => p.name.split(' ')[0]);
  const part = (a, one, many) => (a.length ? ` ${some(a, 4)} ${a.length > 1 ? many : one}.` : '');
  const sum = isDay ? `${inn} of ${all.length} ${isToday ? 'in so far' : `${inn === 1 ? 'was' : 'were'} in`}.${isToday ? part(miss('Leave'), 'is on leave', 'are on leave') + part(miss('Not in yet'), 'is not in yet', 'are not in yet') : part(miss('Leave'), 'was on leave', 'were on leave') + part(miss('Not in'), 'did not check in', 'did not check in')}`
    : `${thisWeek ? 'This week so far' : mon === addDays(monday(last), -7) ? 'Last week' : 'Week'}. Choose a person to see their days in full.`;
  const fri = addDays(mon, 4), title = isDay ? `${isToday ? 'Today, ' : ''}${WD[weekday(day)]} ${dm(day)}` : `${dm(mon).split(' ')[1] === dm(fri).split(' ')[1] ? dm(mon).split(' ')[0] : dm(mon)} to ${dm(fri)}`;
  const step = (n) => { if (!isDay) { const d = addDays(day, 7 * n); setDay(d > last ? last : d); return; } let d = addDays(day, n); while (weekday(d) > 4) d = addDays(d, n); setDay(d); };
  const prev = started && (isDay ? day : mon) > iso(started), next = isDay ? day < last : !thisWeek;
  const person = (p, small) => <th scope="row"><button type="button" className="hp" onClick={() => nav.go({ v: 'hist', p: p.e })}><Av p={p} status={false} /><span><strong className="trunc">{p.name}</strong><small className="trunc">{small}</small></span></button></th>;
  return (
    <>
      <div className="hbar"><div className="ht"><h2>{title}</h2><p>{sum}</p></div>
        <div className="seg" role="group" aria-label="Show"><button type="button" aria-pressed={isDay} onClick={() => setMode('day')}>Day</button><button type="button" aria-pressed={!isDay} onClick={() => setMode('week')}>Week</button></div>
        <div className="nav"><button type="button" aria-label={`${isDay ? 'Day' : 'Week'} before`} disabled={!prev} onClick={() => step(-1)}><Icon n="caret-left" /></button><button type="button" className="nx" aria-label={`${isDay ? 'Day' : 'Week'} after`} disabled={!next} onClick={() => step(1)}><Icon n="caret-left" /></button></div></div>
      {isDay && <Key />}
      {isDay ? <table className={cx('ht-day', isToday && 'now')} style={{ '--now': pct(mins(Date.now())) }}><thead><tr><th>Person</th><th className="axc"><Axis /></th><th>In</th><th>Out</th><th>Online</th></tr></thead><tbody>{all.map((p) => { const r = rec(p.e, day); return <tr key={p.e}>{person(p, r.site ? 'On site' : p.job)}<td className="tlc"><Line r={r} /></td><Cells r={r} /></tr>; })}</tbody></table>
        : <table className="ht-week"><thead><tr><th>Person</th>{WD.map((x, i) => <th key={x}>{x.slice(0, 3)} {dm(addDays(mon, i)).split(' ')[0]}</th>)}<th>Online</th></tr></thead><tbody>{all.map((p) => <tr key={p.e}>{person(p, p.job)}{WD.map((x, i) => { const r = rec(p.e, addDays(mon, i)); return <td key={x} data-d={x.slice(0, 3)}>{r.note !== undefined ? <span className="nt">{r.note}</span> : <><Mini r={r} /><span className="num io"><b>{hm(r.s)}</b> <span>to {r.now ? 'now' : hm(r.e)}</span></span></>}</td>; })}<td className="num on" data-l="Online">{dur(WD.reduce((t, _, i) => t + (rec(p.e, addDays(mon, i)).on || 0), 0))}</td></tr>)}</tbody></table>}
    </>
  );
}

function Person({ p, rec, last, today, onProfile }) {
  const s = useStore(), m1 = monday(last), m0 = addDays(m1, -7), span = (m) => WD.map((_, i) => addDays(m, i)).filter((d) => d <= today);
  const rs = [...span(m0), ...span(m1)].map((d) => rec(p, d)), done = rs.filter((r) => r.note === undefined), cnt = (t) => rs.filter((r) => r.note === t).length;
  const avg = done.length ? Math.round(done.reduce((t, r) => t + r.s, 0) / done.length) : 0, n = (c, t) => (c ? ` ${c} ${c > 1 ? 'days' : 'day'} ${t}.` : '');
  const week = (m, t) => <><h3>{t}<span className="num">{dur(span(m).reduce((a, d) => a + (rec(p, d).on || 0), 0))} online</span></h3><table className="ht-day per"><thead><tr><th>Day</th><th className="axc"><Axis /></th><th>In</th><th>Out</th><th>Online</th></tr></thead><tbody>{span(m).reverse().map((d) => { const r = rec(p, d); return <tr key={d}><th scope="row"><strong>{WD[weekday(d)]}</strong><small>{dm(d)}{r.site ? ', on site' : ''}</small></th><td className="tlc"><Line r={r} /></td><Cells r={r} /></tr>; })}</tbody></table></>;
  return (
    <>
      <div className="hbar"><div className="ht"><h2>{done.length ? `Usually in around ${hm(avg)}` : 'Nothing recorded yet'}</h2><p>Over the last two weeks.{n(done.filter((r) => r.site).length, 'on site')}{n(cnt('Leave'), 'on leave')}{n(cnt('Not in'), 'with no check-in')}</p></div>{p !== s.me && <button type="button" className="btn" onClick={onProfile}>Profile</button>}</div>
      <Key />{week(m1, 'This week')}{week(m0, 'Last week')}
    </>
  );
}

export function AccessPanel() {
  const s = useStore(), nav = useContext(Nav), admins = s.admins || [], allowed = s.allowed || [];
  const flip = async (e) => {
    const on = !allowed.includes(e);
    s.allowed = on ? [...allowed, e] : allowed.filter((x) => x !== e); s.seers = [...admins, ...s.allowed]; s.bump();
    if (await s.run(s.rpc('ws_history_allow', { p_email: e, p_on: on }).then(() => true))) s.say(`${s.first(e)} ${on ? 'can now see' : 'can no longer see'} the team’s online history`);
    else { s.allowed = allowed; s.seers = [...admins, ...allowed]; s.bump(); }
  };
  return (
    <>
      <div className="phead"><h2>Who can see this</h2><button type="button" className="x" aria-label="Close" onClick={() => nav.setPanel(null)}><Icon n="x" /></button></div>
      <div className="pbody acc"><p>Everyone can see who is in right now. Each person can look back at their own days. Only the people {s.admin ? 'ticked here' : 'below'} can look back at the whole team.</p>
        {admins.map((e) => <div className="pp own" key={e}><Av p={s.person(e)} /><div><strong className="trunc">{s.person(e).name}{e === s.me ? ' (you)' : ''}</strong><small>App admin, always on</small></div></div>)}
        {s.team.filter((p) => !admins.includes(p.e) && (s.admin || allowed.includes(p.e))).sort((a, b) => a.name.localeCompare(b.name)).map((p) => <label className="pick" key={p.e}><Av p={p} /><span className="pn"><strong className="trunc">{p.name}</strong><small className="trunc">{p.job}</small></span>{s.admin && <input type="checkbox" checked={allowed.includes(p.e)} onChange={() => flip(p.e)} aria-label={`Let ${p.name} see online history`} />}</label>)}</div>
    </>
  );
}
