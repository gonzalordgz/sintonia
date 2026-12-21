// Utilidades compartidas entre tablero y móvil
const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// ---------- Conexión (servidor público de mensajería MQTT, por WebSocket seguro) ----------
// El navegador del tablero hace de servidor y guarda la partida. Tablero y móviles se hablan
// a través de un servidor público de mensajería, igual que cuando se carga una web, así que
// funciona desde cualquier red (otra WiFi, datos móviles…). Canales de una sala:
//   <base>/host      avisos del tablero: «estoy aquí» (cada 10 s y cuando alguien pregunta)
//   <base>/h         móviles -> tablero (y la pregunta «¿hay tablero?»)
//   <base>/c/<cid>   tablero -> un móvil concreto
const BROKER = 'wss://broker.emqx.io:8084/mqtt';
const TOPIC = (room) => `sintonia/v1/${room}`;
const rid = () => Math.random().toString(36).slice(2, 10) + Math.random().toString(36).slice(2, 6);
const mqttConnect = (opts) => mqtt.connect(BROKER, { clean: true, keepalive: 30, reconnectPeriod: 2000, connectTimeout: 10000, ...opts });
const parse = (buf) => { try { const s = buf.toString(); return s ? JSON.parse(s) : null; } catch { return null; } };

// Tablero: abre la sala y atiende a los móviles
function hostRoom(code, { onReady, onTaken, onMessage, onError }) {
  const base = TOPIC(code);
  const idKey = 'sintonia_host_id_' + code;           // mismo id al recargar: la sala sigue siendo nuestra
  const myId = localStorage.getItem(idKey) || rid();
  localStorage.setItem(idKey, myId);
  const session = rid();                              // cambia en cada carga: los móviles se vuelven a presentar
  const conns = new Set();
  const byCid = new Map();
  let claimed = false, gaveUp = false;
  const client = mqttConnect({ clientId: 'sh_' + rid() });
  const announce = (extra) => client.connected && client.publish(base + '/host', JSON.stringify({ id: myId, session, ...extra }), { qos: 0 });

  client.on('connect', () => {
    client.subscribe([base + '/host', base + '/h'], { qos: 1 }, () => {
      if (claimed) { announce(); onReady && onReady(); return; }   // reconexión
      // ¿Hay ya otro tablero con este código? Si nadie contesta en 1,5 s, la sala es nuestra
      client.publish(base + '/h', JSON.stringify({ type: 'who', cid: 'host_' + session }), { qos: 0 });
      setTimeout(() => { if (gaveUp || claimed) return; claimed = true; announce(); onReady && onReady(); }, 1500);
    });
  });
  client.on('offline', () => onError && onError({ type: 'network' }));
  client.on('error', (e) => onError && onError({ type: 'server-error', message: String(e) }));
  setInterval(() => claimed && announce(), 10000);
  window.addEventListener('pagehide', () => claimed && announce({ gone: true }));

  client.on('message', (topic, buf) => {
    const msg = parse(buf);
    if (!msg) return;
    if (topic === base + '/host') {
      if (!claimed && !gaveUp && msg.id && msg.id !== myId && !msg.gone) { gaveUp = true; client.end(true); onTaken && onTaken(); }
      return;
    }
    if (!claimed || !msg.cid) return;
    if (msg.type === 'who') { if (msg.cid !== 'host_' + session) announce(); return; }
    let conn = byCid.get(msg.cid);
    if (!conn) {
      conn = { cid: msg.cid, open: true, pid: null, lastReq: 0, seen: 0,
        send: (o) => client.publish(`${base}/c/${conn.cid}`, JSON.stringify(o), { qos: 1 }) };
      byCid.set(msg.cid, conn); conns.add(conn);
    }
    conn.seen = Date.now();
    if (msg.type === 'ping' || !msg.reqId) return;
    if (msg.reqId <= conn.lastReq) return;            // mensaje repetido: no aplicar dos veces
    conn.lastReq = msg.reqId;
    const reply = (ok, data) => conn.send({ type: 'reply', reqId: msg.reqId, ok, data });
    try { reply(true, onMessage(conn, msg)); } catch (e) { reply(false, String(e)); }
  });

  // Olvidar móviles que llevan rato sin dar señales (cerraron la página)
  setInterval(() => {
    for (const c of conns) if (Date.now() - c.seen > 120000) { conns.delete(c); byCid.delete(c.cid); }
  }, 30000);

  return { conns, client };
}

// Móvil: se conecta a la sala y mantiene la conexión
function joinRoom(room, { onOpen, onState, onStatus, onNotFound }) {
  const base = TOPIC(room);
  const cid = rid();
  let hostSession = null, lastSeen = 0, reqId = 0, lookTimer;
  const pending = new Map();
  const client = mqttConnect({ clientId: 'sp_' + cid });
  const toHost = (o) => client.publish(base + '/h', JSON.stringify({ ...o, cid }), { qos: 1 });
  const ask = () => client.connected && toHost({ type: 'who' });
  const lost = (text) => { hostSession = null; onStatus && onStatus(text); };

  onStatus && onStatus('Conectando…');
  client.on('connect', () => {
    hostSession = null;
    onStatus && onStatus('Buscando el tablero…');
    client.subscribe([base + '/host', `${base}/c/${cid}`], { qos: 1 }, ask);
    clearTimeout(lookTimer);
    lookTimer = setTimeout(() => { if (!hostSession) { onNotFound && onNotFound(); onStatus && onStatus('Esperando a que se abra el tablero de la sala ' + room + '…'); } }, 4000);
  });
  client.on('offline', () => lost('Sin conexión. Reconectando…'));
  client.on('reconnect', () => onStatus && onStatus('Reconectando…'));

  client.on('message', (topic, buf) => {
    const msg = parse(buf);
    if (!msg) return;
    if (topic === base + '/host') {
      if (msg.gone) { if (msg.session === hostSession) lost('El tablero se ha cerrado. Esperando a que vuelva…'); return; }
      lastSeen = Date.now();
      if (msg.session !== hostSession) {       // tablero nuevo o recargado: presentarse
        hostSession = msg.session; clearTimeout(lookTimer);
        onStatus && onStatus(''); onOpen && onOpen();
      }
      return;
    }
    if (msg.type === 'state') onState(msg.state);
    if (msg.type === 'reply' && pending.has(msg.reqId)) {
      const p = pending.get(msg.reqId); pending.delete(msg.reqId);
      msg.ok ? p.resolve(msg.data) : p.reject(new Error(msg.data));
    }
  });

  setInterval(() => {
    if (!client.connected) return;
    if (hostSession && Date.now() - lastSeen > 35000) lost('El tablero no responde. Esperando…');
    if (!hostSession) ask();                     // seguir preguntando hasta que aparezca
  }, 5000);
  setInterval(() => { if (hostSession && client.connected) toHost({ type: 'ping' }); }, 25000);
  // Al volver a la pantalla (el móvil se bloqueó), reconectar si hace falta
  document.addEventListener('visibilitychange', () => { if (document.hidden) return; if (!client.connected) client.reconnect(); else ask(); });

  return {
    connected: () => client.connected && !!hostSession,
    request(msg) {
      return new Promise((resolve, reject) => {
        if (!client.connected || !hostSession) return reject(new Error('Sin conexión con el tablero'));
        const id = ++reqId;
        pending.set(id, { resolve, reject });
        toHost({ ...msg, reqId: id });
        setTimeout(() => { if (pending.has(id)) { pending.delete(id); reject(new Error('El tablero no responde')); } }, 10000);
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
