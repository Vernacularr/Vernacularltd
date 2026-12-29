// Creating a group, changing its details, and choosing your role when you join one.
import { useContext, useEffect, useRef, useState } from 'react';
import { Av, Icon, ROLES, SERVICES, Steps, cx, list, some, useStore, is, PHONE } from './kit.jsx';
import { Nav } from './nav.js';
import { PROJECT_STAGES, PROJECT_TEMPLATES, SinglePersonPopover, StagePopover } from './Projects.jsx';
import { DateRemindPanel, PeoplePopover, shortDate } from './TaskCells.jsx';
import { Popover } from '@base-ui/react/popover';

function InlineDateBtn({ value, placeholder, onChange }) {
  const [open, setOpen] = useState(false);
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger className={cx('vt-form-pick num', !value && 'empty')}>
        <span>{value ? shortDate(value) : placeholder}</span>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner sideOffset={5} align="start" className="vt-pop-pos">
          <Popover.Popup className="vt-pop-card vt-pop-cal">
            <DateRemindPanel
              initialDate={value}
              initialRemind="none"
              submitLabel="Set date"
              onSubmit={({ due }) => { onChange(due); setOpen(false); }}
              onClear={() => { onChange(''); setOpen(false); }}
            />
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}

export function RoleField({ value, own, onChange, name }) {
  return (
    <>
      <div className="chips" role="radiogroup" aria-label="Your role">{ROLES.map((r) => <label className="chip" key={r}><input type="radio" name={name} checked={value === r && !own} onChange={() => onChange({ role: r, own: '' })} /><span>{r}</span></label>)}</div>
      <input className="inp" value={own} maxLength={40} placeholder="Or write your own" aria-label="Write your own role" autoComplete="off" onChange={(e) => onChange({ role: e.target.value ? '' : value, own: e.target.value })} />
    </>
  );
}
export const Err = ({ children }) => (children ? <p className="err" role="alert">{children}</p> : null);
// shows the first problem on screen
export function useProblems() {
  const [bad, setBad] = useState({});
  const form = useRef(null), jump = useRef(false);
  useEffect(() => { if (!jump.current) return; jump.current = false; const e = form.current?.querySelector('.err'); const box = e?.closest('fieldset,.fld'); box?.scrollIntoView({ block: 'center' }); box?.querySelector('input:not([type=file]),select')?.focus({ preventScroll: true }); }, [bad]);
  return { bad, form, clear: (...k) => setBad((b) => { const c = { ...b }; k.forEach((x) => delete c[x]); return c; }), check(o) { const b = Object.fromEntries(Object.entries(o).filter((x) => x[1])); jump.current = true; setBad(b); return !Object.keys(b).length; } };
}
export const FormHead = ({ title, sub, onBack }) => <><button type="button" className="back" aria-label="Back" onClick={onBack}><Icon n="caret-left" /></button><div className="t"><h1 className="trunc">{title}</h1><p className="trunc">{sub}</p></div><button type="button" className="x close" aria-label="Close" onClick={onBack}><Icon n="x" /></button></>;

