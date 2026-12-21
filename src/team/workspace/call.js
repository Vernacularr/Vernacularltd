// A Holler: voice, cameras and screen sharing, straight between the people in it (WebRTC).
// The private channel holler:<group> is only used to introduce people to each other. Sound and pictures never go through it.
// Of each pair, the one whose email comes first makes the offer, so two offers can never collide.
const LINES = ['mic', 'cam', 'screen'];
const speaks = 0.018; // how loud counts as talking

export class Call {
  constructor(store) { this.store = store; this.reset(); }
  reset() {
    this.group = null; this.peers = new Map(); this.mic = true; this.camOn = false; this.sharing = false; this.back = false;
    this.talk = null; this.asked = []; this.full = false; this.side = null; this.sound = false; this.from = 0; this.by = null;
    this.tracks = {}; this.missing = new Map(); this.tries = new Map(); this.sid = null; this.noMic = false; this.devices = { mic: '', speaker: '', cam: '' };
  }
  bump() { this.store.bump(); }
  get here() { // everyone in it, me first
    const who = (this.store.hollers[this.group] || []).map((x) => x.e).filter((e) => e !== this.store.me);
    return [this.store.me, ...who];
  }
  peer(e) { return this.peers.get(e); }
  muted(e) { return e === this.store.me ? !this.mic : this.peers.get(e)?.state.mic === false; }
  stream(e, kind) { // the picture to show for someone, if they have one on
    if (e === this.store.me) return kind === 'cam' ? (this.camOn && this.local?.cam) : (this.sharing && this.local?.screen);
    const p = this.peers.get(e);
    return p && p.state[kind] ? p.streams[kind] : null;
  }
  get sharer() { return this.sharing ? this.store.me : [...this.peers].find(([, p]) => p.state.screen)?.[0] || null; }

  // ── joining and leaving ──
  async join(g) {
    if (this.group === g.id) { this.full = true; this.bump(); return; }
    if (!window.RTCPeerConnection || !navigator.mediaDevices) { this.store.say('This browser can’t join a Holler. Try Chrome, Edge or Safari.'); return; }
    if (this.group) await this.leave();
    const live = this.store.hollers[g.id] || [];
    const run = this.run = Symbol('call');
    this.group = g.id; this.sid = crypto.randomUUID(); this.local = {}; this.full = true; this.by = live[0]?.e || null;
    this.from = live[0] ? new Date(live[0].at).getTime() - this.store.skew : Date.now();
    this.side = g.kind !== 'dm' && !matchMedia('(max-width:760px)').matches ? 'people' : null; // beside the call: people | chat
    this.store.ring = null; this.bump();
    try { await this.openMic(); } catch { this.noMic = true; this.mic = false; this.store.say('Your microphone is blocked or not connected. You can still listen.'); }
    if (this.run !== run) return;
    this.iceServers = await this.store.api.ice().catch(() => [{ urls: 'stun:stun.l.google.com:19302' }]);
    if (this.run !== run) return;
    try { await this.store.rpc('ws_holler_join', { p_group: g.id }); } catch (e) { if (this.run === run) { this.drop(); this.store.say(e.message); } return; }
    if (this.run !== run) { this.store.rpc('ws_holler_leave', { p_group: g.id }).catch(() => {}); return; }
    this.chan = this.store.api.channel(`holler:${g.id}`, (e, d) => this.signal(e, d), (up) => { if (up) this.hello(); });
    this.beat = setInterval(() => this.store.rpc('ws_holler_beat', { p_group: this.group }).catch(() => {}), 25e3);
    this.ear = setInterval(() => this.listen(), 200);
    this.fix = setInterval(() => this.mend(), 1000);
    this.bye = () => { this.say('bye'); };
    window.addEventListener('pagehide', this.bye);
    navigator.wakeLock?.request('screen').then((l) => { if (this.run === run) this.awake = l; else l.release(); }, () => {});
    this.bump();
  }
  async leave(quiet) {
    if (!this.group) return;
    const g = this.store.groups[this.group], rest = this.here.slice(1), m = Math.max(1, Math.round((Date.now() - this.from) / 60e3));
    const id = this.group;
    this.say('bye'); this.drop();
    this.store.rpc('ws_holler_leave', { p_group: id }).catch(() => {});
    if (!quiet && g) this.store.say(rest.length ? `You left. ${rest.length > 2 ? `${rest.length} people are` : `${rest.map((e) => this.store.first(e)).join(' and ')} ${rest.length > 1 ? 'are' : 'is'}`} still hollering` : `Holler ended after ${m} ${m > 1 ? 'minutes' : 'minute'}`);
  }
  drop() {
    this.run = null; clearInterval(this.beat); clearInterval(this.ear); clearInterval(this.fix); clearTimeout(this.ringT);
    window.removeEventListener('pagehide', this.bye);
    for (const e of [...this.peers.keys()]) this.gone(e);
    Object.values(this.tracks).forEach((t) => t?.stop());
    this.chan?.close(); this.chan = null; this.awake?.release().catch(() => {}); this.awake = null;
    this.ctx?.close().catch(() => {}); this.ctx = null; this.meter = null;
    this.reset(); this.bump();
  }

