// Universal Notion-style Highlight-to-Comment (anywhere in Workspace), Checklist/Section Comment Popovers,
// Universal @Mention + @Remind Popup (works in EVERY input, textarea & TipTap editor), and Floating Comments Drawer.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Popover } from '@base-ui/react/popover';
import { Av, Icon, Rich, Time, cx, dayName, useAway, useStore } from './kit.jsx';
import { MessageRemindPanel, formatRemindShort, remindWhoLabel } from './TaskCells.jsx';

// ── @Mention + @Remind Comment Input (type @ or click @ to tag teammates OR set a reminder) ──
export function MentionInput({
  value,
  onChange,
  onSubmit,
  placeholder = 'Write a comment, @tag someone, or @remind…',
  submitLabel = 'Send',
  autoFocus = false,
  busy = false,
  compact = false,
  targetType = 'general',
  targetId = '',
  onCancel,
}) {
  const s = useStore();
  const inpRef = useRef(null);
  const [atStart, setAtStart] = useState(-1);
  const [atQ, setAtQ] = useState('');
  const [selIdx, setSelIdx] = useState(0);
  const [remindMode, setRemindMode] = useState(false);

  useEffect(() => {
    if (autoFocus) requestAnimationFrame(() => inpRef.current?.focus());
  }, [autoFocus]);

  const ql = atQ.trim().toLowerCase();
  const showRemindOpt = atStart >= 0 && (!ql || 'remind'.startsWith(ql) || 'reminder'.includes(ql) || 'date'.startsWith(ql) || 'time'.startsWith(ql));
  const matched = atStart >= 0
    ? s.team.filter((p) => !ql || p.name.toLowerCase().includes(ql) || p.e.toLowerCase().includes(ql)).slice(0, 20)
    : [];
  const totalOpts = (showRemindOpt ? 1 : 0) + matched.length;
  const activeIdx = Math.min(selIdx, Math.max(0, totalOpts - 1));

  const syncAt = (val, pos) => {
    const before = val.slice(0, pos);
    const m = /(?:^|\s)@([^\s@]{0,24})$/.exec(before);
    if (m) {
      setAtStart(pos - m[1].length - 1);
      setAtQ(m[1]);
      setSelIdx(0);
      setRemindMode(false);
    } else {
      setAtStart(-1);
      setAtQ('');
      setRemindMode(false);
    }
  };

  const replaceAtToken = (replacement) => {
    const el = inpRef.current;
    const end = el ? el.selectionStart : value.length;
    const start = atStart >= 0 ? atStart : value.length;
    const next = `${value.slice(0, start)}${replacement}${value.slice(end)}`;
    onChange(next);
    setAtStart(-1);
    setAtQ('');
    setRemindMode(false);
    requestAnimationFrame(() => {
      if (!el) return;
      el.focus();
      const caret = start + replacement.length;
      el.setSelectionRange(caret, caret);
    });
  };

  const pickPerson = (p) => replaceAtToken(`@${p.name} `);

  const confirmReminder = async ({ remind_at, label, recipients, note }) => {
    const cleanNote = note || value.replace(/(?:^|\s)@[^\s@]*$/, '').trim() || label || 'Scheduled reminder';
    const out = await s.createReminder({
      remindAt: remind_at,
      recipients,
      label: label || 'Reminder',
      note: cleanNote,
      targetType,
      targetId,
    });
    if (out?.length) {
      const when = label || formatRemindShort(remind_at);
      const who = remindWhoLabel(recipients, s);
      s.say(`Reminder set (${who}) · ${when}`);
      replaceAtToken(`⏰ ${when} `);
    }
  };

  const triggerAt = () => {
    const el = inpRef.current;
    const pos = el ? el.selectionStart : value.length;
    const pad = pos > 0 && !/\s$/.test(value.slice(0, pos)) ? ' ' : '';
    const next = `${value.slice(0, pos)}${pad}@${value.slice(pos)}`;
    const caret = pos + pad.length + 1;
    onChange(next);
    setAtStart(caret - 1);
    setAtQ('');
    setSelIdx(0);
    setRemindMode(false);
    requestAnimationFrame(() => { el?.focus(); el?.setSelectionRange(caret, caret); });
  };

  const onKeyDown = (e) => {
    if (remindMode) {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setRemindMode(false); }
      return;
    }
    if (atStart >= 0 && totalOpts > 0) {
      if (e.key === 'ArrowDown') { e.preventDefault(); setSelIdx((i) => (i + 1) % totalOpts); return; }
      if (e.key === 'ArrowUp') { e.preventDefault(); setSelIdx((i) => (i - 1 + totalOpts) % totalOpts); return; }
      if (e.key === 'Enter' || e.key === 'Tab') {
        e.preventDefault();
        if (showRemindOpt && activeIdx === 0) setRemindMode(true);
        else {
          const p = matched[showRemindOpt ? activeIdx - 1 : activeIdx];
          if (p) pickPerson(p);
        }
        return;
      }
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setAtStart(-1); return; }
    }
    if (e.key === 'Escape' && onCancel) { e.preventDefault(); e.stopPropagation(); onCancel(); }
  };

  return (
    <div className={cx('vic-inp-box', compact && 'is-sm')} onClick={(e) => e.stopPropagation()}>
      {atStart >= 0 && (
        <div className={cx('vic-at-pop', remindMode && 'is-rem')} role="listbox" aria-label="Mention teammate or set reminder">
          {remindMode ? (
            <MessageRemindPanel
              members={s.team}
              submitLabel="Set reminder"
              onSubmit={confirmReminder}
              onCancel={() => { setRemindMode(false); setAtStart(-1); }}
            />
          ) : (
            <>
              {showRemindOpt && (
                <>
                  <div className="vt-pop-head">Reminders</div>
                  <button
                    type="button"
                    className={cx('vt-pop-item', activeIdx === 0 && 'selected')}
                    onMouseDown={(e) => { e.preventDefault(); setRemindMode(true); }}
                  >
                    <Icon n="bell" className="vt-at-ic" />
                    <span className="trunc"><strong>Remind</strong> · Date, time &amp; who</span>
                  </button>
                  {matched.length > 0 && <div className="vt-pop-div" />}
                </>
              )}
              <div className="vt-pop-head">Tag a person</div>
              {matched.length > 0 ? matched.map((p, i) => {
                const idx = showRemindOpt ? i + 1 : i;
                return (
                  <button
                    key={p.e}
                    type="button"
                    className={cx('vt-pop-item', idx === activeIdx && 'selected')}
                    onMouseDown={(e) => { e.preventDefault(); pickPerson(p); }}
                  >
                    <Av p={p} size={20} status={false} />
                    <span className="trunc">{p.name}{p.e === s.me ? ' (you)' : ''}</span>
                    {p.job && <small className="trunc">{p.job}</small>}
                  </button>
                );
              }) : !showRemindOpt ? (
                <p className="vt-pop-empty">No teammate or reminder matches “@{atQ}”</p>
              ) : null}
            </>
          )}
        </div>
      )}

      {(() => {
        const tagged = value.includes('@')
          ? s.team.filter((p) => p?.name && new RegExp(`@${p.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\p{M}])`, 'u').test(value))
          : [];
        const tagging = atStart >= 0 || tagged.length > 0;
        return (
          <>
            {tagged.length > 0 && (
              <div className="v-tagging-bar" aria-label="Active tags">
                <span>Tagging</span>
                {tagged.map((p) => <span key={p.e} className="v-tagging-pill">@{p.name}</span>)}
              </div>
            )}
            <form className={cx('vic-form', tagging && 'is-tagging')} onSubmit={onSubmit}>
              <input
                ref={inpRef}
                className="vic-inp"
                data-has-at="1"
                value={value}
                maxLength={2000}
                placeholder={placeholder}
                aria-label={placeholder}
                onChange={(e) => { onChange(e.target.value); syncAt(e.target.value, e.target.selectionStart); }}
                onKeyDown={onKeyDown}
              />
              <button type="button" className={cx('vic-at-btn', tagging && 'is-on')} aria-label="Tag person or set reminder" title="Tag someone or set a reminder (@)" onClick={triggerAt}>
                <Icon n="at" />
              </button>
              <button type="submit" className="btn dark vic-send" disabled={!value.trim() || busy}>
                {busy ? '…' : submitLabel}
              </button>
            </form>
          </>
        );
      })()}
    </div>
  );
}

