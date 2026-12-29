// A Holler: voice, cameras and screen sharing, straight between the people in it (WebRTC).
// The private channel holler:<group> is only used to introduce people to each other. Sound and pictures never go through it.
// Of each pair, the one whose email comes first makes the offer, so two offers can never collide.
const LINES = ['mic', 'cam', 'screen'];
const speaks = 0.018; // how loud counts as talking

export class Call {
  constructor(store) { this.store = store; this.reset(); }
  reset() {
    this.group = null; this.peers = new Map(); this.mic = true; this.camOn = false; this.sharing = false; this.back = false;
    this.hand = false; this.captionsOn = false; this.captions = []; this.transcript = []; this.onRemoteReact = null;
    this.recording = false; this.recFrom = 0; this.lastRecording = null; this.recObj = null; this.recCtx = null; this.recChunks = [];
    this.recog = null; this.notesDraft = '';
    this.talk = null; this.asked = []; this.full = false; this.side = null; this.sound = false; this.from = 0; this.by = null;
    this.tracks = {}; this.missing = new Map(); this.tries = new Map(); this.sid = null; this.noMic = false; this.audioBlocked = false; this.listening = false; this.devices = { mic: '', speaker: '', cam: '' };
  }
  audioHost() {
    if (!this.sink) {
      const d = document.createElement('div');
      d.setAttribute('aria-hidden', 'true');
      d.style.display = 'none';
      document.body.appendChild(d);
      this.sink = d;
    }
    return this.sink;
  }
  clearUnlock() {
    if (this.unlockFn) {
      document.removeEventListener('pointerdown', this.unlockFn);
      this.unlockFn = null;
    }
  }
  playPeer(p) {
    if (!p?.audio?.srcObject) return;
    p.audio.play().then(() => {
      if (this.audioBlocked && [...this.peers.values()].every((x) => !x.audio.srcObject || !x.audio.paused)) {
        this.audioBlocked = false;
        this.bump();
      }
    }).catch(() => {
      this.audioBlocked = true;
      this.bump();
      if (!this.unlockFn) {
        this.unlockFn = () => this.unlockAudio();
        document.addEventListener('pointerdown', this.unlockFn, { once: true });
      }
    });
  }
  unlockAudio() {
    this.clearUnlock();
    let blocked = false;
    const jobs = [...this.peers.values()].map((p) => (p.audio.srcObject ? p.audio.play().catch(() => { blocked = true; }) : Promise.resolve()));
    Promise.all(jobs).then(() => {
      this.audioBlocked = blocked;
      this.bump();
    });
  }
  async resetAudio() {
    if (!this.noMic) await this.openMic(this.devices.mic || undefined).catch(() => {});
    for (const p of this.peers.values()) {
      if (this.devices.speaker) p.audio.setSinkId?.(this.devices.speaker).catch(() => {});
      if (p.audio.srcObject) {
        const st = p.audio.srcObject;
        p.audio.pause();
        p.audio.srcObject = null;
        p.audio.srcObject = st;
        this.playPeer(p);
      }
    }
    this.store.say('Audio refreshed');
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
    this.ear = setInterval(() => this.listen(), 250);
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
    this.stopCaptions(true);
    if (this.recording) this.stopRecording(true);
    if (this.lastRecording?.url) { try { URL.revokeObjectURL(this.lastRecording.url); } catch { /* noop */ } }
    window.removeEventListener('pagehide', this.bye);
    for (const e of [...this.peers.keys()]) this.gone(e);
    Object.values(this.tracks).forEach((t) => t?.stop());
    this.chan?.close(); this.chan = null; this.awake?.release().catch(() => {}); this.awake = null;
    this.clearUnlock(); this.sink?.remove(); this.sink = null;
    this.reset(); this.bump();
  }