export default function GroupForm({ g }) {
  const s = useStore(), nav = useContext(Nav);
  const initMgrs = g
    ? (Array.isArray(g.mgrs) && g.mgrs.length ? g.mgrs : (g.mgr ? [g.mgr] : []))
    : [s.me];
  const [f, set] = useState(() => (g ? { kind: g.kind, name: g.name, client: g.client, svc: g.services, about: g.about, who: g.who.map((x) => x.e).filter((e) => e !== s.me), role: '', own: '', stage: g.stage || 'in_progress', lead: g.lead || s.me, mgrs: initMgrs, start: g.start || '', end: g.end || '', tpl: g.tpl || '' }
    : { kind: 'project', name: '', client: '', svc: [], about: '', who: [], role: '', own: '', stage: 'in_progress', lead: s.me, mgrs: [s.me], start: '', end: '', tpl: '' }));
  const [busy, setBusy] = useState(false);
  const { bad, form, clear, check } = useProblems();
  const name = useRef(null);
  useEffect(() => { if (!g && !is(PHONE)) name.current?.focus(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const put = (o, ...ok) => { set((x) => ({ ...x, ...o })); clear(...ok); };
  const flip = (k, v) => put({ [k]: f[k].includes(v) ? f[k].filter((x) => x !== v) : [...f[k], v] }, k);
  const project = f.kind === 'project', auto = g?.auto, team = s.team.filter((p) => p.e !== s.me).sort((a, b) => a.name.localeCompare(b.name));
  const all = team.length > 0 && f.who.length === team.length;
  const out = f.who.map((e) => s.person(e)).filter((p) => p.status === 'off').map((p) => p.name.split(' ')[0]);
  const back = () => (g ? nav.go({ g: g.id, v: 'info' }) : nav.home());
  const gone = g ? g.who.filter((x) => x.e !== s.me && !f.who.includes(x.e)).map((x) => s.first(x.e)) : [], added = g ? f.who.filter((e) => !g.who.some((x) => x.e === e)).map((e) => s.first(e)) : [];

  const save = async (e) => {
    e.preventDefault();
    const nm = f.name.trim(), role = f.own.trim() || f.role;
    const twin = Object.values(s.groups).some((x) => x.kind !== 'dm' && x.id !== g?.id && x.name.toLowerCase() === nm.toLowerCase());
    if (!check({ name: !nm ? 'Give the group a name.' : twin ? 'There is already a group with this name.' : '', svc: project && !f.svc.length ? 'Choose at least one service.' : '', role: !g && !role ? 'Choose your role, or write your own.' : '', who: !auto && !f.who.length ? 'Add at least one person.' : '' })) return;
    setBusy(true);
    try {
      const id = await s.rpc('ws_group_save', { p_id: g?.id || null, p: { kind: f.kind, name: nm, client: f.client, services: f.svc, about: f.about, who: f.who, role, stage: f.stage, lead: f.lead || null, mgr: f.mgrs[0] || null, mgrs: f.mgrs, start: f.start || null, end: f.end || null, tpl: f.tpl || null } });
      await s.boot();
      if (g) { s.say('Details saved'); nav.go({ g: g.id, v: 'info' }, true); } else nav.go({ g: id }, true);
    } catch (x) { setBusy(false); if (/already a group/.test(x.message)) check({ name: x.message }); else s.say(x.message); }
  };
  return (
    <>
      <div className="log">
        <form id="nf" className="nf" noValidate ref={form} onSubmit={save}>
          <section className="start"><h2 className={cx(!f.name.trim() && 'empty')}>{f.name.trim() || 'Name your group'}</h2><p>{project ? [some(f.svc), f.client.trim() && `for ${f.client.trim()}`].filter(Boolean).join(', ') || 'Choose the services below' : 'Internal'}</p><Steps /></section>
          <div className="cols"><div>
            {!g && <fieldset><legend>What is it for?</legend><div className="kinds">
              <label className="kind"><input type="radio" name="kind" checked={project} onChange={() => put({ kind: 'project' }, 'svc')} /><span><strong>A project</strong>Work for a client or campaign. Everyone is notified of each message.</span></label>
              <label className="kind"><input type="radio" name="kind" checked={!project} onChange={() => put({ kind: 'team' }, 'svc')} /><span><strong>The team</strong>Internal talk. People are only notified when tagged.</span></label></div></fieldset>}
            <div className={project ? 'two' : ''}>
              <div className="fld"><label htmlFor="nName">Group name</label><input ref={name} className="inp" id="nName" value={f.name} maxLength={60} disabled={!!auto} autoComplete="off" onChange={(e) => put({ name: e.target.value }, 'name')} /><Err>{bad.name}</Err></div>
              {project && <div className="fld"><label htmlFor="nClient">Client <em>optional</em></label><input className="inp" id="nClient" value={f.client} maxLength={40} autoComplete="off" onChange={(e) => put({ client: e.target.value })} /></div>}
            </div>
            <div className="fld"><label htmlFor="nAbout">About <em>optional</em></label><textarea className="inp area" id="nAbout" value={f.about} maxLength={500} rows={3} onChange={(e) => put({ about: e.target.value })} /></div>
            {project && (
              <>
                {!g && (
                  <fieldset>
                    <legend>Starter template <em>optional</em></legend>
                    <div className="vt-tpl-grid">
                      {PROJECT_TEMPLATES.map((tp) => (
                        <button
                          key={tp.id || 'blank'}
                          type="button"
                          className={cx('vt-tpl-card', f.tpl === tp.id && 'on')}
                          onClick={() => put({ tpl: tp.id })}
                        >
                          <strong>{tp.label}</strong>
                          <small>{tp.desc}</small>
                        </button>
                      ))}
                    </div>
                  </fieldset>
                )}
                <div className="two">
                  <div className="fld">
                    <label>Stage</label>
                    <div className="vt-form-box"><StagePopover value={f.stage} canEdit onChange={(stage) => put({ stage })} /></div>
                  </div>
                  <div className="fld">
                    <label>Project lead</label>
                    <div className="vt-form-box"><SinglePersonPopover value={f.lead} canEdit label="Project lead" onChange={(lead) => put({ lead: lead || '' })} /></div>
                  </div>
                </div>
                <div className="two">
                  <div className="fld">
                    <label>Managers assigned</label>
                    <div className="vt-form-box"><PeoplePopover value={f.mgrs} align="start" label="Managers assigned" emptyText="Assign one or more managers" onChange={(mgrs) => put({ mgrs })} /></div>
                  </div>
                  <div className="fld">
                    <label>Timeline <em>optional</em></label>
                    <div className="vt-date-pair">
                      <InlineDateBtn value={f.start} placeholder="Start date" onChange={(start) => put({ start })} />
                      <InlineDateBtn value={f.end} placeholder="End date" onChange={(end) => put({ end })} />
                    </div>
                  </div>
                </div>
              </>
            )}
            {project && <fieldset><legend>Services</legend><Err>{bad.svc}</Err><div className="svcs">{SERVICES.map(([h, a]) => <div key={h}><h3>{h}</h3>{a.map((x) => <label className="ck" key={x}><input type="checkbox" checked={f.svc.includes(x)} onChange={() => flip('svc', x)} /><span>{x}</span></label>)}</div>)}</div></fieldset>}
            {!g && <fieldset><legend>Your role in this group</legend><Err>{bad.role}</Err><RoleField name="nRole" value={f.role} own={f.own} onChange={(o) => put(o, 'role')} /></fieldset>}
          </div>
          <fieldset className="ppl"><legend>People</legend>{auto ? <p className="hint">{auto === 'all' ? 'Everyone on the team is in this group.' : 'Everyone marked as a line manager in Team access is in this group.'}</p> : <>
            <p className="hint">They choose their own role when they open the group.</p><Err>{bad.who}</Err>
            <label className="ck all"><input type="checkbox" checked={all} ref={(x) => { if (x) x.indeterminate = f.who.length > 0 && !all; }} onChange={() => put({ who: all ? [] : team.map((p) => p.e) }, 'who')} /><span>Everyone</span></label>
            {team.map((p) => <label className="pick" key={p.e}><Av p={p} /><span className="pn"><strong className="trunc">{p.name}</strong><small className="trunc">{p.job}</small></span><input type="checkbox" checked={f.who.includes(p.e)} onChange={() => flip('who', p.e)} aria-label={p.name} /></label>)}</>}</fieldset></div>
        </form>
      </div>
      <div className="foot"><p aria-live="polite">{g ? [added.length && `${list(added)} will be added.`, gone.length && `${list(gone)} will no longer see this group.`].filter(Boolean).join(' ')
        : f.who.length ? <><strong>{f.who.length} {f.who.length > 1 ? 'people' : 'person'}</strong> will be told right away.{out.length > 0 && ` ${some(out)} ${out.length > 1 ? 'are out, so they get an email' : 'is out, so gets an email'} after 30 minutes.`}</> : 'Nobody added yet.'}</p>
        <button type="button" className="btn" onClick={back}>Cancel</button><button className="btn dark" form="nf" disabled={busy}>{busy ? 'Saving…' : g ? 'Save changes' : 'Create group'}</button></div>
    </>
  );
}

// First time in a group: pick what you do here, then the message box opens.
export function Join({ g }) {
  const s = useStore();
  const [f, set] = useState({ role: '', own: '' }), [err, setErr] = useState(''), [busy, setBusy] = useState(false);
  const join = async (e) => {
    e.preventDefault();
    const role = f.own.trim() || f.role;
    if (!role) { setErr('Choose your role, or write your own.'); return; }
    setBusy(true);
    try { await s.rpc('ws_role', { p_group: g.id, p_role: role }); await s.boot(); } catch (x) { setErr(x.message); setBusy(false); }
  };
  return (
    <form className="join" noValidate onSubmit={join}><h2>What do you do in this group?</h2>
      <p>{g.by && g.by !== s.me ? `${s.first(g.by)} created it. ` : ''}Your role shows next to your name here, and you can change it later.</p>
      <Err>{err}</Err><RoleField name="jRole" value={f.role} own={f.own} onChange={(o) => { set(o); setErr(''); }} /><button className="btn dark" disabled={busy}>Join group</button></form>
  );
}
