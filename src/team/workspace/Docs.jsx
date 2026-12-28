// Phase 3: Vernacular HQ Home + Playbook & Nested Pages Hub + Meeting Notes Directory + Project Docs/Meetings tabs.
import { Fragment, useContext, useEffect, useMemo, useState } from 'react';
import { Av, Faces, Icon, Steps, addDays, cx, dayName, iso, useStore } from './kit.jsx';
import { Nav } from './nav.js';
import { StatusMark, formatDue, shortDate } from './TaskCells.jsx';
import { EmptyTasks, GlidingTabs, NewTaskDialog } from './Tasks.jsx';
import { STAGE_MAP } from './Projects.jsx';
import PageEditor from './PageEditor.jsx';

const SCOPES = [
  { id: 'playbook', label: 'Playbook', desc: 'SOPs, templates, contracts & company guides' },
  { id: 'meeting', label: 'Meeting Notes', desc: 'Notes with attendees & synced action tasks' },
  { id: 'news', label: 'Daily News', desc: 'Morning briefings & industry updates' },
  { id: 'shared', label: 'Shared Docs', desc: 'Team briefs, plans & working docs' },
  { id: 'private', label: 'Private', desc: 'Strictly yours — scratchpad & 1:1 notes' },
];

function greeting() {
  const hr = new Date().getHours();
  if (hr < 12) return 'Good morning';
  if (hr < 17) return 'Good afternoon';
  return 'Good evening';
}

