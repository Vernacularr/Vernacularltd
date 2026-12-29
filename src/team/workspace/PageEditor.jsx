// Living Notion-Grade Block Studio (TipTap v3 + Yjs over Supabase Realtime):
// - Pure breathing paper canvas (no static Word ribbon)
// - Left-gutter + and ⋮⋮ DragHandle on every block (including nested blocks) with drag-to-reorder & Block Action Menu
// - Lossless "Turn into" conversions across Text, H1-H3, Toggle list, Toggle H1-H3, Lists, Callout, Quote, Code, Columns, Page
// - Floating Selection Bubble Toolbar (Turn into, Bold/Italic/Underline/Strike/Code, Link, Text & Highlight Color, Clear)
// - True inline /page (Page-in-a-Page-in-a-Page), Callouts, Toggle Headings, Resizable Columns, Live TOC, and Inline/Full-Page Databases
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { EditorContent, useEditor } from '@tiptap/react';
import { BubbleMenu } from '@tiptap/react/menus';
import { DragHandle } from '@tiptap/extension-drag-handle-react';
import StarterKit from '@tiptap/starter-kit';
import Placeholder from '@tiptap/extension-placeholder';
import TaskList from '@tiptap/extension-task-list';
import TaskItem from '@tiptap/extension-task-item';
import { TableKit } from '@tiptap/extension-table';
import { DetailsContent, DetailsSummary } from '@tiptap/extension-details';
import { TextStyle } from '@tiptap/extension-text-style';
import Color from '@tiptap/extension-color';
import Highlight from '@tiptap/extension-highlight';
import Underline from '@tiptap/extension-underline';
import Link from '@tiptap/extension-link';
import Image from '@tiptap/extension-image';
import Collaboration from '@tiptap/extension-collaboration';
import CollaborationCaret from '@tiptap/extension-collaboration-caret';
import { Popover } from '@base-ui/react/popover';
import { Av, Icon, Rich, Time, cx, dayName, iso, useStore } from './kit.jsx';
import { HoldButton } from '../BrandArt.jsx';
import { DateRemindPanel, PeoplePopover, ProjectPopover, shortDate } from './TaskCells.jsx';
import { InlineCommentsDrawer, MentionInput, groupThreads } from './InlineComments.jsx';
import { createPageCollab } from './collab.js';
import DatabaseView, { DbCell } from './DatabaseView.jsx';
import {
  BG_TINTS,
  BlockStyle,
  CALLOUT_ICONS,
  CalloutBlock,
  ColumnCell,
  ColumnsBlock,
  CommentMark,
  MentionMark,
  DatabaseBlock,
  EditorHostCtx,
  PageLinkBlock,
  TEXT_TINTS,
  TocBlock,
  ToggleDetails,
} from './EditorBlocks.jsx';

const CURSOR_COLORS = ['#F75115', '#025BE0', '#925CF8', '#07A11C', '#0A8A9C', '#B8860B'];
const PAGE_ICONS = ['📄', '📘', '🎬', '🎨', '📣', '⚡', '🎯', '💡', '📋', '🔥', '🚀', '📌', '🗓️', '🤝', '🔒', '✨'];

const INLINE_TEXT_COLORS = [
  { id: '', label: 'Default', color: '#171715' },
  { id: '#6E6B64', label: 'Muted', color: '#6E6B64' },
  { id: '#D9430D', label: 'Orange', color: '#D9430D' },
  { id: '#9A6D00', label: 'Amber', color: '#9A6D00' },
  { id: '#067D15', label: 'Green', color: '#067D15' },
  { id: '#025BE0', label: 'Blue', color: '#025BE0' },
  { id: '#783DF5', label: 'Purple', color: '#783DF5' },
  { id: '#0A7A8A', label: 'Teal', color: '#0A7A8A' },
];

const INLINE_BG_COLORS = [
  { id: '', label: 'None', swatch: '#FFFFFF' },
  { id: '#FAF8F3', label: 'Alabaster', swatch: '#FAF8F3' },
  { id: '#FEF1EB', label: 'Orange tint', swatch: '#FEF1EB' },
  { id: '#FFF3C4', label: 'Yellow tint', swatch: '#FFF3C4' },
  { id: '#E3F7E6', label: 'Green tint', swatch: '#E3F7E6' },
  { id: '#E6F0FD', label: 'Blue tint', swatch: '#E6F0FD' },
  { id: '#F2EBFE', label: 'Purple tint', swatch: '#F2EBFE' },
  { id: '#E2F9FD', label: 'Cyan tint', swatch: '#E2F9FD' },
];

const TURN_INTO_TARGETS = [
  { id: 'paragraph', label: 'Text', k: 'Aa' },
  { id: 'h1', label: 'Heading 1', k: 'H1' },
  { id: 'h2', label: 'Heading 2', k: 'H2' },
  { id: 'h3', label: 'Heading 3', k: 'H3' },
  { id: 'toggle', label: 'Toggle list', k: '▸' },
  { id: 'toggle1', label: 'Toggle heading 1', k: '▸H1' },
  { id: 'toggle2', label: 'Toggle heading 2', k: '▸H2' },
  { id: 'toggle3', label: 'Toggle heading 3', k: '▸H3' },
  { id: 'ul', label: 'Bulleted list', k: '•' },
  { id: 'ol', label: 'Numbered list', k: '1.' },
  { id: 'todo', label: 'To-do list', k: '☑' },
  { id: 'callout', label: 'Callout', k: '💡' },
  { id: 'quote', label: 'Quote', k: '“' },
  { id: 'code', label: 'Code', k: '</>' },
  { id: 'cols2', label: '2 columns', k: '▥' },
  { id: 'cols3', label: '3 columns', k: '▤' },
  { id: 'page', label: 'Page (turn into subpage)', k: '↳' },
];

function makeToggleJson(level = 0, text = '') {
  return {
    type: 'details',
    attrs: { open: true, level },
    content: [
      { type: 'detailsSummary', ...(text ? { content: [{ type: 'text', text }] } : {}) },
      { type: 'detailsContent', content: [{ type: 'paragraph' }] },
    ],
  };
}

function makeCalloutJson(text = '') {
  return {
    type: 'wsCallout',
    attrs: { icon: '💡', bgTint: 'warm' },
    content: [{ type: 'paragraph', ...(text ? { content: [{ type: 'text', text }] } : {}) }],
  };
}

