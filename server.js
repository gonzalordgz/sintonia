// Servidor del juego "Sintonía" (cooperativo de ordenar números con temas).
// Sin dependencias: node server.js  ->  http://localhost:3000
const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const THEMES = require('./themes');

const PORT = process.env.PORT || 3000;
const PUBLIC = path.join(__dirname, 'public');
const MAX_LEVEL = 3;
const START_LIVES = 3;

const rooms = new Map();

function lanIP() {
  // Prioriza la WiFi y descarta direcciones autoasignadas (169.254) y adaptadores virtuales
  const cands = [];
  for (const [name, list] of Object.entries(os.networkInterfaces())) {
    for (const i of list || []) {
      if (i.family !== 'IPv4' || i.internal || i.address.startsWith('169.254.')) continue;
      let score = 0;
      if (/wi-?fi|wlan|wireless/i.test(name)) score += 10;
      if (/vmware|virtual|vethernet|hyper-v|vbox|docker|wsl/i.test(name)) score -= 10;
      if (i.address.endsWith('.1')) score -= 2;
      cands.push({ score, address: i.address });
    }
  }
  cands.sort((a, b) => b.score - a.score);
  return cands[0]?.address || 'localhost';
}

function code() {
  const L = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  let c;
  do { c = Array.from({ length: 4 }, () => L[Math.floor(Math.random() * L.length)]).join(''); }
  while (rooms.has(c));
  return c;
}

const uid = () => Math.random().toString(36).slice(2, 10);
const shuffle = (a) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

function newRoom() {
  const r = {
    code: code(),
    players: [],          // {id, name, hand:[{n, clue}]}
    phase: 'lobby',       // lobby | playing | revealing | levelWon | won | lost
    level: 1,
    lives: START_LIVES,
    theme: null,
    themeDeck: shuffle([...Array(THEMES.length).keys()]),
    board: [],            // [{n, owner, clue, revealed, wrong}]
    log: [],
    clients: new Set(),
  };
  rooms.set(r.code, r);
  return r;
}

function drawTheme(r) {
  if (!r.themeDeck.length) r.themeDeck = shuffle([...Array(THEMES.length).keys()]);
  r.theme = THEMES[r.themeDeck.pop()];
}

function deal(r) {
  const deck = shuffle([...Array(100).keys()].map((i) => i + 1));
  for (const p of r.players) p.hand = Array.from({ length: r.level }, () => ({ n: deck.pop(), clue: '' })).sort((a, b) => a.n - b.n);
  r.board = [];
  r.phase = 'playing';
  drawTheme(r);
}

function say(r, msg) { r.log.push(msg); if (r.log.length > 8) r.log.shift(); }

function totalCards(r) { return r.players.reduce((s, p) => s + p.hand.length, 0); }

function act(r, pid, a) {
  const p = r.players.find((x) => x.id === pid);
  const lockedUpTo = r.board.filter((c) => c.revealed).length;
  switch (a.type) {
    case 'start':
      if (r.players.length < 2) throw 'Hacen falta al menos 2 jugadores';
      r.level = 1; r.lives = START_LIVES; r.log = [];
      deal(r); say(r, 'Empieza la partida: nivel 1');
      break;
    case 'theme':
      if (r.phase !== 'playing' || r.board.length) throw 'Solo se puede cambiar el tema antes de colocar cartas';
      drawTheme(r);
      break;
    case 'clue': {
      if (!p) throw 'No estás en la sala';
      const card = p.hand.find((c) => c.n === a.n);
      if (!card) throw 'Esa carta no es tuya';
      card.clue = String(a.clue || '').slice(0, 60);
      const onBoard = r.board.find((c) => c.n === a.n);
      if (onBoard) onBoard.clue = card.clue;
      break;
    }
    case 'place': {
      if (r.phase !== 'playing') throw 'Ahora no se pueden colocar cartas';
      if (!p) throw 'No estás en la sala';
      const card = p.hand.find((c) => c.n === a.n);
      if (!card) throw 'Esa carta no es tuya';
      if (!card.clue.trim()) throw 'Escribe primero tu pista';
      const existing = r.board.findIndex((c) => c.n === a.n);
      if (existing >= 0) r.board.splice(existing, 1);
      const idx = Math.max(lockedUpTo, Math.min(a.index ?? r.board.length, r.board.length));
      r.board.splice(idx, 0, { n: card.n, owner: p.id, clue: card.clue, revealed: false, wrong: false });
      break;
    }
    case 'move': {
      if (r.phase !== 'playing') throw 'Ahora no se pueden mover cartas';
      const from = a.from, to = a.to;
      if (from < lockedUpTo || to < lockedUpTo || to >= r.board.length || from >= r.board.length) throw 'Movimiento no válido';
      const [c] = r.board.splice(from, 1);
      r.board.splice(to, 0, c);
      break;
    }
    case 'unplace': {
      if (r.phase !== 'playing') throw 'Ahora no';
      const i = r.board.findIndex((c) => c.n === a.n && c.owner === pid && !c.revealed);
      if (i >= 0) r.board.splice(i, 1);
      break;
    }
    case 'reveal': {
      if (r.phase !== 'playing' && r.phase !== 'revealing') throw 'Ahora no se puede revelar';
      if (r.board.length < totalCards(r)) throw 'Aún faltan cartas por colocar en el tablero';
      r.phase = 'revealing';
      const next = r.board.find((c) => !c.revealed);
      if (!next) break;
      const maxPrev = Math.max(0, ...r.board.filter((c) => c.revealed).map((c) => c.n));
      next.revealed = true;
      if (next.n < maxPrev) {
        next.wrong = true; r.lives--;
        say(r, `¡Fallo! El ${next.n} iba antes del ${maxPrev}. Vidas: ${Math.max(r.lives, 0)}`);
      }
      if (r.lives <= 0) { r.phase = 'lost'; say(r, 'Os habéis quedado sin vidas.'); break; }
      if (r.board.every((c) => c.revealed)) {
        if (r.level >= MAX_LEVEL) { r.phase = 'won'; say(r, '¡Habéis superado los 3 niveles!'); }
        else { r.phase = 'levelWon'; say(r, `Nivel ${r.level} superado`); }
      }
      break;
    }
    case 'next':
      if (r.phase !== 'levelWon') throw 'Ahora no';
      r.level++; deal(r); say(r, `Nivel ${r.level}: ${r.level} cartas por jugador`);
      break;
    case 'lobby':
      r.phase = 'lobby'; r.board = []; r.players.forEach((x) => (x.hand = []));
      break;
    case 'kick':
      if (r.phase !== 'lobby') throw 'Solo en la sala de espera';
      r.players = r.players.filter((x) => x.id !== a.id);
      break;
    default: throw 'Acción desconocida';
  }
}

