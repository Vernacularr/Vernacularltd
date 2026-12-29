// Notion-grade TipTap v3 Block Extensions for Vernacular Workspace:
// - BlockStyle global attributes (Vernacular Text & Background tints on any block)
// - ToggleDetails (Toggle list & Toggle Heading 1/2/3 via official @tiptap/extension-details)
// - CalloutBlock (Multi-block Callout container with clickable icon & tint picker)
// - ColumnsBlock & ColumnCell (2/3-Column side-by-side layouts with live draggable gutter resize)
// - PageLinkBlock (True inline /page Page-in-a-Page-in-a-Page block right inside prose flow)
// - TocBlock (Live auto-updating Table of Contents)
// - DatabaseBlock (Atomic inline Database NodeView)
import { createContext, useContext, useEffect, useState } from 'react';
import { Extension, Mark, Node } from '@tiptap/core';
import { NodeViewContent, NodeViewWrapper, ReactNodeViewRenderer } from '@tiptap/react';
import { Details } from '@tiptap/extension-details';
import { Popover } from '@base-ui/react/popover';
import { Icon, cx, useStore } from './kit.jsx';
import DatabaseView from './DatabaseView.jsx';

export const EditorHostCtx = createContext({
  onOpenPage: null,
  onOpenTask: null,
  renderRowBody: null,
});

// Vernacular-calibrated block background & text tints
export const BG_TINTS = [
  { id: '', label: 'Default', swatch: '#FFFFFF', border: '#E4E0D5' },
  { id: 'warm', label: 'Alabaster', swatch: '#FAF8F3', border: '#E4E0D5' },
  { id: 'gray', label: 'Stone', swatch: '#F0EEE9', border: '#D9D5CC' },
  { id: 'orange', label: 'Vernacular Orange', swatch: '#FEF1EB', border: '#F8C9B7' },
  { id: 'yellow', label: 'Warm Yellow', swatch: '#FFF6D8', border: '#F0D98A' },
  { id: 'green', label: 'Studio Green', swatch: '#E7F7E9', border: '#AEE0B5' },
  { id: 'blue', label: 'Studio Blue', swatch: '#E9F2FE', border: '#B4D0FA' },
  { id: 'purple', label: 'Studio Purple', swatch: '#F3EDFE', border: '#D3BFFA' },
  { id: 'cyan', label: 'Studio Cyan', swatch: '#E5FAFD', border: '#A4E6F0' },
];

export const TEXT_TINTS = [
  { id: '', label: 'Default', color: '#171715' },
  { id: 'muted', label: 'Muted', color: '#6E6B64' },
  { id: 'orange', label: 'Orange', color: '#D9430D' },
  { id: 'yellow', label: 'Amber', color: '#9A6D00' },
  { id: 'green', label: 'Green', color: '#067D15' },
  { id: 'blue', label: 'Blue', color: '#025BE0' },
  { id: 'purple', label: 'Purple', color: '#783DF5' },
  { id: 'cyan', label: 'Teal', color: '#0A7A8A' },
];

export const CALLOUT_ICONS = ['💡', '📌', '⚡', '🎯', '🔥', '✅', '⚠️', '📣', '📝', '🎬', '🎨', '🔒', '📅', '💬', '🚀', '✨'];

// ── 0. Notion-style Inline Comment Highlight Mark (<mark data-comment-id="...">) ──
export const CommentMark = Mark.create({
  name: 'wsComment',
  inclusive: false,
  spanning: true,
  addAttributes() {
    return {
      commentId: {
        default: null,
        parseHTML: (el) => el.getAttribute('data-comment-id'),
        renderHTML: (attrs) => (attrs.commentId ? { 'data-comment-id': attrs.commentId } : {}),
      },
    };
  },
  parseHTML() {
    return [{ tag: 'mark[data-comment-id]' }];
  },
  renderHTML({ HTMLAttributes }) {
    return ['mark', { ...HTMLAttributes, class: 'vp-cm-hl' }, 0];
  },
});

// ── 0b. Active Orange @Mention Mark (<span data-mention="email" class="tag vp-mention">) ──
export const MentionMark = Mark.create({
  name: 'wsMention',
  inclusive: false,
  addAttributes() {
    return {
      email: {
        default: null,
        parseHTML: (el) => el.getAttribute('data-mention'),
        renderHTML: (attrs) => (attrs.email ? { 'data-mention': attrs.email } : {}),
      },
    };
  },
  parseHTML() {
    return [{ tag: 'span[data-mention]' }];
  },
  renderHTML({ HTMLAttributes }) {
    return ['span', { ...HTMLAttributes, class: 'tag vp-mention' }, 0];
  },
});