// ── VERNACULAR HQ HOME SCREEN (v = 'hq') ──
export function VernacularHQ({ onOpenTask }) {
  const s = useStore(), nav = useContext(Nav);
  const [posting, setPosting] = useState(false);
  const [kind, setKind] = useState('announcement');
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);
  const [newTask, setNewTask] = useState(false);

  useEffect(() => {
    s.loadHq();
    if (s.tasks === null) s.loadTasks();
    if (s.pages === null) s.loadPages();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const today = iso();
  const next7 = addDays(today, 7);
  const myTasks = useMemo(
    () => (s.tasks || [])
      .filter((t) => !t.p && t.status !== 'done' && (t.who?.includes(s.me) || t.inf?.includes(s.me)))
      .sort((a, b) => (a.due || '9999').localeCompare(b.due || '9999')),
    [s.tasks, s.me],
  );
  const urgentTasks = myTasks.filter((t) => !t.due || t.due <= next7).slice(0, 6);
  const projects = useMemo(
    () => Object.values(s.groups).filter((g) => g.kind === 'project' && !g.closed).slice(0, 6),
    [s.groups],
  );
  const anns = s.hq?.announcements || [];
  const urgents = anns.filter((a) => a.kind === 'urgent');
  const notices = anns.filter((a) => a.kind !== 'urgent');
  const recentPages = s.hq?.recent_pages || (s.pages || []).slice(0, 6);

  const postAnn = async (e) => {
    e.preventDefault();
    if (!title.trim() || busy) return;
    setBusy(true);
    const out = await s.saveAnnouncement(null, { kind, title: title.trim(), body: body.trim() });
    setBusy(false);
    if (out) { setTitle(''); setBody(''); setPosting(false); s.say('Posted to Vernacular HQ'); }
  };

  const quickNewPage = async (scope, defaultTitle) => {
    const created = await s.savePage(null, { scope, title: defaultTitle, ...(scope === 'meeting' && { mdate: today, att: [s.me] }) });
    if (created) nav.go({ v: 'docs', scope, pg: created.id });
  };

  const dateLabel = new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Africa/Lagos' });

  return (
    <div className="vt-screen">
      {/* Studio Dark Editorial HQ Welcome Band */}
      <section className="vhq-hero">
        <div className="vhq-hero-in">
          <div className="vhq-hero-t">
            <span className="vhq-date">{dateLabel}</span>
            <h2>{greeting()}, {s.first(s.me)}</h2>
            <p>Your desk, active client hubs, team announcements, and live docs in one place.</p>
          </div>
          <div className="vhq-hero-acts">
            <button type="button" className="btn orange" onClick={() => setNewTask(true)}><Icon n="plus" /><span>New task</span></button>
            <button type="button" className="btn" onClick={() => quickNewPage('meeting', `Meeting · ${shortDate(today)}`)}>New meeting</button>
            <button type="button" className="btn" onClick={() => quickNewPage('playbook', 'Untitled doc')}>New doc</button>
            <Steps />
          </div>
        </div>
      </section>

      <div className="vt-canvas vhq-body">
        <div className="vhq-wrap">
          {/* Urgent Today Banner */}
          {urgents.map((u) => (
            <div key={u.id} className="vhq-urgent">
              <div className="vhq-urgent-tag"><i aria-hidden="true" />Urgent today</div>
              <div className="vhq-urgent-b">
                <strong>{u.title}</strong>
                {u.body && <p>{u.body}</p>}
              </div>
              {(s.manager || s.admin) && (
                <button type="button" className="vt-com-del" aria-label="Dismiss urgent notice" onClick={() => s.deleteAnnouncement(u.id)}>
                  <Icon n="x" />
                </button>
              )}
            </div>
          ))}

          {/* Announcements Strip */}
          <section className="vhq-sec">
            <header className="vhq-sec-h">
              <h3>Announcements</h3>
              {(s.manager || s.admin) && !posting && (
                <button type="button" className="vt-ctl pick" onClick={() => setPosting(true)}>
                  <Icon n="plus" /><span>Post update</span>
                </button>
              )}
            </header>

            {posting && (
              <form className="vhq-post" onSubmit={postAnn}>
                <div className="vhq-post-top">
                  <button type="button" className={cx('vt-tag-tog', kind === 'announcement' && 'on')} onClick={() => setKind('announcement')}>Announcement</button>
                  <button type="button" className={cx('vt-tag-tog', kind === 'urgent' && 'on')} onClick={() => setKind('urgent')}>Urgent today</button>
                </div>
                <input className="vt-modal-title sm" autoFocus maxLength={200} placeholder="Headline…" value={title} onChange={(e) => setTitle(e.target.value)} required />
                <textarea className="vt-notes" rows={2} maxLength={2000} placeholder="Optional details for the team…" value={body} onChange={(e) => setBody(e.target.value)} />
                <div className="vt-flow-acts">
                  <button type="button" className="btn" onClick={() => setPosting(false)}>Cancel</button>
                  <button className="btn dark" disabled={!title.trim() || busy}>{busy ? 'Posting…' : 'Publish to HQ'}</button>
                </div>
              </form>
            )}

            {notices.length > 0 ? (
              <div className="vhq-anns">
                {notices.map((a) => (
                  <article key={a.id} className="vhq-ann">
                    <Av p={s.person(a.by)} size={26} status={false} />
                    <div className="vhq-ann-b">
                      <strong>{a.title}</strong>
                      {a.body && <p>{a.body}</p>}
                      <small>{s.first(a.by)} · {dayName(a.at)}</small>
                    </div>
                    {(s.manager || s.admin) && (
                      <button type="button" className="vt-com-del" aria-label="Remove announcement" onClick={() => s.deleteAnnouncement(a.id)}>
                        <Icon n="x" />
                      </button>
                    )}
                  </article>
                ))}
              </div>
            ) : !posting && (
              <p className="vhq-quiet">No active announcements today.</p>
            )}
          </section>

          {/* 2-Column Operational Pulse */}
          <div className="vhq-grid">
            {/* Left: My Desk + Ongoing Projects */}
            <div className="vhq-col">
              <section className="vhq-sec">
                <header className="vhq-sec-h">
                  <h3>My Desk <span className="num">{myTasks.length}</span></h3>
                  <button type="button" className="vt-ctl" onClick={() => nav.go({ v: 'office' })}>Open Office →</button>
                </header>
                {urgentTasks.length > 0 ? (
                  <div className="vhq-list">
                    {urgentTasks.map((t) => {
                      const late = !!t.due && t.due < today;
                      return (
                        <div key={t.id} className="vhq-row" onClick={() => onOpenTask(t.id)}>
                          <button
                            type="button"
                            className="vt-ck"
                            aria-label={`Mark ${t.title} done`}
                            onClick={(e) => { e.stopPropagation(); s.saveTask(t.id, { status: 'done' }); }}
                          />
                          <span className="trunc vhq-row-t">{t.title}</span>
                          <StatusMark status={t.status} size={7} />
                          {t.due && <small className={cx('num', late && 'late')}>{formatDue(t.due, t.due_time)}</small>}
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <p className="vhq-quiet">Your desk is clear — nothing overdue or due this week.</p>
                )}
              </section>

              <section className="vhq-sec">
                <header className="vhq-sec-h">
                  <h3>Ongoing Projects <span className="num">{projects.length}</span></h3>
                  <button type="button" className="vt-ctl" onClick={() => nav.go({ v: 'projects' })}>All projects →</button>
                </header>
                {projects.length > 0 ? (
                  <div className="vhq-list">
                    {projects.map((g) => {
                      const st = STAGE_MAP[g.stage || 'in_progress'];
                      return (
                        <button key={g.id} type="button" className="vhq-row" onClick={() => nav.go({ g: g.id })}>
                          <span className={cx('vt-sq', st?.hollow && 'hollow')} style={{ '--sqc': st?.color || '#025BE0', width: 8, height: 8 }} />
                          <span className="trunc vhq-row-t">{g.name}</span>
                          {g.client && <small className="trunc">{g.client}</small>}
                          <Icon n="caret-right" />
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <p className="vhq-quiet">No active client projects yet.</p>
                )}
              </section>
            </div>

            {/* Right: Quick Spaces + Recent Pages */}
            <div className="vhq-col">
              <section className="vhq-sec">
                <header className="vhq-sec-h">
                  <h3>Spaces</h3>
                  <button type="button" className="vt-ctl" onClick={() => nav.go({ v: 'docs' })}>Open Docs →</button>
                </header>
                <div className="vhq-spaces">
                  {SCOPES.map((sc) => {
                    const count = (s.pages || []).filter((p) => p.scope === sc.id).length;
                    return (
                      <button key={sc.id} type="button" className="vhq-space" onClick={() => nav.go({ v: 'docs', scope: sc.id })}>
                        <strong>{sc.label}</strong>
                        <small>{sc.desc}</small>
                        <em className="num">{count}</em>
                      </button>
                    );
                  })}
                </div>
              </section>

              <section className="vhq-sec">
                <header className="vhq-sec-h">
                  <h3>Recent Pages</h3>
                </header>
                {recentPages.length > 0 ? (
                  <div className="vhq-list">
                    {recentPages.map((p) => (
                      <button key={p.id} type="button" className="vhq-row" onClick={() => nav.go({ v: 'docs', scope: p.scope, pg: p.id })}>
                        <Icon n="file-text" />
                        <span className="trunc vhq-row-t">{p.title}</span>
                        <small>{dayName(p.upd || p.at)}</small>
                      </button>
                    ))}
                  </div>
                ) : (
                  <p className="vhq-quiet">Create a Playbook SOP, Meeting Note, or Private Scratchpad to get started.</p>
                )}
              </section>
            </div>
          </div>
        </div>
      </div>

      {newTask && <NewTaskDialog initial={{ who: [s.me] }} onClose={() => setNewTask(false)} onCreated={(t) => onOpenTask(t.id)} />}
    </div>
  );
}

// ── Recursive Expandable Page Tree Node ──
function PageTreeNode({ page, allPages, activeId, depth = 0, onSelect, onAddChild }) {
  const [open, setOpen] = useState(true);
  const kids = allPages.filter((x) => x.p === page.id);
  const isOn = activeId === page.id;

  return (
    <div className="vp-tnode">
      <div className={cx('vp-trow', isOn && 'on')} style={{ '--d': depth }}>
        {kids.length > 0 ? (
          <button type="button" className={cx('vp-texp', open && 'open')} aria-label="Toggle subpages" onClick={() => setOpen(!open)}>
            <Icon n="caret-right" />
          </button>
        ) : <span className="vp-texp-sp" />}
        <button type="button" className="vp-tbtn" onClick={() => onSelect(page.id)}>
          <Icon n="file-text" />
          <span className="trunc">{page.title}</span>
        </button>
        <button type="button" className="vp-tadd" title="Add nested subpage" aria-label={`Add subpage in ${page.title}`} onClick={() => onAddChild(page)}>
          <Icon n="plus" />
        </button>
      </div>
      {open && kids.map((k) => (
        <PageTreeNode key={k.id} page={k} allPages={allPages} activeId={activeId} depth={depth + 1} onSelect={onSelect} onAddChild={onAddChild} />
      ))}
    </div>
  );
}

// ── PLAYBOOK, MEETING NOTES, DAILY NEWS & PRIVATE PAGES HUB (v = 'docs') ──
export function DocsHub({ scope: initScope, pageId, onNav, onOpenTask }) {
  const s = useStore();
  const [scope, setScope] = useState(initScope || 'playbook');
  const [q, setQ] = useState('');

  useEffect(() => { if (s.pages === null) s.loadPages(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (initScope && initScope !== scope) setScope(initScope); }, [initScope]); // eslint-disable-line react-hooks/exhaustive-deps

  const allPages = s.pages || [];
  const scopePages = useMemo(() => {
    const ql = q.trim().toLowerCase();
    return allPages.filter((p) => {
      if (p.scope !== scope) return false;
      if (ql && !p.title.toLowerCase().includes(ql)) return false;
      return true;
    });
  }, [allPages, scope, q]);

  const roots = scopePages.filter((p) => !p.p || !scopePages.some((x) => x.id === p.p));
  const curScope = SCOPES.find((x) => x.id === scope) || SCOPES[0];

  const createInScope = async (targetScope = scope, parent = null) => {
    const today = iso();
    const created = await s.savePage(null, {
      scope: targetScope,
      ...(parent && { p: parent.id, g: parent.g || null }),
      title: targetScope === 'meeting' ? `Meeting · ${shortDate(today)}` : 'Untitled',
      ...(targetScope === 'meeting' && { mdate: today, att: [s.me] }),
    });
    if (created) onNav({ v: 'docs', scope: targetScope, pg: created.id });
  };

  return (
    <div className="vt-screen vp-hub">
      {/* Left Nested Page Tree Sidebar */}
      <aside className="vp-tree" aria-label="Pages navigation">
        <div className="vp-tree-search">
          <Icon n="magnifying-glass" />
          <input value={q} placeholder="Find page…" aria-label="Find page" onChange={(e) => setQ(e.target.value)} />
          {q && <button type="button" aria-label="Clear" onClick={() => setQ('')}><Icon n="x" /></button>}
        </div>

        <div className="vp-tree-secs">
          {SCOPES.map((sc) => {
            const list = allPages.filter((p) => p.scope === sc.id);
            const scRoots = list.filter((p) => !p.p || !list.some((x) => x.id === p.p));
            const activeScope = scope === sc.id;
            return (
              <div key={sc.id} className="vp-tsec">
                <div className={cx('vp-tsec-h', activeScope && 'on')}>
                  <button type="button" className="vp-tsec-btn" onClick={() => { setScope(sc.id); onNav({ v: 'docs', scope: sc.id }); }}>
                    <span>{sc.label}</span>
                    {list.length > 0 && <em className="num">{list.length}</em>}
                  </button>
                  <button type="button" className="vp-tadd show" title={`New ${sc.label} page`} aria-label={`New ${sc.label} page`} onClick={() => createInScope(sc.id)}>
                    <Icon n="plus" />
                  </button>
                </div>
                {activeScope && scRoots.map((p) => (
                  <PageTreeNode
                    key={p.id}
                    page={p}
                    allPages={list}
                    activeId={pageId}
                    onSelect={(id) => onNav({ v: 'docs', scope: sc.id, pg: id })}
                    onAddChild={(parent) => createInScope(sc.id, parent)}
                  />
                ))}
              </div>
            );
          })}
        </div>
      </aside>

      {/* Right Collaborative Studio OR Scope Directory Sheet */}
      <div className="vp-main">
        {pageId ? (
          <PageEditor
            key={pageId}
            pageId={pageId}
            onOpenPage={(id) => onNav({ v: 'docs', scope, pg: id })}
            onOpenTask={onOpenTask}
            onDeleted={(parentId) => onNav({ v: 'docs', scope, ...(parentId ? { pg: parentId } : {}) })}
          />
        ) : (
          <div className="vt-screen">
            <div className="vt-vbar">
              <GlidingTabs
                items={SCOPES.map((sc) => ({ id: sc.id, label: sc.label, count: allPages.filter((p) => p.scope === sc.id).length }))}
                value={scope}
                onChange={(next) => { setScope(next); onNav({ v: 'docs', scope: next }); }}
                label="Document spaces"
              />
              <div className="vt-ctls">
                <button type="button" className="btn orange vt-sm-cta" onClick={() => createInScope(scope)}>
                  <Icon n="plus" /><span>New {scope === 'meeting' ? 'meeting note' : 'page'}</span>
                </button>
              </div>
            </div>

            <div className="vt-canvas">
              {roots.length > 0 ? (
                <div
                  className="vt-sheet"
                  style={{ '--vt-cols': scope === 'meeting' ? 'minmax(240px,1.4fr) 124px 156px 156px 128px' : 'minmax(260px,1.5fr) 100px 150px 140px', minWidth: '740px' }}
                  role="table"
                  aria-label={`${curScope.label} pages`}
                >
                  <div className="vt-thead" role="row">
                    <div className="vt-th">{scope === 'meeting' ? 'Meeting' : 'Page'}</div>
                    {scope === 'meeting' ? (
                      <>
                        <div className="vt-th">Date</div>
                        <div className="vt-th">Project</div>
                        <div className="vt-th">Attendees</div>
                        <div className="vt-th">Updated</div>
                      </>
                    ) : (
                      <>
                        <div className="vt-th">Subpages</div>
                        <div className="vt-th">Author</div>
                        <div className="vt-th">Updated</div>
                      </>
                    )}
                  </div>
                  <div className="vt-tbody">
                    {roots.map((p) => (
                      <div key={p.id} className="vt-row" role="row" onClick={() => onNav({ v: 'docs', scope, pg: p.id })}>
                        <div className="vt-c vt-c-task" role="cell">
                          <Icon n="file-text" className="vp-row-ic" />
                          <div className="vt-title-wrap">
                            <span className="vt-title trunc">{p.title}</span>
                            {p.pin && <span className="vt-dtag">PINNED</span>}
                            {p.coms > 0 && <span className="vt-chip num"><Icon n="chat-teardrop-text" />{p.coms}</span>}
                          </div>
                          <button type="button" className="vt-open-cue">Open</button>
                        </div>
                        {scope === 'meeting' ? (
                          <>
                            <div className="vt-c num" role="cell"><span className="vt-muted-cell">{p.mdate ? shortDate(p.mdate) : '—'}</span></div>
                            <div className="vt-c" role="cell"><span className="vt-muted-cell trunc">{p.g && s.groups[p.g] ? s.groups[p.g].name : 'General'}</span></div>
                            <div className="vt-c" role="cell">{p.att?.length > 0 ? <Faces who={p.att.slice(0, 3).map((e) => s.person(e))} size={20} /> : <span className="vt-muted-cell">—</span>}</div>
                            <div className="vt-c" role="cell"><span className="vt-muted-cell trunc">{dayName(p.upd || p.at)}</span></div>
                          </>
                        ) : (
                          <>
                            <div className="vt-c num" role="cell"><span className="vt-muted-cell">{p.subs || 0}</span></div>
                            <div className="vt-c" role="cell"><span className="vt-muted-cell trunc">{s.first(p.by)}</span></div>
                            <div className="vt-c" role="cell"><span className="vt-muted-cell trunc">{dayName(p.upd || p.at)}</span></div>
                          </>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              ) : (
                <EmptyTasks
                  title={`No ${curScope.label.toLowerCase()} yet`}
                  text={`${curScope.desc}. Click “New ${scope === 'meeting' ? 'meeting note' : 'page'}” to create your first collaborative page.`}
                />
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

// ── Embedded Project Docs / Meetings Tab inside any Tabbed Project Hub ──
export function ProjectPagesTab({ g, mode = 'project', pageId, onOpenPage, onOpenTask }) {
  const s = useStore();
  useEffect(() => { if (s.pages === null) s.loadPages(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const isMtg = mode === 'meeting';
  const list = useMemo(
    () => (s.pages || []).filter((p) => p.g === g.id && (isMtg ? p.scope === 'meeting' : p.scope !== 'meeting')),
    [s.pages, g.id, isMtg],
  );
  const roots = list.filter((p) => !p.p || !list.some((x) => x.id === p.p));

  const create = async () => {
    const today = iso();
    const created = await s.savePage(null, {
      g: g.id,
      scope: isMtg ? 'meeting' : 'project',
      title: isMtg ? `${g.name} Sync · ${shortDate(today)}` : 'Untitled doc',
      ...(isMtg && { mdate: today, att: [s.me] }),
    });
    if (created) onOpenPage(created.id);
  };

  if (pageId) {
    return (
      <div className="vt-screen">
        <div className="vp-back-strip">
          <button type="button" className="vt-ctl" onClick={() => onOpenPage(null)}>
            <Icon n="caret-left" /><span>All {isMtg ? 'meetings' : 'docs'} in {g.name}</span>
          </button>
        </div>
        <PageEditor
          key={pageId}
          pageId={pageId}
          onOpenPage={onOpenPage}
          onOpenTask={onOpenTask}
          onDeleted={() => onOpenPage(null)}
        />
      </div>
    );
  }

  return (
    <div className="vt-screen">
      <div className="vt-vbar">
        <span className="vp-tab-title">{isMtg ? 'Project Meeting Notes' : 'Project Docs'} <em className="num">{roots.length}</em></span>
        <div className="vt-ctls">
          {!g.closed && (
            <button type="button" className="btn orange vt-sm-cta" onClick={create}>
              <Icon n="plus" /><span>New {isMtg ? 'meeting note' : 'doc'}</span>
            </button>
          )}
        </div>
      </div>
      <div className="vt-canvas">
        {roots.length > 0 ? (
          <div className="vt-sheet" style={{ '--vt-cols': 'minmax(260px,1.5fr) 124px 140px 130px', minWidth: '680px' }} role="table">
            <div className="vt-thead" role="row">
              <div className="vt-th">{isMtg ? 'Meeting' : 'Document'}</div>
              <div className="vt-th">{isMtg ? 'Date' : 'Subpages'}</div>
              <div className="vt-th">{isMtg ? 'Attendees' : 'Author'}</div>
              <div className="vt-th">Updated</div>
            </div>
            <div className="vt-tbody">
              {roots.map((p) => (
                <div key={p.id} className="vt-row" role="row" onClick={() => onOpenPage(p.id)}>
                  <div className="vt-c vt-c-task" role="cell">
                    <Icon n="file-text" className="vp-row-ic" />
                    <span className="vt-title trunc">{p.title}</span>
                    <button type="button" className="vt-open-cue">Open</button>
                  </div>
                  <div className="vt-c num" role="cell">
                    <span className="vt-muted-cell">{isMtg ? (p.mdate ? shortDate(p.mdate) : '—') : (p.subs || 0)}</span>
                  </div>
                  <div className="vt-c" role="cell">
                    {isMtg ? (p.att?.length > 0 ? <Faces who={p.att.slice(0, 3).map((e) => s.person(e))} size={20} /> : <span className="vt-muted-cell">—</span>)
                      : <span className="vt-muted-cell trunc">{s.first(p.by)}</span>}
                  </div>
                  <div className="vt-c" role="cell"><span className="vt-muted-cell trunc">{dayName(p.upd || p.at)}</span></div>
                </div>
              ))}
            </div>
          </div>
        ) : (
          <EmptyTasks
            title={`No ${isMtg ? 'meeting notes' : 'docs'} in ${g.name} yet`}
            text={isMtg ? 'Capture agendas, attendees, and action points synced straight to Tasks.' : 'Write specs, briefs, and nested subpages together in real time.'}
          />
        )}
      </div>
    </div>
  );
}
