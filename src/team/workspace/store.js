// Everything the workspace knows, kept in one place and updated live.
// Components read from it with useStore() and redraw when it changes.
import { Call } from './call.js';
import { alertState, chime } from './alerts.js';

const PHOTOS = 'vws-photos';
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const later = (fn, ms) => { let t; return () => { clearTimeout(t); t = setTimeout(fn, ms); }; };
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export class Store {
  constructor(api) {
    this.api = api; this.me = api.me;
    this.ready = false; this.error = ''; this.online = true;
    this.people = {}; this.groups = {}; this.msgs = {}; this.hollers = {}; this.reach = []; this.activity = null;
    this.tasks = null; this.taskDetails = {}; this.taskRules = null; this.deliverables = null;
    this.pages = null; this.pageDetails = {}; this.dbs = {}; this.hq = null;
    this.spaces = []; this.myRequests = []; this.accessRequests = []; this.teamSpaces = [];
    this.drafts = {}; this.newFrom = {}; this.toast = null; this.ring = null; this.skew = 0;
    this.open = null; // the group on screen
    this.v = 0; this.subs = new Set();
    this.subscribe = (f) => { this.subs.add(f); return () => this.subs.delete(f); };
    this.version = () => this.v;
    try { this.photos = JSON.parse(localStorage.getItem(PHOTOS)) || {}; } catch { this.photos = {}; }
    this.reboot = later(() => this.boot().catch((e) => { if (this.out(e) && this.ready) { this.ready = false; this.call.leave(true); this.ring = null; this.bump(); this.retry(); } }), 150);
    this.reActivity = later(() => this.loadActivity(), 350);
    this.readSoon = later(() => this.read(), 400);
    this.call = new Call(this);
  }

  bump() { this.v++; this.subs.forEach((f) => f()); }
  say(text) { this.toast = { text, id: Math.random() }; this.bump(); clearTimeout(this.sayT); this.sayT = setTimeout(() => { this.toast = null; this.bump(); }, 2600); }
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
    this.seen = () => { if (document.visibilityState === 'visible') { if (Date.now() - (this.last || 0) > 60e3) this.catchUp(); this.beat(); this.readSoon(); } };
    this.touch = () => { this.touched = Date.now(); };
    document.addEventListener('visibilitychange', this.seen); window.addEventListener('focus', this.seen); window.addEventListener('online', this.seen);
    window.addEventListener('pointerdown', this.touch); window.addEventListener('keydown', this.touch);
    this.touched = Date.now();
    this.beatT = setInterval(() => this.beat(), 5 * 60e3);
    // without a live connection, look every 20 seconds instead
    this.pollT = setInterval(() => { if (!this.online && document.visibilityState === 'visible') this.catchUp(); }, 20e3);
    this.minT = setInterval(() => this.bump(), 60e3);
  }
  stop() {
    this.stopped = true; this.chan?.close(); this.call.leave(true);
    [this.beatT, this.pollT, this.minT, this.downT].forEach(clearInterval);
    document.removeEventListener('visibilitychange', this.seen); window.removeEventListener('focus', this.seen); window.removeEventListener('online', this.seen);
    window.removeEventListener('pointerdown', this.touch); window.removeEventListener('keydown', this.touch);
  }
  async retry() { for (let i = 1; !this.ready && !this.stopped; i++) { await wait(Math.min(20, i * 3) * 1000); if (!this.ready) await this.boot().catch(() => {}); } }
  // an admin switched the workspace off for this person
  out(e) { if (/do not have access|not on the team/.test(e.message)) this.denied = true; return this.denied; }
  beat() { if (document.visibilityState === 'visible' && Date.now() - this.touched < 6 * 60e3) this.rpc('ws_beat').catch(() => {}); }
  catchUp() { this.last = Date.now(); this.reboot(); if (this.open && this.msgs[this.open]) this.load(this.open).catch(() => {}); }

  async boot() {
    const b = await this.rpc('ws_boot');
    this.last = Date.now(); this.skew = new Date(b.now) - Date.now();
    this.manager = b.manager; this.admin = b.admin; this.allTasks = !!b.all_tasks; this.history = b.history; this.pushKey = b.push;
    this.spaces = Array.isArray(b.spaces) ? b.spaces : [];
    this.myRequests = Array.isArray(b.my_requests) ? b.my_requests : [];
    this.accessRequests = Array.isArray(b.access_requests) ? b.access_requests : [];
    this.teamSpaces = Array.isArray(b.team_spaces) ? b.team_spaces : [];
    this.people = Object.fromEntries(b.people.map((p) => [p.e, p]));
    this.groups = Object.fromEntries(b.groups.map((g) => [g.id, g]));
    this.hollers = b.hollers; this.reach = b.reach;
    for (const k in this.msgs) if (!this.groups[k]) delete this.msgs[k];
    if (this.call.group && !this.groups[this.call.group]) this.call.leave();
    this.ready = true; this.denied = false; this.error = ''; this.bump();
    this.reActivity(); this.loadPhotos(); this.loadTasks(); this.loadDeliverables(); this.loadPages();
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
    else if (event === 'message') this.message(d);
    else if (event === 'reach') {
      this.reach = [...this.reach.filter((r) => r.id !== d.id), ...(d.state === 'dropped' ? [] : [d])]; this.bump();
    } else if (event === 'holler') {
      if (d.who.length) this.hollers = { ...this.hollers, [d.g]: d.who }; else { const { [d.g]: _, ...rest } = this.hollers; this.hollers = rest; }
      if (this.ring?.g === d.g && !d.who.length) this.ring = null;
      this.call.roster(d.g); this.bump();
    } else if (event === 'ring') {
      if (this.call.group === d.g) return;
      this.ring = { ...d, id: Math.random() }; this.bump();
      const id = this.ring.id; setTimeout(() => { if (this.ring?.id === id) { this.ring = null; this.bump(); } }, 40e3);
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
        this.notice = { id, page: d.id, from: d.by, where: d.title || 'Page comment', text: d.text };
        clearTimeout(this.noteT); this.noteT = setTimeout(() => { if (this.notice?.id === id) { this.notice = null; this.bump(); } }, 9000);
        if (document.hasFocus() || alertState() !== 'on') chime();
        this.bump();
      }
    } else if (event === 'hq') {
      this.loadHq();
    } else if (event === 'access_request') {
      if (this.admin) {
        this.accessRequests = [d, ...this.accessRequests.filter((r) => r.id !== d.id)];
        const id = Math.random();
        this.notice = { id, hq: true, from: d.who, where: 'Access request', text: `Asked for access to ${d.label}${d.note ? ` — ${d.note}` : ''}` };
        clearTimeout(this.noteT); this.noteT = setTimeout(() => { if (this.notice?.id === id) { this.notice = null; this.bump(); } }, 10000);
        if (document.hasFocus() || alertState() !== 'on') chime();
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
        this.notice = { id, task: d.id, from: d.by, where: d.kind === 'comment' ? 'Task comment' : 'Assigned task', text: d.text ? `${d.title}: ${d.text}` : d.title };
        clearTimeout(this.noteT); this.noteT = setTimeout(() => { if (this.notice?.id === id) { this.notice = null; this.bump(); } }, 8000);
        if (document.hasFocus() || alertState() !== 'on') chime();
        this.bump();
      }
    } else if (event === 'reminder_ping') {
      const id = Math.random();
      this.notice = { id, task: d.task, from: d.by || this.me, where: 'Reminder', text: d.kind === 'comment' && d.note ? `${d.title} — ${d.note}` : `${d.title}${d.label ? ` · ${d.label}` : ''}` };
      clearTimeout(this.noteT); this.noteT = setTimeout(() => { if (this.notice?.id === id) { this.notice = null; this.bump(); } }, 12000);
      if (document.hasFocus() || alertState() !== 'on') chime();
      this.bump();
    } else if (event === 'auto_ping') {
      const id = Math.random();
      this.notice = {
        id,
        ...(d.scope === 'tasks' && d.item ? { task: d.item } : d.target ? { page: d.target } : { hq: true }),
        from: d.by || this.me,
        where: d.name || 'Automation',
        text: d.text || d.title || 'Automated update',
      };
      clearTimeout(this.noteT); this.noteT = setTimeout(() => { if (this.notice?.id === id) { this.notice = null; this.bump(); } }, 10000);
      if (document.hasFocus() || alertState() !== 'on') chime();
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
      if (this.looking(m.g)) this.readSoon();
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
  // a message for me while I am looking at something else: a notice in the app, with a sound
  // for the chat of the Holler I am in: the same notice, without the sound
  note(m, g, quiet) {
    const id = Math.random();
    if (!this.onScreen(m.g)) this.notice = { id, g: m.g, m: m.id, p: m.p, from: m.u, where: g.kind === 'dm' ? '' : g.name, text: m.x.replace(/@\[([^\]\s]+)\]/g, (_, e) => `@${this.first(e)}`) || (m.files?.length > 1 ? `${m.files.length} files` : m.files?.[0]?.name || '') };
    clearTimeout(this.noteT); this.noteT = setTimeout(() => { if (this.notice?.id === id) { this.notice = null; this.bump(); } }, 8000);
    // the phone or computer's own alert already makes a sound when the app is in the background
    if (!quiet && (document.hasFocus() || alertState() !== 'on')) chime();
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
    if (d) { this.taskDetails = { ...this.taskDetails, [id]: d }; this.putTask(d.task); }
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
    return (this.tasks || []).filter((t) => !t.p && t.status !== 'done' && (t.who?.includes(this.me) || t.inf?.includes(this.me)));
  }

  // ── people and groups ──
  person(e) { return this.people[e] || { e, name: e.split('@')[0], job: '', phone: '', about: '', status: 'off', n: 9 }; }
  first(e) { return this.person(e).name.split(' ')[0]; }
  get mine() { return this.person(this.me); }
  get team() { return Object.values(this.people).filter((p) => p.active); }
  other(g) { return this.person(g.who.find((x) => x.e !== this.me)?.e || this.me); }
  title(g) { return g.kind === 'dm' ? this.other(g).name : g.name; }
  role(g, e) { const r = g.who.find((x) => x.e === e); return g.auto || !r ? this.person(e).job : r.role || 'Choosing a role'; }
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
  send(g, text, { parent = null, files = [], urgent = false } = {}) {
    const m = { id: crypto.randomUUID(), g: g.id, p: parent, u: this.me, at: new Date(Date.now() + this.skew).toISOString(), x: this.encode(text.trim(), g), files: files.length ? files : undefined, ...(urgent && { urgent, seen: [] }), state: 'sending' };
    this.put(m); this.bump();
    return this.post(m);
  }
  async post(m) {
    this.put({ ...m, state: 'sending' }); this.bump();
    // three tries with the same id, so it can never appear twice
    for (let i = 0; ; i++) {
      try {
        const out = await this.rpc('ws_send', { p_id: m.id, p_group: m.g, p_body: m.x, p_parent: m.p, p_files: m.files || [], p_urgent: !!m.urgent });
        this.put(out); this.bump(); this.reActivity();
        return true;
      } catch (e) {
        if (e.ours || i === 2) { this.put({ ...m, state: 'failed', why: e.ours ? e.message : '' }); this.bump(); return false; }
        await wait(1500 * (i + 1));
      }
    }
  }
  discard(m) { this.put({ ...m, gone: true, state: undefined }); this.bump(); }
  react(m, e) { return this.run(this.rpc('ws_react', { p_id: m.id, p_emoji: e })); }
  async finish(x, on) {
    this.activity = this.activity.map((a) => (a.id === x.id ? { ...a, done: on ? (x.kind === 'urgent' ? 'Seen' : 'Marked done') : null } : a)); this.bump();
    await this.run(x.kind === 'urgent' ? this.rpc('ws_got', { p_id: x.id }) : this.rpc('ws_mark_done', { p_id: x.id, p_on: on }));
    this.reActivity();
  }
  async status(s, site = false) {
    const p = this.mine, now = new Date().toISOString();
    this.people = { ...this.people, [this.me]: { ...p, status: s, site, since: now, day: s !== 'off' ? (p.day && new Date(p.day).toDateString() === new Date().toDateString() ? p.day : now) : p.day, back: null, leave: null } };
    this.bump();
    await this.run(this.rpc('ws_status', { p_status: s, p_site: site }));
  }
}
