// Servidor local opcional para "Sintonía".
// El juego funciona sin servidor (GitHub Pages): la partida vive en el navegador del tablero
// y los móviles le hablan por un servidor público de mensajería (MQTT). Este archivo solo sirve las páginas
// en local y le dice al tablero la IP de la red para que el QR funcione desde los móviles.
//   node server.js  ->  http://localhost:3000
const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');

const PORT = process.env.PORT || 3000;
const ROOT = __dirname;
const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon' };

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

http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname === '/api/info') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ ip: lanIP(), port: PORT }));
  }
  const file = path.normalize(path.join(ROOT, url.pathname === '/' ? '/index.html' : url.pathname));
  const type = MIME[path.extname(file)];
  // Solo archivos de la carpeta del juego, y nunca server.js ni nada oculto (.git…)
  if (!file.startsWith(ROOT + path.sep) || !type || file === __filename || /[\\/]\./.test(file.slice(ROOT.length))) {
    res.writeHead(404); return res.end('No encontrado');
  }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); return res.end('No encontrado'); }
    res.writeHead(200, { 'Content-Type': type });
    res.end(data);
  });
}).listen(PORT, '0.0.0.0', () => {
  console.log(`\n  Sintonía en marcha`);
  console.log(`  Tablero (abre en el ordenador/TV):  http://localhost:${PORT}`);
  console.log(`  Móviles en la misma WiFi:           http://${lanIP()}:${PORT}\n`);
});
