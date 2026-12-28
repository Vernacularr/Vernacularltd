// Zero-server Yjs + Awareness collaborative provider over Vernacular's private Realtime channels (`page:<id>`).
// Works identically on Supabase Realtime broadcast (production) and scripts/workspace-local.mjs (dev).
import * as Y from 'yjs';
import { Awareness, applyAwarenessUpdate, encodeAwarenessUpdate, removeAwarenessStates } from 'y-protocols/awareness';

export function toB64(bytes) {
  let bin = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(bin);
}

export function fromB64(str) {
  if (!str) return null;
  try {
    const bin = atob(str);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  } catch {
    return null;
  }
}

export function createPageCollab({ api, pageId, initialYdoc, user, onDirty, onPeers }) {
  const doc = new Y.Doc();
  const awareness = new Awareness(doc);
  let destroyed = false;

  const initBytes = fromB64(initialYdoc);
  if (initBytes && initBytes.length) {
    try { Y.applyUpdate(doc, initBytes, 'init'); } catch { /* fall back to html seed */ }
  }

  awareness.setLocalStateField('user', {
    name: user.name,
    color: user.color || '#F75115',
    email: user.email,
  });

  const emitPeers = () => {
    if (destroyed) return;
    const seen = new Map();
    awareness.getStates().forEach((st, cid) => {
      if (cid === doc.clientID || !st?.user?.email) return;
      seen.set(st.user.email, st.user);
    });
    const list = [...seen.values()];
    queueMicrotask(() => { if (!destroyed) onPeers?.(list); });
  };

  const ch = api.channel(
    `page:${pageId}`,
    (event, payload) => {
      if (destroyed || !payload) return;
      if (event === 'yjs' || event === 'sync-res') {
        const u = fromB64(payload.u);
        if (u?.length) Y.applyUpdate(doc, u, 'remote');
      } else if (event === 'sync-req') {
        const sv = fromB64(payload.sv);
        const delta = sv ? Y.encodeStateAsUpdate(doc, sv) : Y.encodeStateAsUpdate(doc);
        if (delta.length > 2) ch.send('sync-res', { u: toB64(delta) });
        const aw = encodeAwarenessUpdate(awareness, [doc.clientID]);
        ch.send('aw', { a: toB64(aw) });
      } else if (event === 'aw') {
        const a = fromB64(payload.a);
        if (a?.length) applyAwarenessUpdate(awareness, a, 'remote');
      }
    },
    (up) => {
      if (!up || destroyed) return;
      ch.send('sync-req', { sv: toB64(Y.encodeStateVector(doc)) });
      const aw = encodeAwarenessUpdate(awareness, [doc.clientID]);
      ch.send('aw', { a: toB64(aw) });
    },
  );

  const onDocUpdate = (update, origin) => {
    if (destroyed || origin === 'init') return;
    if (origin !== 'remote') {
      ch.send('yjs', { u: toB64(update) });
      onDirty?.();
    }
  };
  const onAwUpdate = ({ added, updated, removed }, origin) => {
    if (destroyed) return;
    emitPeers();
    if (origin !== 'remote') {
      const changed = [...added, ...updated, ...removed];
      if (changed.length) ch.send('aw', { a: toB64(encodeAwarenessUpdate(awareness, changed)) });
    }
  };

  doc.on('update', onDocUpdate);
  awareness.on('update', onAwUpdate);

  return {
    doc,
    awareness,
    encodeState: () => toB64(Y.encodeStateAsUpdate(doc)),
    applyExternalYdoc: (b64) => {
      if (destroyed || !b64) return;
      const bytes = fromB64(b64);
      if (bytes && bytes.length) {
        try { Y.applyUpdate(doc, bytes, 'init'); } catch { /* ignore malformed */ }
      }
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      try {
        removeAwarenessStates(awareness, [doc.clientID], 'local');
        ch.send('aw', { a: toB64(encodeAwarenessUpdate(awareness, [doc.clientID])) });
      } catch { /* ignore */ }
      doc.off('update', onDocUpdate);
      awareness.off('update', onAwUpdate);
      ch.close();
      awareness.destroy();
      doc.destroy();
    },
  };
}