// Helper: group flat inline comments into root threads with replies
export function groupThreads(list) {
  const roots = [];
  const byId = new Map();
  for (const c of list || []) {
    if (!c.p) {
      const node = { ...c, replies: [] };
      roots.push(node);
      byId.set(c.id, node);
    }
  }
  for (const c of list || []) {
    if (c.p && byId.has(c.p)) byId.get(c.p).replies.push(c);
  }
  return roots;
}

// ── Single Thread Item (Quote + Root + Replies + Resolve + Reply Composer) ──
export function CommentThreadBlock({ type, target, thread, onClose, onJumpAnchor, compact = false }) {
  const s = useStore();
  const [reply, setReply] = useState('');
  const [busy, setBusy] = useState(false);

  const sendReply = async (e) => {
    e.preventDefault();
    if (!reply.trim() || busy) return;
    setBusy(true);
    const out = await s.addInlineComment(type, target, reply, { parent: thread.id });
    setBusy(false);
    if (out) setReply('');
  };

  return (
    <div className={cx('vic-thread', thread.resolved && 'is-resolved')}>
      <div className="vic-th-head">
        {thread.quote ? (
          <button
            type="button"
            className="vic-quote"
            title={thread.quote}
            onClick={() => onJumpAnchor?.(thread.anchor)}
          >
            <i aria-hidden="true" />
            <span className="trunc">“{thread.quote}”</span>
          </button>
        ) : (
          <span className="vic-quote-k">{thread.kind === 'checklist' ? 'Checklist item' : 'Section note'}</span>
        )}
        <div className="vic-th-acts">
          <button
            type="button"
            className={cx('vic-res-btn', thread.resolved && 'on')}
            title={thread.resolved ? 'Reopen thread' : 'Resolve thread'}
            aria-label={thread.resolved ? 'Reopen thread' : 'Resolve thread'}
            onClick={() => s.resolveInlineComment(type, target, thread.id, !thread.resolved)}
          >
            <Icon n="check" />
            <span>{thread.resolved ? 'Resolved' : 'Resolve'}</span>
          </button>
          {onClose && (
            <button type="button" className="vt-ic-btn" aria-label="Close thread" onClick={onClose}>
              <Icon n="x" />
            </button>
          )}
        </div>
      </div>

      {/* Root comment */}
      <div className="vic-msg">
        <Av p={s.person(thread.u)} size={24} status={false} />
        <div className="vic-msg-b">
          <div className="vic-msg-h">
            <strong>{s.person(thread.u).name}</strong>
            <Time at={thread.at} day />
            {(thread.u === s.me || s.admin) && (
              <button type="button" className="vt-com-del" aria-label="Delete comment" onClick={() => s.deleteInlineComment(type, target, thread.id)}>
                <Icon n="trash" />
              </button>
            )}
          </div>
          <div className="vic-msg-x"><Rich x={thread.x} /></div>
        </div>
      </div>

      {/* Replies */}
      {thread.replies.map((r) => (
        <div key={r.id} className="vic-msg is-rep">
          <Av p={s.person(r.u)} size={22} status={false} />
          <div className="vic-msg-b">
            <div className="vic-msg-h">
              <strong>{s.person(r.u).name}</strong>
              <Time at={r.at} day />
              {(r.u === s.me || s.admin) && (
                <button type="button" className="vt-com-del" aria-label="Delete reply" onClick={() => s.deleteInlineComment(type, target, r.id)}>
                  <Icon n="trash" />
                </button>
              )}
            </div>
            <div className="vic-msg-x"><Rich x={r.x} /></div>
          </div>
        </div>
      ))}

      {/* Reply Composer */}
      {!thread.resolved && (
        <div className="vic-rep-box">
          <MentionInput
            value={reply}
            onChange={setReply}
            onSubmit={sendReply}
            placeholder="Reply or @mention…"
            submitLabel="Reply"
            compact={compact}
            busy={busy}
          />
        </div>
      )}
    </div>
  );
}

