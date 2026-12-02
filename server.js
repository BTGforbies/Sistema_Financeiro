import http from 'node:http';
import { readFile, mkdir, writeFile, rename } from 'node:fs/promises';
import { randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const dataDir = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.join(root, 'data');
const dataFile = path.join(dataDir, 'finance.json');
const port = Number(process.env.PORT || 3000);
let localPassword = '';
try {
  const localEnv = await readFile(path.join(root, '.env'), 'utf8');
  localPassword = localEnv.match(/^ADMIN_PASSWORD=(.*)$/m)?.[1]?.trim() || '';
} catch (error) {
  if (error.code !== 'ENOENT') throw error;
}
const secret = process.env.ADMIN_PASSWORD || localPassword || process.env.ADMIN_TOKEN || '';
if (secret.length < 8) {
  console.error('Defina ADMIN_PASSWORD com pelo menos 8 caracteres antes de iniciar.');
  process.exit(1);
}
const publicOrigin = process.env.PUBLIC_ORIGIN || 'https://btgforbies.github.io';
const failedAuth = new Map();
const sessions = new Map();

let db;
try {
  db = JSON.parse(await readFile(dataFile, 'utf8'));
} catch (error) {
  if (error.code !== 'ENOENT') throw error;
  db = { entries: [], activity: [], visits: [], visitCount: 0 };
}
db.entries ??= [];
db.activity ??= [];
db.visits ??= [];
db.visitCount ??= 0;

let writes = Promise.resolve();
function persist() {
  writes = writes.then(async () => {
    await mkdir(dataDir, { recursive: true });
    const temporary = `${dataFile}.${randomUUID()}.tmp`;
    await writeFile(temporary, JSON.stringify(db, null, 2));
    await rename(temporary, dataFile);
  });
  return writes;
}
const json = (res, status, body) => {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
};
function passwordMatches(candidate) {
  const a = Buffer.from(candidate);
  const b = Buffer.from(secret);
  return a.length === b.length && timingSafeEqual(a, b);
}
function authorized(req) {
  const candidate = req.headers.authorization?.replace(/^Bearer /, '') || '';
  const expires = sessions.get(candidate);
  if (!expires) return false;
  if (expires <= Date.now()) {
    sessions.delete(candidate);
    return false;
  }
  return true;
}
function authLimited(req, password) {
  const key = req.socket.remoteAddress || 'unknown';
  if (passwordMatches(password)) {
    failedAuth.delete(key);
    return false;
  }
  const now = Date.now();
  const attempts = (failedAuth.get(key) || []).filter(time => now - time < 10 * 60_000);
  if (attempts.length >= 10) return true;
  attempts.push(now);
  if (failedAuth.size > 1000) failedAuth.clear();
  failedAuth.set(key, attempts);
  return false;
}
function record(action, detail) {
  db.activity.unshift({ id: randomUUID(), action, detail, at: new Date().toISOString() });
  db.activity = db.activity.slice(0, 300);
}
async function body(req) {
  let raw = '';
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > 32768) throw new Error('Payload muito grande.');
  }
  return JSON.parse(raw || '{}');
}
const validDate = value => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split('-').map(Number);
  const parsed = new Date(Date.UTC(year, month - 1, day));
  return parsed.getUTCFullYear() === year && parsed.getUTCMonth() + 1 === month && parsed.getUTCDate() === day;
};
function validateEntry(value) {
  const type = value.type;
  const title = String(value.title || '').trim();
  const category = String(value.category || '').trim();
  const note = String(value.note || '').trim();
  const amount = Number(value.amount);
  const date = String(value.date || '');
  if (!['income', 'expense'].includes(type) || !title || title.length > 80 ||
      !category || category.length > 40 || note.length > 240 ||
      !Number.isFinite(amount) || amount <= 0 || amount > 1e12 || !validDate(date)) {
    throw new Error('Confira tipo, descrição, categoria, valor e data.');
  }
  return { id: randomUUID(), type, title, category, note, amount: Math.round(amount * 100) / 100, date, recurring: Boolean(value.recurring), createdAt: new Date().toISOString() };
}

