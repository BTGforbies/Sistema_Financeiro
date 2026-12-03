import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { readFile } from 'node:fs/promises';
import worker from '../api/worker.js';
import { LocalD1, applyLocalMigrations } from '../api/sqlite-adapter.mjs';
import * as financeModel from '../finance-model.js';

const html = await readFile(new URL('../index.html', import.meta.url), 'utf8');
const script = (await readFile(new URL('../app.js', import.meta.url), 'utf8'))
  .replace(/^import\s+\{([^}]+)\}\s+from\s+[^;]+;\s*/, (_, names) => `const {${names}} = window.financeModel;\n`);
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
  await applyLocalMigrations(db);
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
    a.element('dashboardTab').click();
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
    b.element('dashboardTab').click();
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

test('salário em destaque, contas fixas e categorias salvam os valores no mês correto', async () => {
  const db = new LocalD1(':memory:');
  await applyLocalMigrations(db);
  const a = openBrowser({ DB: db, ADMIN_PASSWORD: 'password-for-tests' });
  const changeSalary = value => {
    a.element('salaryAmount').value = value;
    a.element('salaryAmount').dispatchEvent(new a.window.Event('input', { bubbles: true }));
    a.submit('salaryForm');
  };
  try {
    await until(() => !a.element('editSalary').disabled);
    assert.equal(a.element('salaryAmount').disabled, true);
    a.element('editSalary').click();
    a.element('adminToken').value = 'password-for-tests';
    a.submit('adminForm');
    await until(() => !a.element('salaryAmount').disabled);
    changeSalary('5000');
    await until(() => /5\.000,00/.test(a.element('balance').textContent) && !a.element('salarySave').disabled);
    changeSalary('5200');
    await until(() => /5\.200,00/.test(a.element('balance').textContent) && !a.element('salarySave').disabled);
    assert.equal(db.sqlite.prepare('SELECT COUNT(*) AS total FROM entries').get().total, 1);
    assert.equal(db.sqlite.prepare('SELECT version FROM entries').get().version, 2);
    assert.equal(a.element('fixedSection').open, false);
    a.element('fixedSection').open = true;
    a.element('addFixed').click();
    assert.equal(a.element('entryRecurring').checked, true);
    assert.equal(a.element('entryCategory').tagName, 'SELECT');
    a.element('entryTitle').value = 'Internet';
    a.element('entryAmount').value = '150';
    a.element('entryCategory').value = '__new';
    a.element('entryCategory').dispatchEvent(new a.window.Event('change', { bubbles: true }));
    assert.equal(a.element('newCategoryField').hidden, false);
    a.element('newCategory').value = 'Serviços';
    a.submit('entryForm');
    await until(() => a.element('fixedList').textContent.includes('Internet') && !a.element('entrySubmit').disabled);
    assert.match(a.element('heroFixed').textContent, /150,00/);
    assert.match(a.element('fixedTotal').textContent, /150,00/);
    assert.equal(a.element('fixedCount').textContent, '1 conta');
    assert.equal(a.element('expenseCount').textContent, '0 lançamentos');
    a.element('addExpense').click();
    assert.equal(a.window.document.activeElement, a.element('quickAmount'));
    a.element('quickTitle').value = 'Compras do mês';
    a.element('quickAmount').value = '300';
    a.element('quickCategory').value = 'Mercado';
    a.submit('quickExpenseForm');
    await until(() => /4\.750,00/.test(a.element('balance').textContent) && !a.element('quickExpenseSave').disabled);
    assert.match(a.element('expenseList').textContent, /Compras do mês/);
    assert.match(a.element('categoryBars').textContent, /Serviços/);
    a.element('nextMonth').click();
    assert.equal(a.element('salaryAmount').value, '5200');
    assert.match(a.element('balance').textContent, /5\.050,00/);
    changeSalary('5400');
    await until(() => /5\.250,00/.test(a.element('balance').textContent) && !a.element('salarySave').disabled);
    assert.equal(db.sqlite.prepare("SELECT COUNT(*) AS total FROM entries WHERE category = 'Salário'").get().total, 2);
    a.element('prevMonth').click();
    assert.equal(a.element('salaryAmount').value, '5200');
    assert.match(a.element('balance').textContent, /4\.750,00/);
    a.element('dashboardTab').click();
    assert.equal(a.element('dashboardPanel').hidden, false);
    assert.equal(a.element('dataPanel').hidden, true);
    assert.match(a.element('income').textContent, /5\.200,00/);
    a.element('logsTab').click();
    assert.equal(a.element('logsPanel').hidden, false);
    assert.equal(a.element('dashboardPanel').hidden, true);
    a.element('dataTab').click();
    a.element('addIncome').click();
    assert.equal(a.element('entryCategory').value, 'Outros');
    a.element('entryTitle').value = 'Freela';
    a.element('entryAmount').value = '250';
    a.submit('entryForm');
    await until(() => a.element('otherIncomeList').textContent.includes('Freela') && !a.element('entrySubmit').disabled);
    assert.equal(a.element('salaryAmount').value, '5200');
    assert.match(a.element('heroOther').textContent, /250,00/);
    assert.match(a.element('balance').textContent, /5\.000,00/);
  } finally { a.close(); db.close(); }
});

