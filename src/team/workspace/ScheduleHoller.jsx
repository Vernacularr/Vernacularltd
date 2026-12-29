// Scheduled Hollers (Google Meet-style calls scheduled ahead of time, instant meeting links,
// pre-join lobby, and one-click Google Calendar / .ics sync).
import { useContext, useEffect, useMemo, useState } from 'react';
import { Popover } from '@base-ui/react/popover';
import { Av, Faces, Icon, addDays, cx, iso, useStore } from './kit.jsx';
import { Nav, routeUrl } from './nav.js';
import { HoldButton } from '../BrandArt.jsx';
import { PeoplePopover, buildCalendarMonth, formatTime12, shortDate } from './TaskCells.jsx';
import { EmptyTasks } from './Tasks.jsx';

const DURATIONS = [15, 30, 45, 60, 90];
const TIME_SLOTS = [];
for (let h = 7; h <= 22; h++) {
  for (const m of [0, 30]) {
    TIME_SLOTS.push(`${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`);
  }
}

export function hollerJoinUrl(code) {
  return `${window.location.origin}${routeUrl({ holler: code })}`;
}

export function buildGcalUrl({ title, startsAt, durationMins = 30, details = '', location = '', guests = [] }) {
  const s = new Date(startsAt || Date.now());
  const e = new Date(s.getTime() + (Number(durationMins) || 30) * 60000);
  const fmt = (dt) => dt.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
  const u = new URL('https://calendar.google.com/calendar/render');
  u.searchParams.set('action', 'TEMPLATE');
  u.searchParams.set('text', title || 'Vernacular Holler');
  u.searchParams.set('dates', `${fmt(s)}/${fmt(e)}`);
  if (details) u.searchParams.set('details', details);
  if (location) u.searchParams.set('location', location);
  if (guests?.length) u.searchParams.set('add', guests.join(','));
  return u.toString();
}

export function downloadIcsFile({ id, title, startsAt, durationMins = 30, details = '', location = '' }) {
  const esc = (v) => String(v ?? '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
  const fmt = (dt) => new Date(dt).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
  const start = new Date(startsAt || Date.now());
  const end = new Date(start.getTime() + (Number(durationMins) || 30) * 60000);
  const ics = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Vernacular Studio//Workspace//EN',
    'BEGIN:VEVENT',
    `UID:${id || Date.now()}@vernacularltd.com`,
    `DTSTAMP:${fmt(new Date())}`,
    `DTSTART:${fmt(start)}`,
    `DTEND:${fmt(end)}`,
    `SUMMARY:${esc(title || 'Vernacular Holler')}`,
    location ? `LOCATION:${esc(location)}` : '',
    details ? `DESCRIPTION:${esc(details)}` : '',
    'END:VEVENT',
    'END:VCALENDAR',
  ].filter(Boolean).join('\r\n');
  const blob = new Blob([`${ics}\r\n`], { type: 'text/calendar;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${String(title || 'vernacular-holler').toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40) || 'holler'}.ics`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1500);
}

function lagosParts(isoStr) {
  const d = new Date(isoStr);
  const day = d.toLocaleDateString('en-CA', { timeZone: 'Africa/Lagos' });
  const time = d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: 'Africa/Lagos' });
  return { day, time };
}

function formatHollerWhen(isoStr, durationMins = 30) {
  const { day, time } = lagosParts(isoStr);
  const dLabel = shortDate(day);
  const tLabel = formatTime12(time);
  const end = new Date(new Date(isoStr).getTime() + durationMins * 60000);
  const endTime = lagosParts(end.toISOString()).time;
  return `${dLabel} · ${tLabel} – ${formatTime12(endTime)}`;
}

