// Your own profile page, and someone else's beside the chat.
import { useContext, useState } from 'react';
import { Big, Icon, ROLES, Steps, cx, dot, statusText, useStore } from './kit.jsx';
import { Nav } from './nav.js';
import { Err, useProblems } from './Group.jsx';

// cropped square from the middle and kept small
async function square(file) {
  const b = await createImageBitmap(file), z = Math.min(b.width, b.height), c = document.createElement('canvas');
  c.width = c.height = 320;
  const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, 320, 320); g.drawImage(b, (b.width - z) / 2, (b.height - z) * 0.35, z, z, 0, 0, 320, 320);
  for (const q of [0.82, 0.6, 0.4]) { const d = c.toDataURL('image/jpeg', q); if (d.length < 58000) return d; }
  throw new Error('too big');
}

export default function Me() {
  const s = useStore(), nav = useContext(Nav), p = s.mine;
  const groups = s.shared(s.me).filter((g) => !g.auto && !s.joining(g));
  const was = () => ({ name: p.name, job: p.job, phone: p.phone, about: p.about, photo: s.photo(p) || '', roles: Object.fromEntries(groups.map((g) => [g.id, s.role(g, s.me)])) });
  const [f, set] = useState(was), [busy, setBusy] = useState(false), [pic, setPic] = useState('');
  const { bad, form, clear, check } = useProblems();
  const put = (k, v) => { set((x) => ({ ...x, [k]: v })); clear(k); };
  const old = was(), changed = ['name', 'job', 'phone', 'about', 'photo'].some((k) => f[k].trim() !== old[k]) || groups.some((g) => (f.roles[g.id] ?? '').trim() !== old.roles[g.id]);
  const first = !p.job;
  const choose = async (file) => { if (!file) return; try { put('photo', await square(file)); setPic(''); } catch { setPic('That file would not open as a picture. Try a JPG or PNG.'); } };
  const save = async (e) => {
    e.preventDefault();
    if (!check({ name: f.name.trim() ? '' : 'Enter your name.', job: f.job.trim() ? '' : 'Enter your job title.', phone: !f.phone.trim() || /^[+\d][\d\s-]{6,}$/.test(f.phone.trim()) ? '' : 'Use numbers only, like 0803 000 0000.' })) return;
    setBusy(true);
    const roles = Object.fromEntries(groups.filter((g) => f.roles[g.id]?.trim() && f.roles[g.id].trim() !== old.roles[g.id]).map((g) => [g.id, f.roles[g.id]]));
    const ok = await s.run(s.rpc('ws_profile', { p: { name: f.name, job: f.job, phone: f.phone, about: f.about, photo: f.photo, roles } }).then(() => s.boot()).then(() => s.loadPhotos()).then(() => true));
    setBusy(false);
    if (ok) { s.say('Profile saved'); if (first) nav.home(); }
  };
  const field = (k, label, max, x) => <div className="fld"><label htmlFor={`p-${k}`}>{label}</label><input className="inp" id={`p-${k}`} value={f[k]} maxLength={max} autoComplete="off" onChange={(e) => put(k, e.target.value)} {...x} /><Err>{bad[k]}</Err></div>;
  return (
    <>
      <div className="log">
        <form id="pf" className="nf" noValidate ref={form} onSubmit={save}>
          <section className="start card"><Big p={p} name={f.name || '?'} photo={f.photo || null} /><div className="ct"><h2 className={cx(!f.name.trim() && 'empty')}>{f.name.trim() || 'Your name'}</h2><p>{f.job.trim() || 'Your job title'}<span className="now"><span className={cx('sq', dot(p))} />{statusText(p)}</span></p></div><Steps /></section>
          <div className="cols"><div>
            <fieldset><legend>Photo</legend><div className="ph"><label className="btn up"><input type="file" accept="image/*" onChange={(e) => { choose(e.target.files[0]); e.target.value = ''; }} />{f.photo ? 'Change photo' : 'Choose a photo'}</label>{f.photo && <button type="button" className="btn" onClick={() => put('photo', '')}>Remove</button>}<span>A clear picture of your face works best.</span></div><Err>{pic}</Err></fieldset>
            <div className="two even">{field('name', 'Name', 50)}{field('job', 'Job title', 50, { placeholder: 'Designer' })}{field('phone', 'Phone or WhatsApp', 20, { inputMode: 'tel' })}{field('about', 'Come to me for', 60)}</div>
            <fieldset><legend>Your online history</legend><div className="rows"><div className="lrow"><div><p>See the days and times recorded for you. Your teammates cannot see them unless the app admin gives them access.</p></div><button type="button" className="btn" onClick={() => nav.go({ v: 'hist', p: s.me })}>Open</button></div></div></fieldset>
          </div>
          {groups.length > 0 && <fieldset><legend>Your role in each group</legend><p className="hint">Shown next to your name in that group.</p><div className="rows">{groups.map((g) => <label className="rl" key={g.id}><span className="trunc">{g.name}</span><input className="inp" list="roleList" maxLength={40} value={f.roles[g.id] ?? ''} onChange={(e) => put('roles', { ...f.roles, [g.id]: e.target.value })} /></label>)}</div><datalist id="roleList">{ROLES.map((r) => <option key={r} value={r} />)}</datalist></fieldset>}
          </div></form>
      </div>
      <div className="foot"><p aria-live="polite">{first ? 'Add your job title so the team knows who you are.' : changed ? 'You have changes that are not saved.' : 'Everything is saved.'}</p><button type="button" className="btn" onClick={nav.home}>{first ? 'Later' : 'Cancel'}</button><button className="btn dark" form="pf" disabled={busy}>{busy ? 'Saving…' : 'Save changes'}</button></div>
    </>
  );
}