// ── Inline Anchor Comment Popover (for Checklist rows, Project About, Brief, HQ sections) ──
export function InlineCommentPopover({
  type,
  target,
  anchor,
  kind = 'section',
  quote = '',
  align = 'end',
  label = 'Comment',
  alwaysShow = false,
  open: controlledOpen,
  onOpenChange: controlledOnOpenChange,
}) {
  const s = useStore();
  const [innerOpen, setInnerOpen] = useState(false);
  const open = controlledOpen !== undefined ? controlledOpen : innerOpen;
  const setOpen = (v) => {
    if (controlledOnOpenChange) controlledOnOpenChange(v);
    else setInnerOpen(v);
  };
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);

  const all = s.getInlineComments(type, target);
  const threads = useMemo(
    () => groupThreads(all.filter((c) => c.anchor === anchor)),
    [all, anchor],
  );
  const openThreads = threads.filter((t) => !t.resolved);
  const openCount = openThreads.reduce((n, t) => n + 1 + t.replies.length, 0);

  const postNew = async (e) => {
    e.preventDefault();
    if (!draft.trim() || busy) return;
    setBusy(true);
    const out = await s.addInlineComment(type, target, draft, { anchor, kind, quote });
    setBusy(false);
    if (out) setDraft('');
  };

  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger
        className={cx('vic-anc-btn', openCount > 0 && 'has-c', alwaysShow && 'show')}
        aria-label={openCount > 0 ? `${openCount} comments on ${quote || label}` : `Comment on ${quote || label}`}
        title={openCount > 0 ? `${openCount} ${openCount === 1 ? 'comment' : 'comments'}` : `Comment & @mention`}
        onClick={(e) => e.stopPropagation()}
      >
        <Icon n="chat-teardrop-text" />
        {openCount > 0 && <span className="num">{openCount}</span>}
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner sideOffset={6} align={align} collisionPadding={12} className="vt-pop-pos">
          <Popover.Popup className="vt-pop-card vic-pop-card" onClick={(e) => e.stopPropagation()}>
            <div className="vic-pop-h">
              <div className="vic-pop-ht">
                <Icon n="chat-teardrop-text" />
                <span className="trunc">{quote || label}</span>
              </div>
              <button type="button" className="vt-ic-btn" aria-label="Close" onClick={() => setOpen(false)}>
                <Icon n="x" />
              </button>
            </div>

            {openThreads.length > 0 && (
              <div className="vic-pop-threads">
                {openThreads.map((th) => (
                  <CommentThreadBlock key={th.id} type={type} target={target} thread={th} compact />
                ))}
              </div>
            )}

            <div className="vic-pop-new">
              <MentionInput
                value={draft}
                onChange={setDraft}
                onSubmit={postNew}
                placeholder={openThreads.length ? 'Start another comment or @tag…' : 'Ask why or @mention someone…'}
                submitLabel="Comment"
                autoFocus={openThreads.length === 0}
                busy={busy}
                compact
                onCancel={() => setOpen(false)}
              />
            </div>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}

