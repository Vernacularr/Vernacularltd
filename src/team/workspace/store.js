// Everything the workspace knows, kept in one place and updated live.
// Components read from it with useStore() and redraw when it changes.
import { Call } from './call.js';
import { alertState, chime, showDesktopNotification, showRingNotification, startHollerRing, stopHollerRing, unlockSound } from './alerts.js';

const PHOTOS = 'vws-photos';
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const later = (fn, ms) => { let t; return () => { clearTimeout(t); t = setTimeout(fn, ms); }; };
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export class Store {
  constructor(api) {
    this.api = api; this.me = api.me;
    this.ready = false; this.error = ''; this.online = true;
    this.people = {}; this.groups = {}; this.msgs = {}; this.hollers = {}; this.reach = []; this.activity = null;
    this.msgReminders = [];
    this.tasks = null; this.taskDetails = {}; this.taskRules = null; this.deliverables = null;
    this.pages = null; this.pageDetails = {}; this.dbs = {}; this.hq = null;
    this.goals = null; this.goalDetails = {};
    this.scheduledHollers = [];
    this.integrations = { mine: [], workspace: [], ical_token: '' };
    this.inlineComments = {};
    this.savedIds = new Set();
    this.savedMessages = [];
    this.scheduledMessages = [];
    this.pinsByGroup = {};
    this.bookmarksByGroup = {};
    this.typingByGroup = {};
    this.typingSent = {};
    this.manualOff = false; this.lastBeat = 0; this.hidAt = 0;
    this.spaces = []; this.spaceCatalog = []; this.myRequests = []; this.accessRequests = []; this.teamSpaces = [];
    this.drafts = {}; this.newFrom = {}; this.toasts = []; this.ring = null; this.ringStopT = null; this.skew = 0;
    this.open = null; // the group on screen
    this.v = 0; this.subs = new Set();
    this.subscribe = (f) => { this.subs.add(f); return () => this.subs.delete(f); };
    this.version = () => this.v;
    try { this.photos = JSON.parse(localStorage.getItem(PHOTOS)) || {}; } catch { this.photos = {}; }
    this.reboot = later(() => this.boot().catch((e) => { if (this.out(e) && this.ready) { this.ready = false; this.call.leave(true); this.clearRing(); this.bump(); this.retry(); } }), 150);
    this.reActivity = later(() => this.loadActivity(), 350);
    this.readSoon = later(() => this.read(), 400);
    this.call = new Call(this);
  }

  bump() { this.v++; this.subs.forEach((f) => f()); }
  get toast() { return this.toasts[0] || null; }
  say(text) {
    const id = crypto.randomUUID?.() || String(Math.random());
    this.toasts = [{ id, text, at: Date.now() }, ...this.toasts].slice(0, 3);
    this.bump();
    setTimeout(() => this.dismissToast(id), 3200);
  }
  dismissToast(id) {
    const next = this.toasts.filter((t) => t.id !== id);
    if (next.length !== this.toasts.length) { this.toasts = next; this.bump(); }
  }
  // runs something and says so if it fails
  async run(p) { try { return await p; } catch (e) { this.say(e.message); return undefined; } }
  rpc(fn, args) { return this.api.rpc(fn, args); }

  // ── starting and staying connected ──
  start() {
    this.stopped = false;
    this.boot().catch((e) => { if (!this.out(e)) this.error = e.message; this.bump(); this.retry(); });
    this.chan = this.api.channel(`ws:${this.me}`, (e, d) => this.on(e, d), (up) => {
      if (up && this.dropped) this.catchUp();
      this.dropped = !up;
      // a short blip is normal; only say so when it lasts
      clearTimeout(this.downT);
      if (up) { if (!this.online) { this.online = true; this.bump(); } } else this.downT = setTimeout(() => { this.online = false; this.bump(); }, 6000);
    });
    this.seen = () => {
      if (document.visibilityState === 'hidden') { this.hidAt = Date.now(); return; }
      if (document.visibilityState === 'visible') {
        if (this.hidAt && Date.now() - this.hidAt > 30e3) this.manualOff = false;
        this.hidAt = 0;
        this.touched = Date.now();
        if (Date.now() - (this.last || 0) > 60e3) this.catchUp();
        this.beat(true);
        this.readSoon();
      }
    };
    this.touch = () => {
      const now = Date.now();
      this.touched = now;
      if (!this.manualOff && this.ready && this.mine?.status === 'off' && !this.mine?.leave) {
        this.beat(true);
      }
    };
    this.lastMove = 0;
    this.move = () => {
      const now = Date.now();
      if (now - this.lastMove < 15e3) return;
      this.lastMove = now;
      this.touch();
    };
    this.unlock = () => unlockSound();
    document.addEventListener('visibilitychange', this.seen); window.addEventListener('focus', this.seen); window.addEventListener('online', this.seen);
    window.addEventListener('pointerdown', this.touch); window.addEventListener('keydown', this.touch);
    window.addEventListener('pointerdown', this.unlock, { passive: true }); window.addEventListener('keydown', this.unlock, { passive: true });
    window.addEventListener('scroll', this.move, true); window.addEventListener('mousemove', this.move, { passive: true });
    this.touched = Date.now();
    this.beatT = setInterval(() => this.beat(), 2 * 60e3);
    // without a live connection, look every 20 seconds instead
    this.pollT = setInterval(() => { if (!this.online && document.visibilityState === 'visible') this.catchUp(); }, 20e3);
    this.minT = setInterval(() => this.bump(), 60e3);
  }
  stop() {
    this.stopped = true; this.clearRing(); this.chan?.close(); this.call.leave(true);
    [this.beatT, this.pollT, this.minT, this.downT].forEach(clearInterval);
    document.removeEventListener('visibilitychange', this.seen); window.removeEventListener('focus', this.seen); window.removeEventListener('online', this.seen);
    window.removeEventListener('pointerdown', this.touch); window.removeEventListener('keydown', this.touch);
    window.removeEventListener('pointerdown', this.unlock); window.removeEventListener('keydown', this.unlock);
    window.removeEventListener('scroll', this.move, true); window.removeEventListener('mousemove', this.move);
  }
  async retry() { for (let i = 1; !this.ready && !this.stopped; i++) { await wait(Math.min(20, i * 3) * 1000); if (!this.ready) await this.boot().catch(() => {}); } }
  // an admin switched the workspace off for this person
  out(e) { if (/do not have access|not on the team/.test(e.message)) this.denied = true; return this.denied; }
  beat(force = false) {
    if (document.visibilityState !== 'visible') return;
    if (Date.now() - this.touched >= 5 * 60e3 && !this.call.group) return;
    const me = this.mine;
    if (this.manualOff && me?.status === 'off') return;
    const now = Date.now();
    if (!(force && me?.status === 'off') && now - (this.lastBeat || 0) < 30e3) return;
    this.lastBeat = now;
    if (me && me.status === 'off' && !me.leave) {
      const isoNow = new Date(now + this.skew).toISOString();
      const day = me.day && new Date(me.day).toDateString() === new Date(isoNow).toDateString() ? me.day : isoNow;
      this.people = { ...this.people, [this.me]: { ...me, status: 'in', since: isoNow, day, back: null } };
      this.bump();
    }
    this.rpc('ws_beat').catch(() => {});
  }
  catchUp() { this.last = Date.now(); this.reboot(); if (this.open && this.msgs[this.open]) this.load(this.open).catch(() => {}); }

  async boot() {
    const b = await this.rpc('ws_boot');
    this.last = Date.now(); this.skew = new Date(b.now) - Date.now();
    this.manager = b.manager; this.admin = b.admin; this.allTasks = !!b.all_tasks; this.history = b.history; this.pushKey = b.push;
    this.spaces = Array.isArray(b.spaces) ? b.spaces : [];
    this.spaceCatalog = Array.isArray(b.space_catalog) ? b.space_catalog : [];
    this.myRequests = Array.isArray(b.my_requests) ? b.my_requests : [];
    this.accessRequests = Array.isArray(b.access_requests) ? b.access_requests : [];
    this.teamSpaces = Array.isArray(b.team_spaces) ? b.team_spaces : [];
    this.people = Object.fromEntries(b.people.map((p) => [p.e, p]));
    this.groups = Object.fromEntries(b.groups.map((g) => [g.id, g]));
    this.hollers = b.hollers; this.reach = b.reach;
    this.msgReminders = Array.isArray(b.msg_reminders) ? b.msg_reminders : [];
    this.savedIds = new Set(Array.isArray(b.saved_ids) ? b.saved_ids : []);
    for (const k in this.msgs) if (!this.groups[k]) delete this.msgs[k];
    if (this.call.group && !this.groups[this.call.group]) this.call.leave();
    this.ready = true; this.denied = false; this.error = ''; this.bump();
    this.reActivity(); this.loadPhotos(); this.loadTasks(); this.loadDeliverables(); this.loadPages(); this.loadGoals(); this.loadScheduledHollers(); this.loadIntegrations(); this.loadScheduledMessages();
  }
  async loadPhotos() {
    const need = Object.values(this.people).filter((p) => p.ph && this.photos[p.e]?.ph !== p.ph);
    if (!need.length) return;
    const got = await this.rpc('ws_photos', { p_who: need.map((p) => p.e) }).catch(() => null);
    if (!got) return;
    for (const p of need) if (got[p.e]) this.photos[p.e] = { ph: p.ph, pic: got[p.e] };
    try { localStorage.setItem(PHOTOS, JSON.stringify(this.photos)); } catch { /* full or private: they load again next time */ }
    this.bump();
  }
  photo(p) { return p.ph && this.photos[p.e]?.pic; }

  // ── live updates ──
  on(event, d) {
    if (event === 'boot') this.reboot();
    else if (event === 'activity') this.reActivity();
    else if (event === 'person' && d.e) { this.people = { ...this.people, [d.e]: d }; if (d.ph && this.photos[d.e]?.ph !== d.ph) this.loadPhotos(); this.bump(); }
    else if (event === 'read') { const g = this.groups[d.g]; if (g) { g.unread = 0; g.tags = 0; this.bump(); } this.reActivity(); }
    else if (event === 'dm_read') { const g = this.groups[d.g]; if (g && d.by !== this.me) { g.other_read = d.at; this.bump(); } }
    else if (event === 'typing') {
      if (d.e && d.e !== this.me && d.g) {
        const cur = { ...(this.typingByGroup[d.g] || {}), [d.e]: Date.now() + 4200 };
        this.typingByGroup = { ...this.typingByGroup, [d.g]: cur };
        this.bump();
        setTimeout(() => {
          const map = this.typingByGroup[d.g];
          if (!map) return;
          const now = Date.now();
          let changed = false;
          const next = {};
          for (const [em, exp] of Object.entries(map)) { if (exp > now) next[em] = exp; else changed = true; }
          if (changed) { this.typingByGroup = { ...this.typingByGroup, [d.g]: next }; this.bump(); }
        }, 4350);
      }
    } else if (event === 'pin_change') {
      const g = this.groups[d.g];
      if (g) g.pins = d.pins || 0;
      if (this.pinsByGroup[d.g]) this.loadPins(d.g).catch(() => {});
      this.bump();
    } else if (event === 'scheduled_sent') {
      this.scheduledMessages = (this.scheduledMessages || []).filter((x) => x.id !== d.id);
      this.say('Scheduled message sent');
      this.bump();
    } else if (event === 'holler_move') {
      if (d.group && this.call.group === d.from_g) {
        this.groups = { ...this.groups, [d.group.id]: d.group };
        this.call.join(d.group).then(() => this.say('Someone joined — moved to a group Holler'));
      }
    }
    else if (event === 'message') this.message(d);
    else if (event === 'reach') {
      this.reach = [...this.reach.filter((r) => r.id !== d.id), ...(d.state === 'dropped' ? [] : [d])]; this.bump();
    } else if (event === 'holler') {
      if (d.who.length) this.hollers = { ...this.hollers, [d.g]: d.who }; else { const { [d.g]: _, ...rest } = this.hollers; this.hollers = rest; }
      if (this.ring?.g === d.g && !d.who.length) this.clearRing();
      this.call.roster(d.g); this.bump();
    } else if (event === 'ring') {
      if (this.call.group === d.g) return;
      this.startRing(d);
    } else if (event === 'task') {
      this.putTask(d);
    } else if (event === 'deliverable') {
      this.putDeliverable(d);
    } else if (event === 'page') {
      this.putPage(d);
    } else if (event === 'db_row') {
      this.putDbRow(d);
    } else if (event === 'page_comment') {
      const det = this.pageDetails[d.page];
      if (det) {
        const list = d.gone ? det.comments.filter((c) => c.id !== d.id) : [...det.comments.filter((c) => c.id !== d.id), d];
        this.pageDetails = { ...this.pageDetails, [d.page]: { ...det, comments: list } };
        this.bump();
      }
    } else if (event === 'page_ping') {
      if (d.by && d.by !== this.me) {
        const id = Math.random();
        const notice = { id, page: d.id, from: d.by, where: d.title || 'Page comment', text: d.text };
        this.notice = notice;
        clearTimeout(this.noteT); this.noteT = setTimeout(() => { if (this.notice?.id === id) { this.notice = null; this.bump(); } }, 9000);
        chime('tag');
        this.desktopAlert({ title: `${this.person(d.by).name} · ${notice.where}`, body: notice.text, tag: `page-${d.id}`, open: notice });
        this.bump();
      }
    } else if (event === 'inline_comment') {
      const k = `${d.type}:${d.target}`;
      const cur = this.inlineComments[k] || [];
      const next = d.gone ? cur.filter((c) => c.id !== d.id && c.p !== d.id) : [...cur.filter((c) => c.id !== d.id), d];
      this.inlineComments = { ...this.inlineComments, [k]: next };
      this.bump();
    } else if (event === 'inline_ping') {
      if (d.by && d.by !== this.me) {
        const id = Math.random();
        const notice = {
          id,
          inline: { type: d.type, target: d.target, g: d.g || null, anchor: d.anchor || '' },
          from: d.by,
          where: d.title || 'Comment',
          text: d.quote ? `“${d.quote}” — ${d.text}` : d.text,
        };
        this.notice = notice;
        clearTimeout(this.noteT); this.noteT = setTimeout(() => { if (this.notice?.id === id) { this.notice = null; this.bump(); } }, 10000);
        chime('tag');
        this.desktopAlert({ title: `${this.person(d.by).name} · ${notice.where}`, body: notice.text, tag: `inline-${d.type}-${d.target}`, open: notice });
        this.bump();
      }
    } else if (event === 'mention_ping') {
      if (d.by && d.by !== this.me) {
        const id = Math.random();
        const notice = {
          id,
          alertId: d.id,
          inline: { type: d.type, target: d.target, g: d.g || null },
          from: d.by,
          where: d.title ? `Tagged you · ${d.title}` : 'Tagged you',
          text: d.text || 'Tagged you in Workspace',
        };
        this.notice = notice;
        clearTimeout(this.noteT); this.noteT = setTimeout(() => { if (this.notice?.id === id) { this.notice = null; this.bump(); } }, 10000);
        chime('tag');
        this.desktopAlert({ title: `${this.person(d.by).name} · ${notice.where}`, body: notice.text, tag: `mention-${d.id}`, open: notice });
        this.bump();
      }
    } else if (event === 'hq') {
      this.loadHq();
    } else if (event === 'goal') {
      this.putGoal(d);
    } else if (event === 'scheduled_holler') {
      if (d.cancelled) this.scheduledHollers = (this.scheduledHollers || []).filter((h) => h.id !== d.id);
      else this.scheduledHollers = [...(this.scheduledHollers || []).filter((h) => h.id !== d.id), d].sort((a, b) => new Date(a.starts_at) - new Date(b.starts_at));
      this.bump();
    } else if (event === 'holler_invite') {
      if (d.by && d.by !== this.me) {
        const id = Math.random();
        const notice = { id, holler: d.code, from: d.by, where: 'Scheduled Holler', text: `Invited you to ${d.title}` };
        this.notice = notice;
        clearTimeout(this.noteT); this.noteT = setTimeout(() => { if (this.notice?.id === id) { this.notice = null; this.bump(); } }, 10000);
        chime('tag');
        this.desktopAlert({ title: `${this.person(d.by).name} · Scheduled Holler`, body: notice.text, tag: `holler-inv-${d.code}`, open: notice });
        this.bump();
      }
    } else if (event === 'goal_checkin') {
      const det = this.goalDetails[d.goal];
      if (det) {
        const list = d.gone ? (det.checkins || []).filter((c) => c.id !== d.id) : [d, ...(det.checkins || []).filter((c) => c.id !== d.id)];
        this.goalDetails = { ...this.goalDetails, [d.goal]: { ...det, checkins: list } };
        this.bump();
      }
    } else if (event === 'goal_ping') {
      if (d.by && d.by !== this.me) {
        const id = Math.random();
        const notice = {
          id,
          goal: d.id,
          from: d.by,
          where: d.kind === 'assigned' ? 'Goal assigned' : 'Goal check-in',
          text: d.text ? `${d.title}: ${d.text}` : d.title,
        };
        this.notice = notice;
        clearTimeout(this.noteT); this.noteT = setTimeout(() => { if (this.notice?.id === id) { this.notice = null; this.bump(); } }, 9000);
        chime('tag');
        this.desktopAlert({ title: `${this.person(d.by).name} · ${notice.where}`, body: notice.text, tag: `goal-${d.id}`, open: notice });
        this.bump();
      }
    } else if (event === 'access_request') {
      if (this.admin) {
        this.accessRequests = [d, ...this.accessRequests.filter((r) => r.id !== d.id)];
        const id = Math.random();
        const notice = { id, hq: true, from: d.who, where: 'Access request', text: `Asked for access to ${d.label}${d.note ? ` — ${d.note}` : ''}` };
        this.notice = notice;
        clearTimeout(this.noteT); this.noteT = setTimeout(() => { if (this.notice?.id === id) { this.notice = null; this.bump(); } }, 10000);
        chime('tag');
        this.desktopAlert({ title: `${this.person(d.who).name} · Access request`, body: notice.text, tag: `access-${d.id}`, open: notice });
        this.bump();
      }
    } else if (event === 'access_resolved') {
      this.myRequests = this.myRequests.filter((r) => r.id !== d.id);
      const id = Math.random();
      this.notice = { id, hq: true, from: d.by || this.me, where: '', text: d.approved ? `Approved your access to ${d.label}` : `Request for ${d.label} was not approved` };
      clearTimeout(this.noteT); this.noteT = setTimeout(() => { if (this.notice?.id === id) { this.notice = null; this.bump(); } }, 10000);
      if (d.approved) { this.reboot(); this.loadPages(); }
      this.bump();
    } else if (event === 'task_comment') {
      const det = this.taskDetails[d.task];
      if (det) {
        const list = d.gone ? det.comments.filter((c) => c.id !== d.id) : [...det.comments.filter((c) => c.id !== d.id), d];
        this.taskDetails = { ...this.taskDetails, [d.task]: { ...det, comments: list } };
        this.bump();
      }
    } else if (event === 'task_ping') {
      if (d.by && d.by !== this.me) {
        const id = Math.random();
        const where = d.kind === 'comment' ? 'Task comment' : d.kind === 'informed' ? 'Informed on task' : 'Assigned task';
        const notice = { id, task: d.id, from: d.by, where, text: d.text ? `${d.title}: ${d.text}` : d.title };
        this.notice = notice;
        clearTimeout(this.noteT); this.noteT = setTimeout(() => { if (this.notice?.id === id) { this.notice = null; this.bump(); } }, 8000);
        chime('tag');
        this.desktopAlert({ title: `${this.first(d.by)} · ${where}`, body: notice.text, tag: `task-${d.id}`, open: notice });
        this.bump();
      }
    } else if (event === 'message_reminders') {
      this.loadMsgReminders();
    } else if (event === 'reminder_ping') {
      const id = Math.random();
      let notice;
      if (d.kind === 'message') {
        notice = {
          id, g: d.g, m: d.m, p: d.p,
          from: d.by || this.me,
          where: d.group ? `Reminder · ${d.group}` : 'Message reminder',
          text: d.note || d.title || 'Scheduled message reminder',
        };
        this.loadMsgReminders();
      } else if (d.kind === 'note') {
        notice = {
          id,
          ...(d.target_type === 'hq' ? { hq: true }
            : d.target_type === 'goal' && d.target_id ? { goal: d.target_id }
            : d.target_type === 'task' && d.target_id ? { task: d.target_id }
            : d.target_type === 'page' && d.target_id ? { page: d.target_id }
            : d.target_type === 'project' && d.target_id ? { inline: { type: 'project', target: d.target_id } }
            : { hq: true }),
          from: d.by || this.me,
          where: d.label || 'Reminder',
          text: d.note || d.title || 'Scheduled workspace reminder',
        };
      } else {
        notice = { id, task: d.task, from: d.by || this.me, where: 'Reminder', text: d.kind === 'comment' && d.note ? `${d.title} — ${d.note}` : `${d.title}${d.label ? ` · ${d.label}` : ''}` };
      }
      this.notice = notice;
      clearTimeout(this.noteT); this.noteT = setTimeout(() => { if (this.notice?.id === id) { this.notice = null; this.bump(); } }, 12000);
      chime('tag');
      this.desktopAlert({ title: notice.where, body: notice.text, tag: `rem-${d.id || d.m || d.task || id}`, urgent: true, open: notice });
      this.bump();
    } else if (event === 'auto_ping') {
      const id = Math.random();
      const notice = {
        id,
        ...(d.scope === 'tasks' && d.item ? { task: d.item } : d.target ? { page: d.target } : { hq: true }),
        from: d.by || this.me,
        where: d.name || 'Automation',
        text: d.text || d.title || 'Automated update',
      };
      this.notice = notice;
      clearTimeout(this.noteT); this.noteT = setTimeout(() => { if (this.notice?.id === id) { this.notice = null; this.bump(); } }, 10000);
      chime('tag');
      this.desktopAlert({ title: notice.where, body: notice.text, tag: `auto-${d.item || d.target || id}`, open: notice });
      this.bump();
    }
  }
  message(m) {
    const g = this.groups[m.g];
    const known = this.put(m);
    if (!g) return this.reboot();
    if (!known && !m.event && !m.gone && m.u !== this.me) {
      const fresh = new Date(m.at) > new Date(g.last || 0);
      if (fresh) g.last = m.at;
      if (this.looking(m.g)) { chime('soft'); this.readSoon(); }
      else if (fresh) {
        g.unread++;
        const here = m.g === this.call.group && this.call.full;
        if (g.kind === 'dm' || m.urgent || m.x.includes(`@[${this.me}]`) || /(^|\s)@all\b/.test(m.x)) g.tags++;
        this.note(m, g, here);
      }
    } else if (this.looking(m.g) && m.u !== this.me && m.event) this.readSoon();
    this.bump(); this.reActivity();
    return undefined;
  }
  desktopAlert({ title, body, tag, urgent = false, open = null }) {
    showDesktopNotification({
      title,
      body,
      tag,
      urgent,
      onClick: () => { if (open) this.onOpen?.(open); },
    });
  }
  // a message for me while I am looking at something else: a notice in the app, with a sound
  // for the chat of the Holler I am in: the same notice, without the sound
  note(m, g, quiet) {
    const id = Math.random();
    const text = m.x.replace(/@\[([^\]\s]+)\]/g, (_, e) => `@${this.first(e)}`) || (m.files?.length > 1 ? `${m.files.length} files` : m.files?.[0]?.name || '');
    const notice = { id, g: m.g, m: m.id, p: m.p, from: m.u, where: g.kind === 'dm' ? '' : g.name, text };
    if (!this.onScreen(m.g)) this.notice = notice;
    clearTimeout(this.noteT); this.noteT = setTimeout(() => { if (this.notice?.id === id) { this.notice = null; this.bump(); } }, 8000);
    const isTag = m.urgent || m.x.includes(`@[${this.me}]`) || /(^|\s)@all\b/.test(m.x);
    if (!quiet) {
      chime(isTag ? 'tag' : 'message');
      const title = g.kind === 'dm' ? this.person(m.u).name : `${m.urgent ? 'Urgent: ' : ''}${this.first(m.u)} in ${g.name}`;
      this.desktopAlert({
        title,
        body: text,
        tag: g.kind === 'dm' ? m.g : m.id,
        urgent: !!m.urgent,
        open: notice,
      });
    }
  }
  // adds or updates one message in what is loaded; true if it was already there
  put(m) {
    const box = this.msgs[m.g];
    if (!box) return false;
    const swap = (a) => { const i = a.findIndex((x) => x.id === m.id); if (i < 0) return null; const b = [...a]; b[i] = { ...m, thr: m.thr || a[i].thr }; return b; };
    if (m.p) {
      const i = box.list.findIndex((x) => x.id === m.p);
      if (i < 0) return false;
      const up = box.list[i], thr = up.thr || [], had = swap(thr);
      const next = (had || [...thr, m]).filter((x) => !x.gone).sort((a, b) => new Date(a.at) - new Date(b.at));
      box.list = [...box.list]; box.list[i] = { ...up, thr: next.length ? next : undefined };
      return !!had;
    }
    const had = swap(box.list);
    box.list = (had || [...box.list, m].sort((a, b) => new Date(a.at) - new Date(b.at))).filter((x) => !x.gone || x.thr);
    return !!had;
  }

  // ── reading ──
  // the full Holler screen covers the chat behind it, unless its own chat is open
  onScreen(g) { return this.open === g && !(this.call.group && this.call.full && this.call.side !== 'chat'); }
  looking(g) { return this.onScreen(g) && document.visibilityState === 'visible' && document.hasFocus(); }
  async load(g, at) {
    const box = this.msgs[g];
    const out = await this.rpc('ws_messages_in', { p_group: g, ...(at && { p_at: at }) });
    const mine = box?.list.filter((m) => m.state) || []; // still being sent
    const ids = new Set(out.list.map((m) => m.id));
    // keep older messages that were already scrolled to, when the two runs meet
    const first = out.list[0], older = box && !at && first ? box.list.filter((m) => !m.state && new Date(m.at) < new Date(first.at)) : [];
    const meet = older.length && box.list.some((m) => ids.has(m.id));
    this.msgs = { ...this.msgs, [g]: { list: [...(meet ? older : []), ...out.list, ...mine.filter((m) => !m.p && !ids.has(m.id))], more: meet ? box.more : out.more } };
    this.bump();
  }
  async older(g) {
    const box = this.msgs[g];
    if (!box?.more || box.busy) return;
    box.busy = true;
    try {
      const out = await this.rpc('ws_messages_in', { p_group: g, p_before: box.list[0]?.at });
      const ids = new Set(box.list.map((m) => m.id));
      this.msgs = { ...this.msgs, [g]: { list: [...out.list.filter((m) => !ids.has(m.id)), ...box.list], more: out.more } };
      this.bump();
    } catch { box.busy = false; }
  }
  // the person is now looking at this group
  show(id) {
    this.open = id;
    if (this.notice?.g === id) this.notice = null;
    const g = this.groups[id];
    if (!g) return;
    if (g.unread) this.newFrom[id] = g.read; else delete this.newFrom[id];
    this.readSoon();
  }
  async read() {
    const g = this.groups[this.open];
    if (!g || !this.looking(this.open) || !this.msgs[this.open]) return;
    g.read = new Date(Date.now() + this.skew).toISOString();
    if (g.unread || g.tags || !g.opened) { g.unread = 0; g.tags = 0; g.opened = true; this.bump(); }
    this.rpc('ws_read', { p_group: g.id }).catch(() => {});
  }
  async loadActivity() { const a = await this.rpc('ws_activity').catch(() => null); if (a) { this.activity = a; this.bump(); } }
  get waiting() { return (this.activity || []).filter((x) => !x.done); }

  // ── tasks, subtasks, due logs and recurring rules ──
  async loadTasks() {
    const list = await this.rpc('ws_tasks_list').catch(() => null);
    if (list) { this.tasks = list; this.bump(); }
  }
  putTask(t) {
    if (!t?.id) return;
    if (t.archived) {
      if (this.tasks) {
        // drop archived task and any direct/nested children locally
        const drop = new Set([t.id]);
        let grow = true;
        while (grow) {
          grow = false;
          for (const x of this.tasks) if (x.p && drop.has(x.p) && !drop.has(x.id)) { drop.add(x.id); grow = true; }
        }
        this.tasks = this.tasks.filter((x) => !drop.has(x.id));
      }
      if (this.taskDetails[t.id]) { const { [t.id]: _, ...rest } = this.taskDetails; this.taskDetails = rest; }
      this.bump();
      return;
    }
    const base = this.tasks || [];
    const mine = this.allTasks || t.who?.includes(this.me) || t.inf?.includes(this.me) || t.by === this.me || (t.p && base.some((x) => x.id === t.p));
    if (!mine) {
      if (base.some((x) => x.id === t.id)) {
        this.tasks = base.filter((x) => x.id !== t.id);
        if (this.taskDetails[t.id]) { const { [t.id]: _, ...rest } = this.taskDetails; this.taskDetails = rest; }
        this.bump();
      }
      return;
    }
    const idx = base.findIndex((x) => x.id === t.id);
    const next = idx >= 0 ? base.map((x, i) => (i === idx ? t : x)) : [t, ...base];
    this.tasks = next;
    // keep parent subtask counters in sync if a subtask changed
    if (t.p) {
      const pi = this.tasks.findIndex((x) => x.id === t.p);
      if (pi >= 0) {
        const subs = this.tasks.filter((x) => x.p === t.p);
        this.tasks = this.tasks.map((x, i) => (i === pi ? { ...x, sub_total: subs.length, sub_done: subs.filter((s) => s.status === 'done').length } : x));
      }
    }
    if (this.taskDetails[t.id]) this.taskDetails = { ...this.taskDetails, [t.id]: { ...this.taskDetails[t.id], task: t } };
    this.bump();
  }
  async loadTaskDetail(id) {
    const d = await this.run(this.rpc('ws_task_detail', { p_id: id }));
    if (d) { this.taskDetails = { ...this.taskDetails, [id]: d }; this.putTask(d.task); this.markMentionSeen({ type: 'task', target: id }); }
    return d;
  }
  async saveTask(id, patch) {
    const out = await this.run(this.rpc('ws_task_save', { p_id: id || null, p: patch }));
    if (out) {
      this.putTask(out);
      if (id && this.taskDetails[id] && (patch.due !== undefined || patch.due_time !== undefined || patch.remind !== undefined)) this.loadTaskDetail(id).catch(() => {});
    }
    return out;
  }
  async deleteTask(id) {
    const ok = await this.run(this.rpc('ws_task_delete', { p_id: id }).then(() => true));
    if (ok) this.putTask({ id, archived: true });
    return ok;
  }
  async commentTask(taskId, text, reminders = []) {
    const encoded = (text || '').trim().replace(/@([A-Za-zÀ-ÿ]+(?: [A-Za-zÀ-ÿ]+)*)/g, (all, name) => {
      const p = Object.values(this.people).find((x) => x.name.toLowerCase() === name.toLowerCase());
      return p ? `@[${p.e}]` : all;
    });
    const out = await this.run(this.rpc('ws_task_comment', { p_task: taskId, p_body: encoded, p_reminders: reminders }));
    if (out) {
      const det = this.taskDetails[taskId];
      if (det) {
        const list = [...det.comments.filter((c) => c.id !== out.id), out];
        this.taskDetails = { ...this.taskDetails, [taskId]: { ...det, comments: list } };
        this.bump();
      }
      if (reminders.length) this.loadTaskDetail(taskId).catch(() => {});
    }
    return out;
  }
  async deleteReminder(taskId, id) {
    const ok = await this.run(this.rpc('ws_reminder_delete', { p_id: id }).then(() => true));
    if (ok && this.taskDetails[taskId]) {
      const det = this.taskDetails[taskId];
      this.taskDetails = { ...this.taskDetails, [taskId]: { ...det, reminders: (det.reminders || []).filter((r) => r.id !== id) } };
      this.bump();
    }
    return ok;
  }
  async deleteTaskComment(taskId, id) {
    const ok = await this.run(this.rpc('ws_task_comment_delete', { p_id: id }).then(() => true));
    if (ok && this.taskDetails[taskId]) {
      const det = this.taskDetails[taskId];
      this.taskDetails = { ...this.taskDetails, [taskId]: { ...det, comments: det.comments.filter((c) => c.id !== id) } };
      this.bump();
    }
    return ok;
  }
  async loadTaskRules() {
    const list = await this.rpc('ws_task_rules_list').catch(() => null);
    if (list) { this.taskRules = list; this.bump(); }
  }
  async saveTaskRule(id, patch) {
    const out = await this.run(this.rpc('ws_task_rule_save', { p_id: id || null, p: patch }));
    if (out) await this.loadTaskRules();
    return out;
  }
  async deleteTaskRule(id) {
    const ok = await this.run(this.rpc('ws_task_rule_delete', { p_id: id }).then(() => true));
    if (ok) await this.loadTaskRules();
    return ok;
  }
  _autoKey(scope, targetId) { return `${scope}:${targetId || 'all'}`; }
  async loadAutomations(scope = 'tasks', targetId = null) {
    if (!this.automations) this.automations = {};
    const list = await this.rpc('ws_automations_list', { p_scope: scope, p_target: targetId || null }).catch(() => null);
    if (list) { this.automations = { ...this.automations, [this._autoKey(scope, targetId)]: list }; this.bump(); }
    return list;
  }
  async saveAutomation(id, payload) {
    const out = await this.run(this.rpc('ws_automation_save', { p_id: id || null, p: payload }));
    if (out) await this.loadAutomations(out.scope, out.target_id);
    return out;
  }
  async deleteAutomation(id, scope = 'tasks', targetId = null) {
    const ok = await this.run(this.rpc('ws_automation_delete', { p_id: id }).then(() => true));
    if (ok) await this.loadAutomations(scope, targetId);
    return ok;
  }
  async loadAutomationRuns(scope = 'tasks', targetId = null, limit = 40) {
    if (!this.automationRuns) this.automationRuns = {};
    const list = await this.rpc('ws_automation_runs_list', { p_scope: scope, p_target: targetId || null, p_limit: limit }).catch(() => null);
    if (list) { this.automationRuns = { ...this.automationRuns, [this._autoKey(scope, targetId)]: list }; this.bump(); }
    return list;
  }
  async testAutomation(id, itemId = null, dry = false) {
    return this.run(this.rpc('ws_automation_test', { p_id: id, p_item_id: itemId || null, p_dry: !!dry }));
  }
  async loadDeliverables() {
    const list = await this.rpc('ws_deliverables_list').catch(() => null);
    if (list) { this.deliverables = list; this.bump(); }
  }
  putDeliverable(d) {
    if (!d?.id) return;
    if (d.archived) {
      if (this.deliverables) this.deliverables = this.deliverables.filter((x) => x.id !== d.id);
      this.bump();
      return;
    }
    const base = this.deliverables || [];
    const idx = base.findIndex((x) => x.id === d.id);
    this.deliverables = idx >= 0 ? base.map((x, i) => (i === idx ? d : x)) : [d, ...base];
    this.bump();
  }
  async saveDeliverable(id, patch) {
    const out = await this.run(this.rpc('ws_deliverable_save', { p_id: id || null, p: patch }));
    if (out) this.putDeliverable(out);
    return out;
  }
  async deleteDeliverable(id) {
    const ok = await this.run(this.rpc('ws_deliverable_delete', { p_id: id }).then(() => true));
    if (ok) this.putDeliverable({ id, archived: true });
    return ok;
  }
  async updateProjectMeta(id, patch) {
    const out = await this.run(this.rpc('ws_project_meta', { p_id: id, p: patch }));
    if (out && this.groups[id]) {
      this.groups = { ...this.groups, [id]: { ...this.groups[id], ...out } };
      this.bump();
    }
    return out;
  }
  async loadPages() {
    const list = await this.rpc('ws_pages_list').catch(() => null);
    if (list) { this.pages = list; this.bump(); }
  }
  putPage(p) {
    if (!p?.id) return;
    if (p.archived) {
      if (this.pages) {
        const drop = new Set([p.id]);
        let grow = true;
        while (grow) {
          grow = false;
          for (const x of this.pages) if (x.p && drop.has(x.p) && !drop.has(x.id)) { drop.add(x.id); grow = true; }
        }
        this.pages = this.pages.filter((x) => !drop.has(x.id));
      }
      if (this.pageDetails[p.id]) { const { [p.id]: _, ...rest } = this.pageDetails; this.pageDetails = rest; }
      this.dbs = { ...this.dbs, [p.id]: { missing: true } };
      this.bump();
      return;
    }
    const base = this.pages || [];
    const idx = base.findIndex((x) => x.id === p.id);
    const meta = { ...p };
    delete meta.html; delete meta.ydoc;
    this.pages = idx >= 0 ? base.map((x, i) => (i === idx ? { ...x, ...meta } : x)) : [meta, ...base];
    if (this.pageDetails[p.id]) this.pageDetails = { ...this.pageDetails, [p.id]: { ...this.pageDetails[p.id], page: { ...this.pageDetails[p.id].page, ...p } } };
    // Keep cached parent page children cards & crumbs in sync when a child page/database is renamed
    let detChanged = false;
    const nextDet = { ...this.pageDetails };
    for (const [pid, det] of Object.entries(this.pageDetails)) {
      let changed = false;
      let kids = det.children;
      if (Array.isArray(kids) && kids.some((k) => k.id === p.id)) {
        kids = kids.map((k) => (k.id === p.id ? { ...k, ...meta } : k));
        changed = true;
      }
      let crumbs = det.crumbs;
      if (Array.isArray(crumbs) && crumbs.some((c) => c.id === p.id && p.title && c.title !== p.title)) {
        crumbs = crumbs.map((c) => (c.id === p.id ? { ...c, title: p.title } : c));
        changed = true;
      }
      if (changed) { nextDet[pid] = { ...det, children: kids, crumbs }; detChanged = true; }
    }
    if (detChanged) this.pageDetails = nextDet;
    if (p.kind === 'database' && this.dbs[p.id]) this.dbs = { ...this.dbs, [p.id]: { ...this.dbs[p.id], db: { ...this.dbs[p.id].db, ...meta } } };
    this.bump();
  }
  savePageBody(id, html, ydoc) {
    if (!id) return Promise.resolve();
    if (!this._savingPage) this._savingPage = {};
    if (this.pageDetails[id]) {
      this.pageDetails = {
        ...this.pageDetails,
        [id]: { ...this.pageDetails[id], page: { ...this.pageDetails[id].page, html, ydoc } },
      };
    }
    const p = this.rpc('ws_page_save', { p_id: id, p: { html, ydoc } })
      .catch(() => null)
      .finally(() => { if (this._savingPage[id] === p) delete this._savingPage[id]; });
    this._savingPage[id] = p;
    return p;
  }
  putDbRow(r) {
    if (!r?.id || !r.db) return;
    const patchList = (list) => {
      if (r.archived) return list.filter((x) => x.id !== r.id);
      const i = list.findIndex((x) => x.id === r.id);
      return i >= 0 ? list.map((x, k) => (k === i ? { ...x, ...r } : x)) : [...list, r];
    };
    if (this.dbs[r.db]) this.dbs = { ...this.dbs, [r.db]: { ...this.dbs[r.db], rows: patchList(this.dbs[r.db].rows || []) } };
    if (this.pageDetails[r.db]) this.pageDetails = { ...this.pageDetails, [r.db]: { ...this.pageDetails[r.db], rows: patchList(this.pageDetails[r.db].rows || []) } };
    if (this.pageDetails[r.id]) {
      this.pageDetails = {
        ...this.pageDetails,
        [r.id]: { ...this.pageDetails[r.id], page: { ...this.pageDetails[r.id].page, title: r.title ?? this.pageDetails[r.id].page.title, props: r.props ?? this.pageDetails[r.id].page.props } },
      };
    }
    this.bump();
  }
  async loadDb(id) {
    const d = await this.rpc('ws_db_get', { p_id: id }).catch(() => null);
    if (d) { this.dbs = { ...this.dbs, [id]: d }; this.putPage(d.db); }
    else { this.dbs = { ...this.dbs, [id]: { missing: true } }; this.bump(); }
    return d;
  }
  async saveDbMeta(id, patch) {
    const out = await this.savePage(id, patch);
    if (out && this.dbs[id]) {
      this.dbs = { ...this.dbs, [id]: { ...this.dbs[id], db: { ...this.dbs[id].db, ...out } } };
      this.bump();
    }
    return out;
  }
  async saveDbRow(dbId, rowId, patch) {
    const out = await this.run(this.rpc('ws_db_row_save', { p_db: dbId, p_row: rowId || null, p: patch }));
    if (out) this.putDbRow(out);
    return out;
  }
  async deleteDbRow(dbId, rowId) {
    const ok = await this.deletePage(rowId);
    if (ok) this.putDbRow({ id: rowId, db: dbId, archived: true });
    return ok;
  }
  async loadPage(id) {
    if (this._savingPage?.[id]) await this._savingPage[id];
    const d = await this.run(this.rpc('ws_page_get', { p_id: id }));
    if (d) { this.pageDetails = { ...this.pageDetails, [id]: d }; this.putPage(d.page); }
    return d;
  }
  async savePage(id, patch) {
    const out = await this.run(this.rpc('ws_page_save', { p_id: id || null, p: patch }));
    if (out) {
      this.putPage(out);
      if (id && this.pageDetails[id] && (patch.title !== undefined || patch.p !== undefined)) this.loadPage(id).catch(() => {});
    }
    return out;
  }
  async deletePage(id) {
    const ok = await this.run(this.rpc('ws_page_delete', { p_id: id }).then(() => true));
    if (ok) this.putPage({ id, archived: true });
    return ok;
  }
  async commentPage(pageId, text) {
    const encoded = (text || '').trim().replace(/@([A-Za-zÀ-ÿ]+(?: [A-Za-zÀ-ÿ]+)*)/g, (all, name) => {
      const p = Object.values(this.people).find((x) => x.name.toLowerCase() === name.toLowerCase());
      return p ? `@[${p.e}]` : all;
    });
    const out = await this.run(this.rpc('ws_page_comment', { p_page: pageId, p_body: encoded }));
    if (out && this.pageDetails[pageId]) {
      const det = this.pageDetails[pageId];
      this.pageDetails = { ...this.pageDetails, [pageId]: { ...det, comments: [...det.comments.filter((c) => c.id !== out.id), out] } };
      this.bump();
    }
    return out;
  }
  async deletePageComment(pageId, id) {
    const ok = await this.run(this.rpc('ws_page_comment_delete', { p_id: id }).then(() => true));
    if (ok && this.pageDetails[pageId]) {
      const det = this.pageDetails[pageId];
      this.pageDetails = { ...this.pageDetails, [pageId]: { ...det, comments: det.comments.filter((c) => c.id !== id) } };
      this.bump();
    }
    return ok;
  }
  encodeTeamMentions(text) {
    const people = Object.values(this.people).sort((a, b) => b.name.length - a.name.length);
    return people.reduce((t, p) => t.replace(new RegExp(`@${esc(p.name)}(?![\\p{L}\\p{M}])`, 'gu'), () => `@[${p.e}]`), (text || '').trim());
  }
  inlineKey(type, target) { return `${type}:${target}`; }
  getInlineComments(type, target) { return this.inlineComments[this.inlineKey(type, target)] || []; }
  async loadInlineComments(type, target) {
    if (!type || !target) return [];
    const list = await this.rpc('ws_inline_comments_list', { p_type: type, p_target: String(target) }).catch(() => null);
    if (Array.isArray(list)) {
      this.inlineComments = { ...this.inlineComments, [this.inlineKey(type, target)]: list };
      this.bump();
      return list;
    }
    return [];
  }
  async addInlineComment(type, target, text, { anchor = '', kind = 'text', quote = '', parent = null } = {}) {
    const encoded = this.encodeTeamMentions(text);
    if (!encoded) return null;
    const out = await this.run(this.rpc('ws_inline_comment_add', {
      p_type: type, p_target: String(target), p_body: encoded,
      p_anchor: anchor || '', p_kind: kind || 'text', p_quote: quote || '', p_parent: parent || null,
    }));
    if (out) {
      const k = this.inlineKey(type, target);
      const cur = this.inlineComments[k] || [];
      this.inlineComments = { ...this.inlineComments, [k]: [...cur.filter((c) => c.id !== out.id), out] };
      this.bump();
    }
    return out;
  }
  async resolveInlineComment(type, target, id, resolved = true) {
    const out = await this.run(this.rpc('ws_inline_comment_resolve', { p_id: id, p_resolved: !!resolved }));
    if (out) {
      const k = this.inlineKey(type, target);
      const cur = this.inlineComments[k] || [];
      this.inlineComments = { ...this.inlineComments, [k]: cur.map((c) => (c.id === id ? out : c)) };
      this.bump();
    }
    return out;
  }
  async loadGroupInlineComments(groupId) {
    if (!groupId) return [];
    const list = await this.rpc('ws_inline_comments_group', { p_group: groupId }).catch(() => null);
    if (Array.isArray(list)) {
      const grouped = {};
      for (const c of list) {
        const k = this.inlineKey('message', c.target);
        if (!grouped[k]) grouped[k] = [];
        grouped[k].push(c);
      }
      this.inlineComments = { ...this.inlineComments, ...grouped };
      this.bump();
    }
    return list || [];
  }
  async createReminder({ remindAt, recipients = null, label = '', note = '', targetType = 'general', targetId = '' }) {
    const out = await this.run(this.rpc('ws_remind_create', {
      p_remind_at: remindAt,
      p_recipients: Array.isArray(recipients) && recipients.length ? recipients : null,
      p_label: label || '',
      p_note: note || '',
      p_target_type: targetType || 'general',
      p_target_id: targetId || '',
    }));
    return out;
  }
  mentionPing({ to, type = 'general', target = '', title = '', text = '' }) {
    if (!to || to === this.me) return Promise.resolve(null);
    return this.rpc('ws_mention_ping', {
      p_to: to,
      p_type: type || 'general',
      p_target: target ? String(target) : '',
      p_title: title || '',
      p_text: text || '',
    }).catch(() => null);
  }
  markMentionSeen({ id = null, type = null, target = null } = {}) {
    return this.rpc('ws_mention_seen', {
      p_id: id || null,
      p_type: type || null,
      p_target: target ? String(target) : null,
    }).catch(() => null);
  }
  async deleteInlineComment(type, target, id) {
    const ok = await this.run(this.rpc('ws_inline_comment_delete', { p_id: id }).then(() => true));
    if (ok) {
      const k = this.inlineKey(type, target);
      const cur = this.inlineComments[k] || [];
      this.inlineComments = { ...this.inlineComments, [k]: cur.filter((c) => c.id !== id && c.p !== id) };
      this.bump();
    }
    return ok;
  }
  async loadHq() {
    const d = await this.rpc('ws_hq_get').catch(() => null);
    if (d) {
      this.hq = d;
      if (Array.isArray(d.my_requests)) this.myRequests = d.my_requests;
      if (this.admin && Array.isArray(d.access_requests)) this.accessRequests = d.access_requests;
      this.bump();
    }
    return d;
  }
  hasSpace(id) {
    if (!id) return true;
    if (this.admin) return true;
    if (id === 'all_tasks') return !!this.allTasks || this.spaces.includes('all_tasks');
    return this.spaces.includes(id);
  }
  pendingRequest(type, key) {
    return this.myRequests.find((r) => r.type === type && r.key === key && r.status === 'pending') || null;
  }
  async requestAccess(type, key, note = '') {
    const out = await this.run(this.rpc('ws_access_request', { p_type: type, p_key: key, p_note: note }));
    if (out) {
      this.myRequests = [out, ...this.myRequests.filter((r) => r.id !== out.id)];
      this.bump();
    }
    return out;
  }
  async resolveAccessRequest(id, approve) {
    const out = await this.run(this.rpc('ws_access_resolve', { p_id: id, p_approve: !!approve }));
    if (out) {
      this.accessRequests = this.accessRequests.filter((r) => r.id !== id);
      this.bump();
      this.boot().catch(() => {});
    }
    return out;
  }
  async setSpaceAccess(email, space, allow) {
    const out = await this.run(this.rpc('ws_space_access_set', { p_email: email, p_space: space, p_allow: !!allow }));
    if (out) {
      this.teamSpaces = this.teamSpaces.map((t) => (t.email === email ? { ...t, spaces: out.spaces } : t));
      this.accessRequests = this.accessRequests.filter((r) => !(allow && r.who === email && r.type === 'space' && r.key === space));
      this.bump();
    }
    return out;
  }
  async setSpaceAccessBulk(email, spaces) {
    const out = await this.run(this.rpc('ws_space_access_bulk', { p_email: email, p_spaces: spaces }));
    if (out) {
      this.teamSpaces = this.teamSpaces.map((t) => (t.email === email ? { ...t, spaces: out.spaces } : t));
      this.accessRequests = this.accessRequests.filter((r) => !(r.who === email && r.type === 'space' && out.spaces.includes(r.key)));
      this.bump();
    }
    return out;
  }
  async createSpace({ label, desc = '', accent = '#F75115', icon = 'file-text' }) {
    const out = await this.run(this.rpc('ws_space_create', {
      p_label: label, p_desc: desc, p_accent: accent, p_icon: icon,
    }));
    if (out) {
      await this.boot().catch(() => {});
    }
    return out;
  }
  async deleteSpace(id) {
    const ok = await this.run(this.rpc('ws_space_delete', { p_id: id }).then(() => true));
    if (ok) {
      await this.boot().catch(() => {});
    }
    return ok;
  }
  async saveProjectPage(id, patch) {
    const out = await this.run(this.rpc('ws_project_page_save', { p_id: id, p: patch }));
    if (out && this.groups[id]) {
      this.groups = { ...this.groups, [id]: { ...this.groups[id], ...out } };
      this.bump();
    }
    return out;
  }
  async saveHqProfile(patch) {
    const out = await this.run(this.rpc('ws_hq_profile_save', { p: patch }));
    if (out) {
      this.hq = { ...(this.hq || {}), profile: out };
      this.bump();
    }
    return out;
  }
  async saveAnnouncement(id, patch) {
    const out = await this.run(this.rpc('ws_hq_announce', { p_id: id || null, p: patch }));
    if (out) await this.loadHq();
    return out;
  }
  async deleteAnnouncement(id) {
    const ok = await this.run(this.rpc('ws_hq_announce_delete', { p_id: id }).then(() => true));
    if (ok) await this.loadHq();
    return ok;
  }
  get myOpenTasks() {
    const all = this.tasks || [];
    const tagged = all.filter((t) => t.who?.includes(this.me) || t.inf?.includes(this.me));
    const taggedIds = new Set(tagged.map((t) => t.id));
    return tagged.filter((t) => t.status !== 'done' && (!t.p || !taggedIds.has(t.p)));
  }

  // ── goal tracker (Vernacular 2027, assigned & strictly private personal goals) ──
  async loadGoals(cycle = null) {
    const list = await this.rpc('ws_goals_list', cycle ? { p_cycle: cycle } : {}).catch(() => null);
    if (Array.isArray(list)) { this.goals = list; this.bump(); }
    return list;
  }
  putGoal(g) {
    if (!g?.id) return;
    if (g.archived) {
      if (this.goals) this.goals = this.goals.filter((x) => x.id !== g.id);
      if (this.goalDetails[g.id]) { const { [g.id]: _, ...rest } = this.goalDetails; this.goalDetails = rest; }
      this.bump();
      return;
    }
    const base = this.goals || [];
    const idx = base.findIndex((x) => x.id === g.id);
    this.goals = idx >= 0 ? base.map((x, i) => (i === idx ? g : x)) : [g, ...base];
    if (this.goalDetails[g.id]) {
      this.goalDetails = { ...this.goalDetails, [g.id]: { ...this.goalDetails[g.id], goal: g } };
    }
    this.bump();
  }
  async loadGoalDetail(id) {
    const d = await this.run(this.rpc('ws_goal_get', { p_id: id }));
    if (d) {
      this.goalDetails = { ...this.goalDetails, [id]: d };
      if (d.goal) this.putGoal(d.goal);
      this.markMentionSeen({ type: 'goal', target: id });
    }
    return d;
  }
  async saveGoal(id, patch) {
    const out = await this.run(this.rpc('ws_goal_save', { p_id: id || null, p: patch }));
    if (out) {
      this.putGoal(out);
      if (out.parent && this.goalDetails[out.parent]) this.loadGoalDetail(out.parent).catch(() => {});
    }
    return out;
  }
  async checkinGoal(goalId, { status, value, note } = {}) {
    const encoded = (note || '').trim().replace(/@([A-Za-zÀ-ÿ]+(?: [A-Za-zÀ-ÿ]+)*)/g, (all, name) => {
      const p = Object.values(this.people).find((x) => x.name.toLowerCase() === name.toLowerCase());
      return p ? `@[${p.e}]` : all;
    });
    const out = await this.run(this.rpc('ws_goal_checkin', {
      p_goal: goalId,
      p_status: status || null,
      p_value: value === '' || value === undefined || value === null ? null : Number(value),
      p_note: encoded,
    }));
    if (out?.goal) {
      this.putGoal(out.goal);
      const det = this.goalDetails[goalId];
      if (det && out.checkin) {
        const list = [out.checkin, ...(det.checkins || []).filter((c) => c.id !== out.checkin.id)];
        this.goalDetails = { ...this.goalDetails, [goalId]: { ...det, goal: out.goal, checkins: list } };
        this.bump();
      }
      if (out.goal.parent && this.goalDetails[out.goal.parent]) this.loadGoalDetail(out.goal.parent).catch(() => {});
    }
    return out;
  }
  async deleteGoalCheckin(goalId, id) {
    const ok = await this.run(this.rpc('ws_goal_checkin_delete', { p_id: id }).then(() => true));
    if (ok && this.goalDetails[goalId]) {
      const det = this.goalDetails[goalId];
      this.goalDetails = { ...this.goalDetails, [goalId]: { ...det, checkins: (det.checkins || []).filter((c) => c.id !== id) } };
      this.bump();
    }
    return ok;
  }
  async deleteGoal(id) {
    const prev = (this.goals || []).find((g) => g.id === id);
    const ok = await this.run(this.rpc('ws_goal_delete', { p_id: id }).then(() => true));
    if (ok) {
      this.putGoal({ id, archived: true });
      if (prev?.parent && this.goalDetails[prev.parent]) this.loadGoalDetail(prev.parent).catch(() => {});
    }
    return ok;
  }
  get myActiveGoals() {
    return (this.goals || []).filter((g) => g.status !== 'achieved' && (g.kind === 'personal' || (g.kind === 'assigned' && g.owner === this.me)));
  }

  // ── scheduled hollers & integrations (Google Calendar / .ics / webhooks) ──
  async loadScheduledHollers() {
    const list = await this.rpc('ws_hollers_scheduled_list').catch(() => null);
    if (Array.isArray(list)) { this.scheduledHollers = list; this.bump(); }
    return list;
  }
  async saveScheduledHoller(id, patch) {
    const out = await this.run(this.rpc('ws_holler_schedule_save', { p_id: id || null, p: patch }));
    if (out) {
      this.scheduledHollers = [...(this.scheduledHollers || []).filter((h) => h.id !== out.id), out].sort((a, b) => new Date(a.starts_at) - new Date(b.starts_at));
      this.bump();
    }
    return out;
  }
  async cancelScheduledHoller(id) {
    const ok = await this.run(this.rpc('ws_holler_schedule_cancel', { p_id: id }).then(() => true));
    if (ok) {
      this.scheduledHollers = (this.scheduledHollers || []).filter((h) => h.id !== id);
      this.bump();
    }
    return ok;
  }
  async joinScheduledHoller(code) {
    const out = await this.run(this.rpc('ws_holler_schedule_join', { p_code: code }));
    if (out?.group) {
      this.groups = { ...this.groups, [out.group.id]: out.group };
      this.bump();
      await this.call.join(out.group);
    }
    return out;
  }
  async loadIntegrations() {
    const out = await this.rpc('ws_integrations_list').catch(() => null);
    if (out) { this.integrations = out; this.bump(); }
    return out;
  }
  async saveIntegration(provider, config = {}, label = '', status = 'connected', workspace = false) {
    const out = await this.run(this.rpc('ws_integration_save', {
      p_provider: provider, p_config: config, p_label: label, p_status: status, p_workspace: !!workspace,
    }));
    if (out) { await this.loadIntegrations(); }
    return out;
  }
  async disconnectIntegration(provider, workspace = false) {
    const ok = await this.run(this.rpc('ws_integration_disconnect', { p_provider: provider, p_workspace: !!workspace }).then(() => true));
    if (ok) await this.loadIntegrations();
    return ok;
  }
  async syncToGoogleCalendar(payload) {
    const res = await this.api.gcalSyncEvent?.(payload).catch(() => ({ synced: false }));
    if (res?.synced && res.eventId) {
      if (payload.hollerId) await this.rpc('ws_holler_schedule_cal_link', { p_id: payload.hollerId, p_event_id: res.eventId }).catch(() => {});
      if (payload.taskId) await this.rpc('ws_task_cal_link', { p_id: payload.taskId, p_event_id: res.eventId }).catch(() => {});
    }
    return res || { synced: false };
  }

  // ── people and groups ──
  person(e) { return this.people[e] || { e, name: e.split('@')[0], job: '', phone: '', about: '', status: 'off', n: 9 }; }
  first(e) { return this.person(e).name.split(' ')[0]; }
  get mine() { return this.person(this.me); }
  get team() { return Object.values(this.people).filter((p) => p.active); }
  other(g) { return this.person(g.who.find((x) => x.e !== this.me)?.e || this.me); }
  title(g) { return g.kind === 'dm' ? this.other(g).name : g.name; }
  role(g, e) { const r = g.who.find((x) => x.e === e); return g.auto || g.kind === 'dm' || g.kind === 'holler' || !r ? this.person(e).job : r.role || 'Choosing a role'; }
  joining(g) { return g.kind !== 'dm' && !g.auto && !g.closed && !g.who.find((x) => x.e === this.me)?.role; }
  dms() { return Object.values(this.groups).filter((g) => g.kind === 'dm').sort((a, b) => new Date(b.last || b.at) - new Date(a.last || a.at)); }
  shared(e) { return Object.values(this.groups).filter((g) => g.kind !== 'dm' && !g.closed && g.who.some((x) => x.e === e)); }
  async dm(e) {
    const had = this.dms().find((g) => this.other(g).e === e);
    if (had) return had.id;
    const id = await this.run(this.rpc('ws_dm', { p_email: e }));
    if (id) await this.boot().catch(() => {});
    return id;
  }

  // ── writing ──
  // tags are typed as names and kept as @[email]
  encode(text, g) {
    const who = g.who.map((x) => this.person(x.e)).sort((a, b) => b.name.length - a.name.length);
    return who.reduce((t, p) => t.replace(new RegExp(`@${esc(p.name)}(?![\\p{L}\\p{M}])`, 'gu'), () => `@[${p.e}]`), text);
  }
  decode(text) {
    return (text || '').replace(/@\[([^\]\s]+)\]/g, (_, e) => `@${this.person(e).name}`);
  }
  async edit(m, g, text) {
    const body = this.encode(text.trim(), g);
    if (body === m.x) return m;
    const out = await this.run(this.rpc('ws_edit', { p_id: m.id, p_body: body }));
    if (out) { this.put(out); this.bump(); this.reActivity(); }
    return out;
  }
  send(g, text, { parent = null, files = [], urgent = false, replyTo = null, poll = null } = {}) {
    const m = {
      id: crypto.randomUUID(), g: g.id, p: parent, u: this.me,
      at: new Date(Date.now() + this.skew).toISOString(),
      x: this.encode(text.trim(), g),
      files: files.length ? files : undefined,
      ...(urgent && { urgent, seen: [] }),
      ...(replyTo && { reply_to: { id: replyTo.id, u: replyTo.u, x: (replyTo.x || '').slice(0, 220), gone: !!replyTo.gone, files_n: replyTo.files?.length || 0 } }),
      ...(poll && { poll: { question: poll.question, multi: !!poll.multi, closed: false, options: poll.options.filter(Boolean).map((t, i) => ({ id: `opt_${i + 1}`, text: t, votes: [] })) } }),
      state: 'sending',
    };
    this.put(m); this.bump();
    return this.post(m);
  }
  async post(m) {
    this.put({ ...m, state: 'sending' }); this.bump();
    // three tries with the same id, so it can never appear twice
    for (let i = 0; ; i++) {
      try {
        const out = await this.rpc('ws_send', {
          p_id: m.id, p_group: m.g, p_body: m.x, p_parent: m.p,
          p_files: m.files || [], p_urgent: !!m.urgent,
          p_reply_to: m.reply_to?.id || null,
          p_poll: m.poll ? { question: m.poll.question, multi: !!m.poll.multi, options: m.poll.options.map((o) => o.text) } : null,
        });
        this.put(out); this.bump(); this.reActivity();
        return out;
      } catch (e) {
        if (e.ours || i === 2) { this.put({ ...m, state: 'failed', why: e.ours ? e.message : '' }); this.bump(); return false; }
        await wait(1500 * (i + 1));
      }
    }
  }
  sendTyping(groupId) {
    if (!groupId) return;
    const last = this.typingSent[groupId] || 0;
    if (Date.now() - last < 2500) return;
    this.typingSent[groupId] = Date.now();
    this.rpc('ws_typing', { p_group: groupId }).catch(() => {});
  }
  async pinMessage(id, pin = true) {
    const out = await this.run(this.rpc('ws_message_pin', { p_id: id, p_pin: !!pin }));
    if (out) { this.put(out); this.say(pin ? 'Message pinned' : 'Unpinned'); this.bump(); }
    return out;
  }
  async loadPins(groupId) {
    const list = await this.rpc('ws_group_pins', { p_group: groupId }).catch(() => null);
    if (Array.isArray(list)) { this.pinsByGroup = { ...this.pinsByGroup, [groupId]: list }; this.bump(); }
    return list;
  }
  async votePoll(msgId, optionId) {
    const out = await this.run(this.rpc('ws_poll_vote', { p_message: msgId, p_option: optionId }));
    if (out) { this.put(out); this.bump(); }
    return out;
  }
  async closePoll(msgId, closed = true) {
    const out = await this.run(this.rpc('ws_poll_close', { p_message: msgId, p_closed: !!closed }));
    if (out) { this.put(out); this.say(closed ? 'Poll closed' : 'Poll reopened'); this.bump(); }
    return out;
  }
  async forwardMessage(msgId, toGroupId, note = '') {
    const out = await this.run(this.rpc('ws_message_forward', { p_message: msgId, p_to_group: toGroupId, p_note: note }));
    if (out) { this.say('Message forwarded'); this.bump(); }
    return out;
  }
  async toggleSaveMessage(msgId, save = null, note = '') {
    const want = save === null ? !this.savedIds.has(msgId) : !!save;
    const out = await this.run(this.rpc('ws_message_save', { p_message: msgId, p_save: want, p_note: note }));
    if (out) {
      const next = new Set(this.savedIds);
      if (want) next.add(msgId); else next.delete(msgId);
      this.savedIds = next;
      this.say(want ? 'Saved for later' : 'Removed from Saved');
      this.loadSavedMessages().catch(() => {});
      this.bump();
    }
    return out;
  }
  async loadSavedMessages() {
    const list = await this.rpc('ws_saved_messages_list').catch(() => null);
    if (Array.isArray(list)) {
      this.savedMessages = list;
      this.savedIds = new Set(list.map((x) => x.id));
      this.bump();
    }
    return list;
  }
  async scheduleMessage(g, text, sendAt, { parent = null, replyTo = null, files = [], urgent = false } = {}) {
    const out = await this.run(this.rpc('ws_schedule_send', {
      p_group: g.id, p_body: this.encode(text.trim(), g), p_send_at: sendAt,
      p_parent: parent || null, p_reply_to: replyTo?.id || null, p_files: files || [], p_urgent: !!urgent,
    }));
    if (out) {
      this.scheduledMessages = [...(this.scheduledMessages || []).filter((x) => x.id !== out.id), out].sort((a, b) => new Date(a.send_at) - new Date(b.send_at));
      this.say('Message scheduled');
      this.bump();
    }
    return out;
  }
  async loadScheduledMessages(groupId = null) {
    const list = await this.rpc('ws_scheduled_messages_list', { p_group: groupId }).catch(() => null);
    if (Array.isArray(list)) { this.scheduledMessages = list; this.bump(); }
    return list;
  }
  async cancelScheduledMessage(id) {
    const ok = await this.run(this.rpc('ws_scheduled_message_cancel', { p_id: id }).then(() => true));
    if (ok) { this.scheduledMessages = (this.scheduledMessages || []).filter((x) => x.id !== id); this.say('Scheduled message cancelled'); this.bump(); }
    return ok;
  }
  async sendScheduledNow(id) {
    const out = await this.run(this.rpc('ws_scheduled_message_send_now', { p_id: id }));
    if (out) { this.scheduledMessages = (this.scheduledMessages || []).filter((x) => x.id !== id); this.put(out); this.say('Sent now'); this.bump(); }
    return out;
  }
  async loadBookmarks(groupId) {
    const list = await this.rpc('ws_bookmarks_list', { p_group: groupId }).catch(() => null);
    if (Array.isArray(list)) { this.bookmarksByGroup = { ...this.bookmarksByGroup, [groupId]: list }; this.bump(); }
    return list;
  }
  async saveBookmark(groupId, title, url, kind = 'link') {
    const out = await this.run(this.rpc('ws_bookmark_save', { p_group: groupId, p_title: title, p_url: url, p_kind: kind }));
    if (out) {
      this.bookmarksByGroup = { ...this.bookmarksByGroup, [groupId]: [...(this.bookmarksByGroup[groupId] || []), out] };
      this.say('Bookmark added');
      this.bump();
    }
    return out;
  }
  async deleteBookmark(groupId, id) {
    const ok = await this.run(this.rpc('ws_bookmark_delete', { p_id: id }).then(() => true));
    if (ok) {
      this.bookmarksByGroup = { ...this.bookmarksByGroup, [groupId]: (this.bookmarksByGroup[groupId] || []).filter((b) => b.id !== id) };
      this.bump();
    }
    return ok;
  }
  searchGroup(groupId, q = '', filter = 'all', author = null) {
    return this.rpc('ws_group_search', { p_group: groupId, p_q: q, p_filter: filter, p_author: author || null }).catch(() => []);
  }
  startRing(d) {
    if (d.group && !this.groups[d.g]) {
      this.groups = { ...this.groups, [d.g]: d.group };
    }
    clearTimeout(this.ringStopT);
    const id = Math.random();
    this.ring = { ...d, id, muted: false };
    startHollerRing();
    const g = this.groups[d.g] || d.group;
    const caller = this.person(d.by)?.name || this.first(d.by) || 'Someone';
    const where = g?.kind === 'dm' ? 'Direct Holler' : g?.name ? `In ${g.name}` : 'Incoming Holler';
    showRingNotification({ caller, where, groupId: d.g });
    this.ringStopT = setTimeout(() => {
      if (this.ring?.id === id) this.declineRing(d.g, false);
    }, 45e3);
    this.bump();
  }
  declineRing(groupId, declined = true) {
    this.clearRing();
    if (groupId) this.rpc('ws_holler_decline', { p_group: groupId, p_declined: declined }).catch(() => {});
  }
  muteRing() {
    stopHollerRing();
    if (this.ring) {
      this.ring = { ...this.ring, muted: true };
      this.bump();
    }
  }
  clearRing() {
    clearTimeout(this.ringStopT);
    this.ringStopT = null;
    stopHollerRing();
    if (this.ring) {
      this.ring = null;
      this.bump();
    }
  }
  async ringAllInHoller(groupId) {
    const n = await this.run(this.rpc('ws_holler_ring_all', { p_group: groupId }));
    if (typeof n === 'number') {
      const g = this.groups[groupId];
      if (g) {
        const here = new Set(this.call.here || []);
        const asked = g.who.map((x) => x.e).filter((e) => e !== this.me && !here.has(e));
        this.call.asked = [...new Set([...this.call.asked, ...asked])];
      }
      this.say(n > 0 ? `Ringing ${n} ${n === 1 ? 'person' : 'people'}…` : 'Everyone in this group is already here');
      this.bump();
    }
    return n;
  }
  async inviteToHoller(groupId, email) {
    const out = await this.run(this.rpc('ws_holler_invite_member', { p_group: groupId, p_email: email }));
    if (out?.group) {
      this.groups = { ...this.groups, [out.group.id]: out.group };
      if (out.upgraded) {
        await this.call.join(out.group);
        this.say(`Added ${this.first(email)} — moved to a group Holler`);
      } else {
        this.call.asked = [...new Set([...this.call.asked, email])];
        this.say(`Calling ${this.first(email)} into the Holler`);
      }
      this.bump();
    }
    return out;
  }
  async saveHollerNotes(payload) {
    const out = await this.run(this.rpc('ws_holler_save_notes', {
      p_group: payload.group,
      p_title: payload.title,
      p_notes: payload.notes || '',
      p_transcript: payload.transcript || '',
      p_recording: payload.recording || null,
      p_duration_secs: payload.durationSecs || 0,
      p_attendees: payload.attendees || [],
    }));
    if (out?.page) {
      this.putPage(out.page);
      this.say('Saved to Meeting Notes');
      this.bump();
    }
    return out;
  }
  getHollerGuestLink(groupId) {
    return this.rpc('ws_holler_guest_link', { p_group: groupId }).catch(() => null);
  }
  async loadMsgReminders() {
    const list = await this.rpc('ws_message_reminders_list').catch(() => null);
    if (Array.isArray(list)) { this.msgReminders = list; this.bump(); }
    return list;
  }
  async remindMessage(msgId, remindAt, recipients = null, label = '', note = '') {
    const out = await this.run(this.rpc('ws_message_remind', {
      p_message: msgId,
      p_remind_at: remindAt,
      p_recipients: Array.isArray(recipients) && recipients.length ? recipients : null,
      p_label: label || '',
      p_note: note || '',
    }));
    if (Array.isArray(out) && out.length) {
      const ids = new Set(out.map((x) => x.id));
      this.msgReminders = [...this.msgReminders.filter((x) => !ids.has(x.id)), ...out].sort((a, b) => new Date(a.at) - new Date(b.at));
      this.bump();
    }
    return out;
  }
  async deleteMsgReminder(id) {
    const ok = await this.run(this.rpc('ws_reminder_delete', { p_id: id }).then(() => true));
    if (ok) {
      this.msgReminders = this.msgReminders.filter((r) => r.id !== id);
      this.bump();
    }
    return ok;
  }
  discard(m) { this.put({ ...m, gone: true, state: undefined }); this.bump(); }
  react(m, e) { return this.run(this.rpc('ws_react', { p_id: m.id, p_emoji: e })); }
  async finish(x, on) {
    this.activity = this.activity.map((a) => (a.id === x.id ? { ...a, done: on ? (x.kind === 'urgent' ? 'Seen' : 'Marked done') : null } : a)); this.bump();
    await this.run(x.kind === 'urgent' ? this.rpc('ws_got', { p_id: x.id }) : this.rpc('ws_mark_done', { p_id: x.id, p_on: on }));
    this.reActivity();
  }
  async status(s, site = false) {
    this.manualOff = (s === 'off');
    const p = this.mine, now = new Date().toISOString();
    this.people = { ...this.people, [this.me]: { ...p, status: s, site, since: now, day: s !== 'off' ? (p.day && new Date(p.day).toDateString() === new Date().toDateString() ? p.day : now) : p.day, back: null, leave: null } };
    this.bump();
    await this.run(this.rpc('ws_status', { p_status: s, p_site: site }));
  }
}
