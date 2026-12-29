// Getting files ready to send: what kind they are, a small preview for photos, length for sound and video, and the upload.
import { size, secs } from './kit.jsx';

export const MAX_MB = 50; // the most the Supabase free plan takes
export const KIND = { image: 'Photo', video: 'Video', audio: 'Audio', pdf: 'PDF', doc: 'Document', sheet: 'Spreadsheet', slides: 'Slides', link: 'Link', file: 'File' };
export const KIND_ICON = { image: 'image', video: 'video-camera', audio: 'music-notes', pdf: 'file-pdf', doc: 'file-text', sheet: 'table', slides: 'file-text', link: 'link', file: 'file-text' };
export const about = (x) => [x.ext || KIND[x.kind], x.dur && secs(x.dur), size(x.size)].filter(Boolean).join(', ');

const kindOf = (f) => {
  const t = f.type, e = (f.name.split('.').pop() || '').toLowerCase();
  if (t.startsWith('image/') && !/svg|heic|heif|tiff/.test(t)) return 'image';
  if (t.startsWith('video/')) return 'video';
  if (t.startsWith('audio/')) return 'audio';
  if (e === 'pdf') return 'pdf';
  if (/^(xlsx?|csv|numbers)$/.test(e)) return 'sheet';
  if (/^(pptx?|key)$/.test(e)) return 'slides';
  if (/^(docx?|txt|pages|rtf)$/.test(e)) return 'doc';
  return 'file';
};

// Turn a Google Docs/Sheets/Slides/Forms/Drive link into an embeddable preview address when possible
export function googlePreviewUrl(url) {
  let u; try { u = new URL((url || '').trim()); } catch { return null; }
  if (u.protocol !== 'https:') return null;
  const h = u.hostname.replace(/^www\./, ''), p = u.pathname;
  if (h === 'docs.google.com') {
    const m = /^\/(document|spreadsheets|presentation)\/d\/([a-zA-Z0-9_-]+)/.exec(p);
    if (m) return `https://docs.google.com/${m[1]}/d/${m[2]}/preview`;
    const f = /^\/forms\/d\/(e\/)?([a-zA-Z0-9_-]+)/.exec(p);
    if (f) return `https://docs.google.com/forms/d/${f[1] || ''}${f[2]}/viewform?embedded=true`;
  }
  if (h === 'drive.google.com') {
    const m = /^\/file\/d\/([a-zA-Z0-9_-]+)/.exec(p);
    if (m) return `https://drive.google.com/file/d/${m[1]}/preview`;
    const id = u.searchParams.get('id');
    if (id && /^[a-zA-Z0-9_-]{10,}$/.test(id)) return `https://drive.google.com/file/d/${id}/preview`;
  }
  return null;
}

// Google and Figma links get a name people recognise
export function linkCard(url, name, meta = null) {
  let u; try { u = new URL(url.trim()); } catch { return null; }
  if (u.protocol !== 'https:') return null;
  const h = u.hostname.replace(/^www\./, ''), p = u.pathname;
  const [kind, ext] = h === 'docs.google.com' ? (p.startsWith('/spreadsheets') ? ['sheet', 'Google Sheet'] : p.startsWith('/presentation') ? ['slides', 'Google Slides'] : p.startsWith('/forms') ? ['doc', 'Google Form'] : ['doc', 'Google Doc'])
    : h === 'drive.google.com' ? ['link', p.includes('/folders') ? 'Google Drive folder' : 'Google Drive file'] : /(^|\.)figma\.com$/.test(h) ? ['link', 'Figma file'] : ['link', h];
  const embed = meta?.embed || googlePreviewUrl(u.href);
  const thumb = meta?.image && /^https:\/\//.test(meta.image) ? meta.image : null;
  const cleanName = (name || meta?.title || '').trim() || ext;
  return { kind, name: cleanName.slice(0, 120), ext, url: u.href, ...(embed && { embed }), ...(thumb && { thumb }) };
}

async function preview(file) {
  const b = await createImageBitmap(file), k = Math.min(1, 1400 / Math.max(b.width, b.height)), c = document.createElement('canvas');
  c.width = Math.round(b.width * k); c.height = Math.round(b.height * k);
  const g = c.getContext('2d'); g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high'; g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(b, 0, 0, c.width, c.height);
  const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.88));
  return { blob, w: b.width, h: b.height };
}
const media = (url, kind) => new Promise((ok) => {
  const m = document.createElement(kind); m.preload = 'metadata'; m.muted = true; m.src = url;
  const end = () => ok({ ...(Number.isFinite(m.duration) && { dur: Math.round(m.duration) }), ...(m.videoWidth && { w: m.videoWidth, h: m.videoHeight }) });
  m.onloadedmetadata = end; m.onerror = () => ok({}); setTimeout(end, 5000);
});