  // ── my own sound and picture ──
  async openMic(id) {
    const st = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, ...(id && { deviceId: { exact: id } }) } });
    this.tracks.mic?.stop(); this.tracks.mic = st.getAudioTracks()[0]; this.tracks.mic.enabled = this.mic;
    this.noMic = false; this.meter = this.measure(st); this.put('mic');
  }
  put(line) { for (const p of this.peers.values()) p.lines?.[LINES.indexOf(line)]?.sender.replaceTrack(this.tracks[line] || null).catch(() => {}); }
  async toggleMic() {
    if (this.noMic) { try { this.mic = true; await this.openMic(); } catch { this.mic = false; this.store.say('Your microphone is blocked or not connected. Allow it in your browser, then try again.'); return; } } else this.mic = !this.mic;
    if (this.tracks.mic) this.tracks.mic.enabled = this.mic;
    this.tell();
  }
  async toggleCam(flip, id) {
    const run = this.run;
    if (this.camOn && !flip && !id) { this.tracks.cam.stop(); this.tracks.cam = null; this.camOn = false; this.put('cam'); this.tell(); return; }
    if (flip) this.back = !this.back;
    // a phone can only hold one camera open at a time
    this.tracks.cam?.stop();
    try {
      const st = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 24 }, ...(id ? { deviceId: { exact: id } } : { facingMode: this.back ? 'environment' : 'user' }) } });
      if (this.run !== run) { st.getTracks().forEach((t) => t.stop()); return; }
      this.tracks.cam = st.getVideoTracks()[0]; this.local.cam = st; this.camOn = true;
    } catch { this.tracks.cam = null; this.camOn = false; this.store.say('Your camera is blocked or not connected. Allow it in your browser, then try again.'); }
    this.put('cam'); this.tell();
  }
  async toggleShare() {
    const run = this.run;
    if (this.sharing) { this.tracks.screen?.stop(); this.tracks.screen = null; this.sharing = false; this.put('screen'); this.tell(); return; }
    if (!navigator.mediaDevices.getDisplayMedia) { this.store.say('Phones can’t share their screen here. Use a computer for that.'); return; }
    let st; try { st = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: { ideal: 12 } } }); } catch { return; } // they pressed Cancel
    if (this.run !== run) { st.getTracks().forEach((t) => t.stop()); return; }
    const t = st.getVideoTracks()[0]; t.contentHint = 'detail';
    t.onended = () => { if (this.tracks.screen === t) this.toggleShare(); };
    this.tracks.screen = t; this.local.screen = st; this.sharing = true; this.put('screen'); this.tell();
  }
  async pick(kind, id) {
    this.devices = { ...this.devices, [kind]: id };
    if (kind === 'mic') await this.openMic(id).catch(() => this.store.say('That microphone did not open.'));
    if (kind === 'cam' && this.camOn) await this.toggleCam(false, id);
    if (kind === 'speaker') for (const p of this.peers.values()) p.audio.setSinkId?.(id).catch(() => {});
    this.bump();
  }

  // ── meeting the others ──
  get state() { return { mic: this.mic, cam: this.camOn, screen: this.sharing }; }
  say(event, to, data = {}) { try { this.chan?.send(event, { from: this.store.me, sid: this.sid, to, ...data }); } catch { /* the channel is already closed */ } }
  hello() { this.say('hello', undefined, { state: this.state }); }
  tell() { this.say('state', undefined, { state: this.state }); this.bump(); }
  async signal(event, d) {
    if (!this.group || !d?.from || (d.to && d.to !== this.store.me)) return;
    if (d.from === this.store.me) { if (event === 'hello' && d.sid !== this.sid) { this.drop(); this.store.say('You joined this Holler on another device.'); } return; }
    if (event === 'bye') { if (this.peers.get(d.from)?.sid === d.sid) { this.gone(d.from); this.bump(); } return; }
    if (event === 'redo') { // they have no connection to me, or it never worked: start that pair again
      this.gone(d.from); this.say('hi', d.from, { state: this.state }); this.meet(d.from, d.sid, d.state); this.bump(); return;
    }
    if (event === 'hello' || event === 'hi') {
      const had = this.peers.get(d.from);
      if (event === 'hello') this.say('hi', d.from, { state: this.state });
      if (!had || had.sid !== d.sid) { if (had) this.gone(d.from); this.meet(d.from, d.sid, d.state); } else had.state = d.state;
      this.bump(); return;
    }
    const p = this.peers.get(d.from);
    if (!p || p.sid !== d.sid) return;
    if (event === 'state') {
      if (!p.state.screen && d.state.screen && this.sharing) { this.toggleShare(); this.store.say(`${this.store.first(d.from)} is sharing now, so yours stopped`); }
      p.state = d.state; this.bump();
    } else if (event === 'mute') {
      if (this.mic) { this.mic = false; if (this.tracks.mic) this.tracks.mic.enabled = false; this.tell(); this.store.say(`${this.store.first(d.from)} muted you. Unmute when you are ready to talk.`); }
    } else if (event === 'offer') {
      p.todo = p.todo.then(async () => {
        await p.pc.setRemoteDescription(d.sdp);
        if (!p.lines) { p.lines = p.pc.getTransceivers(); p.lines.forEach((t, i) => { t.direction = 'sendrecv'; t.sender.replaceTrack(this.tracks[LINES[i]] || null); }); }
        await p.pc.setLocalDescription(); this.say('answer', d.from, { sdp: p.pc.localDescription }); await this.drain(p);
      }).catch((e) => console.warn('Holler', e.message));
    } else if (event === 'answer') p.todo = p.todo.then(async () => { if (p.pc.signalingState === 'have-local-offer') { await p.pc.setRemoteDescription(d.sdp); await this.drain(p); } }).catch((e) => console.warn('Holler', e.message));
    else if (event === 'ice') p.todo = p.todo.then(async () => { p.ice.push(...d.ice); if (p.pc.remoteDescription) await this.drain(p); }).catch(() => {});
    else if (event === 'again' && this.store.me < d.from) this.offer(d.from, p, true);
  }
  async drain(p) { for (const c of p.ice.splice(0)) await p.pc.addIceCandidate(c).catch(() => {}); }
  meet(e, sid, state) {
    const pc = new RTCPeerConnection({ iceServers: this.iceServers });
    const audio = new Audio(); audio.autoplay = true;
    if (this.devices.speaker) audio.setSinkId?.(this.devices.speaker).catch(() => {});
    const p = { pc, sid, state, audio, streams: {}, ice: [], out: [], todo: Promise.resolve(), at: Date.now() };
    this.peers.set(e, p); this.asked = this.asked.filter((x) => x !== e);
    pc.onicecandidate = ({ candidate }) => { // a few at a time, to stay inside the channel's limits
      if (!candidate) return;
      p.out.push(candidate.toJSON());
      p.outT ||= setTimeout(() => { p.outT = null; this.say('ice', e, { ice: p.out.splice(0) }); }, 150);
    };
    pc.ontrack = ({ transceiver, track }) => {
      const line = LINES[pc.getTransceivers().indexOf(transceiver)], st = new MediaStream([track]);
      p.streams[line] = st;
      if (line === 'mic') { audio.srcObject = st; const play = () => audio.play().catch(() => document.addEventListener('pointerdown', play, { once: true })); play(); p.meter = this.measure(st); }
      this.bump();
    };
    pc.onconnectionstatechange = () => {
      const s = pc.connectionState; p.conn = s; this.bump();
      clearTimeout(p.fixT);
      if (s === 'failed' || s === 'disconnected') p.fixT = setTimeout(() => { if (this.store.me < e) this.offer(e, p, true); else this.say('again', e); }, s === 'failed' ? 0 : 4000);
    };
    if (this.store.me < e) {
      p.lines = LINES.map((l) => { const t = pc.addTransceiver(l === 'mic' ? 'audio' : 'video', { direction: 'sendrecv' }); t.sender.replaceTrack(this.tracks[l] || null); return t; });
      this.offer(e, p);
    }
  }
  offer(e, p, fresh) {
    p.todo = p.todo.then(async () => { if (p.pc.signalingState === 'closed') return; await p.pc.setLocalDescription(await p.pc.createOffer({ iceRestart: !!fresh })); this.say('offer', e, { sdp: p.pc.localDescription }); }).catch((x) => console.warn('Holler', x.message));
  }
  gone(e) {
    const p = this.peers.get(e); if (!p) return;
    clearTimeout(p.outT); clearTimeout(p.fixT); p.pc.onconnectionstatechange = null; p.pc.close(); p.audio.srcObject = null; this.peers.delete(e);
    if (this.talk === e) this.talk = null;
  }
  // the database says who is in it. Its list can arrive after the people do, so mend() waits before believing someone left
  roster(g) {
    if (g !== this.group) return;
    const who = (this.store.hollers[g] || []).map((x) => x.e);
    const now = this.asked.filter((e) => !who.includes(e)); if (now.length !== this.asked.length) this.asked = now;
  }
  // once a second: everyone in the Holler should have a working connection to me. Start again with anyone who hasn't
  mend() {
    if (!this.chan) return;
    const now = Date.now(), who = this.here.slice(1);
    for (const [e, p] of this.peers) if (who.includes(e)) p.lost = 0; else { p.lost ||= now; if (now - p.lost > 6000) { this.gone(e); this.bump(); } }
    for (const e of this.missing.keys()) if (!who.includes(e) || this.peers.has(e)) this.missing.delete(e);
    for (const e of who) {
      const p = this.peers.get(e);
      if (!p) {
        if (!this.missing.has(e)) this.missing.set(e, now);
        else if (now - this.missing.get(e) > 3000) { this.missing.set(e, now); this.say('redo', e, { state: this.state }); }
      } else if (p.conn === 'connected') { p.ok = true; this.tries.delete(e); } else if (!p.ok && now - p.at > 12000) {
        const n = (this.tries.get(e) || 0) + 1; this.tries.set(e, n);
        if (n === 2) this.store.say(`Can’t connect to ${this.store.first(e)}. A network may be blocking the call. Try another Wi-Fi or mobile data.`);
        // only one of the two starts again, so they don't cross
        if (this.store.me < e) { this.gone(e); this.missing.set(e, now); this.say('redo', e, { state: this.state }); } else p.at = now;
        this.bump();
      }
    }
  }
  stuck(e) { return (this.tries.get(e) || 0) > 1; }
  ask(e) {
    this.asked = [...this.asked, e]; this.bump();
    this.store.run(this.store.rpc('ws_holler_call', { p_group: this.group, p_email: e }));
    if (this.store.person(e).status !== 'in') this.store.say(`${this.store.first(e)} is busy, but can see that you are calling`);
    clearTimeout(this.ringT); this.ringT = setTimeout(() => { this.asked = []; this.bump(); }, 40e3);
  }
  mute(e) { this.say('mute', e); this.store.say(`${this.store.first(e)} is muted, and can unmute themselves`); }

  // ── who is talking ──
  measure(stream) {
    try {
      this.ctx ||= new AudioContext(); this.ctx.resume?.().catch(() => {});
      const a = this.ctx.createAnalyser(); a.fftSize = 512; this.ctx.createMediaStreamSource(stream).connect(a);
      return { a, buf: new Float32Array(a.fftSize) };
    } catch { return null; }
  }
  listen() {
    let best = null, top = speaks;
    const level = (m) => { if (!m) return 0; m.a.getFloatTimeDomainData(m.buf); let t = 0; for (const x of m.buf) t += x * x; return Math.sqrt(t / m.buf.length); };
    const hear = (e, m) => { if (this.muted(e)) return; const v = level(m); if (v > top) { top = v; best = e; } };
    hear(this.store.me, this.meter); for (const [e, p] of this.peers) hear(e, p.meter);
    if (best) this.heard = Date.now();
    // stays on the last person for a moment, so it doesn't flicker between words
    const next = best || (Date.now() - (this.heard || 0) < 900 && !this.muted(this.talk) ? this.talk : null);
    if (next !== this.talk) { this.talk = next; this.bump(); }
  }
}