function makeColumnsJson(count = 2, firstText = '') {
  return {
    type: 'wsColumns',
    attrs: { widths: Array(count).fill(Math.round((100 / count) * 10) / 10) },
    content: Array.from({ length: count }, (_, i) => ({
      type: 'wsColumn',
      content: [{ type: 'paragraph', ...(i === 0 && firstText ? { content: [{ type: 'text', text: firstText }] } : {}) }],
    })),
  };
}

const SLASH_COMMANDS = [
  // Basic blocks
  { id: 'text', group: 'Basic blocks', label: 'Text', sub: 'Plain writing block', k: 'Aa', kw: 'paragraph normal text', run: (ed) => ed.chain().focus().setParagraph().run() },
  { id: 'h1', group: 'Basic blocks', label: 'Heading 1', sub: 'Large section title', k: 'H1', kw: 'heading title #', run: (ed) => ed.chain().focus().toggleHeading({ level: 1 }).run() },
  { id: 'h2', group: 'Basic blocks', label: 'Heading 2', sub: 'Medium section heading', k: 'H2', kw: 'heading subtitle ##', run: (ed) => ed.chain().focus().toggleHeading({ level: 2 }).run() },
  { id: 'h3', group: 'Basic blocks', label: 'Heading 3', sub: 'Compact sub-heading', k: 'H3', kw: 'heading small ###', run: (ed) => ed.chain().focus().toggleHeading({ level: 3 }).run() },
  { id: 'ul', group: 'Basic blocks', label: 'Bulleted list', sub: 'Simple bullet points', k: '•', kw: 'bullet list ul -', run: (ed) => ed.chain().focus().toggleBulletList().run() },
  { id: 'ol', group: 'Basic blocks', label: 'Numbered list', sub: 'Ordered steps', k: '1.', kw: 'numbered list ol', run: (ed) => ed.chain().focus().toggleOrderedList().run() },
  { id: 'todo', group: 'Basic blocks', label: 'To-do list', sub: 'Interactive checkboxes', k: '☑', kw: 'todo checklist checkbox []', run: (ed) => ed.chain().focus().toggleTaskList().run() },
  { id: 'toggle', group: 'Basic blocks', label: 'Toggle list', sub: 'Collapsible nested sub-blocks', k: '▸', kw: 'toggle collapse accordion details >', run: (ed) => ed.chain().focus().insertContent(makeToggleJson(0)).run() },
  { id: 'subpage', group: 'Basic blocks', label: 'Page', sub: 'Embed a nested page inside this page', k: '↳', kw: 'page subpage child nested' },
  { id: 'callout', group: 'Basic blocks', label: 'Callout', sub: 'Icon + tinted multi-block box', k: '💡', kw: 'callout note info box highlight', run: (ed) => ed.chain().focus().insertContent(makeCalloutJson()).run() },
  { id: 'quote', group: 'Basic blocks', label: 'Quote', sub: 'Capture a pull-quote', k: '“', kw: 'quote blockquote', run: (ed) => ed.chain().focus().toggleBlockquote().run() },
  { id: 'table', group: 'Basic blocks', label: 'Simple table (3×3)', sub: 'Lightweight text grid', k: '⊞', kw: 'simple table grid', run: (ed) => ed.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run() },
  { id: 'hr', group: 'Basic blocks', label: 'Divider', sub: 'Clean horizontal rule', k: '—', kw: 'divider line hr ---', run: (ed) => ed.chain().focus().setHorizontalRule().run() },
  // Hierarchy & Layout
  { id: 'toggle1', group: 'Hierarchy & Layout', label: 'Toggle heading 1', sub: 'Large collapsible section', k: '▸H1', kw: 'toggle heading h1 collapse section', run: (ed) => ed.chain().focus().insertContent(makeToggleJson(1)).run() },
  { id: 'toggle2', group: 'Hierarchy & Layout', label: 'Toggle heading 2', sub: 'Medium collapsible section', k: '▸H2', kw: 'toggle heading h2 collapse section', run: (ed) => ed.chain().focus().insertContent(makeToggleJson(2)).run() },
  { id: 'toggle3', group: 'Hierarchy & Layout', label: 'Toggle heading 3', sub: 'Small collapsible section', k: '▸H3', kw: 'toggle heading h3 collapse section', run: (ed) => ed.chain().focus().insertContent(makeToggleJson(3)).run() },
  { id: 'cols2', group: 'Hierarchy & Layout', label: '2 columns', sub: 'Side-by-side resizable blocks', k: '▥', kw: 'columns 2 layout side by side', run: (ed) => ed.chain().focus().insertContent(makeColumnsJson(2)).run() },
  { id: 'cols3', group: 'Hierarchy & Layout', label: '3 columns', sub: 'Three-column editorial layout', k: '▤', kw: 'columns 3 layout grid', run: (ed) => ed.chain().focus().insertContent(makeColumnsJson(3)).run() },
  { id: 'toc', group: 'Hierarchy & Layout', label: 'Table of contents', sub: 'Auto-updating page outline', k: '☰', kw: 'toc outline headings index', run: (ed) => ed.chain().focus().insertContent({ type: 'wsToc' }).run() },
  // Media & Code
  { id: 'image', group: 'Media & Code', label: 'Image', sub: 'Embed an image by link', k: '🖼', kw: 'image photo picture media' },
  { id: 'code', group: 'Media & Code', label: 'Code block', sub: 'Monospace snippet', k: '</>', kw: 'code snippet pre', run: (ed) => ed.chain().focus().toggleCodeBlock().run() },
  // Database
  { id: 'db_inline', group: 'Database', label: 'Database – Inline', sub: 'Embed a live database inside this page', k: '▦', kw: 'database inline table sheet tracker' },
  { id: 'db_full', group: 'Database', label: 'Database – Full page', sub: 'Create a dedicated database page', k: '▤', kw: 'database full page' },
  { id: 'db_board', group: 'Database', label: 'Board view (Inline)', sub: 'Embed a Kanban board database', k: '▥', kw: 'board kanban database columns' },
  { id: 'db_gallery', group: 'Database', label: 'Gallery view (Inline)', sub: 'Embed a visual card gallery database', k: '❐', kw: 'gallery cards database' },
  { id: 'db_calendar', group: 'Database', label: 'Calendar view (Inline)', sub: 'Embed a monthly date-plotted database', k: '◷', kw: 'calendar schedule database' },
  { id: 'db_linked', group: 'Database', label: 'Linked view of database', sub: 'Embed an existing database right here', k: '↗', kw: 'linked view existing database embed' },
  // Workspace
  { id: 'task', group: 'Workspace', label: 'Sync action → Task', sub: 'Create a live task linked to this page', k: '✓', kw: 'action task todo sync' },
];