function view(r, pid) {
  const done = ['lost', 'won', 'levelWon'].includes(r.phase);
  const names = Object.fromEntries(r.players.map((p) => [p.id, p.name]));
  const me = r.players.find((p) => p.id === pid);
  return {
    code: r.code, phase: r.phase, level: r.level, maxLevel: MAX_LEVEL, lives: r.lives, theme: r.theme, log: r.log,
    total: totalCards(r),
    players: r.players.map((p) => ({ id: p.id, name: p.name, cards: p.hand.length, placed: r.board.filter((c) => c.owner === p.id).length })),
    board: r.board.map((c) => ({ owner: c.owner, name: names[c.owner] || '?', clue: c.clue, revealed: c.revealed, wrong: c.wrong, mine: c.owner === pid, n: c.revealed || done || c.owner === pid ? c.n : null })),
    me: me ? { id: me.id, name: me.name, hand: me.hand.map((c) => ({ ...c, placed: r.board.some((b) => b.n === c.n) })) } : null,
  };
}

function broadcast(r) {
  for (const c of r.clients) c.res.write(`data: ${JSON.stringify(view(r, c.pid))}\n\n`);
}

function body(req) {
  return new Promise((ok, ko) => {
    let d = '';
    req.on('data', (x) => { d += x; if (d.length > 1e5) req.destroy(); });
    req.on('end', () => { try { ok(d ? JSON.parse(d) : {}); } catch (e) { ko(e); } });
  });
}

const json = (res, status, obj) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(obj)); };
const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml' };

http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  try {
    if (url.pathname === '/api/info') return json(res, 200, { ip: lanIP(), port: PORT });
    if (url.pathname === '/api/exists') return json(res, 200, { exists: rooms.has(String(url.searchParams.get('room') || '').toUpperCase()) });
    if (url.pathname === '/api/room' && req.method === 'POST') return json(res, 200, { code: newRoom().code });

    if (url.pathname === '/api/join' && req.method === 'POST') {
      const b = await body(req);
      const r = rooms.get(String(b.room || '').toUpperCase());
      if (!r) return json(res, 404, { error: 'Sala no encontrada' });
      let p = r.players.find((x) => x.id === b.pid);
      if (!p) {
        if (r.phase !== 'lobby') return json(res, 400, { error: 'La partida ya ha empezado' });
        const name = String(b.name || '').trim().slice(0, 16);
        if (!name) return json(res, 400, { error: 'Pon tu nombre' });
        p = { id: uid(), name, hand: [] };
        r.players.push(p);
        broadcast(r);
      }
      return json(res, 200, { pid: p.id });
    }

    if (url.pathname === '/api/action' && req.method === 'POST') {
      const b = await body(req);
      const r = rooms.get(String(b.room || '').toUpperCase());
      if (!r) return json(res, 404, { error: 'Sala no encontrada' });
      try { act(r, b.pid, b.action || {}); } catch (e) { return json(res, 400, { error: String(e) }); }
      broadcast(r);
      return json(res, 200, { ok: true });
    }

    if (url.pathname === '/events') {
      const r = rooms.get(String(url.searchParams.get('room') || '').toUpperCase());
      if (!r) { res.writeHead(404); return res.end(); }
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
      const client = { res, pid: url.searchParams.get('pid') };
      r.clients.add(client);
      res.write(`data: ${JSON.stringify(view(r, client.pid))}\n\n`);
      const ping = setInterval(() => res.write(': ping\n\n'), 20000);
      req.on('close', () => { clearInterval(ping); r.clients.delete(client); });
      return;
    }

    let file = url.pathname === '/' ? '/index.html' : url.pathname;
    file = path.normalize(path.join(PUBLIC, file));
    if (!file.startsWith(PUBLIC)) { res.writeHead(403); return res.end(); }
    fs.readFile(file, (err, data) => {
      if (err) { res.writeHead(404); return res.end('No encontrado'); }
      res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
      res.end(data);
    });
  } catch (e) {
    json(res, 500, { error: 'Error del servidor' });
  }
}).listen(PORT, '0.0.0.0', () => {
  console.log(`\n  Sintonía en marcha`);
  console.log(`  Tablero (abre en el ordenador/TV):  http://localhost:${PORT}`);
  console.log(`  Móviles en la misma WiFi:           http://${lanIP()}:${PORT}\n`);
});
