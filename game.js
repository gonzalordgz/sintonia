// Lógica del juego. Se ejecuta en el navegador del tablero (el "anfitrión").
const Game = (() => {
  const MAX_LEVEL = 3;
  const START_LIVES = 3;
  const uid = () => Math.random().toString(36).slice(2, 10);
  const shuffle = (a) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

  function randomCode() {
    const L = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
    return Array.from({ length: 4 }, () => L[Math.floor(Math.random() * L.length)]).join('');
  }

  function newRoom(code) {
    return {
      code,
      players: [],          // {id, name, hand:[{n, clue}]}
      phase: 'lobby',       // lobby | playing | revealing | levelWon | won | lost
      level: 1,
      lives: START_LIVES,
      theme: null,
      themeDeck: shuffle([...Array(THEMES.length).keys()]),
      board: [],            // [{n, owner, clue, revealed, wrong}]
      log: [],
    };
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

  const say = (r, msg) => { r.log.push(msg); if (r.log.length > 8) r.log.shift(); };
  const totalCards = (r) => r.players.reduce((s, p) => s + p.hand.length, 0);

  // Devuelve el id del jugador (nuevo o existente). Lanza un texto si no se puede.
  function join(r, pid, name) {
    let p = r.players.find((x) => x.id === pid);
    if (p) return p.id;
    if (r.phase !== 'lobby') throw 'La partida ya ha empezado';
    name = String(name || '').trim().slice(0, 16);
    if (!name) throw 'Pon tu nombre';
    if (r.players.length >= 12) throw 'La sala está llena';
    p = { id: uid(), name, hand: [] };
    r.players.push(p);
    return p.id;
  }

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
        const { from, to } = a;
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

  // Lo que ve cada jugador: solo sus propios números (y los revelados)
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

  return { newRoom, join, act, view, randomCode };
})();