const SLASH_GROUPS = ['Basic blocks', 'Hierarchy & Layout', 'Media & Code', 'Database', 'Workspace'];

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

// Convert a block at (pos, node) losslessly into a target block type
async function turnBlockInto(editor, pos, node, target, onCreateSubpageFromText) {
  if (!editor || !node || pos < 0) return;
  const from = pos;
  const to = pos + node.nodeSize;
  const text = node.textContent || '';

  if (target === 'page') {
    const created = await onCreateSubpageFromText?.(text.trim() || 'Untitled');
    if (created) {
      editor.chain().focus().deleteRange({ from, to }).insertContentAt(from, {
        type: 'wsPageLink',
        attrs: { pageId: created.id, title: created.title, kind: 'page' },
      }).run();
    }
    return;
  }

  if (target === 'toggle' || target === 'toggle1' || target === 'toggle2' || target === 'toggle3') {
    const lvl = target === 'toggle1' ? 1 : target === 'toggle2' ? 2 : target === 'toggle3' ? 3 : 0;
    editor.chain().focus().deleteRange({ from, to }).insertContentAt(from, makeToggleJson(lvl, text)).run();
    return;
  }
  if (target === 'callout') {
    editor.chain().focus().deleteRange({ from, to }).insertContentAt(from, makeCalloutJson(text)).run();
    return;
  }
  if (target === 'cols2' || target === 'cols3') {
    editor.chain().focus().deleteRange({ from, to }).insertContentAt(from, makeColumnsJson(target === 'cols3' ? 3 : 2, text)).run();
    return;
  }

  // Standard block conversions: replace range cleanly if coming from complex wrapper (details/callout)
  const isComplex = node.type.name === 'details' || node.type.name === 'wsCallout' || node.type.name === 'wsColumns';
  if (isComplex) {
    const makeNode = () => {
      if (target === 'h1' || target === 'h2' || target === 'h3') {
        return { type: 'heading', attrs: { level: Number(target[1]) }, ...(text ? { content: [{ type: 'text', text }] } : {}) };
      }
      if (target === 'code') return { type: 'codeBlock', ...(text ? { content: [{ type: 'text', text }] } : {}) };
      if (target === 'quote') return { type: 'blockquote', content: [{ type: 'paragraph', ...(text ? { content: [{ type: 'text', text }] } : {}) }] };
      if (target === 'ul') return { type: 'bulletList', content: [{ type: 'listItem', content: [{ type: 'paragraph', ...(text ? { content: [{ type: 'text', text }] } : {}) }] }] };
      if (target === 'ol') return { type: 'orderedList', content: [{ type: 'listItem', content: [{ type: 'paragraph', ...(text ? { content: [{ type: 'text', text }] } : {}) }] }] };
      if (target === 'todo') return { type: 'taskList', content: [{ type: 'taskItem', attrs: { checked: false }, content: [{ type: 'paragraph', ...(text ? { content: [{ type: 'text', text }] } : {}) }] }] };
      return { type: 'paragraph', ...(text ? { content: [{ type: 'text', text }] } : {}) };
    };
    editor.chain().focus().deleteRange({ from, to }).insertContentAt(from, makeNode()).run();
    return;
  }

  // Preserve inline marks for text/heading/list/quote/code conversions
  const innerPos = Math.min(from + 1, editor.state.doc.content.size);
  const chain = editor.chain().focus().setTextSelection(innerPos);
  if (target === 'paragraph') chain.setParagraph().run();
  else if (target === 'h1') chain.setHeading({ level: 1 }).run();
  else if (target === 'h2') chain.setHeading({ level: 2 }).run();
  else if (target === 'h3') chain.setHeading({ level: 3 }).run();
  else if (target === 'ul') chain.toggleBulletList().run();
  else if (target === 'ol') chain.toggleOrderedList().run();
  else if (target === 'todo') chain.toggleTaskList().run();
  else if (target === 'quote') chain.toggleBlockquote().run();
  else if (target === 'code') chain.toggleCodeBlock().run();
}