export function PersonPanel({ e, g }) {
  const s = useStore(), nav = useContext(Nav), p = s.person(e), nm = p.name.split(' ')[0];
  const why = s.reach.filter((r) => r.to === e && r.state === 'said' && r.why && p.back).at(-1);
  const tel = p.phone.replace(/[^\d+]/g, '');
  return (
    <>
      <div className="phead"><h2>Profile</h2><button type="button" className="x" aria-label="Close profile" onClick={() => nav.setPanel(null, true)}><Icon n="x" /></button></div>
      <div className="pbody pr">
        <Big p={p} className="wide" /><h2>{p.name}</h2><p className="job">{g && g.kind !== 'dm' && g.who.some((x) => x.e === e) ? s.role(g, e) : p.job}</p>
        <p className="now"><span className={cx('sq', dot(p))} />{statusText(p)}</p>
        {why && <p className="why"><strong>{why.why}</strong><small>Only {why.from === s.me ? 'you' : s.first(why.from)} and line managers can see this.</small></p>}
        {p.active && e !== s.me && <div className="act"><button type="button" className="btn dark" onClick={async () => { const id = await s.dm(e); if (id) nav.go({ g: id }); }}>Message</button><button type="button" className="btn" onClick={async () => { const id = await s.dm(e); if (id) { nav.go({ g: id }); s.call.join(s.groups[id]); } }}><Icon n="headphones" />Holler</button></div>}
        <dl>{p.about && <><dt>Come to {nm} for</dt><dd>{p.about}</dd></>}{p.phone && <><dt>Phone or WhatsApp</dt><dd className="num"><a href={`tel:${tel}`}>{p.phone}</a></dd></>}<dt>Email</dt><dd className="brk-all"><a href={`mailto:${p.e}`}>{p.e}</a></dd></dl>
        <h3>Groups you share</h3>{s.shared(e).map((x) => <button type="button" className="gr" key={x.id} onClick={() => nav.go({ g: x.id })}><span className="trunc">{x.name}</span><small className="trunc">{s.role(x, e)}</small></button>)}
        {s.history && <button type="button" className="gr adm" onClick={() => nav.go({ v: 'hist', p: e })}><span>Online history</span><Icon n="caret-right" /></button>}
      </div>
    </>
  );
}