// ── 1. BlockStyle: Global bgTint & textTint attributes on all primary block nodes ──
export const BlockStyle = Extension.create({
  name: 'wsBlockStyle',
  addGlobalAttributes() {
    return [
      {
        types: ['paragraph', 'heading', 'blockquote', 'details', 'bulletList', 'orderedList', 'taskList', 'wsCallout'],
        attributes: {
          bgTint: {
            default: null,
            parseHTML: (el) => el.getAttribute('data-bg') || null,
            renderHTML: (attrs) => (attrs.bgTint ? { 'data-bg': attrs.bgTint } : {}),
          },
          textTint: {
            default: null,
            parseHTML: (el) => el.getAttribute('data-fg') || null,
            renderHTML: (attrs) => (attrs.textTint ? { 'data-fg': attrs.textTint } : {}),
          },
        },
      },
    ];
  },
});

// ── 2. ToggleDetails: Official TipTap Details extended with Toggle Heading levels (0=List, 1=H1, 2=H2, 3=H3) ──
export const ToggleDetails = Details.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      level: {
        default: 0,
        parseHTML: (el) => Number(el.getAttribute('data-level') || 0),
        renderHTML: (attrs) => (attrs.level ? { 'data-level': String(attrs.level) } : {}),
      },
    };
  },
});

// ── 3. CalloutBlock: Multi-block Callout with customizable icon & Vernacular surface tint ──
function CalloutNodeView({ node, updateAttributes }) {
  const [open, setOpen] = useState(false);
  const icon = node.attrs.icon || '💡';
  const bgTint = node.attrs.bgTint || 'warm';

  return (
    <NodeViewWrapper className="vp-callout" data-bg={bgTint} data-fg={node.attrs.textTint || undefined}>
      <Popover.Root open={open} onOpenChange={setOpen}>
        <Popover.Trigger className="vp-callout-ic" contentEditable={false} title="Change callout icon & tint" aria-label="Change callout icon">
          <span>{icon}</span>
        </Popover.Trigger>
        <Popover.Portal>
          <Popover.Positioner sideOffset={6} align="start" className="vt-pop-pos">
            <Popover.Popup className="vt-pop-card vt-pop-wide" contentEditable={false} onClick={(e) => e.stopPropagation()}>
              <div className="vt-pop-head">Callout icon</div>
              <div className="vp-ic-grid">
                {CALLOUT_ICONS.map((em) => (
                  <button
                    key={em}
                    type="button"
                    className={cx('vp-ic-cell', icon === em && 'on')}
                    onClick={() => { updateAttributes({ icon: em }); setOpen(false); }}
                  >
                    {em}
                  </button>
                ))}
              </div>
              <div className="vt-pop-div" />
              <div className="vt-pop-head">Surface tint</div>
              <div className="vp-swatch-row">
                {BG_TINTS.map((t) => (
                  <button
                    key={t.id || 'def'}
                    type="button"
                    title={t.label}
                    className={cx('vp-swatch', bgTint === (t.id || 'warm') && 'on')}
                    style={{ background: t.swatch, borderColor: t.border }}
                    onClick={() => { updateAttributes({ bgTint: t.id || 'warm' }); setOpen(false); }}
                  />
                ))}
              </div>
            </Popover.Popup>
          </Popover.Positioner>
        </Popover.Portal>
      </Popover.Root>
      <NodeViewContent className="vp-callout-body" />
    </NodeViewWrapper>
  );
}

export const CalloutBlock = Node.create({
  name: 'wsCallout',
  group: 'block',
  content: 'block+',
  defining: true,
  addAttributes() {
    return {
      icon: {
        default: '💡',
        parseHTML: (el) => el.getAttribute('data-icon') || '💡',
        renderHTML: (attrs) => ({ 'data-icon': attrs.icon || '💡' }),
      },
      bgTint: {
        default: 'warm',
        parseHTML: (el) => el.getAttribute('data-bg') || 'warm',
        renderHTML: (attrs) => ({ 'data-bg': attrs.bgTint || 'warm' }),
      },
    };
  },
  parseHTML() {
    return [{ tag: 'div[data-ws-callout]' }];
  },
  renderHTML({ HTMLAttributes }) {
    return ['div', { 'data-ws-callout': '1', ...HTMLAttributes }, 0];
  },
  addNodeView() {
    return ReactNodeViewRenderer(CalloutNodeView);
  },
});