// ── Floating Selection Bubble Toolbar (appears ONLY when text is highlighted) ──
function SelectionBubble({ editor, onTurnInto, onStartComment }) {
  const [sub, setSub] = useState(null); // null | 'turn' | 'color' | 'link'
  const [linkUrl, setLinkUrl] = useState('');

  if (!editor) return null;

  const curBlockLabel = editor.isActive('heading', { level: 1 }) ? 'H1'
    : editor.isActive('heading', { level: 2 }) ? 'H2'
      : editor.isActive('heading', { level: 3 }) ? 'H3'
        : editor.isActive('bulletList') ? 'Bullets'
          : editor.isActive('orderedList') ? 'Numbered'
            : editor.isActive('taskList') ? 'To-do'
              : editor.isActive('blockquote') ? 'Quote'
                : editor.isActive('wsCallout') ? 'Callout'
                  : 'Text';

  const applyLink = (e) => {
    e.preventDefault();
    const raw = linkUrl.trim();
    if (!raw) {
      editor.chain().focus().unsetLink().run();
    } else {
      const href = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
      editor.chain().focus().extendMarkRange('link').setLink({ href }).run();
    }
    setSub(null);
    setLinkUrl('');
  };

  return (
    <BubbleMenu
      editor={editor}
      shouldShow={({ editor: ed, state }) => {
        if (state.selection.empty) return false;
        if (ed.isActive('codeBlock') || ed.isActive('wsDatabase')) return false;
        return true;
      }}
      options={{ placement: 'top', offset: 8 }}
    >
      <div className="vp-bubble" onMouseDown={(e) => { if (e.target.tagName !== 'INPUT') e.preventDefault(); }}>
        <button type="button" className={cx('vp-bub-turn', sub === 'turn' && 'on')} onClick={() => setSub(sub === 'turn' ? null : 'turn')}>
          <span>{curBlockLabel}</span>
          <Icon n="caret-down" />
        </button>
        {onStartComment && (
          <>
            <span className="vp-bub-sep" />
            <button
              type="button"
              className="vp-bub-com"
              title="Comment on highlighted text"
              onClick={() => { setSub(null); onStartComment(); }}
            >
              <Icon n="chat-teardrop-text" />
              <span>Comment</span>
            </button>
          </>
        )}
        <span className="vp-bub-sep" />
        <button type="button" className={cx(editor.isActive('bold') && 'on')} title="Bold (Ctrl+B)" onClick={() => editor.chain().focus().toggleBold().run()}><b>B</b></button>
        <button type="button" className={cx(editor.isActive('italic') && 'on')} title="Italic (Ctrl+I)" onClick={() => editor.chain().focus().toggleItalic().run()}><i>I</i></button>
        <button type="button" className={cx(editor.isActive('underline') && 'on')} title="Underline (Ctrl+U)" onClick={() => editor.chain().focus().toggleUnderline().run()}><u>U</u></button>
        <button type="button" className={cx(editor.isActive('strike') && 'on')} title="Strikethrough" onClick={() => editor.chain().focus().toggleStrike().run()}><s>S</s></button>
        <button type="button" className={cx(editor.isActive('code') && 'on')} title="Inline code" onClick={() => editor.chain().focus().toggleCode().run()}><code>&lt;/&gt;</code></button>
        <span className="vp-bub-sep" />
        <button
          type="button"
          className={cx((editor.isActive('link') || sub === 'link') && 'on')}
          title="Add link"
          onClick={() => { setLinkUrl(editor.getAttributes('link').href || ''); setSub(sub === 'link' ? null : 'link'); }}
        >
          <Icon n="link" />
        </button>
        <button type="button" className={cx(sub === 'color' && 'on')} title="Text & highlight color" onClick={() => setSub(sub === 'color' ? null : 'color')}>
          <span className="vp-bub-a">A</span>
        </button>
        <button type="button" title="Clear formatting" onClick={() => { editor.chain().focus().unsetAllMarks().run(); setSub(null); }}>
          <span className="vp-bub-tx">Tx</span>
        </button>

        {sub === 'turn' && (
          <div className="vp-bub-drop">
            <div className="vt-pop-head">Turn into</div>
            {TURN_INTO_TARGETS.slice(0, 14).map((t) => (
              <button
                key={t.id}
                type="button"
                className="vt-pop-item"
                onClick={() => { onTurnInto(t.id); setSub(null); }}
              >
                <span className="vdb-type-k">{t.k}</span>
                <span>{t.label}</span>
              </button>
            ))}
          </div>
        )}

        {sub === 'color' && (
          <div className="vp-bub-drop vp-bub-colors">
            <div className="vt-pop-head">Text color</div>
            <div className="vp-swatch-row">
              {INLINE_TEXT_COLORS.map((c) => (
                <button
                  key={c.id || 'def'}
                  type="button"
                  title={c.label}
                  className="vp-swatch-txt"
                  style={{ color: c.color }}
                  onClick={() => {
                    if (!c.id) editor.chain().focus().unsetColor().run();
                    else editor.chain().focus().setColor(c.id).run();
                    setSub(null);
                  }}
                >
                  A
                </button>
              ))}
            </div>
            <div className="vt-pop-div" />
            <div className="vt-pop-head">Highlight</div>
            <div className="vp-swatch-row">
              {INLINE_BG_COLORS.map((c) => (
                <button
                  key={c.id || 'none'}
                  type="button"
                  title={c.label}
                  className="vp-swatch"
                  style={{ background: c.swatch }}
                  onClick={() => {
                    if (!c.id) editor.chain().focus().unsetHighlight().run();
                    else editor.chain().focus().setHighlight({ color: c.id }).run();
                    setSub(null);
                  }}
                />
              ))}
            </div>
          </div>
        )}

        {sub === 'link' && (
          <form className="vp-bub-drop vp-bub-link" onSubmit={applyLink}>
            <input
              autoFocus
              value={linkUrl}
              placeholder="Paste link URL…"
              onChange={(e) => setLinkUrl(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); setSub(null); } }}
            />
            <button type="submit" className="btn dark">Set</button>
          </form>
        )}
      </div>
    </BubbleMenu>
  );
}