// ── Highlight-to-Comment Layer (wraps HQ About/Manifesto, Project About, Studio Info & Agendas) ──
export function HighlightCommentLayer({
  type,
  target,
  anchorPrefix = 'sel',
  kind = 'text',
  className,
  children,
  onCommented,
}) {
  const s = useStore();
  const hostRef = useRef(null);
  const [sel, setSel] = useState(null); // { quote, x, y, composing }
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);

  const popRef = useAway(!!sel, () => { setSel(null); setDraft(''); });

  const inspectSelection = (e) => {
    if (popRef.current?.contains(e.target)) return;
    // Support selecting text inside <textarea> (like Project Studio Info & Agendas)
    const ta = e.target?.tagName === 'TEXTAREA' ? e.target : null;
    if (ta && hostRef.current?.contains(ta)) {
      const start = ta.selectionStart, end = ta.selectionEnd;
      if (end > start) {
        const quote = ta.value.slice(start, end).trim().replace(/\s+/g, ' ');
        if (quote.length >= 2) {
          const rect = ta.getBoundingClientRect();
          const x = Math.min(window.innerWidth - 180, Math.max(120, e.clientX || rect.left + rect.width / 2));
          const y = Math.max(56, (e.clientY || rect.top + 24) - 10);
          setSel({ quote: quote.slice(0, 260), x, y, composing: false });
          return;
        }
      }
      if (!sel?.composing) setSel(null);
      return;
    }

    const selection = window.getSelection();
    if (!selection || selection.isCollapsed || selection.rangeCount === 0) {
      if (!sel?.composing) setSel(null);
      return;
    }
    const range = selection.getRangeAt(0);
    if (!hostRef.current || !hostRef.current.contains(range.commonAncestorContainer)) {
      if (!sel?.composing) setSel(null);
      return;
    }
    // Don't trigger inside interactive inputs/buttons
    const ancEl = range.commonAncestorContainer.nodeType === 1 ? range.commonAncestorContainer : range.commonAncestorContainer.parentElement;
    if (ancEl?.closest?.('button,input,.vic-float,.vic-pop-card')) return;

    const quote = selection.toString().trim().replace(/\s+/g, ' ');
    if (quote.length < 2) {
      if (!sel?.composing) setSel(null);
      return;
    }
    const rect = range.getBoundingClientRect();
    if (!rect.width && !rect.height) return;
    const x = Math.min(window.innerWidth - 180, Math.max(120, rect.left + rect.width / 2));
    const y = Math.max(56, rect.top - 8);
    setSel({ quote: quote.slice(0, 260), x, y, composing: false });
  };

  const submit = async (e) => {
    e.preventDefault();
    if (!sel || !draft.trim() || busy) return;
    setBusy(true);
    const anchor = `${anchorPrefix}:${crypto.randomUUID().slice(0, 8)}`;
    const out = await s.addInlineComment(type, target, draft, { anchor, kind, quote: sel.quote });
    setBusy(false);
    if (out) {
      setSel(null);
      setDraft('');
      window.getSelection()?.removeAllRanges();
      s.say('Comment added');
      onCommented?.(out);
    }
  };

  return (
    <div ref={hostRef} className={cx('vic-hl-zone', className)} onMouseUp={inspectSelection} onKeyUp={inspectSelection}>
      {children}
      {sel && (
        <div
          ref={popRef}
          className={cx('vic-float', sel.composing && 'is-form')}
          style={{ left: sel.x, top: sel.y }}
          onMouseDown={(e) => { if (!sel.composing) e.preventDefault(); }}
        >
          {!sel.composing ? (
            <button
              type="button"
              className="vic-float-pill"
              onClick={() => setSel((cur) => (cur ? { ...cur, composing: true } : null))}
            >
              <Icon n="chat-teardrop-text" />
              <span>Comment</span>
            </button>
          ) : (
            <div className="vic-float-card">
              <div className="vic-float-q">
                <i aria-hidden="true" />
                <span className="trunc">“{sel.quote}”</span>
                <button type="button" className="vt-ic-btn" aria-label="Cancel" onClick={() => { setSel(null); setDraft(''); }}>
                  <Icon n="x" />
                </button>
              </div>
              <MentionInput
                value={draft}
                onChange={setDraft}
                onSubmit={submit}
                placeholder="Ask why or @mention someone…"
                submitLabel="Comment"
                autoFocus
                busy={busy}
                compact
                onCancel={() => { setSel(null); setDraft(''); }}
              />
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// ── Floating Right-Hand Comments Drawer (All Highlight, Checklist & Section Threads) ──
export function InlineCommentsDrawer({ type, target, title = 'Comments', focusAnchor = null, onJumpAnchor, onClose }) {
  const s = useStore();
  const [filter, setFilter] = useState('open'); // 'open' | 'resolved'
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => { s.loadInlineComments(type, target); }, [type, target]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const k = (e) => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } };
    document.addEventListener('keydown', k);
    return () => document.removeEventListener('keydown', k);
  }, [onClose]);

  const all = s.getInlineComments(type, target);
  const threads = useMemo(() => groupThreads(all), [all]);
  const openThreads = threads.filter((t) => !t.resolved);
  const resolvedThreads = threads.filter((t) => !!t.resolved);
  const shown = (filter === 'resolved' ? resolvedThreads : openThreads)
    .sort((a, b) => (focusAnchor && a.anchor === focusAnchor ? -1 : focusAnchor && b.anchor === focusAnchor ? 1 : new Date(b.at) - new Date(a.at)));

  const postGeneral = async (e) => {
    e.preventDefault();
    if (!draft.trim() || busy) return;
    setBusy(true);
    const out = await s.addInlineComment(type, target, draft, { anchor: 'general', kind: 'section', quote: title });
    setBusy(false);
    if (out) setDraft('');
  };

  return (
    <div className="vt-peek-bg" onPointerDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <aside className="vt-peek vic-drawer" role="dialog" aria-label={`${title} comments`}>
        <header className="vt-peek-h">
          <div className="vt-peek-crumb">
            <Icon n="chat-teardrop-text" className="vic-dr-ic" />
            <strong className="trunc">{title}</strong>
            <span className="vt-chip num">{openThreads.length} open</span>
          </div>
          <div className="vt-peek-acts">
            <div className="v-mr-seg" role="tablist" aria-label="Comment status">
              <button type="button" role="tab" aria-selected={filter === 'open'} className={cx(filter === 'open' && 'on')} onClick={() => setFilter('open')}>
                Open ({openThreads.length})
              </button>
              <button type="button" role="tab" aria-selected={filter === 'resolved'} className={cx(filter === 'resolved' && 'on')} onClick={() => setFilter('resolved')}>
                Resolved ({resolvedThreads.length})
              </button>
            </div>
            <button type="button" className="vt-ic-btn" aria-label="Close comments" onClick={onClose}><Icon n="x" /></button>
          </div>
        </header>

        <div className="vt-peek-body vic-dr-body">
          <p className="vic-dr-tip">Highlight any sentence on this page to leave an inline comment, or start a note below and <strong>@mention</strong> teammates.</p>

          {filter === 'open' && (
            <div className="vic-dr-new">
              <MentionInput
                value={draft}
                onChange={setDraft}
                onSubmit={postGeneral}
                placeholder="Add a comment, @tag someone, or @remind…"
                submitLabel="Comment"
                targetType={type}
                targetId={target}
                busy={busy}
              />
            </div>
          )}

          {shown.length > 0 ? (
            <div className="vic-dr-list">
              {shown.map((th) => (
                <div key={th.id} className={cx('vic-dr-card', focusAnchor === th.anchor && 'is-hit')}>
                  <CommentThreadBlock type={type} target={target} thread={th} onJumpAnchor={onJumpAnchor} />
                </div>
              ))}
            </div>
          ) : (
            <div className="vic-dr-empty">
              <Icon n="chat-teardrop-text" />
              <strong>{filter === 'resolved' ? 'No resolved threads yet' : 'No open comments yet'}</strong>
              <p>Highlight text anywhere on the page or click the comment icon on a checklist item to ask a question and @tag a teammate.</p>
            </div>
          )}
        </div>
      </aside>
    </div>
  );
}

// ── UNIVERSAL HIGHLIGHT-TO-COMMENT (Works on ANY text anywhere in Workspace: Chat, Tasks, Goals, Projects, Docs, HQ) ──
function resolveCommentContext(node, fallback) {
  const el = node?.nodeType === 1 ? node : node?.parentElement;
  if (!el) return null;
  const host = el.closest('[data-cm-type][data-cm-target]');
  if (host) {
    return {
      type: host.getAttribute('data-cm-type'),
      target: host.getAttribute('data-cm-target'),
      label: host.getAttribute('data-cm-label') || '',
    };
  }
  return fallback || null;
}

export function UniversalHighlightComment({ fallbackContext }) {
  const s = useStore();
  const [sel, setSel] = useState(null); // { quote, x, y, type, target, label }
  const [openForm, setOpenForm] = useState(false);
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);
  const popRef = useRef(null);
  const openFormRef = useRef(false);
  openFormRef.current = openForm;

  useEffect(() => {
    const check = () => {
      if (openFormRef.current) return;
      const wsel = window.getSelection?.();
      if (!wsel || wsel.isCollapsed || !wsel.rangeCount) {
        setSel(null);
        return;
      }
      const range = wsel.getRangeAt(0);
      const anc = range.commonAncestorContainer;
      const el = anc?.nodeType === 1 ? anc : anc?.parentElement;
      if (!el) return;
      // Ignore outside .vws, inside editable fields, inside dedicated TipTap editor or existing HighlightCommentLayer, or inside our own popups
      if (!el.closest('.vws')) return;
      if (el.closest('input, textarea, [contenteditable="true"], .ProseMirror, .vic-hl-zone, .vic-float, .vic-u-at, .vt-pop-card, .vt-modal')) return;
      const text = wsel.toString().replace(/\s+/g, ' ').trim();
      if (text.length < 2) { setSel(null); return; }
      const ctx = resolveCommentContext(anc, fallbackContext);
      if (!ctx?.type || !ctx?.target) { setSel(null); return; }
      const rect = range.getBoundingClientRect();
      if (!rect || (!rect.width && !rect.height)) return;
      const x = Math.max(120, Math.min(window.innerWidth - 120, rect.left + rect.width / 2));
      const y = Math.max(58, rect.top - 8);
      setSel({ quote: text.slice(0, 320), x, y, type: ctx.type, target: ctx.target, label: ctx.label || '' });
    };

    const onUp = (e) => {
      if (popRef.current?.contains(e.target) || openFormRef.current) return;
      setTimeout(check, 20);
    };
    const onDown = (e) => {
      if (popRef.current?.contains(e.target)) return;
      setSel(null);
      setOpenForm(false);
      setBody('');
    };
    document.addEventListener('mouseup', onUp);
    document.addEventListener('keyup', onUp);
    document.addEventListener('pointerdown', onDown);
    return () => {
      document.removeEventListener('mouseup', onUp);
      document.removeEventListener('keyup', onUp);
      document.removeEventListener('pointerdown', onDown);
    };
  }, [fallbackContext]);

  const submit = async (e) => {
    e?.preventDefault?.();
    if (!sel || !body.trim() || busy) return;
    setBusy(true);
    const anchor = `hl_${sel.type}_${Date.now().toString(36)}`;
    const out = await s.addInlineComment(sel.type, sel.target, body.trim(), {
      anchor,
      kind: 'text',
      quote: sel.quote,
    });
    setBusy(false);
    if (out) {
      setBody('');
      setOpenForm(false);
      setSel(null);
      window.getSelection?.()?.removeAllRanges?.();
      s.say('Comment added on highlighted text');
    }
  };

  if (!sel) return null;

  return (
    <div
      ref={popRef}
      className={cx('vic-float vic-u-float', openForm && 'is-form')}
      style={{ left: `${sel.x}px`, top: `${sel.y}px` }}
      onMouseDown={(e) => e.stopPropagation()}
    >
      {!openForm ? (
        <button
          type="button"
          className="vic-float-pill"
          onMouseDown={(e) => { e.preventDefault(); e.stopPropagation(); }}
          onClick={(e) => { e.stopPropagation(); setOpenForm(true); }}
        >
          <Icon n="chat-teardrop-text" />
          <span>Comment</span>
        </button>
      ) : (
        <div className="vic-float-card">
          <div className="vic-float-q">
            <i aria-hidden="true" />
            <span className="trunc">“{sel.quote}”</span>
            <button type="button" className="vt-ic-btn" aria-label="Cancel" onClick={() => { setOpenForm(false); setSel(null); setBody(''); }}>
              <Icon n="x" />
            </button>
          </div>
          <MentionInput
            value={body}
            onChange={setBody}
            onSubmit={submit}
            placeholder="Comment, @tag someone, or @remind…"
            submitLabel="Comment"
            targetType={sel.type}
            targetId={sel.target}
            autoFocus
            busy={busy}
            compact
            onCancel={() => { setOpenForm(false); setSel(null); setBody(''); }}
          />
        </div>
      )}
    </div>
  );
}

