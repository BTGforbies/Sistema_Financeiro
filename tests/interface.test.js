import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { readFile } from 'node:fs/promises';
import worker from '../api/worker.js';
import { LocalD1 } from '../api/sqlite-adapter.mjs';
import * as financeModel from '../finance-model.js';

const html = await readFile(new URL('../index.html', import.meta.url), 'utf8');
const script = (await readFile(new URL('../app.js', import.meta.url), 'utf8'))
  .replace(/^import .*?;\s*/, 'const { monthKey, entriesForMonth, calculateTotals } = window.financeModel;\n');
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(check) {
  for (let attempt = 0; attempt < 100; attempt++) { if (check()) return; await pause(10); }
  assert.ok(check(), 'A interface não chegou ao estado esperado.');
}
function openBrowser(env) {
  const dom = new JSDOM(html, { url: 'http://localhost:3000/', runScripts: 'outside-only', pretendToBeVisual: true });
  const { window } = dom;
  window.financeModel = financeModel;
  window.confirm = () => true;
  if (!window.HTMLDialogElement.prototype.showModal) {
    window.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
    window.HTMLDialogElement.prototype.close = function () { this.open = false; };
  }
  window.fetch = async (url, options = {}) => worker.fetch(new Request(new URL(url, window.location.href), {
    method: options.method || 'GET', headers: options.headers, body: options.body
  }), env);
  window.eval(script);
  const element = id => window.document.getElementById(id);
  const submit = id => element(id).dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
  return { window, element, submit, refresh() { window.dispatchEvent(new window.Event('online')); }, close() { window.close(); } };
}
test('login, formulário, edição, exclusão e leitura em outro navegador usam o mesmo banco', async () => {
  const db = new LocalD1(':memory:');
  db.sqlite.exec(await readFile(new URL('../api/drizzle/0000_finance.sql', import.meta.url), 'utf8'));
  const env = { DB: db, ADMIN_PASSWORD: 'password-for-tests' };
  const a = openBrowser(env), b = openBrowser(env);
  try {
    await until(() => !a.element('adminButton').disabled && !b.element('adminButton').disabled);
    assert.equal(a.element('addButton').hidden, true);
    assert.equal(b.element('addButton').hidden, true);
    a.element('adminButton').click();
    a.element('adminToken').value = 'errada';
    a.submit('adminForm');
    await until(() => a.element('adminError').textContent === 'Senha incorreta.');
    a.element('adminToken').value = env.ADMIN_PASSWORD;
    a.submit('adminForm');
    await until(() => !a.element('addButton').hidden);
    a.element('addButton').click();
    a.element('entryTitle').value = 'Salário de teste';
    a.window.document.querySelector('[name=type][value=income]').checked = true;
    a.element('entryAmount').value = '1250.75';
    a.element('entryCategory').value = 'Salário';
    a.element('entryRecurring').checked = true;
    a.submit('entryForm');
    a.submit('entryForm');
    await until(() => a.element('timelineList').textContent.includes('Salário de teste'));
    assert.equal(a.window.document.querySelectorAll('.event').length, 1);
    assert.match(a.element('income').textContent, /1\.250,75/);
    b.refresh();
    await until(() => b.element('timelineList').textContent.includes('Salário de teste'));
    assert.equal(b.window.document.querySelectorAll('[data-edit]').length, 0);
    a.window.document.querySelector('[data-edit]').click();
    a.element('entryAmount').value = '1400';
    a.submit('entryForm');
    await until(() => /1\.400,00/.test(a.element('income').textContent));
    await until(() => !a.element('entrySubmit').disabled);
    a.window.document.querySelector('[data-delete]').click();
    await until(() => a.element('timelineList').textContent.includes('Nenhuma movimentação'));
    await until(() => a.window.document.querySelector('[data-restore]'));
    a.window.document.querySelector('[data-restore]').click();
    await until(() => a.element('timelineList').textContent.includes('Salário de teste'));
    assert.equal(a.window.document.querySelector('[data-restore]'), null);
    a.element('adminButton').click();
    await until(() => a.element('addButton').hidden);
    assert.equal(a.window.document.querySelectorAll('[data-edit]').length, 0);
    assert.equal(a.window.sessionStorage.getItem('tigas-admin-session'), null);
    assert.match(a.element('income').textContent, /1\.400,00/);
  } finally { a.close(); b.close(); db.close(); }
});