test('gasto rápido exige apenas o valor, pede senha e evita duplicação ao repetir uma tentativa', async () => {
  const db = new LocalD1(':memory:');
  await applyLocalMigrations(db);
  const a = openBrowser({ DB: db, ADMIN_PASSWORD: 'password-for-tests' });
  try {
    await until(() => !a.element('quickAmount').disabled);
    a.element('quickAmount').value = '12,50';
    a.submit('quickExpenseForm');
    await until(() => a.element('adminDialog').open);
    assert.equal(db.sqlite.prepare('SELECT COUNT(*) AS total FROM entries').get().total, 0);
    a.element('adminToken').value = 'password-for-tests';
    a.submit('adminForm');
    await until(() => a.element('expenseList').textContent.includes('12,50') && !a.element('quickExpenseSave').disabled);
    const first = db.sqlite.prepare('SELECT * FROM entries').get();
    assert.equal(first.title, 'Gasto');
    assert.equal(first.recurring, 0);
    assert.equal(first.date, new Date().toLocaleDateString('sv-SE'));
    assert.equal(a.element('quickAmount').value, '');
    assert.equal(a.window.document.activeElement, a.element('quickAmount'));
    a.element('quickAmount').value = '25';
    a.element('quickTitle').value = 'Táxi';
    a.element('quickCategory').value = 'Transporte';
    a.submit('quickExpenseForm');
    a.submit('quickExpenseForm');
    await until(() => a.element('expenseList').textContent.includes('Táxi') && !a.element('quickExpenseSave').disabled);
    assert.equal(db.sqlite.prepare('SELECT COUNT(*) AS total FROM entries').get().total, 2);
    const originalFetch = a.window.fetch;
    let loseResponse = true;
    a.window.fetch = async (url, options = {}) => {
      const response = await originalFetch(url, options);
      if (url.endsWith('/api/entries') && options.method === 'POST' && loseResponse) {
        loseResponse = false;
        throw new TypeError('Resposta perdida após o banco confirmar.');
      }
      return response;
    };
    a.element('quickAmount').value = '8,75';
    a.element('quickTitle').value = 'Café';
    a.element('quickCategory').value = 'Lanche';
    a.submit('quickExpenseForm');
    await until(() => a.element('quickExpenseError').textContent && !a.element('quickExpenseSave').disabled);
    assert.equal(a.element('quickAmount').value, '8,75');
    assert.equal(db.sqlite.prepare('SELECT COUNT(*) AS total FROM entries').get().total, 3);
    a.submit('quickExpenseForm');
    await until(() => a.element('expenseList').textContent.includes('Café') && !a.element('quickExpenseSave').disabled);
    assert.equal(db.sqlite.prepare('SELECT COUNT(*) AS total FROM entries').get().total, 3);
    assert.equal(db.sqlite.prepare('SELECT COUNT(*) AS total FROM activity').get().total, 3);
    a.element('quickAmount').value = '19,90';
    a.element('quickTitle').value = 'Com observação';
    a.element('quickExpenseDetails').click();
    assert.equal(a.element('entryDialog').open, true);
    assert.equal(a.element('entryAmount').value, '19.9');
    a.element('entryNote').value = 'Pago';
    a.submit('entryForm');
    await until(() => a.element('expenseList').textContent.includes('Com observação') && !a.element('entrySubmit').disabled);
    assert.equal(a.element('quickAmount').value, '');
    assert.equal(db.sqlite.prepare("SELECT note FROM entries WHERE title = 'Com observação'").get().note, 'Pago');
  } finally { a.close(); db.close(); }
});