  // ── my own sound and picture ──
  async openMic(id) {
    const run = this.run;
    const st = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1, ...(id && { deviceId: { exact: id } }) } });
    if (this.run !== run) { st.getTracks().forEach((t) => t.stop()); return; }
    this.tracks.mic?.stop(); this.tracks.mic = st.getAudioTracks()[0]; this.tracks.mic.enabled = this.mic;
    this.local.mic = st; this.noMic = false; this.put('mic');
  }
  put(line) { for (const p of this.peers.values()) p.lines?.[LINES.indexOf(line)]?.sender.replaceTrack(this.tracks[line] || null).catch(() => {}); }
  async setMic(on) {
    const want = !!on;
    if (want === this.mic && !this.noMic) return;
    if (want && this.noMic) {
      try { this.mic = true; await this.openMic(); }
      catch { this.mic = false; this.store.say('Your microphone is blocked or not connected. Allow it in your browser, then try again.'); return; }
    } else {
      this.mic = want;
    }
    if (this.tracks.mic) this.tracks.mic.enabled = this.mic;
    this.tell();
  }
  async toggleMic() { return this.setMic(!this.mic); }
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
  // ── raise hand, live captions, recording & remote reactions ──
  get state() { return { mic: this.mic, cam: this.camOn, screen: this.sharing, hand: this.hand, recording: this.recording }; }
  handUp(e) { return e === this.store.me ? this.hand : !!this.peers.get(e)?.state?.hand; }
  anyRecording() { return this.recording || [...this.peers.values()].some((p) => p.state?.recording); }
  toggleHand() {
    this.hand = !this.hand;
    this.tell();
  }
  sendReact(emoji) {
    this.say('react', undefined, { emoji });
    this.onRemoteReact?.(emoji, this.store.me);
  }
  toggleCaptions() {
    if (this.captionsOn) { this.stopCaptions(); return; }
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) { this.store.say('Live captions require Chrome, Edge, or Safari.'); return; }
    try {
      const rec = new SR();
      rec.continuous = true;
      rec.interimResults = true;
      rec.lang = 'en-US';
      rec.onresult = (ev) => {
        for (let i = ev.resultIndex; i < ev.results.length; i++) {
          const r = ev.results[i];
          const text = String(r[0]?.transcript || '').trim();
          if (!text) continue;
          const isFinal = !!r.isFinal;
          const payload = { from: this.store.me, text, final: isFinal, at: new Date().toISOString() };
          this.pushCaption(payload);
          this.say('caption', undefined, payload);
        }
      };
      rec.onerror = (ev) => { if (ev.error === 'not-allowed') { this.stopCaptions(); this.store.say('Microphone permission needed for captions.'); } };
      rec.onend = () => { if (this.captionsOn && this.recog === rec) { try { rec.start(); } catch { /* noop */ } } };
      rec.start();
      this.recog = rec;
      this.captionsOn = true;
      this.bump();
    } catch {
      this.store.say('Could not start live captions on this browser.');
    }
  }
  stopCaptions(silent) {
    this.captionsOn = false;
    try { this.recog?.stop(); } catch { /* noop */ }
    this.recog = null;
    if (!silent) this.bump();
  }
  pushCaption({ from, text, final, at }) {
    const clean = String(text || '').trim();
    if (!clean) return;
    const now = Date.now();
    const rest = this.captions.filter((c) => c.from !== from && now - c.ts < 8000);
    this.captions = [...rest, { from, text: clean, final: !!final, ts: now }].slice(-3);
    if (final) {
      this.transcript = [...this.transcript, { at: at || new Date().toISOString(), who: from, text: clean }].slice(-200);
    }
    this.bump();
  }
  startRecording() {
    if (this.recording) return;
    if (!window.MediaRecorder) { this.store.say('Recording is not supported in this browser.'); return; }
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      const ctx = new AC();
      const dest = ctx.createMediaStreamDestination();
      const attachAudio = (track) => {
        if (!track || track.readyState !== 'live') return;
        try {
          const src = ctx.createMediaStreamSource(new MediaStream([track.clone ? track.clone() : track]));
          src.connect(dest);
        } catch { /* ignore track */ }
      };
      if (this.tracks.mic) attachAudio(this.tracks.mic);
      for (const p of this.peers.values()) if (p.audioTrack) attachAudio(p.audioTrack);
      const tracks = [...dest.stream.getAudioTracks()];
      const screenStream = this.sharer ? this.stream(this.sharer, 'screen') : null;
      const videoTrack = screenStream?.getVideoTracks?.()[0];
      if (videoTrack) tracks.push(videoTrack);
      const mixed = new MediaStream(tracks);
      const mime = videoTrack && MediaRecorder.isTypeSupported('video/webm;codecs=vp8,opus')
        ? 'video/webm;codecs=vp8,opus'
        : videoTrack && MediaRecorder.isTypeSupported('video/webm')
          ? 'video/webm'
          : MediaRecorder.isTypeSupported('audio/webm;codecs=opus') ? 'audio/webm;codecs=opus' : 'audio/webm';
      const mr = new MediaRecorder(mixed, { mimeType: mime });
      this.recChunks = [];
      mr.ondataavailable = (ev) => { if (ev.data?.size > 0) this.recChunks.push(ev.data); };
      mr.onstop = () => {
        const type = mime.startsWith('video') ? 'video/webm' : 'audio/webm';
        const blob = new Blob(this.recChunks, { type });
        const dur = Math.max(1, Math.round((Date.now() - (this.recFrom || Date.now())) / 1000));
        if (this.lastRecording?.url) { try { URL.revokeObjectURL(this.lastRecording.url); } catch { /* noop */ } }
        const ext = type.startsWith('video') ? 'webm' : 'webm';
        const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');
        this.lastRecording = { blob, url: URL.createObjectURL(blob), mime: type, durationSecs: dur, filename: `holler-${stamp}.${ext}` };
        try { ctx.close(); } catch { /* noop */ }
        this.recCtx = null; this.recObj = null; this.recChunks = [];
        this.bump();
      };
      mr.start(1000);
      this.recObj = mr; this.recCtx = ctx; this.recording = true; this.recFrom = Date.now();
      this.tell();
      this.store.say('Recording started');
    } catch {
      this.store.say('Could not start recording. Check your mic permissions.');
    }
  }
  stopRecording(silent) {
    if (!this.recording) return;
    this.recording = false;
    try { this.recObj?.stop(); } catch { /* noop */ }
    if (!silent) { this.tell(); this.store.say('Recording stopped — save or download in Notes'); }
  }
  toggleRecording() {
    if (this.recording) this.stopRecording(); else this.startRecording();
  }
  say(event, to, data = {}) { try { this.chan?.send(event, { from: this.store.me, sid: this.sid, to, ...data }); } catch { /* the channel is already closed */ } }
  hello() { this.say('hello', undefined, { state: this.state }); }
  tell() { this.say('state', undefined, { state: this.state }); this.bump(); }
  async signal(event, d) {
    if (!this.group || !d?.from || (d.to && d.to !== this.store.me)) return;
    if (d.from === this.store.me) { if (event === 'hello' && d.sid !== this.sid) { this.drop(); this.store.say('You joined this Holler on another device.'); } return; }
    if (event === 'caption') { this.pushCaption(d); return; }
    if (event === 'react') { this.onRemoteReact?.(d.emoji, d.from); return; }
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
      if (!p.state.hand && d.state.hand) this.store.say(`${this.store.first(d.from)} raised their hand`);
      p.state = d.state; this.bump();
    } else if (event === 'mute') {
      if (this.mic) { this.mic = false; if (this.tracks.mic) this.tracks.mic.enabled = false; this.tell(); this.store.say(`${this.store.first(d.from)} muted you. Unmute when you are ready to talk.`); }
    } else if (event === 'offer') {
      p.todo = p.todo.then(async () => {
        if (p.pc.signalingState === 'closed') return;
        await p.pc.setRemoteDescription(d.sdp);
        if (!p.lines) {
          p.lines = p.pc.getTransceivers();
          await Promise.all(p.lines.map((t, i) => {
            t.direction = 'sendrecv';
            return t.sender.replaceTrack(this.tracks[LINES[i]] || null);
          }));
        }
        await p.pc.setLocalDescription(); this.say('answer', d.from, { sdp: p.pc.localDescription }); await this.drain(p);
      }).catch((e) => console.warn('Holler', e.message));
    } else if (event === 'answer') p.todo = p.todo.then(async () => { if (p.pc.signalingState === 'have-local-offer') { await p.pc.setRemoteDescription(d.sdp); await this.drain(p); } }).catch((e) => console.warn('Holler', e.message));
    else if (event === 'ice') p.todo = p.todo.then(async () => { p.ice.push(...d.ice); if (p.pc.remoteDescription) await this.drain(p); }).catch(() => {});
    else if (event === 'again' && this.store.me < d.from) this.offer(d.from, p, true);
  }
  async drain(p) { for (const c of p.ice.splice(0)) await p.pc.addIceCandidate(c).catch(() => {}); }
  meet(e, sid, state) {
    const pc = new RTCPeerConnection({ iceServers: this.iceServers });
    const audio = document.createElement('audio');
    audio.autoplay = true;
    audio.playsInline = true;
    audio.setAttribute('playsinline', '');
    this.audioHost().appendChild(audio);
    if (this.devices.speaker) audio.setSinkId?.(this.devices.speaker).catch(() => {});
    const p = { pc, sid, state, audio, streams: {}, ice: [], out: [], todo: Promise.resolve(), at: Date.now() };
    this.peers.set(e, p); this.asked = this.asked.filter((x) => x !== e);
    pc.onicecandidate = ({ candidate }) => { // a few at a time, to stay inside the channel's limits
      if (!candidate) return;
      p.out.push(candidate.toJSON());
      p.outT ||= setTimeout(() => { p.outT = null; this.say('ice', e, { ice: p.out.splice(0) }); }, 150);
    };
    pc.ontrack = ({ transceiver, receiver, track }) => {
      const idx = pc.getTransceivers().indexOf(transceiver);
      const line = track.kind === 'audio' ? 'mic' : (LINES[idx] || (idx === 1 ? 'cam' : 'screen'));
      const st = new MediaStream([track]);
      p.streams[line] = st;
      if (line === 'mic') {
        p.audioReceiver = receiver;
        if (p.audioTrack?.id !== track.id) {
          if (p.audioTrack) p.audioTrack.onunmute = null;
          p.audioTrack = track;
          audio.srcObject = st;
          track.onunmute = () => this.playPeer(p);
        }
        this.playPeer(p);
      }
      this.bump();
    };
    pc.onconnectionstatechange = () => {
      const s = pc.connectionState; p.conn = s; this.bump();
      clearTimeout(p.fixT);
      if (s === 'failed' || s === 'disconnected') p.fixT = setTimeout(() => { if (this.store.me < e) this.offer(e, p, true); else this.say('again', e); }, s === 'failed' ? 0 : 4000);
    };
    if (this.store.me < e) {
      p.lines = LINES.map((l) => {
        const track = this.tracks[l];
        return track
          ? pc.addTransceiver(track, { direction: 'sendrecv' })
          : pc.addTransceiver(l === 'mic' ? 'audio' : 'video', { direction: 'sendrecv' });
      });
      this.offer(e, p);
    }
  }
  offer(e, p, fresh) {
    p.todo = p.todo.then(async () => { if (p.pc.signalingState === 'closed') return; await p.pc.setLocalDescription(await p.pc.createOffer({ iceRestart: !!fresh })); this.say('offer', e, { sdp: p.pc.localDescription }); }).catch((x) => console.warn('Holler', x.message));
  }
  gone(e) {
    const p = this.peers.get(e); if (!p) return;
    clearTimeout(p.outT); clearTimeout(p.fixT);
    p.pc.onconnectionstatechange = null; p.pc.ontrack = null; p.pc.onicecandidate = null;
    if (p.audioTrack) p.audioTrack.onunmute = null;
    p.pc.close();
    p.audio.pause(); p.audio.srcObject = null; p.audio.remove();
    this.peers.delete(e);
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

  // ── who is talking (read from WebRTC directly, without an AudioContext that can glitch multi-party audio) ──
  async listen() {
    if (this.listening) return;
    this.listening = true;
    try {
      let best = null, top = speaks;
      const hear = (e, v) => { if (this.muted(e)) return; if (v > top) { top = v; best = e; } };
      for (const [e, p] of this.peers) {
        let v = 0;
        if (p.audioReceiver?.getSynchronizationSources && !p.audioTrack?.muted) {
          const src = p.audioReceiver.getSynchronizationSources()[0];
          if (src && typeof src.audioLevel === 'number') v = src.audioLevel;
        }
        hear(e, v);
      }
      if (!this.muted(this.store.me)) {
        const firstPeer = this.peers.values().next().value;
        if (firstPeer && firstPeer.pc.signalingState !== 'closed') {
          try {
            const stats = await firstPeer.pc.getStats();
            for (const r of stats.values()) {
              if (r.type === 'media-source' && r.kind === 'audio' && typeof r.audioLevel === 'number') {
                hear(this.store.me, r.audioLevel);
                break;
              }
            }
          } catch { /* peer closed mid-poll */ }
        }
      }
      if (best) this.heard = Date.now();
      // stays on the last person for a moment, so it doesn't flicker between words
      const next = best || (Date.now() - (this.heard || 0) < 900 && !this.muted(this.talk) ? this.talk : null);
      if (next !== this.talk) { this.talk = next; this.bump(); }
    } finally {
      this.listening = false;
    }
  }
}
