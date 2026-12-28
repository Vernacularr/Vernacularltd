// Phase 2: Airtable/Notion-grade Deliverables In Progress Tracker & Side Peek overlay.
// Matches Vernacular Notion's 9-column Deliverables table inside DESIGN.md (flat white sheet, 1.5px black rule,
// geometric status squares, origin-aware Base UI popovers, right-hand overlay Side Peek).
import { useEffect, useMemo, useState } from 'react';
import { Popover } from '@base-ui/react/popover';
import { Av, Icon, cx, dayName, iso, useStore } from './kit.jsx';
import { HoldButton } from '../BrandArt.jsx';
import {
  DateRemindPanel, PeoplePopover, ViewControlPopover, shortDate,
} from './TaskCells.jsx';
import { EmptyTasks, GlidingTabs } from './Tasks.jsx';

export const CONTENT_STATUSES = [
  { id: 'not_started', label: 'Not started', color: '#8C887F', hollow: true },
  { id: 'briefed', label: 'Briefed', color: '#925CF8' },
  { id: 'in_production', label: 'In production', color: '#025BE0' },
  { id: 'editing', label: 'Editing', color: '#FDC319' },
  { id: 'ready', label: 'Ready', color: '#12D1EB' },
  { id: 'posted', label: 'Posted', color: '#07A11C' },
  { id: 'on_hold', label: 'On hold', color: '#F75115' },
];
const CS_MAP = Object.fromEntries(CONTENT_STATUSES.map((x) => [x.id, x]));

export const APPROVAL_STAGES = [
  { id: 'not_submitted', label: 'Not submitted', color: '#8C887F', hollow: true },
  { id: 'internal_review', label: 'Internal review', color: '#925CF8' },
  { id: 'client_review', label: 'Client review', color: '#025BE0' },
  { id: 'revisions', label: 'Revisions', color: '#F75115' },
  { id: 'approved', label: 'Approved', color: '#07A11C' },
];
const AP_MAP = Object.fromEntries(APPROVAL_STAGES.map((x) => [x.id, x]));

function StatusOptionPopover({ value, options, map, label, onChange, align = 'start' }) {
  const [open, setOpen] = useState(false);
  const cur = map[value] || options[0];
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger className="vt-cell-btn" aria-label={`${label}: ${cur.label}`} onClick={(e) => e.stopPropagation()}>
        <span className={cx('vt-sq', cur.hollow && 'hollow')} style={{ '--sqc': cur.color, width: 8, height: 8 }} aria-hidden="true" />
        <span className="trunc">{cur.label}</span>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner sideOffset={5} align={align} className="vt-pop-pos">
          <Popover.Popup className="vt-pop-card" onClick={(e) => e.stopPropagation()}>
            <div className="vt-pop-head">{label}</div>
            {options.map((opt) => (
              <button
                key={opt.id}
                type="button"
                className={cx('vt-pop-item', opt.id === value && 'selected')}
                onClick={() => { onChange(opt.id); setOpen(false); }}
              >
                <span className={cx('vt-sq', opt.hollow && 'hollow')} style={{ '--sqc': opt.color, width: 8, height: 8 }} aria-hidden="true" />
                <span>{opt.label}</span>
                {opt.id === value && <Icon n="check" className="vt-pop-ck" />}
              </button>
            ))}
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}

function SimpleDatePopover({ value, overdue, onChange, align = 'end', emptyLabel = 'Set date' }) {
  const [open, setOpen] = useState(false);
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger
        className={cx('vt-cell-btn vt-due-btn num', !value && 'empty', overdue && 'late')}
        aria-label={value ? `Deadline ${shortDate(value)}` : emptyLabel}
        onClick={(e) => e.stopPropagation()}
      >
        <span className="trunc">{value ? shortDate(value) : emptyLabel}</span>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner sideOffset={5} align={align} className="vt-pop-pos">
          <Popover.Popup className="vt-pop-card vt-pop-cal" onClick={(e) => e.stopPropagation()}>
            <DateRemindPanel
              initialDate={value}
              initialRemind="none"
              submitLabel="Save date"
              onSubmit={({ due }) => { onChange(due); setOpen(false); }}
              onClear={() => { onChange(null); setOpen(false); }}
            />
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}

