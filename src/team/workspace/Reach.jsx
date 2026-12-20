// Can't reach: the app asks someone who is marked in but has not answered for 15 minutes.
import { useContext, useState } from 'react';
import { Av, Dialog, Icon, Rich, clock, hm, mins, useStore } from './kit.jsx';
import { Nav } from './nav.js';
import { Err, useProblems } from './Group.jsx';

const WHY = ['Bad network', 'No power', 'On the road', 'In a meeting', 'On another call', 'Something personal'];
// the next few times worth offering: in about 15 minutes, then the next half hours, while it is still the working day
function backTimes() {
  const now = mins(Date.now()), a = [Math.ceil((now + 10) / 10) * 10]; let t = Math.ceil((now + 20) / 30) * 30;
  while (a.length < 3) { if (t > a[0]) a.push(t); t += 30; }
  return [...a.filter((m) => m <= 1080).map(hm), 'Not today'];
}

export default function Ask({ r }) {
  const s = useStore(), nav = useContext(Nav), [why, setWhy] = useState(''), [own, setOwn] = useState(''), [back, setBack] = useState(''), [times] = useState(backTimes);
  const { bad, form, clear, check } = useProblems(), nm = s.first(r.from), any = !!(why || own.trim() || back), g = s.groups[r.g];
  const close = () => { s.reach = s.reach.filter((x) => x.id !== r.id); s.bump(); };
  const here = async () => { close(); await s.run(s.rpc('ws_answer', { p_id: r.id })); nav.message({ g: r.g, id: r.m, p: r.p }); s.say(`${nm} can see that you are here`); };
  const send = async (e) => {
    e.preventDefault();
    const text = (own.trim() || why).replace(/[.\s]+$/, '');
    if (!check({ why: text ? '' : 'Choose a reason, or write your own. “Something personal” is enough.', back: back ? '' : 'Choose when you will be back.' })) return;
    if (await s.run(s.rpc('ws_answer', { p_id: r.id, p_why: text, p_back: back }).then(() => true))) { close(); s.say(`${nm} has been told`); }
  };
  const chips = (name, a, v, set) => <div className="chips">{a.map((x) => <label className="chip" key={x}><input type="radio" name={name} checked={v === x} onChange={() => set(x)} /><span>{x}</span></label>)}</div>;
  return (
    <Dialog className="ask" aria-labelledby="askT" onClose={close}><form noValidate ref={form} onSubmit={send}>
      <header><Av p={s.person(r.from)} size={44} status={false} /><div><h2 id="askT">{nm} is trying to reach you</h2><p>Sent at {clock(r.sent)}{g && g.kind !== 'dm' ? ` in ${g.name}` : ''}, no answer for 15 minutes</p></div><button type="button" className="x" aria-label="Close" onClick={close}><Icon n="x" /></button></header>
      {r.x && <blockquote><Rich x={r.x.length > 300 ? `${r.x.slice(0, 300)}…` : r.x} links={false} /></blockquote>}
      <button type="button" className={`btn here${any ? '' : ' dark'}`} onClick={here}>I’m here, open the chat</button>
      <fieldset><legend>Can’t answer right now?</legend>{chips('why', WHY, own ? '' : why, (x) => { setWhy(x); setOwn(''); clear('why'); })}<input className="inp" maxLength={60} autoComplete="off" placeholder="Or say it your own way" aria-label="Your own reason" value={own} onChange={(e) => { setOwn(e.target.value); clear('why'); }} /><Err>{bad.why}</Err></fieldset>
      <fieldset><legend>Back by</legend>{chips('back', times, back, (x) => { setBack(x); clear('back'); })}<Err>{bad.back}</Err></fieldset>
      <footer><p aria-live="polite">Only <strong>{nm} and line managers</strong> see the reason. Everyone else sees {back ? `“${back === 'Not today' ? 'Not back today' : `Back by ${back}`}”` : 'only when you will be back'}. The reason is cleared at the end of the day.</p><button className={`btn${any ? ' dark' : ''}`}>Send reason</button></footer>
    </form></Dialog>
  );
}
