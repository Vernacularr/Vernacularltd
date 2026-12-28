// Phase 3: Real-time Multi-Cursor Collaborative Page-in-a-Page Studio (TipTap v3 + Yjs over Supabase Realtime).
// Supports infinite nested subpages, live colored Vernacular teammate cursors, /slash command palette,
// tables, checklists, Meeting Notes <-> Task two-way sync, and page discussions.
import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { EditorContent, useEditor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import Placeholder from '@tiptap/extension-placeholder';
import TaskList from '@tiptap/extension-task-list';
import TaskItem from '@tiptap/extension-task-item';
import { TableKit } from '@tiptap/extension-table';
import Collaboration from '@tiptap/extension-collaboration';
import CollaborationCaret from '@tiptap/extension-collaboration-caret';
import { Popover } from '@base-ui/react/popover';
import { Av, Icon, Rich, Time, cx, dayName, iso, useStore } from './kit.jsx';
import { HoldButton } from '../BrandArt.jsx';
import { DateRemindPanel, PeoplePopover, ProjectPopover, shortDate } from './TaskCells.jsx';
import { createPageCollab } from './collab.js';

const CURSOR_COLORS = ['#F75115', '#025BE0', '#925CF8', '#07A11C', '#0A8A9C', '#B8860B'];

const SLASH_COMMANDS = [
  { id: 'h1', label: 'Heading 1', sub: 'Large section title', k: 'H1', run: (ed) => ed.chain().focus().toggleHeading({ level: 1 }).run() },
  { id: 'h2', label: 'Heading 2', sub: 'Medium section heading', k: 'H2', run: (ed) => ed.chain().focus().toggleHeading({ level: 2 }).run() },
  { id: 'h3', label: 'Heading 3', sub: 'Compact sub-heading', k: 'H3', run: (ed) => ed.chain().focus().toggleHeading({ level: 3 }).run() },
  { id: 'todo', label: 'To-do checklist', sub: 'Interactive checkboxes', k: '☑', run: (ed) => ed.chain().focus().toggleTaskList().run() },
  { id: 'ul', label: 'Bulleted list', sub: 'Simple bullet points', k: '•', run: (ed) => ed.chain().focus().toggleBulletList().run() },
  { id: 'ol', label: 'Numbered list', sub: 'Ordered steps', k: '1.', run: (ed) => ed.chain().focus().toggleOrderedList().run() },
  { id: 'quote', label: 'Callout / Quote', sub: 'Highlight key takeaways', k: '“', run: (ed) => ed.chain().focus().toggleBlockquote().run() },
  { id: 'table', label: 'Table (3×3)', sub: 'Structured grid', k: '▦', run: (ed) => ed.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run() },
  { id: 'code', label: 'Code block', sub: 'Monospace snippet', k: '</>', run: (ed) => ed.chain().focus().toggleCodeBlock().run() },
  { id: 'hr', label: 'Divider', sub: 'Clean horizontal rule', k: '—', run: (ed) => ed.chain().focus().setHorizontalRule().run() },
  { id: 'subpage', label: 'Nested subpage', sub: 'Create a page inside this page', k: '↳' },
  { id: 'task', label: 'Sync action → Task', sub: 'Create a live task linked to this page', k: '✓' },
];

function MeetingDatePopover({ value, onChange }) {
  const [open, setOpen] = useState(false);
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger className={cx('vt-cell-btn vt-due-btn num', !value && 'empty')}>
        <span>{value ? shortDate(value) : 'Meeting date'}</span>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner sideOffset={5} align="start" className="vt-pop-pos">
          <Popover.Popup className="vt-pop-card vt-pop-cal">
            <DateRemindPanel
              initialDate={value || iso()}
              initialRemind="none"
              submitLabel="Set date"
              onSubmit={({ due }) => { onChange(due); setOpen(false); }}
              onClear={() => { onChange(null); setOpen(false); }}
            />
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}

// Inner collaborative editor keyed by pageId so each page mounts a clean Y.Doc + Realtime channel
function CollaborativeCanvas({ page, onAddSubpage, onQuickTask, onStateChange }) {
  const s = useStore();
  const [peers, setPeers] = useState([]);
  const [slash, setSlash] = useState(null); // { query, idx, from, to }
  const saveTimer = useRef(null);
  const dirtyRef = useRef(false);
  const editorRef = useRef(null);

  const myColor = CURSOR_COLORS[(s.mine.n || 0) % CURSOR_COLORS.length];
  const collab = useMemo(
    () => createPageCollab({
      api: s.api,
      pageId: page.id,
      initialYdoc: page.ydoc || '',
      user: { name: s.mine.name, email: s.me, color: myColor },
      onPeers: setPeers,
      onDirty: () => {
        dirtyRef.current = true;
        onStateChange?.('saving');
        clearTimeout(saveTimer.current);
        saveTimer.current = setTimeout(() => flushSave(), 900);
      },
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [page.id],
  );

  const flushSave = async () => {
    clearTimeout(saveTimer.current);
    if (!dirtyRef.current || !editorRef.current) return;
    dirtyRef.current = false;
    const html = editorRef.current.getHTML();
    const ydoc = collab.encodeState();
    await s.rpc('ws_page_save', { p_id: page.id, p: { html, ydoc } }).catch(() => {});
    onStateChange?.('saved');
  };

  useEffect(() => () => {
    flushSave();
    collab.destroy();
  }, [collab]); // eslint-disable-line react-hooks/exhaustive-deps

  const filteredSlash = slash
    ? SLASH_COMMANDS.filter((c) => !slash.query || `${c.label} ${c.sub}`.toLowerCase().includes(slash.query.toLowerCase()))
    : [];

  const runSlash = (cmd) => {
    const ed = editorRef.current;
    if (!ed || !cmd || !slash) return;
    ed.chain().focus().deleteRange({ from: slash.from, to: slash.to }).run();
    setSlash(null);
    if (cmd.id === 'subpage') onAddSubpage?.();
    else if (cmd.id === 'task') onQuickTask?.();
    else cmd.run?.(ed);
  };

  const editor = useEditor({
    extensions: [
      StarterKit.configure({ undoRedo: false }),
      Placeholder.configure({ placeholder: 'Write here, or type / for headings, checklists, tables, subpages…' }),
      TaskList,
      TaskItem.configure({ nested: true }),
      TableKit.configure({ table: { resizable: false } }),
      Collaboration.configure({ document: collab.doc }),
      CollaborationCaret.configure({
        provider: collab,
        user: { name: s.mine.name, color: myColor },
      }),
    ],
    editorProps: {
      attributes: { class: 'vp-prose', 'aria-label': 'Page content' },
      handleKeyDown: (_view, e) => {
        if (!slash) return false;
        if (e.key === 'Escape') { e.preventDefault(); setSlash(null); return true; }
        if (e.key === 'ArrowDown' && filteredSlash.length) {
          e.preventDefault();
          setSlash((st) => (st ? { ...st, idx: (st.idx + 1) % filteredSlash.length } : null));
          return true;
        }
        if (e.key === 'ArrowUp' && filteredSlash.length) {
          e.preventDefault();
          setSlash((st) => (st ? { ...st, idx: (st.idx - 1 + filteredSlash.length) % filteredSlash.length } : null));
          return true;
        }
        if (e.key === 'Enter' && filteredSlash.length) {
          e.preventDefault();
          runSlash(filteredSlash[Math.min(slash.idx, filteredSlash.length - 1)]);
          return true;
        }
        return false;
      },
    },
    onUpdate: ({ editor: ed }) => {
      const { from } = ed.state.selection;
      const $pos = ed.state.doc.resolve(from);
      const before = $pos.parent.textBetween(0, $pos.parentOffset, undefined, '\ufffc');
      const m = /(?:^|\s)\/([a-z0-9]{0,16})$/i.exec(before);
      if (m) {
        const len = m[1].length + 1;
        setSlash({ query: m[1], idx: 0, from: from - len, to: from });
      } else {
        setSlash(null);
      }
    },
  }, [collab]);

  useEffect(() => {
    editorRef.current = editor;
    if (editor && !page.ydoc && page.html && editor.isEmpty) {
      editor.commands.setContent(page.html, { emitUpdate: false });
    }
  }, [editor, page.ydoc, page.html]);

  return (
    <div className="vp-ed-wrap">
      {/* Compact Formatting & Live Presence Toolbar */}
      <div className="vp-bar" role="toolbar" aria-label="Formatting">
        <div className="vp-bar-btns">
          <button type="button" className={cx(editor?.isActive('heading', { level: 1 }) && 'on')} onClick={() => editor?.chain().focus().toggleHeading({ level: 1 }).run()}>H1</button>
          <button type="button" className={cx(editor?.isActive('heading', { level: 2 }) && 'on')} onClick={() => editor?.chain().focus().toggleHeading({ level: 2 }).run()}>H2</button>
          <button type="button" className={cx(editor?.isActive('bold') && 'on')} onClick={() => editor?.chain().focus().toggleBold().run()}><b>B</b></button>
          <button type="button" className={cx(editor?.isActive('italic') && 'on')} onClick={() => editor?.chain().focus().toggleItalic().run()}><i>I</i></button>
          <button type="button" className={cx(editor?.isActive('strike') && 'on')} onClick={() => editor?.chain().focus().toggleStrike().run()}><s>S</s></button>
          <span className="vp-bar-sep" aria-hidden="true" />
          <button type="button" className={cx(editor?.isActive('taskList') && 'on')} title="Checklist" onClick={() => editor?.chain().focus().toggleTaskList().run()}>Checklist</button>
          <button type="button" className={cx(editor?.isActive('bulletList') && 'on')} title="Bullets" onClick={() => editor?.chain().focus().toggleBulletList().run()}>List</button>
          <button type="button" className={cx(editor?.isActive('blockquote') && 'on')} title="Callout" onClick={() => editor?.chain().focus().toggleBlockquote().run()}>Callout</button>
          <button type="button" title="Insert table" onClick={() => editor?.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()}>Table</button>
          <button type="button" className="vp-bar-slash" title="Open block commands (/)" onClick={() => {
            if (!editor) return;
            const pos = editor.state.selection.from;
            editor.chain().focus().insertContent('/').run();
            setSlash({ query: '', idx: 0, from: pos, to: pos + 1 });
          }}>/ Blocks</button>
        </div>
        {peers.length > 0 && (
          <div className="vp-peers" aria-label="Editing now">
            {peers.map((pr) => (
              <span key={pr.email} className="vp-peer" style={{ '--pc': pr.color }}>
                <i aria-hidden="true" />{pr.name.split(' ')[0]}
              </span>
            ))}
          </div>
        )}
      </div>

      {/* TipTap Collaborative Canvas */}
      <div className="vp-canvas-box">
        <EditorContent editor={editor} />

        {slash && (
          <div className="vp-slash-menu" role="listbox" aria-label="Insert block">
            <div className="vt-pop-head">Insert block · type to filter</div>
            {filteredSlash.map((cmd, i) => (
              <button
                key={cmd.id}
                type="button"
                className={cx('vt-pop-item', i === Math.min(slash.idx, filteredSlash.length - 1) && 'selected')}
                onMouseDown={(e) => { e.preventDefault(); runSlash(cmd); }}
              >
                <span className="vp-slash-k">{cmd.k}</span>
                <span className="vp-slash-t">
                  <strong>{cmd.label}</strong>
                  <small>{cmd.sub}</small>
                </span>
              </button>
            ))}
            {!filteredSlash.length && <p className="vt-pop-empty">No block matches “/{slash.query}”</p>}
          </div>
        )}
      </div>
    </div>
  );
}

// ── Full Page Studio (Breadcrumbs + Subpages + Collaborative Editor + Synced Tasks + Discussions) ──
export default function PageEditor({ pageId, onOpenPage, onOpenTask, onDeleted }) {
  const s = useStore();
  const det = s.pageDetails[pageId];
  const page = det?.page;
  const crumbs = det?.crumbs || [];
  const children = det?.children || [];
  const comments = det?.comments || [];
  const linkedTasks = det?.tasks || [];

  const [title, setTitle] = useState(page?.title || '');
  const [saveState, setSaveState] = useState('saved');
  const [actTitle, setActTitle] = useState('');
  const [actWho, setActWho] = useState([s.me]);
  const [busyAct, setBusyAct] = useState(false);
  const [comText, setComText] = useState('');
  const [busyCom, setBusyCom] = useState(false);
  const actInpRef = useRef(null);

  useEffect(() => { s.loadPage(pageId); }, [pageId]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (page) setTitle(page.title || ''); }, [page?.id, page?.title]);

  if (!page) return <div className="vp-loading"><p className="sysl">Opening page…</p></div>;

  const isMeeting = page.scope === 'meeting';
  const saveTitle = () => {
    const clean = title.trim() || 'Untitled';
    if (clean !== page.title) s.savePage(page.id, { title: clean });
    else setTitle(page.title);
  };

  const addSubpage = async () => {
    const created = await s.savePage(null, { p: page.id, g: page.g || null, scope: page.scope, title: 'Untitled subpage' });
    if (created) {
      await s.loadPage(page.id);
      onOpenPage?.(created.id);
    }
  };

  const syncActionTask = async (e) => {
    e.preventDefault();
    if (!actTitle.trim() || busyAct) return;
    setBusyAct(true);
    const out = await s.saveTask(null, {
      title: actTitle.trim(),
      g: page.g || null,
      mtg: page.id,
      who: actWho.length ? actWho : [s.me],
      priority: 'medium',
    });
    setBusyAct(false);
    if (out) {
      setActTitle('');
      s.say('Action point synced to Tasks');
      s.loadPage(page.id);
    }
  };

  const postComment = async (e) => {
    e.preventDefault();
    if (!comText.trim() || busyCom) return;
    setBusyCom(true);
    const out = await s.commentPage(page.id, comText);
    setBusyCom(false);
    if (out) setComText('');
  };

  return (
    <div className="vp-shell">
      {/* Crisp Page Breadcrumb & Actions Bar */}
      <header className="vp-top">
        <nav className="vp-crumbs" aria-label="Page hierarchy">
          <span className="vp-scope-tag">{page.scope === 'playbook' ? 'Playbook' : page.scope === 'meeting' ? 'Meeting' : page.scope === 'private' ? 'Private' : page.scope === 'news' ? 'Daily News' : 'Doc'}</span>
          {crumbs.map((c, i) => (
            <Fragment key={c.id}>
              <span className="vp-sep" aria-hidden="true">/</span>
              {i < crumbs.length - 1 ? (
                <button type="button" className="vp-crumb trunc" onClick={() => onOpenPage?.(c.id)}>{c.title}</button>
              ) : (
                <span className="vp-crumb cur trunc">{c.title}</span>
              )}
            </Fragment>
          ))}
        </nav>
        <div className="vp-top-acts">
          <span className="vp-sync-st">{saveState === 'saving' ? 'Saving…' : 'Live · Saved'}</span>
          <button type="button" className="vt-ctl pick" onClick={addSubpage}>
            <Icon n="plus" /><span>Subpage</span>
          </button>
          <button
            type="button"
            className={cx('vt-ctl', page.pin && 'active')}
            title={page.pin ? 'Unpin page' : 'Pin to top'}
            onClick={() => s.savePage(page.id, { pin: !page.pin })}
          >
            <span>{page.pin ? 'Pinned' : 'Pin'}</span>
          </button>
        </div>
      </header>

      <div className="vp-scroll">
        <article className="vp-doc">
          {/* Editable Borderless Title */}
          <input
            className="vp-title"
            value={title}
            maxLength={200}
            placeholder="Untitled"
            aria-label="Page title"
            onChange={(e) => setTitle(e.target.value)}
            onBlur={saveTitle}
            onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
          />

          {/* Meeting Notes Metadata Strip */}
          {isMeeting && (
            <dl className="vt-proplist vp-mtg-props">
              <dt>Date</dt>
              <dd><MeetingDatePopover value={page.mdate} onChange={(mdate) => s.savePage(page.id, { mdate })} /></dd>
              <dt>Project</dt>
              <dd><ProjectPopover value={page.g} emptyText="General meeting" onChange={(g) => s.savePage(page.id, { g })} /></dd>
              <dt>Attendees</dt>
              <dd><PeoplePopover value={page.att || []} align="start" emptyText="Add attendees" onChange={(att) => s.savePage(page.id, { att })} /></dd>
            </dl>
          )}

          {/* Nested Subpages (Page-in-a-Page cards) */}
          {children.length > 0 && (
            <section className="vp-subpages" aria-label="Nested subpages">
              <div className="vp-sub-h">
                <span>Subpages</span>
                <span className="num">{children.length}</span>
              </div>
              <div className="vp-sub-grid">
                {children.map((ch) => (
                  <button key={ch.id} type="button" className="vp-sub-card" onClick={() => onOpenPage?.(ch.id)}>
                    <Icon n="file-text" />
                    <span className="trunc">{ch.title}</span>
                    {ch.subs > 0 && <em className="num">{ch.subs}</em>}
                    <Icon n="caret-right" className="vp-sub-arr" />
                  </button>
                ))}
              </div>
            </section>
          )}

          {/* Real-Time Collaborative TipTap + Yjs Body */}
          <CollaborativeCanvas
            key={page.id}
            page={page}
            onAddSubpage={addSubpage}
            onQuickTask={() => actInpRef.current?.focus()}
            onStateChange={setSaveState}
          />

          {/* Action Points <-> Tasks Two-Way Sync (Meeting Notes & any page with linked tasks) */}
          {(isMeeting || linkedTasks.length > 0) && (
            <section className="vp-sec">
              <div className="vp-sec-h">
                <h4>Synced action tasks {linkedTasks.length > 0 && <span className="num">{linkedTasks.filter((x) => x.status === 'done').length}/{linkedTasks.length}</span>}</h4>
                <small>Updates live in Office &amp; All Tasks</small>
              </div>
              <div className="vt-sublist">
                {linkedTasks.map((tk) => {
                  const done = tk.status === 'done';
                  return (
                    <div key={tk.id} className={cx('vt-subrow', done && 'is-done')}>
                      <button
                        type="button"
                        className={cx('vt-ck', done && 'on')}
                        aria-label={done ? `Reopen ${tk.title}` : `Complete ${tk.title}`}
                        onClick={async () => { await s.saveTask(tk.id, { status: done ? 'in_progress' : 'done' }); s.loadPage(page.id); }}
                      >
                        {done && <Icon n="check" />}
                      </button>
                      <button type="button" className="vt-sublink" onClick={() => onOpenTask?.(tk.id)}>
                        <span className="trunc">{tk.title}</span>
                        {tk.who?.[0] && <small>{s.first(tk.who[0])}</small>}
                        <Icon n="caret-right" />
                      </button>
                    </div>
                  );
                })}
                <form className="vt-qadd compact vp-act-add" onSubmit={syncActionTask}>
                  <Icon n="plus" />
                  <input
                    ref={actInpRef}
                    value={actTitle}
                    maxLength={200}
                    placeholder="Add action point & press Enter to sync to Tasks…"
                    aria-label="Sync action point to task"
                    onChange={(e) => setActTitle(e.target.value)}
                  />
                  {actTitle.trim() && (
                    <>
                      <PeoplePopover value={actWho} align="end" emptyText="Assign" onChange={setActWho} />
                      <button className="btn dark" disabled={busyAct}>Sync task</button>
                    </>
                  )}
                </form>
              </div>
            </section>
          )}

          {/* Page Discussions */}
          <section className="vp-sec">
            <h4>Discussions {comments.length > 0 && <span className="num">{comments.length}</span>}</h4>
            <div className="vt-coms">
              {comments.map((c) => (
                <div className="vt-com" key={c.id}>
                  <Av p={s.person(c.u)} size={28} status={false} />
                  <div className="vt-com-b">
                    <div className="vt-com-h">
                      <strong>{s.person(c.u).name}</strong>
                      <Time at={c.at} day />
                      {c.u === s.me && (
                        <button type="button" className="vt-com-del" aria-label="Delete comment" onClick={() => s.deletePageComment(page.id, c.id)}>
                          <Icon n="trash" />
                        </button>
                      )}
                    </div>
                    <div className="vt-com-x"><Rich x={c.x} /></div>
                  </div>
                </div>
              ))}
              <form className="vt-com-form" onSubmit={postComment}>
                <input
                  className="vt-com-inp"
                  value={comText}
                  maxLength={2000}
                  placeholder="Add a comment or @mention a teammate…"
                  aria-label="Comment on page"
                  onChange={(e) => setComText(e.target.value)}
                />
                <button className="btn dark" disabled={!comText.trim() || busyCom}>Send</button>
              </form>
            </div>
          </section>

          <footer className="vt-peek-foot vp-foot">
            <span className="vt-foot-meta">Created by {s.first(page.by)} · Updated {dayName(page.upd || page.at)} by {s.first(page.upd_by || page.by)}</span>
            <HoldButton
              label="Delete page"
              holdingLabel="Keep holding to delete…"
              onConfirm={async () => {
                if (await s.deletePage(page.id)) {
                  s.say('Page deleted');
                  onDeleted?.(page.p || null);
                }
              }}
            />
          </footer>
        </article>
      </div>
    </div>
  );
}