// ── Deliverable Side Peek Overlay Sheet ──
export function DeliverablePeek({ id, onClose }) {
  const s = useStore();
  const d = (s.deliverables || []).find((x) => x.id === id);
  const [full, setFull] = useState(false);
  const [subject, setSubject] = useState(d?.subject || '');
  const [deliv, setDeliv] = useState(d?.deliv || '');
  const [update, setUpdate] = useState(d?.update || '');
  const [next, setNext] = useState(d?.next || '');
  const [url, setUrl] = useState(d?.url || '');

  useEffect(() => {
    if (d) {
      setSubject(d.subject || '');
      setDeliv(d.deliv || '');
      setUpdate(d.update || '');
      setNext(d.next || '');
      setUrl(d.url || '');
    }
  }, [d?.id, d?.subject, d?.deliv, d?.update, d?.next, d?.url]);

  useEffect(() => {
    const k = (e) => {
      if (e.key === 'Escape' && !document.querySelector('dialog[open]')) {
        e.stopPropagation();
        if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
        onClose();
      }
    };
    document.addEventListener('keydown', k);
    return () => document.removeEventListener('keydown', k);
  }, [onClose]);

  if (!d) return null;
  const g = s.groups[d.g];
  const today = iso();
  const overdue = !d.live && !!d.due && d.due < today;
  const saveField = (k, val, prev) => { if (val !== (prev || '')) s.saveDeliverable(d.id, { [k]: val }); };
  const safeHref = /^https?:\/\//i.test(url.trim()) ? url.trim() : '';

  return (
    <div className="vt-peek-bg" onPointerDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <aside className={cx('vt-peek', full && 'is-full')} role="dialog" aria-label={d.subject}>
        <header className="vt-peek-h">
          <div className="vt-peek-crumb">
            <button type="button" className="vt-ic-btn" aria-label={full ? 'Side peek' : 'Expand view'} onClick={() => setFull(!full)}>
              <Icon n={full ? 'arrows-in' : 'arrows-out'} />
            </button>
            <span className="vt-crumb-root">{g ? `${g.name} · Deliverable` : 'Deliverable'}</span>
          </div>
          <div className="vt-peek-acts">
            <button
              type="button"
              className={cx('btn', d.live ? '' : 'orange')}
              onClick={() => s.saveDeliverable(d.id, { live: !d.live, ...(!d.live && { status: 'posted', approval: 'approved' }) })}
            >
              <Icon n="check" /><span>{d.live ? 'Live' : 'Mark live'}</span>
            </button>
            <button type="button" className="vt-ic-btn" aria-label="Close" onClick={onClose}><Icon n="x" /></button>
          </div>
        </header>

        <div className="vt-peek-body">
          <input
            className="vt-peek-title"
            value={subject}
            maxLength={200}
            aria-label="Influencer, contractor, or action point"
            onChange={(e) => setSubject(e.target.value)}
            onBlur={() => { if (subject.trim() && subject.trim() !== d.subject) s.saveDeliverable(d.id, { subject: subject.trim() }); else setSubject(d.subject); }}
            onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
          />

          <dl className="vt-proplist">
            <dt>Assigned</dt>
            <dd><PeoplePopover value={d.who || []} align="start" emptyText="Assign owner" onChange={(who) => s.saveDeliverable(d.id, { who })} /></dd>

            <dt>Content status</dt>
            <dd><StatusOptionPopover value={d.status} options={CONTENT_STATUSES} map={CS_MAP} label="Content status" onChange={(status) => s.saveDeliverable(d.id, { status })} /></dd>

            <dt>Approval stage</dt>
            <dd><StatusOptionPopover value={d.approval} options={APPROVAL_STAGES} map={AP_MAP} label="Approval stage" onChange={(approval) => s.saveDeliverable(d.id, { approval })} /></dd>

            <dt>Deadline</dt>
            <dd><SimpleDatePopover value={d.due} overdue={overdue} align="start" emptyLabel="Add deadline" onChange={(due) => s.saveDeliverable(d.id, { due })} /></dd>

            <dt>Live</dt>
            <dd>
              <button
                type="button"
                role="switch"
                aria-checked={d.live}
                className={cx('vt-sw', d.live && 'on')}
                onClick={() => s.saveDeliverable(d.id, { live: !d.live })}
              >
                <i aria-hidden="true" />
              </button>
            </dd>

            <dt>Live link</dt>
            <dd className="vt-url-dd">
              <input
                className="vt-inline-inp"
                type="url"
                value={url}
                maxLength={500}
                placeholder="Paste published post / asset URL…"
                onChange={(e) => setUrl(e.target.value)}
                onBlur={() => saveField('url', url.trim(), d.url)}
              />
              {safeHref && (
                <a className="vt-ext-a" href={safeHref} target="_blank" rel="noreferrer" aria-label="Open live link">
                  <Icon n="arrow-square-out" />
                </a>
              )}
            </dd>
          </dl>

          <section className="vt-psec">
            <h4>Deliverables</h4>
            <textarea
              className="vt-notes"
              rows={2}
              maxLength={500}
              placeholder="e.g. 1x Instagram Reel, 2x Stories, TikTok cross-post…"
              value={deliv}
              onChange={(e) => setDeliv(e.target.value)}
              onBlur={() => saveField('deliv', deliv, d.deliv)}
            />
          </section>

          <section className="vt-psec">
            <h4>Latest update</h4>
            <textarea
              className="vt-notes"
              rows={2}
              maxLength={1000}
              placeholder="What changed most recently? Feedback, shoot date, link…"
              value={update}
              onChange={(e) => setUpdate(e.target.value)}
              onBlur={() => saveField('update', update, d.update)}
            />
          </section>

          <section className="vt-psec">
            <h4>Next steps</h4>
            <textarea
              className="vt-notes"
              rows={2}
              maxLength={500}
              placeholder="What happens next before going live?"
              value={next}
              onChange={(e) => setNext(e.target.value)}
              onBlur={() => saveField('next', next, d.next)}
            />
          </section>

          <footer className="vt-peek-foot">
            <span className="vt-foot-meta">Updated {dayName(d.upd || d.at)} by {s.first(d.upd_by || d.by)}</span>
            <HoldButton
              label="Delete deliverable"
              holdingLabel="Keep holding to delete…"
              onConfirm={async () => { if (await s.deleteDeliverable(d.id)) { s.say('Deliverable removed'); onClose(); } }}
            />
          </footer>
        </div>
      </aside>
    </div>
  );
}

