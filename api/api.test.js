import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import worker from './worker.js';
import { LocalD1 } from './sqlite-adapter.mjs';

async function fixture() {
  const directory = await mkdtemp(path.join(tmpdir(), 'tigas-api-'));
  const filename = path.join(directory, 'finance.sqlite');
  let db = new LocalD1(filename);
  db.sqlite.exec(await readFile(new URL('./drizzle/0000_finance.sql', import.meta.url), 'utf8'));
  const env = { DB: db, ADMIN_PASSWORD: 'password-for-tests', PUBLIC_ORIGIN: 'https://btgforbies.github.io' };
  const call = async (url, method = 'GET', body, token) => {
    const response = await worker.fetch(new Request(`https://api.example${url}`, { method,
      headers: { Origin: env.PUBLIC_ORIGIN, ...(body ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}) }), env);
    return { status: response.status, body: response.status === 204 ? null : await response.json(), headers: response.headers };
  };
  const login = async () => (await call('/api/auth', 'POST', { password: env.ADMIN_PASSWORD })).body.token;
  return { call, login, env, reopen() { db.close(); db = new LocalD1(filename); env.DB = db; },
    async close() { db.close(); await rm(directory, { recursive: true, force: true }); } };
}
const entry = { id: 'record-test', type: 'income', title: 'Salário', category: 'Trabalho', amount: 1450.55, date: '2026-12-02', recurring: true };

test('dados e sessão sobrevivem à reinicialização; visitantes leem sem senha', async () => {
  const f = await fixture();
  try {
    const token = await f.login();
    assert.equal((await f.call('/api/entries', 'POST', entry)).status, 401);
    assert.equal((await f.call('/api/entries', 'POST', entry, token)).status, 200);
    assert.equal((await f.call('/api/entries', 'POST', entry, token)).status, 200);
    await f.call('/api/visits', 'POST', { id: 'visit-test' });
    await f.call('/api/visits', 'POST', { id: 'visit-test' });
    f.reopen();
    const state = await f.call('/api/state');
    assert.equal(state.status, 200);
    assert.equal(state.body.entries.length, 1);
    assert.equal(state.body.entries[0].amount, 1450.55);
    assert.equal(state.body.activity.length, 1);
    assert.equal(state.body.visitCount, 1);
    assert.equal(state.headers.get('Access-Control-Allow-Origin'), f.env.PUBLIC_ORIGIN);
    assert.equal((await f.call('/api/auth', 'GET', null, token)).status, 200);
  } finally { await f.close(); }
});
test('edições simultâneas não sobrescrevem dados; exclusão pode ser restaurada', async () => {
  const f = await fixture();
  try {
    const token = await f.login();
    await f.call('/api/entries', 'POST', entry, token);
    const updated = await f.call('/api/entries/record-test', 'PUT', { ...entry, version: 1, amount: 1700 }, token);
    assert.equal(updated.body.entry.version, 2);
    assert.equal((await f.call('/api/entries/record-test', 'PUT', { ...entry, version: 1, amount: 2000 }, token)).status, 409);
    assert.equal((await f.call('/api/entries/record-test', 'DELETE', { version: 2 }, token)).status, 200);
    assert.equal((await f.call('/api/state')).body.entries.length, 0);
    const restored = await f.call('/api/entries/record-test/restore', 'POST', { version: 3 }, token);
    assert.equal(restored.body.entry.amount, 1700);
    assert.equal((await f.call('/api/state')).body.entries.length, 1);
    const logs = (await f.call('/api/logs')).body.rows;
    assert.equal(logs.length, 4);
    assert.equal(logs.find(log => log.action === 'Lançamento alterado').before.amount, 1450.55);
    await f.call('/api/logout', 'POST', null, token);
    assert.equal((await f.call('/api/entries', 'POST', { ...entry, id: 'other' }, token)).status, 401);
  } finally { await f.close(); }
});
test('valores inválidos e senha incorreta são recusados', async () => {
  const f = await fixture();
  try {
    const token = await f.login();
    for (const invalid of [{ amount: 0 }, { date: '2026-02-30' }, { title: ' ' }, { amount: 'abc' }]) {
      assert.equal((await f.call('/api/entries', 'POST', { ...entry, ...invalid }, token)).status, 400);
    }
    for (let i = 0; i < 10; i++) assert.equal((await f.call('/api/auth', 'POST', { password: 'wrong' })).status, 401);
    assert.equal((await f.call('/api/auth', 'POST', { password: 'wrong' })).status, 429);
    assert.equal((await f.call('/api/state')).body.entries.length, 0);
    assert.equal((await f.call('/api/entries', 'OPTIONS')).status, 204);
  } finally { await f.close(); }
});