// Starts uploading straight away. x.file is what goes into the message once x.done is true.
export function add(api, group, file, extra, changed) {
  const kind = kindOf(file), folder = `${group}/${crypto.randomUUID()}`;
  const safe = file.name.normalize('NFD').replace(/[^\w.-]+/g, '-').replace(/^-+|-+$/g, '').slice(-80) || 'file';
  const x = { id: folder, url: URL.createObjectURL(file), part: 0, done: false, failed: '', file: { path: `${folder}/${safe}`, name: file.name, kind, size: file.size, ...extra } };
  const go = async () => {
    x.failed = ''; changed();
    try {
      if (kind === 'image') {
        const p = await preview(file).catch(() => null);
        if (!p) x.file.kind = 'file'; // a picture the browser can't show
        else {
          Object.assign(x.file, { w: p.w, h: p.h });
          if (p.blob && p.blob.size < file.size) { const t = `${folder}/small.jpg`; x.small = await api.upload(t, p.blob); await x.small.done; x.file.thumb = t; }
        }
      } else if ((kind === 'audio' || kind === 'video') && !extra?.dur) Object.assign(x.file, await media(x.url, kind));
      if (x.gone) return;
      x.job = await api.upload(x.file.path, file, (p) => { x.part = p; changed(); });
      if (x.gone) { x.job.stop(); return; }
      await x.job.done; x.done = true;
    } catch (e) { if (!x.gone) x.failed = e.message; }
    changed();
  };
  x.retry = go;
  x.drop = () => { x.gone = true; URL.revokeObjectURL(x.url); if (x.done) api.remove([x.file.path, x.file.thumb].filter(Boolean)); else x.job?.stop(); };
  x.ready = go();
  return x;
}

// ── voice notes with real-time level waveform & pause/resume ──
export async function record(tick, onLevel) {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  // a kind both iPhones and computers can play, where the browser has it
  const type = ['audio/mp4;codecs=mp4a.40.2', 'audio/webm;codecs=opus', 'audio/mp4'].find((t) => MediaRecorder.isTypeSupported(t));
  const rec = new MediaRecorder(stream, type ? { mimeType: type, audioBitsPerSecond: 48000 } : undefined);
  const got = [], loud = [];
  let elapsedMs = 0, segmentStart = Date.now(), paused = false;
  const ctx = new (window.AudioContext || window.webkitAudioContext)();
  const a = ctx.createAnalyser();
  a.fftSize = 512;
  a.smoothingTimeConstant = 0.65;
  ctx.createMediaStreamSource(stream).connect(a);
  ctx.resume?.().catch(() => {});
  const buf = new Float32Array(a.fftSize);
  const t = setInterval(() => {
    if (paused) return;
    a.getFloatTimeDomainData(buf);
    const rms = Math.sqrt(buf.reduce((sum, v) => sum + v * v, 0) / buf.length);
    loud.push(rms);
    const level = Math.max(0.06, Math.min(1, Math.pow(rms * 5.6, 0.72)));
    onLevel?.(level);
    const s = (elapsedMs + (Date.now() - segmentStart)) / 1000;
    tick(s);
    if (s > 600 && rec.state === 'recording') rec.stop();
  }, 55);
  rec.ondataavailable = (e) => e.data.size && got.push(e.data);
  const ended = new Promise((r) => { rec.onstop = r; });
  rec.start(500);
  const end = async (keep) => {
    const dur = Math.max(1, Math.round((elapsedMs + (paused ? 0 : Date.now() - segmentStart)) / 1000));
    if (rec.state !== 'inactive') rec.stop();
    await ended; clearInterval(t); stream.getTracks().forEach((x) => x.stop()); ctx.close().catch(() => {});
    if (!keep) return null;
    // 42 bars that follow how loud it was
    const top = Math.max(0.01, ...loud), n = 42;
    const peaks = Array.from({ length: n }, (_, i) => {
      const start = Math.floor(i * loud.length / n);
      const stop = Math.max(start + 1, Math.floor((i + 1) * loud.length / n));
      const slice = loud.slice(start, stop);
      return Math.max(3, Math.round(Math.max(0, ...slice) / top * 22));
    });
    const mime = (rec.mimeType || type || 'audio/webm').split(';')[0];
    return { file: new File(got, `Voice note.${mime.endsWith('mp4') ? 'm4a' : 'webm'}`, { type: mime }), extra: { name: 'Voice note', voice: true, dur, peaks } };
  };
  end.canPause = typeof rec.pause === 'function' && typeof rec.resume === 'function';
  end.pause = () => {
    if (rec.state !== 'recording') return false;
    elapsedMs += Date.now() - segmentStart;
    paused = true;
    rec.pause();
    return true;
  };
  end.resume = () => {
    if (rec.state !== 'paused') return false;
    segmentStart = Date.now();
    paused = false;
    rec.resume();
    return true;
  };
  return end;
}

// only one thing plays at a time
let playing = null;
export function play(audio) { if (playing && playing !== audio) playing.pause(); playing = audio; return audio.play(); }