// ── Inner Collaborative Block Canvas (keyed by pageId) ──
function CollaborativeCanvas({
  page,
  onQuickTask,
  onOpenPage,
  onPeersChange,
  onStateChange,
  onOpenCommentAnchor,
}) {
  const s = useStore();
  const [slash, setSlash] = useState(null); // { query, idx, from, to, top, left, mode: 'cmds'|'linked'|'image', linkQ, imgUrl }
  const [comDraft, setComDraft] = useState(null); // { from, to, quote, top, left, text, busy }
  const [hoveredBlock, setHoveredBlock] = useState({ node: null, pos: -1 });
  const [blockMenuOpen, setBlockMenuOpen] = useState(false);
  const [blockMenuSub, setBlockMenuSub] = useState('main'); // 'main' | 'turn' | 'color'
  const [blockMenuQ, setBlockMenuQ] = useState('');
  const [lockedBlock, setLockedBlock] = useState({ node: null, pos: -1 });

  const saveTimer = useRef(null);
  const dirtyRef = useRef(false);
  const editorRef = useRef(null);
  const canvasRef = useRef(null);
  const menuRef = useRef(null);
  const dragStartRef = useRef(null);

  const myColor = CURSOR_COLORS[(s.mine.n || 0) % CURSOR_COLORS.length];
  const collab = useMemo(
    () => createPageCollab({
      api: s.api,
      pageId: page.id,
      initialYdoc: page.ydoc || '',
      user: { name: s.mine.name, email: s.me, color: myColor },
      onPeers: (list) => onPeersChange?.(list),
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

  const spawnInlineSubpage = async (ed, customTitle = 'Untitled', openImmediately = true) => {
    const created = await s.savePage(null, { p: page.id, g: page.g || null, scope: page.scope, title: customTitle });
    if (!created) return null;
    if (ed) {
      ed.chain().focus().insertContent([
        { type: 'wsPageLink', attrs: { pageId: created.id, title: created.title, kind: 'page' } },
        { type: 'paragraph' },
      ]).run();
      dirtyRef.current = true;
      await flushSave();
    }
    await s.loadPage(page.id);
    if (openImmediately) onOpenPage?.(created.id);
    return created;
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
      // Drop an inline link to the full-page database right where the user invoked /database - full page
      ed.chain().focus().insertContent([
        { type: 'wsPageLink', attrs: { pageId: created.id, title: created.title, kind: 'database' } },
        { type: 'paragraph' },
      ]).run();
      dirtyRef.current = true;
      await flushSave();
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
    if (cmd.id === 'image') {
      setSlash((st) => (st ? { ...st, mode: 'image', imgUrl: '' } : null));
      return;
    }
    ed.chain().focus().deleteRange({ from: slash.from, to: slash.to }).run();
    setSlash(null);
    if (cmd.id === 'subpage') await spawnInlineSubpage(ed, 'Untitled', true);
    else if (cmd.id === 'task') onQuickTask?.();
    else if (cmd.id === 'db_inline') await spawnDatabase(ed, 'table', false);
    else if (cmd.id === 'db_full') await spawnDatabase(ed, 'table', true);
    else if (cmd.id === 'db_board') await spawnDatabase(ed, 'board', false);
    else if (cmd.id === 'db_gallery') await spawnDatabase(ed, 'gallery', false);
    else if (cmd.id === 'db_calendar') await spawnDatabase(ed, 'calendar', false);
    else cmd.run?.(ed);
  };

  const pickLinkedDb = async (dbPage) => {
    const ed = editorRef.current;
    if (!ed || !slash) return;
    ed.chain().focus().deleteRange({ from: slash.from, to: slash.to }).run();
    setSlash(null);
    await insertDatabaseNode(ed, dbPage.id, null);
    s.loadDb(dbPage.id);
  };

  const insertImageUrl = (e) => {
    e.preventDefault();
    const ed = editorRef.current;
    const raw = (slash?.imgUrl || '').trim();
    if (!ed || !slash || !raw) return;
    const src = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
    ed.chain().focus().deleteRange({ from: slash.from, to: slash.to }).setImage({ src }).run();
    setSlash(null);
  };

  useEffect(() => {
    if (!slash || slash.mode !== 'cmds') return;
    const el = menuRef.current?.querySelector('.vt-pop-item.selected');
    el?.scrollIntoView({ block: 'nearest' });
  }, [slash?.idx, slash?.query, slash?.mode]);

  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        undoRedo: false,
        link: false, // both are added below with our own settings
        underline: false,
        dropcursor: { color: '#F75115', width: 3 },
      }),
      Placeholder.configure({
        placeholder: ({ node }) => {
          if (node.type.name === 'heading') return `Heading ${node.attrs.level}`;
          if (node.type.name === 'detailsSummary') return 'Toggle title…';
          return "Press '/' for commands, blocks, toggles, columns, or databases…";
        },
        includeChildren: true,
      }),
      TaskList,
      TaskItem.configure({ nested: true }),
      TableKit.configure({ table: { resizable: false } }),
      ToggleDetails.configure({ persist: true, openWithoutDelay: true }),
      DetailsSummary,
      DetailsContent,
      TextStyle,
      Color,
      Highlight.configure({ multicolor: true }),
      CommentMark,
      MentionMark,
      Underline,
      Link.configure({ openOnClick: true, autolink: true, HTMLAttributes: { rel: 'noopener noreferrer', target: '_blank' } }),
      Image.configure({ inline: false, allowBase64: true }),
      BlockStyle,
      CalloutBlock,
      ColumnCell,
      ColumnsBlock,
      PageLinkBlock,
      TocBlock,
      DatabaseBlock,
      Collaboration.configure({ document: collab.doc }),
      CollaborationCaret.configure({
        provider: collab,
        user: { name: s.mine.name, color: myColor },
      }),
    ],
    editorProps: {
      attributes: { class: 'vp-prose', 'aria-label': 'Page content' },
      handleClick: (_view, _pos, event) => {
        const mark = event.target?.closest?.('mark[data-comment-id]');
        if (mark) {
          const cid = mark.getAttribute('data-comment-id');
          if (cid) { onOpenCommentAnchor?.(cid); return true; }
        }
        return false;
      },
      handleKeyDown: (_view, e) => {
        if (!slash) return false;
        if (e.key === 'Escape') { e.preventDefault(); setSlash(null); return true; }
        if (slash.mode !== 'cmds') return false;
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
      const m = /(?:^|\s)\/([a-z0-9 ]{0,22})$/i.exec(before);
      if (m) {
        const len = m[1].length + 1;
        const pos = caretCoords(ed, from);
        setSlash({ query: m[1], idx: 0, from: from - len, to: from, top: pos.top, left: pos.left, mode: 'cmds', linkQ: '', imgUrl: '' });
      } else {
        setSlash(null);
      }
    },
  }, [collab]);

  useEffect(() => {
    editorRef.current = editor;
    if (!editor) return;
    if (page.ydoc) {
      collab.applyExternalYdoc(page.ydoc);
    } else if (page.html && editor.isEmpty) {
      editor.commands.setContent(page.html, { emitUpdate: false });
    }
  }, [editor, collab, page.ydoc, page.html]);

  // ── Block Gutter Handlers (+ insert below/above, ⋮⋮ open Block Action Menu) ──
  const handleAddBlockAtGutter = (e) => {
    e.preventDefault();
    e.stopPropagation();
    const ed = editorRef.current;
    const { node, pos } = hoveredBlock;
    if (!ed || !node || pos < 0) return;
    const insertPos = e.altKey ? pos : pos + node.nodeSize;
    ed.chain().focus().insertContentAt(insertPos, { type: 'paragraph', content: [{ type: 'text', text: '/' }] }).run();
    const caretPos = Math.min(insertPos + 2, ed.state.doc.content.size);
    ed.commands.setTextSelection(caretPos);
    const c = caretCoords(ed, caretPos);
    setSlash({ query: '', idx: 0, from: caretPos - 1, to: caretPos, top: c.top, left: c.left, mode: 'cmds', linkQ: '', imgUrl: '' });
  };

  const applyBlockTint = (attr, val) => {
    const ed = editorRef.current;
    const { node, pos } = lockedBlock;
    if (!ed || !node || pos < 0) return;
    const tr = ed.state.tr.setNodeMarkup(pos, undefined, { ...node.attrs, [attr]: val || null });
    ed.view.dispatch(tr);
    setBlockMenuOpen(false);
  };

  const duplicateLockedBlock = () => {
    const ed = editorRef.current;
    const { node, pos } = lockedBlock;
    if (!ed || !node || pos < 0) return;
    const after = pos + node.nodeSize;
    ed.chain().focus().insertContentAt(after, node.toJSON()).run();
    setBlockMenuOpen(false);
  };

  const deleteLockedBlock = () => {
    const ed = editorRef.current;
    const { node, pos } = lockedBlock;
    if (!ed || !node || pos < 0) return;
    ed.chain().focus().deleteRange({ from: pos, to: pos + node.nodeSize }).run();
    setBlockMenuOpen(false);
  };

  const copyBlockLink = () => {
    const url = `${window.location.origin}${window.location.pathname}${window.location.search}#b-${lockedBlock.pos}`;
    navigator.clipboard?.writeText(url).catch(() => {});
    s.say('Block link copied');
    setBlockMenuOpen(false);
  };

  const turnSelectionInto = async (targetId) => {
    const ed = editorRef.current;
    if (!ed) return;
    const { $from } = ed.state.selection;
    const depth = Math.max(1, $from.depth);
    const pos = $from.before(depth);
    const node = $from.node(depth);
    await turnBlockInto(ed, pos, node, targetId, (t) => s.savePage(null, { p: page.id, g: page.g || null, scope: page.scope, title: t }));
  };

  const activeIdx = filteredSlash.length ? Math.min(slash?.idx || 0, filteredSlash.length - 1) : -1;

  const filteredBlockActions = useMemo(() => {
    const ql = blockMenuQ.trim().toLowerCase();
    const list = [
      { id: 'turn', label: 'Turn into', sub: 'Convert block type', arrow: true },
      { id: 'color', label: 'Color', sub: 'Text & background tint', arrow: true },
      { id: 'dup', label: 'Duplicate', kbd: 'Ctrl+D' },
      { id: 'link', label: 'Copy link to block' },
      { id: 'del', label: 'Delete', kbd: 'Del', danger: true },
    ];
    return !ql ? list : list.filter((x) => `${x.label} ${x.sub || ''}`.toLowerCase().includes(ql));
  }, [blockMenuQ]);

  const startHighlightComment = () => {
    const ed = editorRef.current;
    if (!ed) return;
    const { from, to, empty } = ed.state.selection;
    if (empty) return;
    const quote = ed.state.doc.textBetween(from, to, ' ').trim().replace(/\s+/g, ' ').slice(0, 260);
    if (!quote) return;
    const pos = caretCoords(ed, to);
    setComDraft({ from, to, quote, top: pos.top, left: pos.left, text: '', busy: false });
  };

  const submitHighlightComment = async (e) => {
    e.preventDefault();
    const ed = editorRef.current;
    if (!ed || !comDraft || !comDraft.text.trim() || comDraft.busy) return;
    setComDraft((cur) => (cur ? { ...cur, busy: true } : null));
    const anchor = `hl_${crypto.randomUUID().slice(0, 10)}`;
    const out = await s.addInlineComment('page', page.id, comDraft.text, {
      anchor,
      kind: 'text',
      quote: comDraft.quote,
    });
    if (out) {
      ed.chain().focus().setTextSelection({ from: comDraft.from, to: comDraft.to }).setMark('wsComment', { commentId: anchor }).run();
      dirtyRef.current = true;
      await flushSave();
      setComDraft(null);
      s.say('Comment added');
      onOpenCommentAnchor?.(anchor);
    } else {
      setComDraft((cur) => (cur ? { ...cur, busy: false } : null));
    }
  };

  return (
    <div className="vp-ed-wrap">
      <div className="vp-canvas-box" ref={canvasRef}>
        {/* Floating Selection Bubble Toolbar */}
        <SelectionBubble editor={editor} onTurnInto={turnSelectionInto} onStartComment={startHighlightComment} />

        {/* Inline Highlight Comment Popover */}
        {comDraft && (
          <div className="vic-ed-pop" style={{ top: comDraft.top, left: comDraft.left }} onMouseDown={(e) => e.stopPropagation()}>
            <div className="vic-float-card">
              <div className="vic-float-q">
                <i aria-hidden="true" />
                <span className="trunc">“{comDraft.quote}”</span>
                <button type="button" className="vt-ic-btn" aria-label="Cancel" onClick={() => setComDraft(null)}>
                  <Icon n="x" />
                </button>
              </div>
              <MentionInput
                value={comDraft.text}
                onChange={(v) => setComDraft((cur) => (cur ? { ...cur, text: v } : null))}
                onSubmit={submitHighlightComment}
                placeholder="Ask why or @mention someone…"
                submitLabel="Comment"
                autoFocus
                busy={comDraft.busy}
                compact
                onCancel={() => setComDraft(null)}
              />
            </div>
          </div>
        )}

        {/* Left-Gutter Notion + and ⋮⋮ Drag Handle */}
        {editor && (
          <DragHandle
            editor={editor}
            nested
            className="vp-gutter"
            onNodeChange={({ node, pos }) => {
              if (!blockMenuOpen) setHoveredBlock({ node, pos });
            }}
          >
            <div className="vp-gutter-in">
              <button
                type="button"
                className="vp-gut-btn"
                title="Click to add block below · Alt-click to add above"
                aria-label="Add block below"
                onMouseDown={handleAddBlockAtGutter}
              >
                <Icon n="plus" />
              </button>

              <Popover.Root
                open={blockMenuOpen}
                onOpenChange={(v) => {
                  setBlockMenuOpen(v);
                  if (v) {
                    setLockedBlock(hoveredBlock);
                    setBlockMenuSub('main');
                    setBlockMenuQ('');
                  }
                }}
              >
                <Popover.Trigger
                  className="vp-gut-btn vp-gut-drag"
                  title="Drag to move · Click to open block menu"
                  aria-label="Block options and drag handle"
                  onPointerDown={(e) => { dragStartRef.current = { x: e.clientX, y: e.clientY }; }}
                  onClick={(e) => {
                    const st = dragStartRef.current;
                    if (st && Math.hypot(e.clientX - st.x, e.clientY - st.y) > 5) {
                      e.preventDefault();
                      return;
                    }
                    setLockedBlock(hoveredBlock);
                  }}
                >
                  <svg viewBox="0 0 12 16" fill="currentColor" aria-hidden="true">
                    <circle cx="3.5" cy="3" r="1.25" /><circle cx="8.5" cy="3" r="1.25" />
                    <circle cx="3.5" cy="8" r="1.25" /><circle cx="8.5" cy="8" r="1.25" />
                    <circle cx="3.5" cy="13" r="1.25" /><circle cx="8.5" cy="13" r="1.25" />
                  </svg>
                </Popover.Trigger>
                <Popover.Portal>
                  <Popover.Positioner sideOffset={6} align="start" side="left" className="vt-pop-pos">
                    <Popover.Popup className="vt-pop-card vt-pop-wide vp-bmenu" onClick={(e) => e.stopPropagation()}>
                      {blockMenuSub === 'main' && (
                        <>
                          <div className="vt-pop-search">
                            <Icon n="magnifying-glass" />
                            <input
                              autoFocus
                              placeholder="Search actions…"
                              value={blockMenuQ}
                              onChange={(e) => setBlockMenuQ(e.target.value)}
                              onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); setBlockMenuOpen(false); } }}
                            />
                          </div>
                          {filteredBlockActions.map((act) => (
                            <button
                              key={act.id}
                              type="button"
                              className={cx('vt-pop-item', act.danger && 'danger')}
                              onClick={() => {
                                if (act.id === 'turn') setBlockMenuSub('turn');
                                else if (act.id === 'color') setBlockMenuSub('color');
                                else if (act.id === 'dup') duplicateLockedBlock();
                                else if (act.id === 'link') copyBlockLink();
                                else if (act.id === 'del') deleteLockedBlock();
                              }}
                            >
                              <span>{act.label}</span>
                              {act.kbd && <small>{act.kbd}</small>}
                              {act.arrow && <Icon n="caret-right" className="vp-bmenu-arr" />}
                            </button>
                          ))}
                          <div className="vt-pop-div" />
                          <div className="vp-bmenu-meta">
                            Updated {dayName(page.upd || page.at)} · {s.first(page.upd_by || page.by)}
                          </div>
                        </>
                      )}

                      {blockMenuSub === 'turn' && (
                        <>
                          <div className="vp-slash-lhead">
                            <button type="button" className="vp-slash-back" onClick={() => setBlockMenuSub('main')}>
                              <Icon n="caret-left" /><span>Back</span>
                            </button>
                            <strong>Turn into</strong>
                          </div>
                          <div className="vt-pop-scroll" style={{ maxHeight: 280 }}>
                            {TURN_INTO_TARGETS.map((t) => (
                              <button
                                key={t.id}
                                type="button"
                                className="vt-pop-item"
                                onClick={async () => {
                                  await turnBlockInto(
                                    editorRef.current,
                                    lockedBlock.pos,
                                    lockedBlock.node,
                                    t.id,
                                    (titleTxt) => s.savePage(null, { p: page.id, g: page.g || null, scope: page.scope, title: titleTxt }),
                                  );
                                  setBlockMenuOpen(false);
                                }}
                              >
                                <span className="vdb-type-k">{t.k}</span>
                                <span>{t.label}</span>
                              </button>
                            ))}
                          </div>
                        </>
                      )}

                      {blockMenuSub === 'color' && (
                        <>
                          <div className="vp-slash-lhead">
                            <button type="button" className="vp-slash-back" onClick={() => setBlockMenuSub('main')}>
                              <Icon n="caret-left" /><span>Back</span>
                            </button>
                            <strong>Block color</strong>
                          </div>
                          <div className="vt-pop-head">Text color</div>
                          <div className="vp-swatch-row">
                            {TEXT_TINTS.map((t) => (
                              <button
                                key={t.id || 'def'}
                                type="button"
                                title={t.label}
                                className={cx('vp-swatch-txt', (lockedBlock.node?.attrs?.textTint || '') === t.id && 'on')}
                                style={{ color: t.color }}
                                onClick={() => applyBlockTint('textTint', t.id)}
                              >
                                A
                              </button>
                            ))}
                          </div>
                          <div className="vt-pop-div" />
                          <div className="vt-pop-head">Background</div>
                          <div className="vp-swatch-row">
                            {BG_TINTS.map((t) => (
                              <button
                                key={t.id || 'def'}
                                type="button"
                                title={t.label}
                                className={cx('vp-swatch', (lockedBlock.node?.attrs?.bgTint || '') === t.id && 'on')}
                                style={{ background: t.swatch, borderColor: t.border }}
                                onClick={() => applyBlockTint('bgTint', t.id)}
                              />
                            ))}
                          </div>
                        </>
                      )}
                    </Popover.Popup>
                  </Popover.Positioner>
                </Popover.Portal>
              </Popover.Root>
            </div>
          </DragHandle>
        )}

        {/* TipTap Collaborative Canvas */}
        <EditorContent editor={editor} />

        {/* Caret-Anchored Grouped /slash Command Palette (zero open animation) */}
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
                      <span className="vp-slash-k db"><Icon n="table" /></span>
                      <span className="vp-slash-t">
                        <strong className="trunc">{dbp.title}</strong>
                        <small>{dbp.scope}</small>
                      </span>
                    </button>
                  ))}
                  {!existingDbs.length && <p className="vt-pop-empty">No databases yet — create an inline or full-page database first.</p>}
                </div>
              </div>
            ) : slash.mode === 'image' ? (
              <form className="vp-slash-linked" onSubmit={insertImageUrl}>
                <div className="vp-slash-lhead">
                  <button type="button" className="vp-slash-back" onMouseDown={(e) => { e.preventDefault(); setSlash((st) => (st ? { ...st, mode: 'cmds' } : null)); }}>
                    <Icon n="caret-left" /><span>Back</span>
                  </button>
                  <strong>Embed image</strong>
                </div>
                <div className="vdb-url-ed">
                  <input
                    autoFocus
                    placeholder="https://… image URL"
                    value={slash.imgUrl || ''}
                    onChange={(e) => setSlash((st) => (st ? { ...st, imgUrl: e.target.value } : null))}
                    onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); setSlash(null); } }}
                  />
                  <button type="submit" className="btn dark">Embed</button>
                </div>
              </form>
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

