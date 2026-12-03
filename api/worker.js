const jsonHeaders = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };
class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
const encoder = new TextEncoder();
async function hash(value) {
  const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(value)));
  return Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
}
async function matchesPassword(candidate, secret) {
  const [a, b] = await Promise.all([hash(candidate), hash(secret)]);
  let difference = 0;
  for (let i = 0; i < a.length; i++) difference |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return difference === 0;
}
function randomToken() {
  return Array.from(crypto.getRandomValues(new Uint8Array(32)), byte => byte.toString(16).padStart(2, '0')).join('');
}
function entryValue(row) {
  return { id: row.id, type: row.type, title: row.title, category: row.category, note: row.note,
    amount: row.amount_cents / 100, date: row.date, recurring: Boolean(row.recurring), version: row.version,
    createdAt: row.created_at, updatedAt: row.updated_at, deletedAt: row.deleted_at };
}
function investmentValue(row) {
  return row ? { amount: row.amount_cents / 100, monthlyContribution: row.contribution_cents / 100,
    monthlyRate: row.monthly_rate_bps / 100, months: row.months, version: row.version, updatedAt: row.updated_at }
    : { amount: 0, monthlyContribution: 0, monthlyRate: 0, months: 12, version: 0, updatedAt: null };
}
function validateInvestment(value) {
  if (!value || typeof value !== 'object') throw new HttpError(400, 'Confira os valores dos investimentos.');
  const amount = Number(value.amount);
  const contribution = Number(value.monthlyContribution ?? 0);
  const rate = Number(value.monthlyRate ?? 0);
  const months = Number(value.months ?? 12);
  if (!Number.isFinite(amount) || amount < 0 || amount > 1e12 || !Number.isFinite(contribution) || contribution < 0 || contribution > 1e12
    || !Number.isFinite(rate) || rate < -100 || rate > 100 || !Number.isInteger(months) || months < 1 || months > 120
    || !Number.isInteger(value.version) || value.version < 0) throw new HttpError(400, 'Confira o valor guardado, o aporte, a taxa e o prazo.');
  return { amount: Math.round(amount * 100) / 100, monthlyContribution: Math.round(contribution * 100) / 100,
    monthlyRate: Math.round(rate * 100) / 100, months };
}
function sameInvestment(a, b) {
  return a.amount === b.amount && a.monthlyContribution === b.monthlyContribution && a.monthlyRate === b.monthlyRate && a.months === b.months;
}
function logValue(row) {
  return { id: row.id, action: row.action, detail: row.detail, entryId: row.entry_id, at: row.at,
    before: row.before_json ? JSON.parse(row.before_json) : null, after: row.after_json ? JSON.parse(row.after_json) : null };
}
function validDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T12:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}
function validate(value) {
  const title = String(value.title || '').trim();
  const category = String(value.category || '').trim();
  const note = String(value.note || '').trim();
  const amount = Number(value.amount);
  const cents = Math.round(amount * 100);
  const date = String(value.date || '');
  if (!['income', 'expense'].includes(value.type) || !title || title.length > 80 || !category || category.length > 40 ||
      note.length > 240 || !Number.isFinite(amount) || cents < 1 || cents > 100_000_000_000_000 || !validDate(date)) {
    throw new HttpError(400, 'Confira a descrição, a categoria, o valor e a data.');
  }
  return { type: value.type, title, category, note, cents, date, recurring: value.recurring === true ? 1 : 0 };
}
async function readBody(request) {
  if (Number(request.headers.get('Content-Length')) > 32768) throw new HttpError(413, 'Conteúdo muito grande.');
  const reader = request.body?.getReader();
  if (!reader) return {};
  const chunks = [];
  let size = 0;
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > 32768) { await reader.cancel(); throw new HttpError(413, 'Conteúdo muito grande.'); }
    chunks.push(value);
  }
  const buffer = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { buffer.set(chunk, offset); offset += chunk.length; }
  try { return JSON.parse(new TextDecoder().decode(buffer) || '{}'); }
  catch { throw new HttpError(400, 'Dados inválidos.'); }
}
async function sessionHash(request) {
  const token = request.headers.get('Authorization')?.match(/^Bearer ([a-f0-9]{64})$/)?.[1];
  return token ? hash(token) : null;
}
async function requireSession(request, db) {
  const key = await sessionHash(request);
  const session = key && await db.prepare('SELECT expires_at FROM sessions WHERE token_hash = ?').bind(key).first();
  if (!session || session.expires_at <= Date.now()) throw new HttpError(401, 'Entre com a senha para editar.');
  return key;
}
function audit(db, operation, action, before, after) {
  const entry = after || before;
  const detail = `${entry.title} · ${new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(entry.amount)}`;
  return db.prepare(`INSERT INTO activity (id, action, detail, entry_id, before_json, after_json, at)
    SELECT ?, ?, ?, ?, ?, ?, ? FROM entries WHERE id = ? AND last_operation = ?`)
    .bind(operation, action, detail, entry.id, before ? JSON.stringify(before) : null, after ? JSON.stringify(after) : null,
      new Date().toISOString(), entry.id, operation);
}
function sameEntry(row, value) {
  return row.type === value.type && row.title === value.title && row.category === value.category && row.note === value.note &&
    row.amount_cents === value.cents && row.date === value.date && row.recurring === value.recurring;
}
const validId = value => /^[a-zA-Z0-9_-]{1,100}$/.test(value);