// Custom @base-ui/react Date Picker (zero native <input type="date">)
function HollerDatePopover({ value, onChange }) {
  const [open, setOpen] = useState(false);
  const today = iso();
  const base = value || today;
  const [ym, setYm] = useState(() => ({ y: Number(base.slice(0, 4)), m: Number(base.slice(5, 7)) - 1 }));
  const cal = useMemo(() => buildCalendarMonth(ym.y, ym.m), [ym.y, ym.m]);
  const shift = (delta) => setYm((p) => {
    const d = new Date(Date.UTC(p.y, p.m + delta, 1));
    return { y: d.getUTCFullYear(), m: d.getUTCMonth() };
  });
  const pick = (ymd) => { onChange(ymd); setOpen(false); };
  const presets = [
    { label: 'Today', ymd: today },
    { label: 'Tomorrow', ymd: addDays(today, 1) },
    { label: 'In 3 days', ymd: addDays(today, 3) },
    { label: 'Next week', ymd: addDays(today, 7) },
  ];
  return (
    <Popover.Root open={open} onOpenChange={(o) => {
      setOpen(o);
      if (o) { const b = value || today; setYm({ y: Number(b.slice(0, 4)), m: Number(b.slice(5, 7)) - 1 }); }
    }}>
      <Popover.Trigger className="vt-ctl pick vgl-pick-btn">
        <span className="num">{shortDate(value)}</span>
        <Icon n="caret-down" />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner side="bottom" align="start" sideOffset={6} collisionPadding={10} className="vt-pop-pos">
          <Popover.Popup className="vt-pop-card vt-date-pop">
            <div className="vt-cal-presets">
              {presets.map((pr) => (
                <button key={pr.ymd} type="button" className={cx('vt-cal-pre', value === pr.ymd && 'on')} onClick={() => pick(pr.ymd)}>
                  {pr.label}
                </button>
              ))}
            </div>
            <div className="vt-cal-head">
              <button type="button" className="vt-ic-btn" aria-label="Previous month" onClick={() => shift(-1)}><Icon n="caret-left" /></button>
              <strong>{cal.label}</strong>
              <button type="button" className="vt-ic-btn" aria-label="Next month" onClick={() => shift(1)}><Icon n="caret-right" /></button>
            </div>
            <div className="vt-cal-dow">
              {['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'].map((d) => <span key={d}>{d}</span>)}
            </div>
            <div className="vt-cal-grid">
              {cal.cells.map((c) => (
                <button
                  key={c.ymd}
                  type="button"
                  className={cx('vt-cal-day num', !c.cur && 'out', c.ymd === today && 'today', c.ymd === value && 'on')}
                  onClick={() => pick(c.ymd)}
                >
                  {c.day}
                </button>
              ))}
            </div>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}

// Custom @base-ui/react Time Picker (zero native <input type="time">)
function HollerTimePopover({ value, onChange }) {
  const [open, setOpen] = useState(false);
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger className="vt-ctl pick vgl-pick-btn">
        <span className="num">{formatTime12(value)}</span>
        <Icon n="caret-down" />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner side="bottom" align="start" sideOffset={6} collisionPadding={10} className="vt-pop-pos">
          <Popover.Popup className="vt-pop-card vhl-time-pop">
            <div className="vt-pop-head">Start time (WAT)</div>
            <div className="vhl-time-list">
              {TIME_SLOTS.map((slot) => (
                <button
                  key={slot}
                  type="button"
                  className={cx('vt-pop-item num', value === slot && 'selected')}
                  onClick={() => { onChange(slot); setOpen(false); }}
                >
                  <span>{formatTime12(slot)}</span>
                  {value === slot && <Icon n="check" className="vt-pop-ck" />}
                </button>
              ))}
            </div>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}

// Custom Group Link Picker (zero native <select>)
function HollerGroupPopover({ value, onChange }) {
  const s = useStore();
  const [open, setOpen] = useState(false);
  const groups = Object.values(s.groups).filter((g) => g.kind !== 'dm' && g.kind !== 'holler' && !g.closed);
  const cur = value ? s.groups[value] : null;
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger className="vt-ctl pick vgl-pick-btn">
        <span className="trunc">{cur ? cur.name : 'Standalone Holler link'}</span>
        <Icon n="caret-down" />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner side="bottom" align="start" sideOffset={6} collisionPadding={10} className="vt-pop-pos">
          <Popover.Popup className="vt-pop-card vgl-opt-pop">
            <button type="button" className={cx('vt-pop-item', !value && 'selected')} onClick={() => { onChange(''); setOpen(false); }}>
              <span className="trunc">Standalone Holler link</span>
              {!value && <Icon n="check" className="vt-pop-ck" />}
            </button>
            {groups.length > 0 && <div className="vt-pop-div" />}
            {groups.map((g) => (
              <button key={g.id} type="button" className={cx('vt-pop-item', value === g.id && 'selected')} onClick={() => { onChange(g.id); setOpen(false); }}>
                <span className="trunc">{g.name}</span>
                {value === g.id && <Icon n="check" className="vt-pop-ck" />}
              </button>
            ))}
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}

// ── Schedule a Holler / Create Instant Link Modal ──
export function ScheduleHollerModal({ defaultGroupId = '', instant = false, onClose, onCreated }) {
  const s = useStore();
  const nav = useContext(Nav);
  const defaultDate = iso();
  const defaultTime = (() => {
    const next = new Date(Date.now() + 60 * 60e3);
    next.setMinutes(next.getMinutes() < 30 ? 30 : 0, 0, 0);
    if (next.getMinutes() === 0) next.setHours(next.getHours() + 1);
    const t = lagosParts(next.toISOString()).time;
    return TIME_SLOTS.includes(t) ? t : '11:00';
  })();

  const [title, setTitle] = useState(defaultGroupId && s.groups[defaultGroupId] ? `${s.groups[defaultGroupId].name} sync` : '');
  const [date, setDate] = useState(defaultDate);
  const [time, setTime] = useState(defaultTime);
  const [duration, setDuration] = useState(30);
  const [groupId, setGroupId] = useState(defaultGroupId || '');
  const [invitees, setInvitees] = useState(() => {
    if (defaultGroupId && s.groups[defaultGroupId]) {
      return s.groups[defaultGroupId].who.map((x) => x.e).filter((e) => e !== s.me);
    }
    return [];
  });
  const [openToTeam, setOpenToTeam] = useState(true);
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const [created, setCreated] = useState(null);

  useEffect(() => {
    const k = (e) => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } };
    document.addEventListener('keydown', k);
    return () => document.removeEventListener('keydown', k);
  }, [onClose]);

  const submit = async (e) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    const startsAt = instant
      ? new Date().toISOString()
      : new Date(`${date}T${time}:00+01:00`).toISOString();
    const out = await s.saveScheduledHoller(null, {
      title: title.trim() || 'Vernacular Holler',
      notes: notes.trim(),
      starts_at: startsAt,
      duration_mins: duration,
      g: groupId || null,
      invitees,
      open_to_team: openToTeam,
    });
    setBusy(false);
    if (out) {
      setCreated(out);
      onCreated?.(out);
      s.say(instant ? 'Holler link created' : 'Holler scheduled');
      // If user has auto-sync enabled for Google Calendar, sync silently in background
      const gcal = (s.integrations?.mine || []).find((i) => i.provider === 'google_calendar' && i.status === 'connected');
      if (gcal?.config?.sync_hollers) {
        s.syncToGoogleCalendar({
          title: out.title,
          startsAt: out.starts_at,
          durationMins: out.duration_mins,
          location: hollerJoinUrl(out.code),
          details: `${out.notes ? `${out.notes}\n\n` : ''}Join Vernacular Holler: ${hollerJoinUrl(out.code)}`,
          guests: out.invitees || [],
          hollerId: out.id,
        }).catch(() => {});
      }
    }
  };

  if (created) {
    const link = hollerJoinUrl(created.code);
    const gcalUrl = buildGcalUrl({
      title: created.title,
      startsAt: created.starts_at,
      durationMins: created.duration_mins,
      location: link,
      details: `${created.notes ? `${created.notes}\n\n` : ''}Join Vernacular Holler: ${link}`,
      guests: created.invitees || [],
    });
    return (
      <div className="vt-modal-bg" onPointerDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
        <div className="vt-modal vhl-modal" role="dialog" aria-modal="true" aria-labelledby="hlDoneT">
          <div className="phed-head">
            <div>
              <h2 id="hlDoneT">Your Holler is ready</h2>
              <p>{formatHollerWhen(created.starts_at, created.duration_mins)} · WAT</p>
            </div>
            <button type="button" className="x" aria-label="Close" onClick={onClose}><Icon n="x" /></button>
          </div>
          <div className="vt-modal-body vhl-done-body">
            <div className="vhl-done-title">
              <span className="vhl-done-ic"><Icon n="headphones" /></span>
              <div>
                <strong>{created.title}</strong>
                <small>{created.open_to_team ? 'Open to Vernacular team' : `${(created.invitees || []).length + 1} invited`}</small>
              </div>
            </div>
            <div className="vhl-link-box">
              <span className="trunc">{link}</span>
              <button
                type="button"
                className="btn dark"
                onClick={() => navigator.clipboard?.writeText(link).then(() => s.say('Holler link copied'))}
              >
                <Icon n="link" /><span>Copy link</span>
              </button>
            </div>
            <div className="vhl-done-acts">
              <a className="btn" href={gcalUrl} target="_blank" rel="noopener noreferrer">
                <Icon n="calendar" /><span>Add to Google Calendar</span>
              </a>
              <button
                type="button"
                className="btn"
                onClick={() => downloadIcsFile({
                  id: created.id, title: created.title, startsAt: created.starts_at,
                  durationMins: created.duration_mins, location: link,
                  details: `${created.notes ? `${created.notes}\n\n` : ''}Join Vernacular Holler: ${link}`,
                })}
              >
                <Icon n="download-simple" /><span>Download .ics</span>
              </button>
            </div>
          </div>
          <footer>
            <button type="button" className="btn" onClick={onClose}>Done</button>
            <button
              type="button"
              className="btn orange"
              onClick={() => { onClose(); nav.go({ holler: created.code }); }}
            >
              <Icon n="headphones" /><span>Open lobby</span>
            </button>
          </footer>
        </div>
      </div>
    );
  }

  return (
    <div className="vt-modal-bg" onPointerDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="vt-modal vhl-modal" role="dialog" aria-modal="true" aria-labelledby="hlSchT">
        <form onSubmit={submit} className="vgl-modal-form">
          <div className="phed-head">
            <div>
              <h2 id="hlSchT">{instant ? 'Create a Holler link for later' : 'Schedule a Holler'}</h2>
              <p>Get a shareable room link, automatic 10-minute reminders, and Google Calendar sync.</p>
            </div>
            <button type="button" className="x" aria-label="Close" onClick={onClose}><Icon n="x" /></button>
          </div>
          <div className="vt-modal-body vgl-modal-body">
            <input
              className="vt-modal-title"
              autoFocus
              maxLength={140}
              placeholder="Holler title (e.g. Q1 brand kickoff)"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />

            {!instant && (
              <div className="vgl-form-grid">
                <div className="vgl-field">
                  <span className="sl">Date</span>
                  <HollerDatePopover value={date} onChange={setDate} />
                </div>
                <div className="vgl-field">
                  <span className="sl">Start time</span>
                  <HollerTimePopover value={time} onChange={setTime} />
                </div>
              </div>
            )}

            {!instant && (
              <div className="vgl-field">
                <span className="sl">Duration</span>
                <div className="vgl-seg-pills">
                  {DURATIONS.map((m) => (
                    <button key={m} type="button" className={cx('vt-tag-tog num', duration === m && 'on')} onClick={() => setDuration(m)}>
                      {m}m
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="vgl-form-grid">
              <div className="vgl-field">
                <span className="sl">Room / channel</span>
                <HollerGroupPopover value={groupId} onChange={setGroupId} />
              </div>
              <div className="vgl-field">
                <span className="sl">Invite teammates</span>
                <PeoplePopover value={invitees} onChange={setInvitees} label="Invite" emptyText="Add teammates" align="start" />
              </div>
            </div>

            <div className="vhl-tog-row">
              <div>
                <strong>Open to the entire Vernacular team</strong>
                <small>Anyone with the link inside Workspace can join the lobby.</small>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={openToTeam}
                className={cx('vt-sw', openToTeam && 'on')}
                onClick={() => setOpenToTeam((v) => !v)}
              >
                <i />
              </button>
            </div>

            <textarea
              className="vt-notes"
              rows={2}
              maxLength={2000}
              placeholder="Optional agenda, links, or notes…"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
            />
          </div>
          <footer>
            <button type="button" className="btn" onClick={onClose}>Cancel</button>
            <button type="submit" className="btn orange" disabled={busy}>
              {busy ? 'Creating…' : instant ? 'Create Holler link' : 'Schedule Holler'}
            </button>
          </footer>
        </form>
      </div>
    </div>
  );
}

// ── Pre-Join Lobby (?holler=vern-xxxxxx) — Google Meet-style ready screen ──
export function HollerLobby({ code, onClose }) {
  const s = useStore();
  const nav = useContext(Nav);
  const [data, setData] = useState(null);
  const [err, setErr] = useState('');
  const [joining, setJoining] = useState(false);

  useEffect(() => {
    let alive = true;
    setErr('');
    s.loadScheduledHollers().then(() => {
      if (!alive) return;
      const found = (s.scheduledHollers || []).find((h) => h.code === code);
      if (found) setData(found);
      else s.rpc('ws_holler_schedule_join', { p_code: code }).then((out) => {
        if (!alive) return;
        if (out?.holler) setData(out.holler);
        if (out?.group) s.groups = { ...s.groups, [out.group.id]: out.group };
      }).catch((e) => { if (alive) setErr(e.message || 'This Holler link is no longer active.'); });
    });
    return () => { alive = false; };
  }, [code]); // eslint-disable-line react-hooks/exhaustive-deps

  const joinNow = async () => {
    if (joining) return;
    setJoining(true);
    const out = await s.joinScheduledHoller(code);
    setJoining(false);
    if (out?.group) {
      onClose();
      if (out.group.kind !== 'holler') nav.go({ g: out.group.id });
    }
  };

  const link = hollerJoinUrl(code);
  const livePeople = data?.g ? (s.hollers[data.g] || []) : [];

  return (
    <div className="vt-modal-bg" onPointerDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="vt-modal vhl-lobby" role="dialog" aria-modal="true" aria-labelledby="hlLobT">
        <div className="phed-head">
          <div>
            <span className="vhq-kicker">Holler Lobby</span>
            <h2 id="hlLobT">{data ? data.title : err ? 'Link unavailable' : 'Loading Holler…'}</h2>
          </div>
          <button type="button" className="x" aria-label="Close" onClick={onClose}><Icon n="x" /></button>
        </div>
        <div className="vt-modal-body vhl-lobby-body">
          {err ? (
            <p className="vhl-err">{err}</p>
          ) : data ? (
            <>
              <div className="vhl-lobby-meta">
                <span><Icon n="calendar" />{formatHollerWhen(data.starts_at, data.duration_mins)} · WAT</span>
                {data.notes && <p>{data.notes}</p>}
              </div>
              <div className="vhl-lobby-who">
                {livePeople.length > 0 ? (
                  <>
                    <span className="vhl-live-dot" aria-hidden="true" />
                    <Faces who={livePeople.map((x) => s.person(x.e))} size={24} />
                    <strong>{livePeople.length} {livePeople.length === 1 ? 'person is' : 'people are'} in the Holler right now</strong>
                  </>
                ) : (
                  <small>No one has joined yet — you’ll start the room when you enter.</small>
                )}
              </div>
              <div className="vhl-link-box">
                <span className="trunc">{link}</span>
                <button type="button" className="btn" onClick={() => navigator.clipboard?.writeText(link).then(() => s.say('Holler link copied'))}>
                  <Icon n="link" /><span>Copy</span>
                </button>
              </div>
              <div className="vhl-done-acts">
                <a
                  className="btn"
                  href={buildGcalUrl({
                    title: data.title, startsAt: data.starts_at, durationMins: data.duration_mins,
                    location: link, details: `${data.notes ? `${data.notes}\n\n` : ''}Join Vernacular Holler: ${link}`,
                    guests: data.invitees || [],
                  })}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <Icon n="calendar" /><span>Add to Google Calendar</span>
                </a>
                <button
                  type="button"
                  className="btn"
                  onClick={() => downloadIcsFile({
                    id: data.id, title: data.title, startsAt: data.starts_at,
                    durationMins: data.duration_mins, location: link, details: data.notes || '',
                  })}
                >
                  <Icon n="download-simple" /><span>.ics</span>
                </button>
              </div>
            </>
          ) : (
            <p className="vgl-quiet">Checking room details…</p>
          )}
        </div>
        <footer>
          <button type="button" className="btn" onClick={onClose}>Back</button>
          {data && !err && (
            <button type="button" className="btn orange" disabled={joining} onClick={joinNow}>
              <Icon n="headphones" /><span>{joining ? 'Joining…' : 'Join Holler'}</span>
            </button>
          )}
        </footer>
      </div>
    </div>
  );
}

// ── Main Hollers Hub View (v = 'hollers') ──
export function HollersHub({ triggerNew = 0, onClearTrigger }) {
  const s = useStore();
  const nav = useContext(Nav);
  const [modal, setModal] = useState(null); // null | { instant: boolean }

  useEffect(() => {
    s.loadScheduledHollers();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (triggerNew > 0) {
      setModal({ instant: false });
      onClearTrigger?.();
    }
  }, [triggerNew]); // eslint-disable-line react-hooks/exhaustive-deps

  const liveGroups = useMemo(
    () => Object.entries(s.hollers || {})
      .filter(([gid, who]) => who?.length > 0 && s.groups[gid])
      .map(([gid, who]) => ({ g: s.groups[gid], who })),
    [s.hollers, s.groups],
  );
  const upcoming = useMemo(() => s.scheduledHollers || [], [s.scheduledHollers]);

  const gcalConnected = (s.integrations?.mine || []).some((i) => i.provider === 'google_calendar' && i.status === 'connected');

  return (
    <div className="vt-screen">
      <div className="vt-canvas vgl-canvas">
        <div className="vgl-wrap">
          <section className="vhl-hero">
            <div className="vhl-hero-copy">
              <span className="vhq-kicker">Vernacular Hollers</span>
              <h2>Call now, or put it on the calendar.</h2>
              <p>Create shareable Holler links ahead of time, invite teammates, and sync straight to Google Calendar, Apple Calendar, or Outlook.</p>
              <div className="vhl-hero-acts">
                <button type="button" className="btn orange" onClick={() => setModal({ instant: false })}>
                  <Icon n="calendar" /><span>Schedule a Holler</span>
                </button>
                <button type="button" className="btn dark" onClick={() => setModal({ instant: true })}>
                  <Icon n="link" /><span>Create link for later</span>
                </button>
                <button type="button" className="btn" onClick={() => nav.go({ v: 'integrations' })}>
                  <Icon n="plugs" /><span>{gcalConnected ? 'Calendar connected' : 'Sync Google Calendar'}</span>
                </button>
              </div>
            </div>
          </section>

          {liveGroups.length > 0 && (
            <section className="vgl-sec">
              <header className="vgl-sec-h">
                <div>
                  <h3 className="vhl-live-h"><span className="vhl-live-dot" aria-hidden="true" />Happening right now <em className="num">{liveGroups.length}</em></h3>
                </div>
              </header>
              <div className="vhl-list">
                {liveGroups.map(({ g, who }) => (
                  <div key={g.id} className="vhl-row is-live">
                    <div className="vhl-row-main">
                      <strong>{s.title(g)}</strong>
                      <small>{who.length} {who.length === 1 ? 'person' : 'people'} in call</small>
                    </div>
                    <Faces who={who.map((x) => s.person(x.e))} size={24} />
                    <button type="button" className="btn orange" onClick={() => { nav.go({ g: g.id }); s.call.join(g); }}>
                      <Icon n="headphones" /><span>Join</span>
                    </button>
                  </div>
                ))}
              </div>
            </section>
          )}

          <section className="vgl-sec">
            <header className="vgl-sec-h">
              <div>
                <h3>Upcoming Hollers <em className="num">{upcoming.length}</em></h3>
                <p>Every scheduled Holler sends a Workspace + email reminder 10 minutes before it begins.</p>
              </div>
            </header>
            {upcoming.length > 0 ? (
              <div className="vhl-list">
                {upcoming.map((h) => {
                  const link = hollerJoinUrl(h.code);
                  const { day, time } = lagosParts(h.starts_at);
                  const dObj = new Date(`${day}T12:00:00+01:00`);
                  const canManage = h.by === s.me || s.admin;
                  const gcalUrl = buildGcalUrl({
                    title: h.title, startsAt: h.starts_at, durationMins: h.duration_mins,
                    location: link, details: `${h.notes ? `${h.notes}\n\n` : ''}Join Vernacular Holler: ${link}`,
                    guests: h.invitees || [],
                  });
                  return (
                    <article key={h.id} className="vhl-row">
                      <div className="vhl-date-blk">
                        <span className="vhl-mo">{dObj.toLocaleDateString('en-GB', { month: 'short' })}</span>
                        <strong className="num">{dObj.getDate()}</strong>
                      </div>
                      <div className="vhl-row-main">
                        <div className="vhl-row-t">
                          <strong>{h.title}</strong>
                          {h.live > 0 && <span className="vhl-live-pill">Live · {h.live}</span>}
                          {!h.open_to_team && <span className="vt-dtag">Invite only</span>}
                        </div>
                        <small className="num">
                          {formatTime12(time)} WAT · {h.duration_mins}m · Hosted by {s.first(h.by)}
                          {h.g && s.groups[h.g] && s.groups[h.g].kind !== 'holler' ? ` · ${s.groups[h.g].name}` : ''}
                        </small>
                        {h.notes && <p className="vhl-row-note">{h.notes}</p>}
                      </div>
                      {(h.invitees || []).length > 0 && (
                        <Faces who={h.invitees.slice(0, 4).map((e) => s.person(e))} size={24} />
                      )}
                      <div className="vhl-row-acts">
                        <button type="button" className="vt-ctl" title="Copy Holler link" onClick={() => navigator.clipboard?.writeText(link).then(() => s.say('Holler link copied'))}>
                          <Icon n="link" /><span>Copy link</span>
                        </button>
                        <a className="vt-ctl" href={gcalUrl} target="_blank" rel="noopener noreferrer" title="Add to Google Calendar">
                          <Icon n="calendar" /><span>Calendar</span>
                        </a>
                        <button type="button" className="btn dark" onClick={() => nav.go({ holler: h.code })}>
                          <span>Join</span>
                        </button>
                        {canManage && (
                          <HoldButton
                            label="Cancel"
                            holdingLabel="Hold…"
                            className="btn vsp-del-btn"
                            onConfirm={async () => { if (await s.cancelScheduledHoller(h.id)) s.say('Holler cancelled'); }}
                          />
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
            ) : (
              <EmptyTasks
                title="No scheduled Hollers yet"
                text="Schedule a Holler ahead of time or create an instant link to share with your team and add to Google Calendar."
              />
            )}
          </section>
        </div>
      </div>

      {modal && (
        <ScheduleHollerModal
          instant={modal.instant}
          onClose={() => setModal(null)}
        />
      )}
    </div>
  );
}