// ── Page Icon Popover (hover above title to Add icon, click icon to change/remove) ──
function PageIconPicker({ icon, onChange }) {
  const [open, setOpen] = useState(false);
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger className={cx(icon ? 'vp-page-ic' : 'vp-hover-act')} title={icon ? 'Change page icon' : 'Add icon'}>
        {icon ? <span>{icon}</span> : <span>Add icon</span>}
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner sideOffset={5} align="start" className="vt-pop-pos">
          <Popover.Popup className="vt-pop-card vt-pop-wide" onClick={(e) => e.stopPropagation()}>
            <div className="vt-pop-head">Page icon</div>
            <div className="vp-ic-grid">
              {PAGE_ICONS.map((em) => (
                <button key={em} type="button" className={cx('vp-ic-cell', icon === em && 'on')} onClick={() => { onChange(em); setOpen(false); }}>
                  {em}
                </button>
              ))}
            </div>
            {icon && (
              <>
                <div className="vt-pop-div" />
                <button type="button" className="vt-pop-item danger" onClick={() => { onChange(''); setOpen(false); }}>Remove icon</button>
              </>
            )}
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}

// ── Full Page Studio (Breadcrumbs + Database Full-Page Mode + Row Properties + Living Block Canvas) ──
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
  const [peers, setPeers] = useState([]);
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
  const [comDrawer, setComDrawer] = useState(null); // null | { anchor }
  const actInpRef = useRef(null);

  useEffect(() => {
    s.loadPage(pageId);
    s.loadInlineComments('page', pageId);
  }, [pageId]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (page) setTitle(page.title || ''); }, [page?.id, page?.title]);

  const renderRowBody = useCallback((rowId) => (
    <PageEditor
      key={rowId}
      pageId={rowId}
      embedded
      onOpenPage={onOpenPage}
      onOpenTask={onOpenTask}
    />
  ), [onOpenPage, onOpenTask]);

  const hostCtx = useMemo(() => ({ onOpenPage, onOpenTask, renderRowBody }), [onOpenPage, onOpenTask, renderRowBody]);

  if (!page) return <div className="vp-loading"><p className="sysl">Opening page…</p></div>;

  const isMeeting = page.scope === 'meeting';
  const isDatabase = page.kind === 'database';

  const saveTitle = () => {
    const clean = title.trim() || 'Untitled';
    if (clean !== page.title) s.savePage(page.id, { title: clean });
    else setTitle(page.title);
  };

  const addSubpage = async () => {
    const created = await s.savePage(null, { p: page.id, g: page.g || null, scope: page.scope, title: 'Untitled' });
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

  // Filter out children that are already embedded inline inside page.html (via wsPageLink or wsDatabase)
  const unlinkedChildren = children.filter((ch) => !(page.html || '').includes(ch.id));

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
              renderRowBody={renderRowBody}
            />
          </div>
        </div>
      </EditorHostCtx.Provider>
    );
  }

  // ── Embedded Row Body inside DbRowPeek / Center Peek ──
  if (embedded) {
    return (
      <EditorHostCtx.Provider value={hostCtx}>
        <div className="vdb-emb">
          <CollaborativeCanvas
            key={page.id}
            page={page}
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
            {peers.length > 0 && (
              <div className="vp-peers" aria-label="Editing now">
                {peers.map((pr) => (
                  <span key={pr.email} className="vp-peer" style={{ '--pc': pr.color }}>
                    <i aria-hidden="true" />{pr.name.split(' ')[0]}
                  </span>
                ))}
              </div>
            )}
            <span className="vp-sync-st">{saveState === 'saving' ? 'Saving…' : 'Live · Saved'}</span>
            {(() => {
              const openInline = groupThreads(s.getInlineComments('page', page.id)).filter((t) => !t.resolved).length;
              return (
                <button
                  type="button"
                  className={cx('vt-ctl', openInline > 0 && 'pick')}
                  title="Inline highlight comments"
                  onClick={() => setComDrawer({ anchor: null })}
                >
                  <Icon n="chat-teardrop-text" />
                  <span>Comments{openInline > 0 ? ` · ${openInline}` : ''}</span>
                </button>
              );
            })()}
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
            {/* Hoverable Notion-Style Page Header (Add icon + Borderless Title) */}
            <div className="vp-head-block">
              <div className={cx('vp-hover-bar', page.icon && 'has-ic')}>
                <PageIconPicker icon={page.icon} onChange={(icon) => s.savePage(page.id, { icon })} />
              </div>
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
            </div>

            {/* Database Row Properties Bar (when expanded from a Database) */}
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

            {/* Unlinked Subpages (only shown when child pages were created outside inline /page blocks) */}
            {unlinkedChildren.length > 0 && (
              <div className="vp-unlinked-kids" aria-label="Subpages">
                {unlinkedChildren.map((ch) => (
                  <button key={ch.id} type="button" className="vp-pagelink" onClick={() => onOpenPage?.(ch.id)}>
                    {ch.icon ? <span className="vp-pagelink-em">{ch.icon}</span> : <Icon n={ch.kind === 'database' ? 'table' : 'file-text'} />}
                    <span className="vp-pagelink-t trunc">{ch.title}</span>
                    {ch.kind === 'database' && <span className="vdb-sub-tag">DB</span>}
                  </button>
                ))}
              </div>
            )}

            {/* Pure Breathing Living Block Canvas (no static Word toolbar!) */}
            <CollaborativeCanvas
              key={page.id}
              page={page}
              onQuickTask={() => actInpRef.current?.focus()}
              onOpenPage={onOpenPage}
              onPeersChange={setPeers}
              onStateChange={setSaveState}
              onOpenCommentAnchor={(anchor) => setComDrawer({ anchor })}
            />

            {/* Action Points <-> Tasks Two-Way Sync */}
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
                <MentionInput
                  value={comText}
                  onChange={setComText}
                  onSubmit={postComment}
                  placeholder="Add a comment or @mention a teammate…"
                  submitLabel="Send"
                  busy={busyCom}
                />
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
        {comDrawer && (
          <InlineCommentsDrawer
            type="page"
            target={page.id}
            title={page.title}
            focusAnchor={comDrawer.anchor}
            onJumpAnchor={(anchor) => {
              setComDrawer(null);
              const el = document.querySelector(`mark[data-comment-id="${anchor}"]`);
              el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
            }}
            onClose={() => setComDrawer(null)}
          />
        )}
      </div>
    </EditorHostCtx.Provider>
  );
}