const assets = new Map([
  ['/', ['index.html', 'text/html; charset=utf-8']],
  ['/styles.css', ['styles.css', 'text/css; charset=utf-8']],
  ['/app.js', ['app.js', 'text/javascript; charset=utf-8']]
]);
const server = http.createServer(async (req, res) => {
  const pathname = new URL(req.url, 'http://localhost').pathname;
  if (req.headers.origin === publicOrigin) {
    res.setHeader('Access-Control-Allow-Origin', publicOrigin);
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
    res.setHeader('Vary', 'Origin');
  }
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Content-Security-Policy', "default-src 'self'; style-src 'self' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; script-src 'self'; img-src 'self' data:; base-uri 'none'; form-action 'self'");
  try {
    if (req.method === 'OPTIONS' && pathname.startsWith('/api/')) {
      res.writeHead(req.headers.origin === publicOrigin ? 204 : 403);
      res.end();
      return;
    }
    if (req.method === 'GET' && assets.has(pathname)) {
      const [filename, contentType] = assets.get(pathname);
      res.writeHead(200, { 'Content-Type': contentType });
      res.end(await readFile(path.join(root, filename)));
      return;
    }
    if (pathname === '/api/state' && req.method === 'GET') {
      if (!new URL(req.url, 'http://localhost').searchParams.has('refresh')) {
        db.visitCount++;
        db.visits.unshift({ id: randomUUID(), at: new Date().toISOString() });
        db.visits = db.visits.slice(0, 100);
        await persist();
      }
      json(res, 200, { entries: db.entries, activity: db.activity, visits: db.visits, visitCount: db.visitCount });
      return;
    }
    if (pathname === '/api/auth' && req.method === 'POST') {
      const password = String((await body(req)).password || '');
      if (authLimited(req, password)) return json(res, 429, { error: 'Muitas tentativas. Aguarde 10 minutos.' });
      if (!passwordMatches(password)) return json(res, 401, { error: 'Senha incorreta.' });
      if (sessions.size > 500) sessions.clear();
      const session = randomBytes(32).toString('base64url');
      sessions.set(session, Date.now() + 12 * 60 * 60_000);
      return json(res, 200, { token: session });
    }
    if (pathname === '/api/auth' && req.method === 'GET') {
      const ok = authorized(req);
      return json(res, ok ? 200 : 401, { ok });
    }
    if (pathname === '/api/logout' && req.method === 'POST') {
      const candidate = req.headers.authorization?.replace(/^Bearer /, '') || '';
      sessions.delete(candidate);
      return json(res, 200, { ok: true });
    }
    if (pathname.startsWith('/api/')) {
      if (!authorized(req)) return json(res, 401, { error: 'Faça login para editar.' });
      if (pathname === '/api/entries' && req.method === 'POST') {
        const entry = validateEntry(await body(req));
        db.entries.unshift(entry);
        record('Lançamento criado', `${entry.type === 'income' ? 'Entrada' : 'Saída'}: ${entry.title}`);
        await persist();
        return json(res, 201, { entry });
      }
      if (pathname.startsWith('/api/entries/') && req.method === 'DELETE') {
        const id = pathname.slice('/api/entries/'.length);
        const index = db.entries.findIndex(entry => entry.id === id);
        if (index < 0) return json(res, 404, { error: 'Lançamento não encontrado.' });
        const [entry] = db.entries.splice(index, 1);
        record('Lançamento excluído', `${entry.type === 'income' ? 'Entrada' : 'Saída'}: ${entry.title}`);
        await persist();
        return json(res, 200, { ok: true });
      }
      if (pathname.startsWith('/api/entries/') && req.method === 'PUT') {
        const id = pathname.slice('/api/entries/'.length);
        const index = db.entries.findIndex(entry => entry.id === id);
        if (index < 0) return json(res, 404, { error: 'Lançamento não encontrado.' });
        const updated = validateEntry(await body(req));
        db.entries[index] = { ...updated, id, createdAt: db.entries[index].createdAt };
        record('Lançamento alterado', `${updated.type === 'income' ? 'Entrada' : 'Saída'}: ${updated.title}`);
        await persist();
        return json(res, 200, { entry: db.entries[index] });
      }
    }
    json(res, 404, { error: 'Página não encontrada.' });
  } catch (error) {
    json(res, error instanceof SyntaxError || error.message?.startsWith('Confira') || error.message?.startsWith('Payload') ? 400 : 500,
      { error: error instanceof SyntaxError ? 'JSON inválido.' : error.message || 'Erro interno.' });
  }
});
server.listen(port, () => console.log(`Financeiro Tigas em http://localhost:${port}`));
export { server };
