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
  let peer, conn, reqId = 0, retry, openTimer, fails = 0;
  const pending = new Map();

  const dial = () => {
    clearTimeout(retry);
    if (!peer || peer.destroyed) return start();
    if (peer.disconnected) { peer.reconnect(); return; }
    if (conn && conn.open) return;
    if (conn) { const old = conn; conn = null; old.removeAllListeners(); old.close(); }
    onStatus && onStatus(fails >= 2
      ? 'No consigo conectar con el tablero. Si usas datos móviles, prueba conectándote a la WiFi.'
      : 'Conectando con el tablero…');
    const c = peer.connect(PEER_PREFIX + room, { reliable: true });
    conn = c;
    // Si la conexión se queda colgada (redes que bloquean WebRTC), reintentar
    clearTimeout(openTimer);
    openTimer = setTimeout(() => { if (conn === c && !c.open) { fails++; dial(); } }, 12000);
    c.on('open', () => { clearTimeout(openTimer); fails = 0; onStatus && onStatus(''); onOpen && onOpen(); });
    c.on('data', (msg) => {
      if (msg.type === 'state') onState(msg.state);
      if (msg.type === 'reply' && pending.has(msg.reqId)) {
        const p = pending.get(msg.reqId); pending.delete(msg.reqId);
        msg.ok ? p.resolve(msg.data) : p.reject(new Error(msg.data));
      }
    });
    c.on('close', () => { if (conn !== c) return; onStatus && onStatus('Conexión perdida. Reconectando…'); retry = setTimeout(dial, 1500); });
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
    connected: () => !!(conn && conn.open),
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

// ---------- Versión ----------
// Muestra la versión cargada y la compara con la última subida a GitHub:
//   ✓ al día  ·  hay una nueva: recarga  ·  se está publicando: espera
const REPO = 'gonzalordgz/sintonia';
const verNum = (txt) => Number((/n:\s*(\d+)/.exec(txt || '') || [])[1]) || 0;

function versionBadge() {
  if (typeof VERSION === 'undefined') return;
  const el = document.createElement('div');
  el.id = 'ver';
  el.className = 'ver';
  document.querySelector('header .brand')?.after(el);
  const show = (cls, html, title) => { el.className = 'ver ' + cls; el.innerHTML = html; el.title = title || ''; };
  show('', `v${VERSION.n}`, `Versión ${VERSION.n} · ${VERSION.date}`);
  if (['localhost', '127.0.0.1'].includes(location.hostname) || location.protocol === 'file:') return;

  const check = async () => {
    try {
      const [repo, site] = await Promise.all([
        fetch(`https://api.github.com/repos/${REPO}/contents/version.js?ref=main`, { headers: { Accept: 'application/vnd.github.raw' }, cache: 'no-store' }).then((r) => (r.ok ? r.text() : '')),
        fetch(`version.js?t=${Date.now()}`, { cache: 'no-store' }).then((r) => r.text()),
      ]);
      const latest = verNum(repo), live = verNum(site), mine = VERSION.n;
      if (!latest) return; // sin respuesta de GitHub (límite de consultas): solo mostrar la versión
      if (mine >= latest) show('ok', `v${mine} ✓`, `Tienes la última versión (${VERSION.date})`);
      else if (live >= latest) show('new', `v${mine} → v${latest}: <a href="#" onclick="location.reload();return false">recargar</a>`, 'Ya está publicada una versión nueva');
      else show('wait', `v${mine} · publicando v${latest}…`, 'GitHub está publicando la versión nueva; tarda 1-2 minutos');
      if (mine < latest) setTimeout(check, 20000);
    } catch {}
  };
  check();
  document.addEventListener('visibilitychange', () => { if (!document.hidden) check(); });
}
document.addEventListener('DOMContentLoaded', versionBadge);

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
