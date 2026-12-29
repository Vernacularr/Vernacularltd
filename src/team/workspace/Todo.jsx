// Activity: everything that needs this person, from every group, plus Saved messages.
import { useContext, useEffect, useState } from 'react';
import { Av, Icon, Rich, Steps, Time, WsIllo, cx, dayName, list, useStore } from './kit.jsx';
import { Nav } from './nav.js';
import { KIND_ICON } from './files.js';
import { GlidingTabs } from './Tasks.jsx';

const KN = { urgent: ['urgent', 'urgent'], tag: ['tag', 'tags'], reply: ['reply', 'replies'], dm: ['direct message', 'direct messages'] };

function Entry({ x, replying, setReplying }) {
  const s = useStore(), nav = useContext(Nav), g = s.groups[x.g], say = x.say, [text, setText] = useState('');
  if (!g) return null;
  const last = say.u, people = x.from, many = people.length > 1;
  const did = say.holler
    ? (x.kind === 'dm' ? 'tried to holler you' : 'tried to holler you in')
    : { urgent: 'in', tag: /(^|\s)@all\b/.test(say.x) ? 'tagged everyone in' : 'tagged you in', reply: 'replied to you in', dm: 'sent you a message' }[x.kind];
  const open = () => nav.message({ g: x.g, id: x.id, p: say.p });
  const send = (e) => {
    e.preventDefault(); if (!text.trim()) return;
    s.send(g, text, { parent: g.kind === 'dm' ? null : x.root }).then((ok) => s.say(ok ? (g.kind === 'dm' ? `Sent to ${s.first(last)}` : `Reply sent in ${g.name}`) : 'Your reply was not sent. Check your connection and try again.'));
    if (x.kind === 'urgent') s.finish(x, true);
    setReplying(null);
  };
  const ctx = (t) => <span className="ctx">{t}</span>, shut = s.joining(g);
  return (
    <article className={cx('ac', x.done && 'past', x.kind === 'urgent' && !x.done && 'urgent')}>
      <Av p={s.person(last)} status={false} />
      <div className="tx">
        <p className="wh">{x.kind === 'urgent' && <span className="urg">Urgent</span>}{people.map((u, i) => <span key={u}>{i > 0 && (i === people.length - 1 ? ' and ' : ', ')}<button type="button" className="nm" onClick={() => nav.person(u)}><strong>{many ? s.first(u) : s.person(u).name}</strong></button></span>)} {did}{x.kind !== 'dm' && <> <b>{g.name}</b></>}<Time at={x.at} /></p>
        <button type="button" className="op" onClick={open} aria-label={`Open in ${s.title(g)}`}>
          {!x.done && x.on && ctx(<>You: <Rich x={x.on} links={false} /></>)}{!x.done && x.before && ctx(<Rich x={x.before} links={false} />)}
          {say.holler ? (
            <span className="tz ac-call-sub"><Icon n="phone-disconnect" />{say.holler.status === 'declined' ? 'Declined · Tap Holler back when free' : 'No answer · Tap Holler back to reconnect'}</span>
          ) : (
            <>
              {x.two && !x.done ? x.two.map((r, i) => <span className="tz" key={i}>{s.first(r.u)}: <Rich x={r.x} links={false} /></span>) : say.x ? <span className="tz"><Rich x={say.x} links={false} /></span> : null}
            </>
          )}
          {say.files && !x.done && say.files.slice(0, 3).map((f, i) => <span className="fn" key={i}><Icon n={KIND_ICON[f.kind] || 'file-text'} /><span className="trunc">{f.name}</span></span>)}
          {say.files && x.done && !say.x && <span className="tz">{say.files.map((f) => f.name).join(', ')}</span>}
        </button>
        {replying === x.id && <form className="qr" onSubmit={send}><input className="inp" autoFocus maxLength={600} autoComplete="off" placeholder={`Reply to ${s.first(last)}`} aria-label={`Reply to ${s.person(last).name}`} value={text} onChange={(e) => setText(e.target.value)} /><button className="btn dark">Send</button><button type="button" className="btn" onClick={() => setReplying(null)}>Cancel</button></form>}
      </div>
      {x.done ? <div className="dn"><span>{x.done}</span>{x.done === 'Marked done' && <button type="button" onClick={() => { s.finish(x, false); s.say('Back at the top'); }}>Put back</button>}</div>
        : replying !== x.id && <div className="ab">{say.holler && !shut && <button type="button" className="btn orange" onClick={() => { nav.go({ g: g.id }); s.call.join(g); }}><Icon n="headphones" />Holler back</button>}<button type="button" className="btn" onClick={() => (shut ? open() : setReplying(x.id))}>Reply</button><button type="button" className="btn" onClick={() => { s.finish(x, true); s.say(x.kind === 'urgent' ? `${s.first(last)} can see that you got it` : 'Marked done'); }}>{x.kind === 'urgent' ? 'Got it' : 'Done'}</button></div>}
    </article>
  );
}

