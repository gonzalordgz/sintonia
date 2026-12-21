// Utilidades compartidas entre tablero y móvil
const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// ---------- Conexión (WebRTC con PeerJS) ----------
// El navegador del tablero hace de servidor: los móviles se conectan directamente a él.
const PEER_PREFIX = 'sintonia-v1-';
const PEER_OPTS = {
  debug: 1,
  config: { iceServers: [{ urls: 'stun:stun.l.google.com:19302' }, { urls: 'stun:stun1.l.google.com:19302' }] },
};

// Tablero: abre la sala y atiende a los móviles
function hostRoom(code, { onReady, onTaken, onMessage, onError }) {
  const peer = new Peer(PEER_PREFIX + code, PEER_OPTS);
  const conns = new Set();
  peer.on('open', () => onReady && onReady());
  peer.on('connection', (conn) => {
    conn.on('open', () => conns.add(conn));
    conn.on('data', (msg) => {
      const reply = (ok, data) => conn.open && conn.send({ type: 'reply', reqId: msg.reqId, ok, data });
      try { reply(true, onMessage(conn, msg)); } catch (e) { reply(false, String(e)); }
    });
    conn.on('close', () => conns.delete(conn));
    conn.on('error', () => conns.delete(conn));
  });
  peer.on('disconnected', () => setTimeout(() => !peer.destroyed && peer.reconnect(), 1000));
  peer.on('error', (err) => {
    if (err.type === 'unavailable-id') { peer.destroy(); onTaken && onTaken(); }
    else onError && onError(err);
  });
  return { conns, peer };
}

// Móvil: se conecta a la sala y mantiene la conexión
function joinRoom(room, { onOpen, onState, onStatus, onNotFound }) {
  let peer, conn, reqId = 0, retry;
  const pending = new Map();

  const dial = () => {
    clearTimeout(retry);
    if (!peer || peer.destroyed) return start();
    if (peer.disconnected) { peer.reconnect(); return; }
    if (conn && conn.open) return;
    onStatus && onStatus('Conectando con el tablero…');
    conn = peer.connect(PEER_PREFIX + room, { reliable: true });
    conn.on('open', () => { onStatus && onStatus(''); onOpen && onOpen(); });
    conn.on('data', (msg) => {
      if (msg.type === 'state') onState(msg.state);
      if (msg.type === 'reply' && pending.has(msg.reqId)) {
        const p = pending.get(msg.reqId); pending.delete(msg.reqId);
        msg.ok ? p.resolve(msg.data) : p.reject(new Error(msg.data));
      }
    });
    conn.on('close', () => { onStatus && onStatus('Conexión perdida. Reconectando…'); retry = setTimeout(dial, 1500); });
  };

  const start = () => {
    peer = new Peer(PEER_OPTS);
    peer.on('open', dial);
    peer.on('disconnected', () => setTimeout(() => !peer.destroyed && peer.reconnect(), 1000));
    peer.on('error', (err) => {
      if (err.type === 'peer-unavailable') { onNotFound && onNotFound(); retry = setTimeout(dial, 3000); }
      else { onStatus && onStatus('Problema de conexión. Reintentando…'); retry = setTimeout(dial, 2500); }
    });
  };

  // Al volver a la pantalla (el móvil se bloqueó), reconectar si hace falta
  document.addEventListener('visibilitychange', () => { if (!document.hidden && !(conn && conn.open)) dial(); });
  start();

  return {
    request(msg) {
      return new Promise((resolve, reject) => {
        if (!conn || !conn.open) return reject(new Error('Sin conexión con el tablero'));
        const id = ++reqId;
        pending.set(id, { resolve, reject });
        conn.send({ ...msg, reqId: id });
        setTimeout(() => { if (pending.has(id)) { pending.delete(id); reject(new Error('El tablero no responde')); } }, 8000);
      });
    },
  };
}

// ---------- Dibujo ----------
function themeHTML(th) {
  if (!th) return '';
  return `<div class="theme">
    <div class="t">${esc(th.t)}</div>
    <div class="q">${esc(th.q)}</div>
    <div class="scale"><div><b>1</b>${esc(th.lo)}</div><div class="bar"></div><div><b>100</b>${esc(th.hi)}</div></div>
  </div>`;
}

function hearts(n) { return '❤️'.repeat(Math.max(n, 0)) + '🖤'.repeat(Math.max(3 - n, 0)); }