// ── Full-bleed Deliverables In Progress Airtable Sheet ──
export default function DeliverablesTracker({ groupId = null }) {
  const s = useStore();
  const [tab, setTab] = useState('active'); // active | approval | live | all
  const [q, setQ] = useState('');
  const [proj, setProj] = useState(groupId || '');
  const [cStatus, setCStatus] = useState('');
  const [appr, setAppr] = useState('');
  const [openId, setOpenId] = useState(null);
  const [newSubj, setNewSubj] = useState('');
  const [newDeliv, setNewDeliv] = useState('');
  const [newProj, setNewProj] = useState(groupId || '');
  const [busyAdd, setBusyAdd] = useState(false);

  useEffect(() => { if (s.deliverables === null) s.loadDeliverables(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (groupId) { setProj(groupId); setNewProj(groupId); } }, [groupId]);

  const projects = Object.values(s.groups).filter((g) => g.kind === 'project' && !g.closed);
  const defaultProjId = groupId || (proj || projects[0]?.id || '');
  const today = iso();
  const baseAll = useMemo(
    () => (s.deliverables || []).filter((d) => !groupId || d.g === groupId),
    [s.deliverables, groupId],
  );

  const counts = useMemo(() => ({
    active: baseAll.filter((d) => !d.live).length,
    approval: baseAll.filter((d) => !d.live && ['internal_review', 'client_review', 'revisions'].includes(d.approval)).length,
    live: baseAll.filter((d) => d.live).length,
    all: baseAll.length,
  }), [baseAll]);

  const rows = useMemo(() => {
    const ql = q.trim().toLowerCase();
    return baseAll.filter((d) => {
      if (!groupId && proj && d.g !== proj) return false;
      if (cStatus && d.status !== cStatus) return false;
      if (appr && d.approval !== appr) return false;
      if (ql && !`${d.subject} ${d.deliv} ${d.update} ${d.next}`.toLowerCase().includes(ql)) return false;
      if (tab === 'active') return !d.live;
      if (tab === 'approval') return !d.live && ['internal_review', 'client_review', 'revisions'].includes(d.approval);
      if (tab === 'live') return d.live;
      return true;
    });
  }, [baseAll, groupId, proj, cStatus, appr, q, tab]);

  const quickAdd = async (e) => {
    e.preventDefault();
    const targetG = groupId || newProj || defaultProjId;
    if (!newSubj.trim() || !targetG || busyAdd) return;
    setBusyAdd(true);
    const out = await s.saveDeliverable(null, {
      g: targetG,
      subject: newSubj.trim(),
      deliv: newDeliv.trim(),
      who: [s.me],
      status: cStatus || 'not_started',
      approval: appr || 'not_submitted',
    });
    setBusyAdd(false);
    if (out) { setNewSubj(''); setNewDeliv(''); }
  };

  const tabItems = [
    { id: 'active', label: 'In progress', count: counts.active },
    { id: 'approval', label: 'Waiting approval', count: counts.approval },
    { id: 'live', label: 'Live', count: counts.live },
    { id: 'all', label: 'All', count: counts.all },
  ];

  const showProjCol = !groupId;
  const gridCols = showProjCol
    ? 'minmax(200px,1.2fr) 136px minmax(160px,1fr) 128px 134px 138px minmax(150px,1fr) 64px 124px'
    : 'minmax(210px,1.2fr) minmax(170px,1fr) 132px 134px 138px minmax(160px,1fr) 64px 124px';

  return (
    <div className="vt-screen">
      <div className="vt-vbar">
        <GlidingTabs items={tabItems} value={tab} onChange={setTab} label="Deliverables views" />
        <div className="vt-ctls">
          <label className="vt-search">
            <Icon n="magnifying-glass" />
            <input value={q} placeholder="Search deliverables…" aria-label="Search deliverables" onChange={(e) => setQ(e.target.value)} />
            {q && <button type="button" aria-label="Clear search" onClick={() => setQ('')}><Icon n="x" /></button>}
          </label>
          {showProjCol && (
            <ViewControlPopover label="Project" value={proj} defaultValue="" onChange={setProj}
              options={[{ value: '', label: 'All projects' }, ...projects.map((g) => ({ value: g.id, label: g.name, dot: '#F75115' }))]} />
          )}
          <ViewControlPopover label="Content" value={cStatus} defaultValue="" onChange={setCStatus}
            options={[{ value: '', label: 'Any status' }, ...CONTENT_STATUSES.map((x) => ({ value: x.id, label: x.label, dot: x.color }))]} />
          <ViewControlPopover label="Approval" value={appr} defaultValue="" onChange={setAppr}
            options={[{ value: '', label: 'Any stage' }, ...APPROVAL_STAGES.map((x) => ({ value: x.id, label: x.label, dot: x.color }))]} />
        </div>
      </div>

      <div className="vt-canvas">
        {s.deliverables === null ? <p className="sysl" style={{ padding: 24 }}>Loading deliverables…</p> : (
          <div className="vt-sheet vt-dlv-sheet" style={{ '--vt-cols': gridCols, minWidth: showProjCol ? '1220px' : '1090px' }} role="table" aria-label="Deliverables table">
            <div className="vt-thead" role="row">
              <div className="vt-th">Influencer / Contractor</div>
              {showProjCol && <div className="vt-th">Project</div>}
              <div className="vt-th">Deliverables</div>
              <div className="vt-th">Assigned</div>
              <div className="vt-th">Content status</div>
              <div className="vt-th">Approval stage</div>
              <div className="vt-th">Next steps &amp; due</div>
              <div className="vt-th">Live</div>
              <div className="vt-th">Updated</div>
            </div>
            <div className="vt-tbody">
              {rows.map((d) => {
                const overdue = !d.live && !!d.due && d.due < today;
                const g = s.groups[d.g];
                const safeHref = /^https?:\/\//i.test(d.url || '') ? d.url : '';
                return (
                  <div
                    key={d.id}
                    className={cx('vt-row', d.live && 'is-done', overdue && 'is-late', openId === d.id && 'is-open')}
                    role="row"
                    onClick={() => setOpenId(d.id)}
                  >
                    <div className="vt-c vt-c-task" role="cell">
                      <div className="vt-title-wrap">
                        <span className="vt-title trunc">{d.subject}</span>
                        {safeHref && (
                          <a className="vt-chip vt-chip-btn" href={safeHref} target="_blank" rel="noreferrer" title="Open live post" onClick={(e) => e.stopPropagation()}>
                            <Icon n="arrow-square-out" />Live
                          </a>
                        )}
                      </div>
                      <button type="button" className="vt-open-cue" onClick={(e) => { e.stopPropagation(); setOpenId(d.id); }}>Open</button>
                    </div>
                    {showProjCol && (
                      <div className="vt-c" role="cell">
                        <span className="vt-proj-tag trunc"><i aria-hidden="true" />{g ? g.name : 'Project'}</span>
                      </div>
                    )}
                    <div className="vt-c" role="cell">
                      <span className="vt-muted-cell trunc" title={d.deliv}>{d.deliv || '—'}</span>
                    </div>
                    <div className="vt-c" role="cell">
                      <PeoplePopover value={d.who || []} label="Assigned" emptyText="Assign" onChange={(who) => s.saveDeliverable(d.id, { who })} />
                    </div>
                    <div className="vt-c" role="cell">
                      <StatusOptionPopover value={d.status} options={CONTENT_STATUSES} map={CS_MAP} label="Content status" onChange={(status) => s.saveDeliverable(d.id, { status })} />
                    </div>
                    <div className="vt-c" role="cell">
                      <StatusOptionPopover value={d.approval} options={APPROVAL_STAGES} map={AP_MAP} label="Approval stage" onChange={(approval) => s.saveDeliverable(d.id, { approval })} />
                    </div>
                    <div className="vt-c vt-dlv-next" role="cell">
                      <SimpleDatePopover value={d.due} overdue={overdue} align="start" emptyLabel="Date" onChange={(due) => s.saveDeliverable(d.id, { due })} />
                      {d.next && <span className="vt-muted-cell trunc" title={d.next}>{d.next}</span>}
                    </div>
                    <div className="vt-c" role="cell" onClick={(e) => e.stopPropagation()}>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={d.live}
                        aria-label={d.live ? `Unmark ${d.subject} live` : `Mark ${d.subject} live`}
                        className={cx('vt-sw sm vt-sw-live', d.live && 'on')}
                        onClick={() => s.saveDeliverable(d.id, { live: !d.live, ...(!d.live && { status: 'posted', approval: 'approved' }) })}
                      >
                        <i aria-hidden="true" />
                      </button>
                    </div>
                    <div className="vt-c" role="cell">
                      <span className="vt-muted-cell trunc">{dayName(d.upd || d.at)} · {s.first(d.upd_by || d.by)}</span>
                    </div>
                  </div>
                );
              })}

              {(groupId || projects.length > 0) && (
                <form className="vt-qadd vt-dlv-add" onSubmit={quickAdd}>
                  <Icon n="plus" />
                  <input
                    value={newSubj}
                    maxLength={200}
                    placeholder="Add influencer, contractor, or action point…"
                    aria-label="New deliverable subject"
                    onChange={(e) => setNewSubj(e.target.value)}
                  />
                  {newSubj.trim() && (
                    <>
                      <input
                        className="vt-dlv-add-sub"
                        value={newDeliv}
                        maxLength={500}
                        placeholder="Deliverables (optional)…"
                        aria-label="Deliverable description"
                        onChange={(e) => setNewDeliv(e.target.value)}
                      />
                      {!groupId && projects.length > 1 && (
                        <ViewControlPopover
                          label="Project"
                          value={newProj || defaultProjId}
                          clearable={false}
                          onChange={setNewProj}
                          options={projects.map((g) => ({ value: g.id, label: g.name, dot: '#F75115' }))}
                        />
                      )}
                      <button className="btn dark" disabled={busyAdd}>{busyAdd ? 'Adding…' : 'Add'}</button>
                    </>
                  )}
                </form>
              )}
            </div>
          </div>
        )}
        {s.deliverables !== null && !rows.length && tab !== 'active' && (
          <EmptyTasks title="Nothing here yet" text="Deliverables matching this view will appear right here." />
        )}
      </div>

      {openId && <DeliverablePeek id={openId} onClose={() => setOpenId(null)} />}
    </div>
  );
}