function SavedTab() {
  const s = useStore(), nav = useContext(Nav);
  useEffect(() => { s.loadSavedMessages().catch(() => {}); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const items = s.savedMessages || [];
  if (!items.length) {
    return (
      <section className="ws-empty-card">
        <div className="ws-empty-stage" aria-hidden="true">
          <Steps />
          <WsIllo name="chat" accent="#F75115" size={74} />
        </div>
        <h2>No saved messages yet</h2>
        <p>Hover any message in chat and click the bookmark icon to save briefs, decisions, or links for later.</p>
      </section>
    );
  }
  return (
    <div className="acs">
      {items.map((it) => {
        const m = it.msg;
        return (
          <article key={it.id} className="ac">
            <Av p={s.person(m.u)} status={false} />
            <div className="tx">
              <p className="wh"><strong>{s.person(m.u).name}</strong> in <b>{it.group_name}</b><Time at={m.at} /></p>
              <button type="button" className="op" onClick={() => nav.message({ g: it.g, id: m.id, p: m.p })}>
                <span className="tz"><Rich x={m.x || (m.poll ? `Poll: ${m.poll.question}` : '')} links={false} /></span>
                {m.files?.slice(0, 3).map((f, i) => <span className="fn" key={i}><Icon n={KIND_ICON[f.kind] || 'file-text'} /><span className="trunc">{f.name}</span></span>)}
              </button>
            </div>
            <div className="ab">
              <button type="button" className="btn" onClick={() => nav.message({ g: it.g, id: m.id, p: m.p })}>Open</button>
              <button type="button" className="btn" onClick={() => s.toggleSaveMessage(it.id, false)}>Remove</button>
            </div>
          </article>
        );
      })}
    </div>
  );
}

export default function Todo() {
  const s = useStore(), [kind, setKind] = useState('all'), [replying, setReplying] = useState(null);
  if (!s.activity) return <div className="log"><div className="hi"><p className="none">Loading…</p></div></div>;
  const w = s.waiting, of = (a) => (kind === 'all' ? a : a.filter((x) => x.kind === kind)), now = of(w), past = of(s.activity.filter((x) => x.done));
  const cnt = Object.keys(KN).map((k) => [k, w.filter((x) => x.kind === k).length]).filter((x) => x[1]).map(([k, c]) => `${c} ${KN[k][c > 1 ? 1 : 0]}`);
  const days = [...new Set(past.map((x) => dayName(x.at)))];
  const props = { replying, setReplying };
  const savedCount = s.savedIds?.size || 0;
  return (
    <div className="log"><div className="hi todo">
      {kind !== 'saved' && !w.length && (
        <section className="ws-empty-card">
          <div className="ws-empty-stage" aria-hidden="true">
            <Steps />
            <WsIllo name="chat" accent="#F75115" size={84} />
          </div>
          <h2>Nothing is waiting for you</h2>
          <p>New tags, replies, urgent callouts and direct messages show here as soon as they arrive.</p>
        </section>
      )}
      <div className="hbar">
        <div className="ht">
          {kind === 'saved' ? <><h2>Saved messages</h2><p>{savedCount ? `${savedCount} bookmarked for later.` : 'Bookmark any chat message to revisit it here.'}</p></>
            : w.length > 0 && <><h2>{w.length} waiting for you</h2><p>{list(cnt)}.</p></>}
        </div>
        <GlidingTabs
          label="Activity filter"
          value={kind}
          onChange={setKind}
          items={[
            { id: 'all', label: 'All', count: w.length },
            { id: 'urgent', label: 'Urgent', count: w.filter((x) => x.kind === 'urgent').length },
            { id: 'tag', label: 'Tags', count: w.filter((x) => x.kind === 'tag').length },
            { id: 'reply', label: 'Replies', count: w.filter((x) => x.kind === 'reply').length },
            { id: 'dm', label: 'Direct', count: w.filter((x) => x.kind === 'dm').length },
            { id: 'saved', label: 'Saved', count: savedCount },
          ]}
        />
      </div>
      {kind === 'saved' ? <SavedTab /> : (
        <>
          {now.length > 0 ? <div className="acs">{now.map((x) => <Entry key={x.id + x.kind} x={x} {...props} />)}</div> : w.length > 0 && <p className="none">No {KN[kind][1]}{kind === 'urgent' ? ' messages' : ''} waiting for you.</p>}
          {days.map((d) => <section key={d}><h3>{d === 'Today' ? 'Earlier today' : d}</h3><div className="acs">{past.filter((x) => dayName(x.at) === d).map((x) => <Entry key={x.id + x.kind} x={x} {...props} />)}</div></section>)}
          <p className="rule">A message stays at the top until you reply, react or mark it done. Urgent ones move down once you have opened them. Reactions to your own messages are not listed here.</p>
        </>
      )}
    </div></div>
  );
}