test('investimentos mostram a projeção, sincronizam entre navegadores e preservam edições concorrentes', async () => {
  const db = new LocalD1(':memory:');
  await applyLocalMigrations(db);
  const env = { DB: db, ADMIN_PASSWORD: 'password-for-tests' };
  const a = openBrowser(env), b = openBrowser(env);
  try {
    await until(() => !a.element('editInvestments').disabled && !b.element('editInvestments').disabled);
    assert.equal(a.element('investmentAmount').disabled, true);
    a.element('editInvestments').click();
    a.element('adminToken').value = env.ADMIN_PASSWORD;
    a.submit('adminForm');
    await until(() => !a.element('investmentAmount').disabled);
    a.element('salaryAmount').value = '2500';
    a.submit('salaryForm');
    await until(() => /2\.500,00/.test(a.element('balance').textContent) && !a.element('salarySave').disabled);
    a.element('investmentAmount').value = '1.000,00';
    a.element('investmentContribution').value = '100,00';
    a.element('investmentRate').value = '1';
    a.element('investmentMonths').value = '3';
    a.element('investmentMonths').dispatchEvent(new a.window.Event('change', { bubbles: true }));
    assert.match(a.element('investmentProjection').textContent, /1\.333,31/);
    assert.match(a.element('investmentCombined').textContent, /3\.500,00/);
    a.submit('investmentForm');
    a.submit('investmentForm');
    await until(() => db.sqlite.prepare('SELECT version FROM investment_reserve').get()?.version === 1 && !a.element('investmentSave').disabled);
    assert.equal(db.sqlite.prepare('SELECT COUNT(*) AS total FROM entries').get().total, 1);
    assert.match(a.element('balance').textContent, /2\.500,00/);
    b.refresh();
    await until(() => /1\.333,31/.test(b.element('investmentProjection').textContent));
    assert.equal(b.element('investmentAmount').value, '1.000,00');
    assert.equal(b.element('investmentAmount').disabled, true);
    a.element('investmentAmount').value = '1500';
    a.element('investmentAmount').dispatchEvent(new a.window.Event('input', { bubbles: true }));
    b.element('editInvestments').click();
    b.element('adminToken').value = env.ADMIN_PASSWORD;
    b.submit('adminForm');
    await until(() => !b.element('investmentAmount').disabled);
    b.element('investmentAmount').value = '2000';
    b.submit('investmentForm');
    await until(() => db.sqlite.prepare('SELECT version FROM investment_reserve').get().version === 2 && !b.element('investmentSave').disabled);
    a.submit('investmentForm');
    await until(() => !a.element('investmentReload').hidden && !a.element('investmentSave').disabled);
    assert.equal(a.element('investmentAmount').value, '1500');
    a.element('investmentReload').click();
    await until(() => a.element('investmentAmount').value === '2.000,00');
    const originalFetch = a.window.fetch;
    let loseResponse = true;
    a.window.fetch = async (url, options = {}) => {
      const response = await originalFetch(url, options);
      if (url.endsWith('/api/investments') && options.method === 'PUT' && loseResponse) {
        loseResponse = false;
        throw new TypeError('Resposta perdida após salvar.');
      }
      return response;
    };
    a.element('investmentAmount').value = '2100';
    a.submit('investmentForm');
    await until(() => a.element('investmentError').textContent && !a.element('investmentSave').disabled);
    assert.equal(a.element('investmentAmount').value, '2100');
    a.submit('investmentForm');
    await until(() => !a.element('investmentError').textContent && !a.element('investmentSave').disabled);
    assert.equal(db.sqlite.prepare('SELECT version FROM investment_reserve').get().version, 3);
    assert.equal(db.sqlite.prepare("SELECT COUNT(*) AS total FROM activity WHERE action = 'Investimentos atualizados'").get().total, 3);
    a.element('nextMonth').click();
    assert.equal(a.element('investmentAmount').value, '2.100,00');
    assert.match(a.element('balance').textContent, /2\.500,00/);
    assert.equal(db.sqlite.prepare('SELECT COUNT(*) AS total FROM investment_reserve').get().total, 1);
  } finally { a.close(); b.close(); db.close(); }
});