// ── UNIVERSAL @ POPUP OVERLAY (Type @ in ANY input, textarea, or TipTap editor to tag a person OR set a reminder) ──
function setReactInputValue(el, nextValue, caretPos) {
  const proto = el.tagName === 'TEXTAREA' ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
  if (setter) setter.call(el, nextValue);
  else el.value = nextValue;
  el.dispatchEvent(new Event('input', { bubbles: true }));
  requestAnimationFrame(() => {
    el.focus();
    try { el.setSelectionRange(caretPos, caretPos); } catch { /* ignore */ }
  });
}

function getCaretRectForField(el) {
  const rect = el.getBoundingClientRect();
  return {
    left: Math.max(12, Math.min(window.innerWidth - 310, rect.left)),
    top: rect.bottom + 6,
    above: rect.top - 6,
  };
}

function getCaretRectForContentEditable() {
  const sel = window.getSelection?.();
  if (!sel || !sel.rangeCount) return null;
  const r = sel.getRangeAt(0).cloneRange();
  r.collapse(true);
  let rect = r.getBoundingClientRect();
  if (!rect || (!rect.top && !rect.left)) {
    const el = r.startContainer?.nodeType === 1 ? r.startContainer : r.startContainer?.parentElement;
    rect = el?.getBoundingClientRect();
  }
  if (!rect) return null;
  return {
    left: Math.max(12, Math.min(window.innerWidth - 310, rect.left)),
    top: rect.bottom + 6,
    above: rect.top - 6,
  };
}