async function handle(request, env) {
  const url = new URL(request.url);
  const pathname = url.pathname.replace(/\/$/, '') || '/';
  const db = env.DB;
  if (!db) throw new HttpError(503, 'O armazenamento está temporariamente indisponível.');
  if (pathname === '/' || pathname === '/api/health') {
    await db.prepare('SELECT id FROM entries LIMIT 1').first();
    return { ok: true, name: 'Financeiro Tigas' };
  }
  if (pathname === '/api/state' && request.method === 'GET') {
    const results = await db.batch([
      db.prepare('SELECT * FROM entries WHERE deleted_at IS NULL ORDER BY date DESC, created_at DESC'),
      db.prepare('SELECT * FROM activity ORDER BY at DESC, id DESC LIMIT 30'),
      db.prepare('SELECT id, at FROM visits ORDER BY at DESC, id DESC LIMIT 30'),
      db.prepare('SELECT COUNT(*) AS total FROM visits'),
      db.prepare("SELECT * FROM investment_reserve WHERE id = 'main'")
    ]);
    return { entries: results[0].results.map(entryValue), activity: results[1].results.map(logValue), visits: results[2].results,
      visitCount: results[3].results[0].total, investments: investmentValue(results[4].results[0]), syncedAt: new Date().toISOString() };
  }
  if (pathname === '/api/investments' && request.method === 'GET') {
    return { investments: investmentValue(await db.prepare("SELECT * FROM investment_reserve WHERE id = 'main'").first()) };
  }
  if (pathname === '/api/investments' && request.method === 'PUT') {
    await requireSession(request, db);
    const input = await readBody(request);
    const value = validateInvestment(input);
    const operation = String(input.operationId || crypto.randomUUID());
    if (!validId(operation)) throw new HttpError(400, 'Tentativa de salvamento inválida.');
    const replay = await db.prepare("SELECT after_json FROM activity WHERE id = ? AND action = 'Investimentos atualizados'").bind(operation).first();
    if (replay) {
      const saved = JSON.parse(replay.after_json);
      if (!sameInvestment(saved, value)) throw new HttpError(409, 'Esta tentativa já foi usada. Atualize os dados antes de salvar.');
      return { investments: saved };
    }
    const row = await db.prepare("SELECT * FROM investment_reserve WHERE id = 'main'").first();
    const before = investmentValue(row);
    if (before.version !== input.version) throw new HttpError(409, 'Os investimentos foram alterados em outro acesso. Atualize antes de salvar.');
    const now = new Date().toISOString();
    const saved = { ...value, version: before.version + 1, updatedAt: now };
    const values = [Math.round(value.amount * 100), Math.round(value.monthlyContribution * 100), Math.round(value.monthlyRate * 100), value.months, now, operation];
    const mutation = row
      ? db.prepare(`UPDATE investment_reserve SET amount_cents = ?, contribution_cents = ?, monthly_rate_bps = ?, months = ?,
          updated_at = ?, last_operation = ?, version = version + 1 WHERE id = 'main' AND version = ?`).bind(...values, before.version)
      : db.prepare(`INSERT OR IGNORE INTO investment_reserve (id, amount_cents, contribution_cents, monthly_rate_bps, months, updated_at, last_operation, version)
          VALUES ('main', ?, ?, ?, ?, ?, ?, 1)`).bind(...values);
    const detail = `Guardado: ${new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(saved.amount)} · Aporte mensal: ${new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(saved.monthlyContribution)} · ${saved.monthlyRate}% ao mês · ${saved.months} meses`;
    const audit = db.prepare(`INSERT OR IGNORE INTO activity (id, action, detail, entry_id, before_json, after_json, at)
      SELECT ?, 'Investimentos atualizados', ?, NULL, ?, ?, ? FROM investment_reserve WHERE id = 'main' AND last_operation = ?`)
      .bind(operation, detail, row ? JSON.stringify(before) : null, JSON.stringify(saved), now, operation);
    const results = await db.batch([mutation, audit]);
    if (!results[0].meta.changes) {
      const completed = await db.prepare("SELECT after_json FROM activity WHERE id = ? AND action = 'Investimentos atualizados'").bind(operation).first();
      if (completed && sameInvestment(JSON.parse(completed.after_json), value)) return { investments: JSON.parse(completed.after_json) };
      throw new HttpError(409, 'Os investimentos foram alterados em outro acesso. Atualize antes de salvar.');
    }
    return { investments: saved };
  }
  if (pathname === '/api/logs' && request.method === 'GET') {
    const kind = url.searchParams.get('kind') === 'visits' ? 'visits' : 'activity';
    const offset = Math.max(0, Number(url.searchParams.get('offset')) || 0);
    const { results } = await db.prepare(`SELECT * FROM ${kind} ORDER BY at DESC, id DESC LIMIT 50 OFFSET ?`).bind(offset).all();
    return { rows: kind === 'activity' ? results.map(logValue) : results, hasMore: results.length === 50 };
  }
  if (pathname === '/api/visits' && request.method === 'POST') {
    const value = await readBody(request);
    const id = String(value.id || '');
    if (!validId(id)) throw new HttpError(400, 'Registro de acesso inválido.');
    await db.prepare('INSERT OR IGNORE INTO visits (id, at) VALUES (?, ?)').bind(id, new Date().toISOString()).run();
    return { ok: true };
  }
  if (pathname === '/api/auth' && request.method === 'POST') {
    const { password } = await readBody(request);
    if (!env.ADMIN_PASSWORD) throw new HttpError(503, 'O acesso de edição está temporariamente indisponível.');
    const key = await hash(`${request.headers.get('CF-Connecting-IP') || 'unknown'}:${env.ADMIN_PASSWORD}`);
    const now = Date.now();
    const attempt = await db.prepare('SELECT attempts, expires_at FROM auth_attempts WHERE key_hash = ?').bind(key).first();
    if (attempt?.expires_at > now && attempt.attempts >= 10) throw new HttpError(429, 'Muitas tentativas. Aguarde 10 minutos.');
    if (!await matchesPassword(String(password || ''), env.ADMIN_PASSWORD)) {
      await db.prepare(`INSERT INTO auth_attempts (key_hash, attempts, expires_at) VALUES (?, 1, ?)
        ON CONFLICT(key_hash) DO UPDATE SET attempts = CASE WHEN expires_at <= ? THEN 1 ELSE attempts + 1 END,
        expires_at = CASE WHEN expires_at <= ? THEN excluded.expires_at ELSE expires_at END`)
        .bind(key, now + 600_000, now, now).run();
      throw new HttpError(401, 'Senha incorreta.');
    }
    const token = randomToken();
    await db.batch([
      db.prepare('DELETE FROM auth_attempts WHERE key_hash = ? OR expires_at <= ?').bind(key, now),
      db.prepare('DELETE FROM sessions WHERE expires_at <= ?').bind(now),
      db.prepare('INSERT INTO sessions (token_hash, expires_at) VALUES (?, ?)').bind(await hash(token), now + 43_200_000)
    ]);
    return { token };
  }
  if (pathname === '/api/auth' && request.method === 'GET') {
    await requireSession(request, db);
    return { ok: true };
  }
  if (pathname === '/api/logout' && request.method === 'POST') {
    const key = await sessionHash(request);
    if (key) await db.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(key).run();
    return { ok: true };
  }
  if (pathname === '/api/entries' && request.method === 'POST') {
    await requireSession(request, db);
    const input = await readBody(request);
    const value = validate(input);
    const id = String(input.id || crypto.randomUUID());
    if (!validId(id)) throw new HttpError(400, 'Identificador inválido.');
    const existing = await db.prepare('SELECT * FROM entries WHERE id = ?').bind(id).first();
    if (existing) {
      if (sameEntry(existing, value) && !existing.deleted_at) return { entry: entryValue(existing) };
      throw new HttpError(409, 'Esse lançamento já existe. Atualize a página antes de tentar novamente.');
    }
    const now = new Date().toISOString();
    const operation = crypto.randomUUID();
    const entry = { id, type: value.type, title: value.title, category: value.category, note: value.note, amount: value.cents / 100,
      date: value.date, recurring: Boolean(value.recurring), version: 1, createdAt: now, updatedAt: now, deletedAt: null };
    await db.batch([
      db.prepare(`INSERT INTO entries (id, type, title, category, note, amount_cents, date, recurring, created_at, updated_at, last_operation)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).bind(id, value.type, value.title, value.category, value.note, value.cents, value.date, value.recurring, now, now, operation),
      audit(db, operation, 'Lançamento criado', null, entry)
    ]);
    return { entry };
  }
  const match = pathname.match(/^\/api\/entries\/([a-zA-Z0-9_-]{1,100})(\/restore)?$/);
  if (match && ['PUT', 'DELETE', 'POST'].includes(request.method)) {
    await requireSession(request, db);
    const input = await readBody(request);
    const row = await db.prepare('SELECT * FROM entries WHERE id = ?').bind(match[1]).first();
    if (!row) throw new HttpError(404, 'Lançamento não encontrado.');
    if (!Number.isInteger(input.version) || input.version !== row.version) throw new HttpError(409, 'Este lançamento foi alterado em outro acesso. Atualize os dados antes de salvar.');
    const restore = match[2] && request.method === 'POST';
    if (!restore && row.deleted_at) throw new HttpError(409, 'Este lançamento já foi excluído.');
    const before = entryValue(row);
    const operation = crypto.randomUUID();
    const now = new Date().toISOString();
    let update;
    let action;
    let entry;
    if (request.method === 'PUT' && !match[2]) {
      const value = validate(input);
      action = 'Lançamento alterado';
      entry = { ...before, type: value.type, title: value.title, category: value.category, note: value.note, amount: value.cents / 100,
        date: value.date, recurring: Boolean(value.recurring), version: before.version + 1, updatedAt: now };
      update = db.prepare(`UPDATE entries SET type = ?, title = ?, category = ?, note = ?, amount_cents = ?, date = ?, recurring = ?,
        version = version + 1, updated_at = ?, last_operation = ? WHERE id = ? AND version = ? AND deleted_at IS NULL`)
        .bind(value.type, value.title, value.category, value.note, value.cents, value.date, value.recurring, now, operation, row.id, row.version);
    } else if (restore || request.method === 'DELETE') {
      action = restore ? 'Lançamento restaurado' : 'Lançamento excluído';
      entry = { ...before, deletedAt: restore ? null : now, version: before.version + 1, updatedAt: now };
      update = db.prepare(`UPDATE entries SET deleted_at = ?, version = version + 1, updated_at = ?, last_operation = ? WHERE id = ? AND version = ?`)
        .bind(entry.deletedAt, now, operation, row.id, row.version);
    } else throw new HttpError(405, 'Operação inválida.');
    const results = await db.batch([update, audit(db, operation, action, before, entry)]);
    if (!results[0].meta.changes) throw new HttpError(409, 'Este lançamento foi alterado em outro acesso. Atualize os dados antes de salvar.');
    return { entry };
  }
  throw new HttpError(404, 'Recurso não encontrado.');
}

export default {
  async fetch(request, env) {
    if (request.method === 'GET' && new URL(request.url).pathname === '/') {
      return Response.redirect('https://btgforbies.github.io/Sistema_Financeiro/', 302);
    }
    const origin = request.headers.get('Origin');
    const allowedOrigin = env.PUBLIC_ORIGIN || 'https://btgforbies.github.io';
    const cors = origin === allowedOrigin ? { 'Access-Control-Allow-Origin': allowedOrigin, 'Vary': 'Origin',
      'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS', 'Access-Control-Allow-Headers': 'Authorization, Content-Type' } : {};
    if (request.method === 'OPTIONS') return new Response(null, { status: origin === allowedOrigin ? 204 : 403, headers: cors });
    try {
      const result = await handle(request, env);
      return Response.json(result, { headers: { ...jsonHeaders, ...cors } });
    } catch (error) {
      if (!(error instanceof HttpError)) console.error('Financeiro Tigas: falha de armazenamento', error.message);
      return Response.json({ error: error instanceof HttpError ? error.message : 'Não foi possível concluir. Seus dados foram preservados; tente novamente.' },
        { status: error.status || 500, headers: { ...jsonHeaders, ...cors } });
    }
  }
};