// ── 4. Multi-Column Layout (2 or 3 columns with live draggable gutter resize) ──
export const ColumnCell = Node.create({
  name: 'wsColumn',
  content: 'block+',
  isolating: true,
  parseHTML() {
    return [{ tag: 'div[data-ws-col]' }];
  },
  renderHTML({ HTMLAttributes }) {
    return ['div', { 'data-ws-col': '1', class: 'vp-col', ...HTMLAttributes }, 0];
  },
});

function ColumnsNodeView({ node, updateAttributes }) {
  const count = node.childCount || 2;
  const rawW = Array.isArray(node.attrs.widths) && node.attrs.widths.length === count
    ? node.attrs.widths
    : Array(count).fill(Math.round((100 / count) * 10) / 10);

  const startResize = (idx, e) => {
    e.preventDefault();
    e.stopPropagation();
    const wrap = e.currentTarget.closest('.vp-cols');
    if (!wrap) return;
    const totalW = wrap.getBoundingClientRect().width || 1;
    const startX = e.clientX;
    const startWidths = [...rawW];
    const onMove = (ev) => {
      const dxPct = ((ev.clientX - startX) / totalW) * 100;
      const a = Math.max(18, Math.min(82, startWidths[idx] + dxPct));
      const diff = a - startWidths[idx];
      const b = Math.max(18, startWidths[idx + 1] - diff);
      if (b < 18) return;
      const next = [...startWidths];
      next[idx] = Math.round(a * 10) / 10;
      next[idx + 1] = Math.round((startWidths[idx] + startWidths[idx + 1] - a) * 10) / 10;
      updateAttributes({ widths: next });
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const gridTemplate = rawW.map((w) => `minmax(0, ${w}fr)`).join(' ');

  return (
    <NodeViewWrapper className="vp-cols" data-cols={count} style={{ '--vp-col-tpl': gridTemplate }}>
      <NodeViewContent className="vp-cols-in" />
      {rawW.slice(0, -1).map((_, idx) => {
        const leftPct = rawW.slice(0, idx + 1).reduce((a, b) => a + b, 0);
        return (
          <div
            key={idx}
            className="vp-col-gutter"
            contentEditable={false}
            style={{ left: `${leftPct}%` }}
            title="Drag to resize columns"
            onPointerDown={(e) => startResize(idx, e)}
          />
        );
      })}
    </NodeViewWrapper>
  );
}

export const ColumnsBlock = Node.create({
  name: 'wsColumns',
  group: 'block',
  content: 'wsColumn{2,4}',
  defining: true,
  addAttributes() {
    return {
      widths: {
        default: null,
        parseHTML: (el) => {
          try { return JSON.parse(el.getAttribute('data-widths') || 'null'); } catch { return null; }
        },
        renderHTML: (attrs) => (attrs.widths ? { 'data-widths': JSON.stringify(attrs.widths) } : {}),
      },
    };
  },
  parseHTML() {
    return [{ tag: 'div[data-ws-cols]' }];
  },
  renderHTML({ HTMLAttributes }) {
    return ['div', { 'data-ws-cols': '1', ...HTMLAttributes }, 0];
  },
  addNodeView() {
    return ReactNodeViewRenderer(ColumnsNodeView);
  },
});

// ── 5. PageLinkBlock: True inline /page Page-in-a-Page link inside prose flow ──
function PageLinkNodeView({ node, deleteNode }) {
  const s = useStore();
  const { onOpenPage } = useContext(EditorHostCtx);
  const { pageId, title: fallbackTitle, kind: fallbackKind } = node.attrs || {};
  const live = (s.pages || []).find((p) => p.id === pageId) || s.pageDetails[pageId]?.page || null;
  const label = live?.title || fallbackTitle || 'Untitled';
  const icon = live?.icon || '';
  const isDb = (live?.kind || fallbackKind) === 'database';

  return (
    <NodeViewWrapper className="vp-pagelink-wrap" contentEditable={false}>
      <button
        type="button"
        className="vp-pagelink"
        onClick={() => pageId && onOpenPage?.(pageId)}
      >
        {icon ? <span className="vp-pagelink-em">{icon}</span> : <Icon n={isDb ? 'table' : 'file-text'} />}
        <span className="vp-pagelink-t trunc">{label}</span>
        {isDb && <span className="vdb-sub-tag">DB</span>}
      </button>
      <button type="button" className="vp-pagelink-rm" title="Remove link from page" aria-label="Remove page link" onClick={deleteNode}>
        <Icon n="x" />
      </button>
    </NodeViewWrapper>
  );
}

export const PageLinkBlock = Node.create({
  name: 'wsPageLink',
  group: 'block',
  atom: true,
  selectable: false,
  addAttributes() {
    return {
      pageId: {
        default: null,
        parseHTML: (el) => el.getAttribute('data-page-id'),
        renderHTML: (attrs) => (attrs.pageId ? { 'data-page-id': attrs.pageId } : {}),
      },
      title: {
        default: 'Untitled',
        parseHTML: (el) => el.getAttribute('data-title') || 'Untitled',
        renderHTML: (attrs) => ({ 'data-title': attrs.title || 'Untitled' }),
      },
      kind: {
        default: 'page',
        parseHTML: (el) => el.getAttribute('data-kind') || 'page',
        renderHTML: (attrs) => ({ 'data-kind': attrs.kind || 'page' }),
      },
    };
  },
  parseHTML() {
    return [{ tag: 'div[data-ws-pagelink]' }];
  },
  renderHTML({ HTMLAttributes }) {
    return ['div', { 'data-ws-pagelink': '1', ...HTMLAttributes }];
  },
  addNodeView() {
    return ReactNodeViewRenderer(PageLinkNodeView, {
      stopEvent: () => true,
      ignoreMutation: () => true,
    });
  },
});

// ── 6. TocBlock: Live auto-updating Table of Contents ──
function TocNodeView({ editor }) {
  const [items, setItems] = useState([]);

  useEffect(() => {
    if (!editor) return undefined;
    const collect = () => {
      const next = [];
      editor.state.doc.descendants((n, pos) => {
        if (n.type.name === 'heading') {
          const text = n.textContent.trim();
          if (text) next.push({ pos, level: n.attrs.level || 1, text });
        } else if (n.type.name === 'details' && n.attrs.level > 0) {
          const sum = n.firstChild?.textContent?.trim();
          if (sum) next.push({ pos, level: n.attrs.level, text: sum });
        }
      });
      setItems(next);
    };
    collect();
    editor.on('update', collect);
    return () => editor.off('update', collect);
  }, [editor]);

  const jump = (pos) => {
    if (!editor) return;
    try {
      const dom = editor.view.nodeDOM(pos);
      if (dom?.scrollIntoView) dom.scrollIntoView({ behavior: 'smooth', block: 'center' });
      editor.chain().focus().setTextSelection(pos + 1).run();
    } catch { /* ignore */ }
  };

  return (
    <NodeViewWrapper className="vp-toc" contentEditable={false}>
      <div className="vp-toc-h">Table of contents</div>
      {items.length > 0 ? (
        <div className="vp-toc-list">
          {items.map((it, i) => (
            <button key={`${it.pos}-${i}`} type="button" className="vp-toc-it" style={{ '--lvl': it.level - 1 }} onClick={() => jump(it.pos)}>
              <span className="trunc">{it.text}</span>
            </button>
          ))}
        </div>
      ) : (
        <p className="vp-toc-empty">Add headings to build a live outline of this page.</p>
      )}
    </NodeViewWrapper>
  );
}

export const TocBlock = Node.create({
  name: 'wsToc',
  group: 'block',
  atom: true,
  selectable: false,
  parseHTML() {
    return [{ tag: 'div[data-ws-toc]' }];
  },
  renderHTML() {
    return ['div', { 'data-ws-toc': '1' }];
  },
  addNodeView() {
    return ReactNodeViewRenderer(TocNodeView, {
      stopEvent: () => true,
      ignoreMutation: () => true,
    });
  },
});

// ── 7. DatabaseBlock: Atomic inline Database NodeView ──
function DatabaseBlockNodeView({ node, deleteNode }) {
  const { onOpenPage, renderRowBody } = useContext(EditorHostCtx);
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
          renderRowBody={renderRowBody}
        />
      ) : (
        <div className="vdb-loading">Database block unavailable</div>
      )}
    </NodeViewWrapper>
  );
}

export const DatabaseBlock = Node.create({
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