export function UniversalAtOverlay({ fallbackContext }) {
  const s = useStore();
  const [state, setState] = useState(null); // { el, mode: 'field'|'ce', start, end, query, left, top, above, textNode? }
  const [selIdx, setSelIdx] = useState(0);
  const [remindMode, setRemindMode] = useState(false);
  const popRef = useRef(null);
  const stateRef = useRef(null);
  stateRef.current = state;
  const selIdxRef = useRef(0);
  selIdxRef.current = selIdx;
  const remindRef = useRef(false);
  remindRef.current = remindMode;

  const ql = (state?.query || '').trim().toLowerCase();
  const showRemindOpt = !!state && (!ql || 'remind'.startsWith(ql) || 'reminder'.includes(ql) || 'date'.startsWith(ql) || 'time'.startsWith(ql));
  const matched = useMemo(() => {
    if (!state) return [];
    return s.team.filter((p) => !ql || p.name.toLowerCase().includes(ql) || p.e.toLowerCase().includes(ql)).slice(0, 20);
  }, [state, s.team, ql]);
  const totalOpts = (showRemindOpt ? 1 : 0) + matched.length;
  const activeIdx = Math.min(selIdx, Math.max(0, totalOpts - 1));

  const close = () => { setState(null); setRemindMode(false); setSelIdx(0); };

  const applyReplacement = (st, replacement, mentionEmail = null) => {
    if (!st) return;
    if (st.mode === 'field' && st.el) {
      const val = st.el.value || '';
      const next = `${val.slice(0, st.start)}${replacement}${val.slice(st.end)}`;
      setReactInputValue(st.el, next, st.start + replacement.length);
    } else if (st.mode === 'ce' && st.textNode && st.el) {
      st.el.focus();
      const sel = window.getSelection?.();
      if (sel) {
        const range = document.createRange();
        const maxLen = (st.textNode.nodeValue || '').length;
        range.setStart(st.textNode, Math.min(st.start, maxLen));
        range.setEnd(st.textNode, Math.min(st.end, maxLen));
        sel.removeAllRanges();
        sel.addRange(range);
        if (mentionEmail) {
          const safeName = replacement.trim().replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
          const safeEmail = mentionEmail.replace(/"/g, '&quot;');
          const html = `<span data-mention="${safeEmail}" class="tag vp-mention">${safeName}</span>\u00A0`;
          if (!document.execCommand?.('insertHTML', false, html)) {
            document.execCommand?.('insertText', false, replacement);
          }
        } else if (!document.execCommand?.('insertText', false, replacement)) {
          range.deleteContents();
          const tNode = document.createTextNode(replacement);
          range.insertNode(tNode);
          range.setStartAfter(tNode);
          range.collapse(true);
          sel.removeAllRanges();
          sel.addRange(range);
        }
      }
    }
    close();
  };

  const notifyTag = (p, st) => {
    if (!p?.e || p.e === s.me) return;
    const ctx = resolveCommentContext(st?.el, fallbackContext) || { type: 'general', target: '', label: '' };
    const raw = st?.mode === 'field' ? (st.el?.value || '') : (st?.textNode?.nodeValue || '');
    const snippet = raw.replace(/(?:^|\s)@[^\s@]*$/, '').trim().slice(0, 180);
    s.mentionPing({
      to: p.e,
      type: ctx.type,
      target: ctx.target,
      title: ctx.label || '',
      text: snippet ? `${snippet} @${p.name}` : `Tagged @${p.name}`,
    });
  };

  const pickPerson = (p) => {
    const st = stateRef.current;
    applyReplacement(st, `@${p.name} `, p.e);
    notifyTag(p, st);
  };

  const confirmReminder = async ({ remind_at, label, recipients, note }) => {
    const st = stateRef.current;
    const ctx = resolveCommentContext(st?.el, fallbackContext) || { type: 'general', target: '' };
    const fieldText = st?.mode === 'field' ? (st.el?.value || '').replace(/(?:^|\s)@[^\s@]*$/, '').trim() : '';
    const cleanNote = note || fieldText || label || 'Scheduled reminder';
    const out = await s.createReminder({
      remindAt: remind_at,
      recipients,
      label: label || 'Reminder',
      note: cleanNote,
      targetType: ctx.type,
      targetId: ctx.target,
    });
    if (out?.length) {
      const when = label || formatRemindShort(remind_at);
      const who = remindWhoLabel(recipients, s);
      s.say(`Reminder set (${who}) · ${when}`);
      applyReplacement(st, `⏰ ${when} `);
    }
  };

  useEffect(() => {
    const inspectTarget = (el) => {
      if (!el || !el.closest?.('.vws')) { close(); return; }
      if (el.closest?.('[data-has-at="1"], [data-no-at="1"], .vic-u-at, .vt-pop-search, .vp-tree-search, .vgl-search')) { close(); return; }

      // Standard <input> or <textarea>
      if (el.tagName === 'TEXTAREA' || (el.tagName === 'INPUT' && (!el.type || el.type === 'text'))) {
        if (/^(search|filter|find)\b/i.test(el.placeholder || '')) { close(); return; }
        const pos = el.selectionStart;
        if (pos == null) { close(); return; }
        const before = (el.value || '').slice(0, pos);
        const m = /(?:^|\s)@([^\s@]{0,24})$/.exec(before);
        if (!m) { close(); return; }
        const coords = getCaretRectForField(el);
        setState({ el, mode: 'field', start: pos - m[1].length - 1, end: pos, query: m[1], ...coords });
        setSelIdx(0);
        setRemindMode(false);
        return;
      }

      // Contenteditable (TipTap PageEditor and any rich text region)
      const ce = el.isContentEditable ? el : el.closest?.('[contenteditable="true"]');
      if (ce) {
        const wsel = window.getSelection?.();
        if (!wsel || !wsel.isCollapsed || !wsel.rangeCount) { close(); return; }
        const range = wsel.getRangeAt(0);
        if (range.startContainer?.nodeType !== 3) { close(); return; }
        const textNode = range.startContainer;
        const pos = range.startOffset;
        const before = (textNode.nodeValue || '').slice(0, pos);
        const m = /(?:^|\s)@([^\s@]{0,24})$/.exec(before);
        if (!m) { close(); return; }
        const coords = getCaretRectForContentEditable();
        if (!coords) { close(); return; }
        setState({ el: ce, mode: 'ce', textNode, start: pos - m[1].length - 1, end: pos, query: m[1], ...coords });
        setSelIdx(0);
        setRemindMode(false);
        return;
      }

      close();
    };

    const onInput = (e) => inspectTarget(e.target);
    const onKeyUp = (e) => {
      if (['ArrowDown', 'ArrowUp', 'Enter', 'Tab', 'Escape', 'Shift', 'Control', 'Meta', 'Alt'].includes(e.key)) return;
      inspectTarget(document.activeElement);
    };
    const onKeyDown = (e) => {
      const st = stateRef.current;
      if (!st) return;
      if (remindRef.current) {
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setRemindMode(false); }
        return;
      }
      const q = (st.query || '').trim().toLowerCase();
      const hasRem = !q || 'remind'.startsWith(q) || 'reminder'.includes(q) || 'date'.startsWith(q) || 'time'.startsWith(q);
      const people = s.team.filter((p) => !q || p.name.toLowerCase().includes(q) || p.e.toLowerCase().includes(q)).slice(0, 20);
      const count = (hasRem ? 1 : 0) + people.length;
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); return; }
      if (!count) return;
      if (e.key === 'ArrowDown') { e.preventDefault(); e.stopPropagation(); setSelIdx((i) => (i + 1) % count); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); e.stopPropagation(); setSelIdx((i) => (i - 1 + count) % count); }
      else if (e.key === 'Enter' || e.key === 'Tab') {
        e.preventDefault();
        e.stopPropagation();
        const cur = Math.min(selIdxRef.current, count - 1);
        if (hasRem && cur === 0) setRemindMode(true);
        else {
          const p = people[hasRem ? cur - 1 : cur];
          if (p) { applyReplacement(st, `@${p.name} `, p.e); notifyTag(p, st); }
        }
      }
    };
    const onDown = (e) => {
      if (popRef.current?.contains(e.target)) return;
      if (stateRef.current && e.target !== stateRef.current.el && !stateRef.current.el?.contains?.(e.target)) close();
    };

    document.addEventListener('input', onInput, true);
    document.addEventListener('keyup', onKeyUp, true);
    document.addEventListener('keydown', onKeyDown, true);
    document.addEventListener('pointerdown', onDown, true);
    return () => {
      document.removeEventListener('input', onInput, true);
      document.removeEventListener('keyup', onKeyUp, true);
      document.removeEventListener('keydown', onKeyDown, true);
      document.removeEventListener('pointerdown', onDown, true);
    };
  }, [s]);

  if (!state) return null;

  const flipUp = state.top + (remindMode ? 430 : 280) > window.innerHeight;
  const style = flipUp
    ? { left: `${state.left}px`, bottom: `${Math.max(12, window.innerHeight - state.above)}px` }
    : { left: `${state.left}px`, top: `${state.top}px` };

  return (
    <div
      ref={popRef}
      className={cx('vic-u-at', remindMode && 'is-rem')}
      style={style}
      role="listbox"
      aria-label="Tag person or set reminder"
      onMouseDown={(e) => { if (!remindMode) e.preventDefault(); e.stopPropagation(); }}
    >
      {remindMode ? (
        <MessageRemindPanel
          members={s.team}
          submitLabel="Set reminder"
          onSubmit={confirmReminder}
          onCancel={close}
        />
      ) : (
        <>
          {showRemindOpt && (
            <>
              <div className="vt-pop-head">Reminders</div>
              <button
                type="button"
                className={cx('vt-pop-item', activeIdx === 0 && 'selected')}
                onMouseDown={(e) => { e.preventDefault(); setRemindMode(true); }}
              >
                <Icon n="bell" className="vt-at-ic" />
                <span className="trunc"><strong>Remind</strong> · Date, time &amp; who</span>
              </button>
              {matched.length > 0 && <div className="vt-pop-div" />}
            </>
          )}
          <div className="vt-pop-head">Tag a person</div>
          {matched.length > 0 ? matched.map((p, i) => {
            const idx = showRemindOpt ? i + 1 : i;
            return (
              <button
                key={p.e}
                type="button"
                className={cx('vt-pop-item', idx === activeIdx && 'selected')}
                onMouseDown={(e) => { e.preventDefault(); pickPerson(p); }}
              >
                <Av p={p} size={20} status={false} />
                <span className="trunc">{p.name}{p.e === s.me ? ' (you)' : ''}</span>
                {p.job && <small className="trunc">{p.job}</small>}
              </button>
            );
          }) : !showRemindOpt ? (
            <p className="vt-pop-empty">No teammate or reminder matches “@{state.query}”</p>
          ) : null}
        </>
      )}
    </div>
  );
}
