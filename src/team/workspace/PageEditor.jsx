// Phase 3 + Custom Database Engine: Real-time Multi-Cursor Collaborative Page-in-a-Page Studio
// (TipTap v3 + Yjs over Supabase Realtime) with Inline Databases, Full-Page Databases, Linked DB Views,
// Grouped Caret-Anchored /slash Command Palette, Row-as-Page Properties, and Meeting Notes <-> Task Sync.
import { Fragment, createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { EditorContent, NodeViewWrapper, ReactNodeViewRenderer, useEditor } from '@tiptap/react';
import { Node } from '@tiptap/core';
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
import DatabaseView, { DbCell } from './DatabaseView.jsx';

const CURSOR_COLORS = ['#F75115', '#025BE0', '#925CF8', '#07A11C', '#0A8A9C', '#B8860B'];

// Context bridging TipTap ReactNodeViewRenderer blocks to PageEditor navigation without recreating useEditor
const EditorHostCtx = createContext({ onOpenPage: null, onOpenTask: null });

function DatabaseBlockNodeView({ node, deleteNode }) {
  const { onOpenPage, onOpenTask } = useContext(EditorHostCtx);
  const { dbId, viewId } = node.attrs || {};
  return (
    <NodeViewWrapper className="vdb-node" contentEditable={false} data-ws-db={dbId || ''}>
      {dbId ? (
        <DatabaseView
          dbId={dbId}
          mode="inline"
          initialViewId={viewId || null}
          onOpenPage={onOpenPage}
          onRemoveBlock={deleteNode}
          renderRowBody={(rowId) => (
            <PageEditor
              key={rowId}
              pageId={rowId}
              embedded
              onOpenPage={onOpenPage}
              onOpenTask={onOpenTask}
            />
          )}
        />
      ) : (
        <div className="vdb-loading">Database block unavailable</div>
      )}
    </NodeViewWrapper>
  );
}

// Atomic TipTap Node storing only { dbId, viewId } so Yjs stays fast and conflict-free.
// stopEvent & ignoreMutation prevent ProseMirror from stealing clicks or overwriting the database on keypress.
const DatabaseBlock = Node.create({
  name: 'wsDatabase',
  group: 'block',
  atom: true,
  selectable: false,
  draggable: false,
  addAttributes() {
    return {
      dbId: {
        default: null,
        parseHTML: (el) => el.getAttribute('data-db-id'),
        renderHTML: (attrs) => (attrs.dbId ? { 'data-db-id': attrs.dbId } : {}),
      },
      viewId: {
        default: null,
        parseHTML: (el) => el.getAttribute('data-view-id'),
        renderHTML: (attrs) => (attrs.viewId ? { 'data-view-id': attrs.viewId } : {}),
      },
    };
  },
  parseHTML() {
    return [{ tag: 'div[data-ws-db]' }];
  },
  renderHTML({ HTMLAttributes }) {
    return ['div', { 'data-ws-db': '1', ...HTMLAttributes }];
  },
  addNodeView() {
    return ReactNodeViewRenderer(DatabaseBlockNodeView, {
      stopEvent: () => true,
      ignoreMutation: () => true,
    });
  },
});

const SLASH_COMMANDS = [
  // Basic blocks
  { id: 'h1', group: 'Basic blocks', label: 'Heading 1', sub: 'Large section title', k: 'H1', run: (ed) => ed.chain().focus().toggleHeading({ level: 1 }).run() },
  { id: 'h2', group: 'Basic blocks', label: 'Heading 2', sub: 'Medium section heading', k: 'H2', run: (ed) => ed.chain().focus().toggleHeading({ level: 2 }).run() },
  { id: 'h3', group: 'Basic blocks', label: 'Heading 3', sub: 'Compact sub-heading', k: 'H3', run: (ed) => ed.chain().focus().toggleHeading({ level: 3 }).run() },
  { id: 'todo', group: 'Basic blocks', label: 'To-do checklist', sub: 'Interactive checkboxes', k: '☑', run: (ed) => ed.chain().focus().toggleTaskList().run() },
  { id: 'ul', group: 'Basic blocks', label: 'Bulleted list', sub: 'Simple bullet points', k: '•', run: (ed) => ed.chain().focus().toggleBulletList().run() },
  { id: 'ol', group: 'Basic blocks', label: 'Numbered list', sub: 'Ordered steps', k: '1.', run: (ed) => ed.chain().focus().toggleOrderedList().run() },
  { id: 'quote', group: 'Basic blocks', label: 'Callout / Quote', sub: 'Highlight key takeaways', k: '“', run: (ed) => ed.chain().focus().toggleBlockquote().run() },
  { id: 'table', group: 'Basic blocks', label: 'Simple table (3×3)', sub: 'Lightweight text grid', k: '⊞', run: (ed) => ed.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run() },
  { id: 'code', group: 'Basic blocks', label: 'Code block', sub: 'Monospace snippet', k: '</>', run: (ed) => ed.chain().focus().toggleCodeBlock().run() },
  { id: 'hr', group: 'Basic blocks', label: 'Divider', sub: 'Clean horizontal rule', k: '—', run: (ed) => ed.chain().focus().setHorizontalRule().run() },
  // Database
  { id: 'db_inline', group: 'Database', label: 'Database – Inline', sub: 'Embed a live database inside this page', k: '▦', kw: 'database inline table sheet tracker' },
  { id: 'db_full', group: 'Database', label: 'Database – Full page', sub: 'Create a dedicated database page', k: '▤', kw: 'database full page' },
  { id: 'db_board', group: 'Database', label: 'Board view (Inline)', sub: 'Embed a Kanban board database', k: '▥', kw: 'board kanban database columns' },
  { id: 'db_gallery', group: 'Database', label: 'Gallery view (Inline)', sub: 'Embed a visual card gallery database', k: '❐', kw: 'gallery cards database' },
  { id: 'db_calendar', group: 'Database', label: 'Calendar view (Inline)', sub: 'Embed a monthly date-plotted database', k: '◷', kw: 'calendar schedule database' },
  { id: 'db_linked', group: 'Database', label: 'Linked view of database', sub: 'Embed an existing database right here', k: '↗', kw: 'linked view existing database embed' },
  // Pages & Actions
  { id: 'subpage', group: 'Pages & Actions', label: 'Nested subpage', sub: 'Create a page inside this page', k: '↳', kw: 'page subpage child' },
  { id: 'task', group: 'Pages & Actions', label: 'Sync action → Task', sub: 'Create a live task linked to this page', k: '✓', kw: 'action task todo sync' },
];

const SLASH_GROUPS = ['Basic blocks', 'Database', 'Pages & Actions'];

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
function CollaborativeCanvas({ page, onAddSubpage, onQuickTask, onOpenPage, onStateChange }) {
  const s = useStore();
  const [peers, setPeers] = useState([]);
  const [slash, setSlash] = useState(null); // { query, idx, from, to, top, left, mode: 'cmds'|'linked', linkQ }
  const saveTimer = useRef(null);
  const dirtyRef = useRef(false);
  const editorRef = useRef(null);
  const canvasRef = useRef(null);
  const menuRef = useRef(null);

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

  const flushSave = () => {
    clearTimeout(saveTimer.current);
    if (!dirtyRef.current || !editorRef.current) return Promise.resolve();
    dirtyRef.current = false;
    const html = editorRef.current.getHTML();
    const ydoc = collab.encodeState();
    return s.savePageBody(page.id, html, ydoc).then(() => onStateChange?.('saved'));
  };

  useEffect(() => () => {
    flushSave();
    collab.destroy();
  }, [collab]); // eslint-disable-line react-hooks/exhaustive-deps

  const filteredSlash = useMemo(() => {
    if (!slash) return [];
    const q = slash.query.trim().toLowerCase();
    return SLASH_COMMANDS.filter((c) => !q || `${c.label} ${c.sub} ${c.group} ${c.kw || ''}`.toLowerCase().includes(q));
  }, [slash]);

  const existingDbs = useMemo(() => {
    const q = (slash?.linkQ || '').trim().toLowerCase();
    return (s.pages || []).filter((p) => p.kind === 'database' && (!q || p.title.toLowerCase().includes(q)));
  }, [s.pages, slash?.linkQ]);

  const caretCoords = (ed, pos) => {
    try {
      const box = canvasRef.current?.getBoundingClientRect();
      const c = ed.view.coordsAtPos(pos);
      if (!box) return { top: 40, left: 0 };
      const top = Math.max(24, c.bottom - box.top + 6);
      const maxLeft = Math.max(0, box.width - 316);
      const left = Math.max(0, Math.min(c.left - box.left, maxLeft));
      return { top, left };
    } catch {
      return { top: 40, left: 0 };
    }
  };

  const insertDatabaseNode = async (ed, dbId, viewId = null) => {
    ed.chain().focus().insertContent([
      { type: 'wsDatabase', attrs: { dbId, viewId } },
      { type: 'paragraph' },
    ]).run();
    dirtyRef.current = true;
    await flushSave();
  };

  const spawnDatabase = async (ed, layout, openFull = false) => {
    const labelMap = {
      table: 'Untitled database',
      board: 'Project board',
      gallery: 'Gallery',
      calendar: 'Calendar',
    };
    const extraViews = layout === 'gallery'
      ? [{ id: 'v_gallery', name: 'Gallery', layout: 'gallery', hiddenCols: [], filters: [], sorts: [] }, { id: 'v_table', name: 'Table', layout: 'table', hiddenCols: [], filters: [], sorts: [] }]
      : layout === 'calendar'
        ? [{ id: 'v_calendar', name: 'Calendar', layout: 'calendar', dateProp: 'date', hiddenCols: [], filters: [], sorts: [] }, { id: 'v_table', name: 'Table', layout: 'table', hiddenCols: [], filters: [], sorts: [] }]
        : null;

    const created = await s.savePage(null, {
      p: page.id,
      g: page.g || null,
      scope: page.scope,
      kind: 'database',
      title: labelMap[layout] || 'Untitled database',
      ...(extraViews ? { views: extraViews } : {}),
    });
    if (!created) return;
    if (openFull) {
      await s.loadPage(page.id);
      onOpenPage?.(created.id);
    } else {
      const viewId = layout === 'board' ? 'v_board' : extraViews ? extraViews[0].id : 'v_table';
      await insertDatabaseNode(ed, created.id, viewId);
      s.loadDb(created.id);
      s.loadPage(page.id);
    }
  };

  const runSlash = async (cmd) => {
    const ed = editorRef.current;
    if (!ed || !cmd || !slash) return;
    if (cmd.id === 'db_linked') {
      if (s.pages === null) s.loadPages();
      setSlash((st) => (st ? { ...st, mode: 'linked', linkQ: '' } : null));
      return;
    }
    ed.chain().focus().deleteRange({ from: slash.from, to: slash.to }).run();
    setSlash(null);
    if (cmd.id === 'subpage') onAddSubpage?.();
    else if (cmd.id === 'task') onQuickTask?.();
    else if (cmd.id === 'db_inline') await spawnDatabase(ed, 'table', false);
    else if (cmd.id === 'db_full') await spawnDatabase(ed, 'table', true);
    else if (cmd.id === 'db_board') await spawnDatabase(ed, 'board', false);
    else if (cmd.id === 'db_gallery') await spawnDatabase(ed, 'gallery', false);
    else if (cmd.id === 'db_calendar') await spawnDatabase(ed, 'calendar', false);
    else cmd.run?.(ed);
  };

  const pickLinkedDb = (dbPage) => {
    const ed = editorRef.current;
    if (!ed || !slash) return;
    ed.chain().focus().deleteRange({ from: slash.from, to: slash.to }).run();
    setSlash(null);
    insertDatabaseNode(ed, dbPage.id, null);
    s.loadDb(dbPage.id);
  };

  // Keep selected slash option scrolled into view on ArrowUp/ArrowDown
  useEffect(() => {
    if (!slash || slash.mode === 'linked') return;
    const el = menuRef.current?.querySelector('.vt-pop-item.selected');
    el?.scrollIntoView({ block: 'nearest' });
  }, [slash?.idx, slash?.query, slash?.mode]);

  const editor = useEditor({
    extensions: [
      StarterKit.configure({ undoRedo: false }),
      Placeholder.configure({ placeholder: 'Write here, or type / for headings, checklists, databases, subpages…' }),
      TaskList,
      TaskItem.configure({ nested: true }),
      TableKit.configure({ table: { resizable: false } }),
      DatabaseBlock,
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
        if (slash.mode === 'linked') return false;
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
        const pos = caretCoords(ed, from);
        setSlash({ query: m[1], idx: 0, from: from - len, to: from, top: pos.top, left: pos.left, mode: 'cmds', linkQ: '' });
      } else {
        setSlash(null);
      }
    },
  }, [collab]);

  useEffect(() => {
    editorRef.current = editor;
    if (!editor) return;
    if (page.ydoc) {
      // Idempotently merge fresh server Yjs state when loadPage() resolves after mount
      collab.applyExternalYdoc(page.ydoc);
    } else if (page.html && editor.isEmpty) {
      editor.commands.setContent(page.html, { emitUpdate: false });
    }
  }, [editor, collab, page.ydoc, page.html]);

  const activeIdx = filteredSlash.length ? Math.min(slash?.idx || 0, filteredSlash.length - 1) : -1;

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
          <button type="button" title="Insert inline database" onClick={() => editor && spawnDatabase(editor, 'table', false)}>+ Database</button>
          <button type="button" className="vp-bar-slash" title="Open block commands (/)" onClick={() => {
            if (!editor) return;
            const pos = editor.state.selection.from;
            editor.chain().focus().insertContent('/').run();
            const c = caretCoords(editor, pos + 1);
            setSlash({ query: '', idx: 0, from: pos, to: pos + 1, top: c.top, left: c.left, mode: 'cmds', linkQ: '' });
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
      <div className="vp-canvas-box" ref={canvasRef}>
        <EditorContent editor={editor} />

        {slash && (
          <div
            ref={menuRef}
            className="vp-slash-menu"
            role="listbox"
            aria-label="Insert block"
            style={{ top: slash.top, left: slash.left }}
          >
            {slash.mode === 'linked' ? (
              <div className="vp-slash-linked">
                <div className="vp-slash-lhead">
                  <button type="button" className="vp-slash-back" onMouseDown={(e) => { e.preventDefault(); setSlash((st) => (st ? { ...st, mode: 'cmds' } : null)); }}>
                    <Icon n="caret-left" /><span>Back</span>
                  </button>
                  <strong>Pick database to link</strong>
                </div>
                <div className="vt-pop-search">
                  <Icon n="magnifying-glass" />
                  <input
                    autoFocus
                    placeholder="Search databases…"
                    value={slash.linkQ || ''}
                    onChange={(e) => setSlash((st) => (st ? { ...st, linkQ: e.target.value } : null))}
                    onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); setSlash(null); } }}
                  />
                </div>
                <div className="vt-pop-scroll" style={{ maxHeight: 220 }}>
                  {existingDbs.map((dbp) => (
                    <button key={dbp.id} type="button" className="vt-pop-item" onMouseDown={(e) => { e.preventDefault(); pickLinkedDb(dbp); }}>
                      <span className="vp-slash-k"><Icon n="table" /></span>
                      <span className="vp-slash-t">
                        <strong className="trunc">{dbp.title}</strong>
                        <small>{dbp.scope}</small>
                      </span>
                    </button>
                  ))}
                  {!existingDbs.length && <p className="vt-pop-empty">No databases yet — create an inline or full-page database first.</p>}
                </div>
              </div>
            ) : (
              <>
                <div className="vt-pop-head">Insert block · type to filter</div>
                {SLASH_GROUPS.map((grp) => {
                  const items = filteredSlash.filter((c) => c.group === grp);
                  if (!items.length) return null;
                  return (
                    <div key={grp} className="vp-slash-sec">
                      <div className="vp-slash-grp">{grp}</div>
                      {items.map((cmd) => {
                        const flatIdx = filteredSlash.indexOf(cmd);
                        return (
                          <button
                            key={cmd.id}
                            type="button"
                            role="option"
                            aria-selected={flatIdx === activeIdx}
                            className={cx('vt-pop-item', flatIdx === activeIdx && 'selected')}
                            onMouseDown={(e) => { e.preventDefault(); runSlash(cmd); }}
                          >
                            <span className={cx('vp-slash-k', cmd.group === 'Database' && 'db')}>{cmd.k}</span>
                            <span className="vp-slash-t">
                              <strong>{cmd.label}</strong>
                              <small>{cmd.sub}</small>
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  );
                })}
                {!filteredSlash.length && <p className="vt-pop-empty">No block matches “/{slash.query}”</p>}
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

// ── Full Page Studio (Breadcrumbs + Database Full-Page Mode + Row Properties + Subpages + Yjs Editor) ──
const DOC_WIDE_KEY = 'vws-doc-wide';
const readDocWide = () => { try { return localStorage.getItem(DOC_WIDE_KEY) === '1'; } catch { return false; } };

export default function PageEditor({ pageId, embedded = false, treeOpen, onToggleTree, onOpenPage, onOpenTask, onDeleted }) {
  const s = useStore();
  const det = s.pageDetails[pageId];
  const page = det?.page;
  const crumbs = det?.crumbs || [];
  const children = det?.children || [];
  const comments = det?.comments || [];
  const linkedTasks = det?.tasks || [];
  const parentDb = det?.parent_db || null;

  const [title, setTitle] = useState(page?.title || '');
  const [saveState, setSaveState] = useState('saved');
  const [wide, setWide] = useState(readDocWide);
  const toggleWide = () => setWide((v) => {
    const next = !v;
    try { localStorage.setItem(DOC_WIDE_KEY, next ? '1' : '0'); } catch { /* private */ }
    return next;
  });
  const [actTitle, setActTitle] = useState('');
  const [actWho, setActWho] = useState([s.me]);
  const [busyAct, setBusyAct] = useState(false);
  const [comText, setComText] = useState('');
  const [busyCom, setBusyCom] = useState(false);
  const actInpRef = useRef(null);

  useEffect(() => { s.loadPage(pageId); }, [pageId]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (page) setTitle(page.title || ''); }, [page?.id, page?.title]);

  const hostCtx = useMemo(() => ({ onOpenPage, onOpenTask }), [onOpenPage, onOpenTask]);

  if (!page) return <div className="vp-loading"><p className="sysl">Opening page…</p></div>;

  const isMeeting = page.scope === 'meeting';
  const isDatabase = page.kind === 'database';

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

  // ── Full-Page Database Mode ──
  if (isDatabase && !embedded) {
    return (
      <EditorHostCtx.Provider value={hostCtx}>
        <div className="vp-shell">
          <header className="vp-top">
            <nav className="vp-crumbs" aria-label="Database hierarchy">
              {onToggleTree && (
                <button
                  type="button"
                  className={cx('vp-tree-tog', !treeOpen && 'closed')}
                  title={treeOpen ? 'Hide pages sidebar' : 'Show pages sidebar'}
                  aria-label={treeOpen ? 'Hide pages sidebar' : 'Show pages sidebar'}
                  onClick={onToggleTree}
                >
                  <Icon n={treeOpen ? 'caret-left' : 'caret-right'} />
                  {!treeOpen && <span>Pages</span>}
                </button>
              )}
              <span className="vp-scope-tag db">Database</span>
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
              <button
                type="button"
                className={cx('vt-ctl', page.pin && 'active')}
                title={page.pin ? 'Unpin database' : 'Pin to top'}
                onClick={() => s.savePage(page.id, { pin: !page.pin })}
              >
                <span>{page.pin ? 'Pinned' : 'Pin'}</span>
              </button>
              <HoldButton
                label="Delete"
                holdingLabel="Keep holding…"
                onConfirm={async () => {
                  if (await s.deletePage(page.id)) {
                    s.say('Database deleted');
                    onDeleted?.(page.p || null);
                  }
                }}
              />
            </div>
          </header>

          <div className="vdb-full-wrap">
            <DatabaseView
              dbId={page.id}
              mode="full"
              onOpenPage={onOpenPage}
              renderRowBody={(rowId) => (
                <PageEditor
                  key={rowId}
                  pageId={rowId}
                  embedded
                  onOpenPage={onOpenPage}
                  onOpenTask={onOpenTask}
                />
              )}
            />
          </div>
        </div>
      </EditorHostCtx.Provider>
    );
  }

  // ── Embedded Row Body inside DbRowPeek (no duplicate header/title/properties) ──
  if (embedded) {
    return (
      <EditorHostCtx.Provider value={hostCtx}>
        <div className="vdb-emb">
          {children.length > 0 && (
            <section className="vp-subpages" aria-label="Nested subpages">
              <div className="vp-sub-h">
                <span>Subpages</span>
                <span className="num">{children.length}</span>
              </div>
              <div className="vp-sub-grid">
                {children.map((ch) => (
                  <button key={ch.id} type="button" className="vp-sub-card" onClick={() => onOpenPage?.(ch.id)}>
                    <Icon n={ch.kind === 'database' ? 'table' : 'file-text'} />
                    <span className="trunc">{ch.title}</span>
                    <Icon n="caret-right" className="vp-sub-arr" />
                  </button>
                ))}
              </div>
            </section>
          )}

          <CollaborativeCanvas
            key={page.id}
            page={page}
            onAddSubpage={addSubpage}
            onQuickTask={() => actInpRef.current?.focus()}
            onOpenPage={onOpenPage}
            onStateChange={setSaveState}
          />

          <section className="vp-sec">
            <h4>Discussions {comments.length > 0 && <span className="num">{comments.length}</span>}</h4>
            <div className="vt-coms">
              {comments.map((c) => (
                <div className="vt-com" key={c.id}>
                  <Av p={s.person(c.u)} size={26} status={false} />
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
                  aria-label="Comment on entry"
                  onChange={(e) => setComText(e.target.value)}
                />
                <button className="btn dark" disabled={!comText.trim() || busyCom}>Send</button>
              </form>
            </div>
          </section>
        </div>
      </EditorHostCtx.Provider>
    );
  }

  // ── Full Collaborative Page Studio ──
  const patchParentDbProp = async (colId, val) => {
    if (!parentDb) return;
    await s.saveDbRow(parentDb.id, page.id, { props: { [colId]: val } });
    s.loadPage(page.id);
  };
  const patchParentDbSchema = async (colId, patch) => {
    if (!parentDb) return;
    const nextSchema = (parentDb.schema || []).map((c) => (c.id === colId ? { ...c, ...patch } : c));
    await s.saveDbMeta(parentDb.id, { schema: nextSchema });
    s.loadPage(page.id);
  };

  return (
    <EditorHostCtx.Provider value={hostCtx}>
      <div className="vp-shell">
        {/* Crisp Page Breadcrumb & Actions Bar */}
        <header className="vp-top">
          <nav className="vp-crumbs" aria-label="Page hierarchy">
            {onToggleTree && (
              <button
                type="button"
                className={cx('vp-tree-tog', !treeOpen && 'closed')}
                title={treeOpen ? 'Hide pages sidebar' : 'Show pages sidebar'}
                aria-label={treeOpen ? 'Hide pages sidebar' : 'Show pages sidebar'}
                onClick={onToggleTree}
              >
                <Icon n={treeOpen ? 'caret-left' : 'caret-right'} />
                {!treeOpen && <span>Pages</span>}
              </button>
            )}
            <span className="vp-scope-tag">
              {parentDb ? 'Row page' : page.scope === 'playbook' ? 'Playbook' : page.scope === 'meeting' ? 'Meeting' : page.scope === 'private' ? 'Private' : page.scope === 'news' ? 'Daily News' : 'Doc'}
            </span>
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
              className={cx('vt-ctl', wide && 'active')}
              title={wide ? 'Standard reading width' : 'Expand page to full width'}
              onClick={toggleWide}
            >
              <Icon n={wide ? 'arrows-in' : 'arrows-out'} /><span>{wide ? 'Standard' : 'Full width'}</span>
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
          <article className={cx('vp-doc', wide && 'wide')}>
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

            {/* Database Row Properties Bar (when this page is a row expanded from a Database) */}
            {parentDb && (parentDb.schema || []).length > 0 && (
              <dl className="vt-proplist vp-mtg-props">
                {(parentDb.schema || []).map((col) => (
                  <Fragment key={col.id}>
                    <dt>{col.name}</dt>
                    <dd>
                      <DbCell
                        col={col}
                        value={page.props?.[col.id]}
                        onChange={(val) => patchParentDbProp(col.id, val)}
                        onSchemaPatch={patchParentDbSchema}
                      />
                    </dd>
                  </Fragment>
                ))}
              </dl>
            )}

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

            {/* Nested Subpages & Sub-Databases (Page-in-a-Page cards) */}
            {children.length > 0 && (
              <section className="vp-subpages" aria-label="Nested subpages">
                <div className="vp-sub-h">
                  <span>Subpages &amp; databases</span>
                  <span className="num">{children.length}</span>
                </div>
                <div className="vp-sub-grid">
                  {children.map((ch) => (
                    <button key={ch.id} type="button" className="vp-sub-card" onClick={() => onOpenPage?.(ch.id)}>
                      <Icon n={ch.kind === 'database' ? 'table' : 'file-text'} />
                      <span className="trunc">{ch.title}</span>
                      {ch.kind === 'database' ? <span className="vdb-sub-tag">DB</span> : ch.subs > 0 && <em className="num">{ch.subs}</em>}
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
              onOpenPage={onOpenPage}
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
    </EditorHostCtx.Provider>
  );
}
