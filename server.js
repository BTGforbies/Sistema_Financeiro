import http from 'node:http';
import { readFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import worker from './api/worker.js';
import { LocalD1 } from './api/sqlite-adapter.mjs';

const root = path.dirname(fileURLToPath(import.meta.url));
const dataDir = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.join(root, 'data');
let password = process.env.ADMIN_PASSWORD;
if (!password) {
  try { password = (await readFile(path.join(root, '.env'), 'utf8')).match(/^ADMIN_PASSWORD=(.*)$/m)?.[1]?.trim(); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
}
if (!password) throw new Error('Defina ADMIN_PASSWORD no ambiente ou no arquivo .env.');
await mkdir(dataDir, { recursive: true });
const db = new LocalD1(path.join(dataDir, 'finance.sqlite'));
if (!db.sqlite.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'entries'").get()) {
  db.sqlite.exec(await readFile(path.join(root, 'api/drizzle/0000_finance.sql'), 'utf8'));
  // Preserva os lançamentos da versão anterior e mantém o JSON original como cópia.
  let previous;
  try { previous = JSON.parse(await readFile(path.join(dataDir, 'finance.json'), 'utf8')); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
  if (previous?.entries?.length) {
    db.sqlite.exec('BEGIN IMMEDIATE');
    try {
      const insert = db.sqlite.prepare(`INSERT INTO entries
        (id, type, title, category, note, amount_cents, date, recurring, version, created_at, updated_at, last_operation)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)`);
      for (const entry of previous.entries) {
        const created = entry.createdAt || new Date().toISOString();
        insert.run(entry.id, entry.type, entry.title, entry.category, entry.note || '', Math.round(entry.amount * 100), entry.date, entry.recurring ? 1 : 0, created, created, `legacy-${entry.id}`);
      }
      const log = db.sqlite.prepare('INSERT INTO activity (id, action, detail, at) VALUES (?, ?, ?, ?)');
      for (const row of previous.activity || []) log.run(row.id, row.action, row.detail, row.at);
      const visit = db.sqlite.prepare('INSERT INTO visits (id, at) VALUES (?, ?)');
      for (const row of previous.visits || []) visit.run(row.id, row.at);
      db.sqlite.exec('COMMIT');
    } catch (error) { db.sqlite.exec('ROLLBACK'); throw error; }
  }
}
const env = { DB: db, ADMIN_PASSWORD: password, PUBLIC_ORIGIN: process.env.PUBLIC_ORIGIN || 'https://btgforbies.github.io' };
const assets = new Map([
  ['/', ['index.html', 'text/html; charset=utf-8']],
  ['/app.js', ['app.js', 'text/javascript; charset=utf-8']],
  ['/finance-model.js', ['finance-model.js', 'text/javascript; charset=utf-8']],
  ['/styles.css', ['styles.css', 'text/css; charset=utf-8']]
]);
const server = http.createServer(async (incoming, outgoing) => {
  const url = new URL(incoming.url, 'http://localhost');
  try {
    if (incoming.method === 'GET' && assets.has(url.pathname)) {
      const [filename, type] = assets.get(url.pathname);
      const file = await readFile(path.join(root, filename));
      outgoing.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
      outgoing.end(file);
      return;
    }
    const request = new Request(url, { method: incoming.method, headers: incoming.headers,
      ...(['GET', 'HEAD'].includes(incoming.method) ? {} : { body: incoming, duplex: 'half' }) });
    const response = await worker.fetch(request, env);
    outgoing.writeHead(response.status, Object.fromEntries(response.headers));
    outgoing.end(Buffer.from(await response.arrayBuffer()));
  } catch {
    outgoing.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
    outgoing.end(JSON.stringify({ error: 'Não foi possível carregar a página.' }));
  }
});
const port = Number(process.env.PORT || 3000);
server.listen(port, '127.0.0.1', () => console.log(`Financeiro Tigas em http://localhost:${port}`));
process.on('SIGTERM', () => server.close(() => { db.close(); }));
export { server };
