import { monthKey, entriesForMonth, calculateTotals, isSalary, parseMoney, projectInvestments } from './finance-model.js?v=investimentos-1';

const $ = id => document.getElementById(id);
const money = value => new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(value);
const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
const colors = ['#62b4ff', '#6f89ff', '#9b8dff', '#5ce0df', '#e6a4e8', '#f4b47e', '#75cfc2', '#8bafd8'];
const defaultCategories = ['Transporte', 'Lanche', 'Mercado', 'Moradia', 'Saúde', 'Lazer', 'Educação', 'Salário', 'Outros'];
const salaryDrafts = new Map();
const quickDrafts = new Map();
const storage = {
  get(key) { try { return sessionStorage.getItem(key); } catch { return null; } },
  set(key, value) { try { sessionStorage.setItem(key, value); } catch {} },
  remove(key) { try { sessionStorage.removeItem(key); } catch {} }
};
let month = monthKey(new Date());
let state = null;
let apiBase = '';
let token = storage.get('tigas-admin-session') || '';
let ready = false;
let loadSequence = 0;
let saving = false;
let selectedLog = 'activity';
let logRows = [];
let hasMoreLogs = false;
let entryId = null;
let entryVersion = null;
let resumeForm = false;
let resumeNewEntry = null;
let focusSalaryAfterLogin = false;
let displayedSalary = null;
let quickSaving = false;
let resumeQuickExpense = false;
let resumeQuickDetails = false;
let entryQuickMonth = null;
let investmentDraft = null;
let investmentSaving = false;
let focusInvestmentsAfterLogin = false;

function status(message = '') {
  $('statusText').textContent = message;
  $('status').hidden = !message;
}
function toast(message) {
  $('toast').textContent = message;
  $('toast').hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => { $('toast').hidden = true; }, 3500);
}
async function request(path, options = {}) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 20000);
  try {
    const response = await fetch(`${apiBase}${path}`, { ...options, cache: 'no-store', signal: controller.signal,
      headers: { ...(options.body ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}), ...options.headers } });
    const data = await response.json();
    if (!response.ok) {
      const error = new Error(data.error || 'Não foi possível concluir a operação.');
      error.status = response.status;
      if (response.status === 401 && path !== '/api/auth') {
        token = '';
        storage.remove('tigas-admin-session');
        render();
      }
      throw error;
    }
    return data;
  } catch (error) {
    if (error.status) throw error;
    throw new Error('Não foi possível confirmar a operação. Confira a conexão e tente novamente.');
  } finally { clearTimeout(timeout); }
}
async function loadState() {
  const sequence = ++loadSequence;
  try {
    const loaded = await request('/api/state');
    if (sequence !== loadSequence) return;
    state = loaded;
    ready = true;
    logRows = loaded[selectedLog];
    hasMoreLogs = logRows.length >= 30;
    status();
    render();
  } catch (error) {
    if (sequence === loadSequence) status(state ? 'Não foi possível atualizar. Os últimos dados carregados continuam na tela.' : 'Não foi possível carregar os dados. Tente novamente.');
  }
}
function render() {
  const [year, monthNumber] = month.split('-').map(Number);
  $('monthLabel').textContent = new Intl.DateTimeFormat('pt-BR', { month: 'long', year: 'numeric' }).format(new Date(year, monthNumber - 1, 1));
  $('adminButton').disabled = !ready;
  $('adminButton').textContent = token ? 'Sair da edição' : 'Entrar com senha';
  $('addButton').hidden = !token || !ready;
  for (const id of ['addFixed', 'addExpense', 'editSalary']) $(id).disabled = !ready;
  $('salaryAmount').disabled = !token || !ready;
  $('salaryActions').hidden = !token || !ready;
  renderQuickExpense();
  renderInvestments();
  if (!state) return;
  const entries = entriesForMonth(state.entries, month);
  const totals = calculateTotals(entries);
  const salaries = entries.filter(isSalary);
  const primarySalary = salaries.find(entry => entry.salaryBase) || null;
  const fixed = entries.filter(entry => entry.type === 'expense' && entry.recurring);
  const expenses = entries.filter(entry => entry.type === 'expense' && !entry.recurring);
  const otherIncome = entries.filter(entry => entry.type === 'income' && entry.id !== primarySalary?.id);
  const sum = rows => rows.reduce((total, entry) => total + Math.round(entry.amount * 100), 0) / 100;
  $('heroSalary').textContent = money(sum(salaries));
  $('heroFixed').textContent = money(sum(fixed));
  $('heroSpent').textContent = money(sum(expenses));
  const otherTotal = sum(entries.filter(entry => entry.type === 'income' && !isSalary(entry)));
  $('heroOtherWrap').hidden = !otherTotal;
  $('heroOther').textContent = money(otherTotal);
  const draft = token && salaryDrafts.get(month);
  if (!draft) displayedSalary = primarySalary;
  $('salaryAmount').value = draft ? draft.value : primarySalary?.amount ?? '';
  $('salarySubtitle').textContent = 'Repetido automaticamente nos outros meses';
  $('editSalary').textContent = 'Editar';
  $('fixedCount').textContent = `${fixed.length} ${fixed.length === 1 ? 'conta' : 'contas'}`;
  $('fixedTotal').textContent = money(sum(fixed));
  $('fixedList').innerHTML = fixed.length ? fixed.map(recordMarkup).join('') : empty('Nenhuma conta fixa', 'Adicione aluguel, internet ou outra despesa mensal.', '▣');
  $('otherIncomeSection').hidden = !otherIncome.length;
  $('otherIncomeList').innerHTML = otherIncome.map(recordMarkup).join('');
  $('expenseCount').textContent = `${expenses.length} ${expenses.length === 1 ? 'lançamento' : 'lançamentos'}`;
  $('expenseList').innerHTML = expenses.length ? `<div class="card">${expenses.map(recordMarkup).join('')}</div>` : empty('Nenhum gasto registrado', 'Suas compras aparecerão aqui.', '◈');
  $('balance').textContent = money(totals.balance);
  $('balance').classList.toggle('negative', totals.balance < 0);
  $('income').textContent = money(totals.income);
  $('expense').textContent = money(totals.expense);
  $('dashboardBalance').textContent = money(totals.balance);
  const percent = totals.income > 0 ? Math.round(totals.expense / totals.income * 100) : 0;
  $('usedPercent').textContent = totals.income ? `${percent}%` : '—';
  $('usedProgress').classList.toggle('over', totals.balance < 0);
  $('usedProgress').querySelector('i').style.width = `${Math.min(percent, 100)}%`;
  $('usedAmount').textContent = `${money(totals.expense)} usados`;
  $('salaryLimit').textContent = `de ${money(totals.income)}`;
  $('quickInsight').textContent = !totals.income ? 'Preencha seu salário para começar a acompanhar o mês.'
    : totals.balance < 0 ? `Os gastos passaram das entradas em ${money(Math.abs(totals.balance))}.`
      : `Você tem ${money(totals.balance)} disponíveis neste mês.`;
  $('visitCount').textContent = new Intl.NumberFormat('pt-BR').format(state.visitCount);
  $('timelineCount').textContent = `${entries.length} ${entries.length === 1 ? 'lançamento' : 'lançamentos'}`;
  renderTimeline(entries);
  renderChart(entries, totals.expense);
  renderLogs();
  if (!$('entryDialog').open) populateCategories();
}
function empty(title, description, symbol = '◇') {
  return `<div class="empty"><span class="empty-icon" aria-hidden="true">${symbol}</span><strong>${title}</strong><p>${description}</p></div>`;
}
function formatDate(value) {
  return new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${value}T12:00:00Z`));
}
function recordMarkup(entry) {
  const symbols = { Transporte: '◉', Lanche: '☕', Mercado: '▦', Moradia: '⌂', Saúde: '✚', Lazer: '✦', Educação: '▤' };
  const note = entry.note ? `<div class="event-note">${escapeHtml(entry.note)}</div>` : '';
  const buttons = token ? `<button class="edit-button" data-edit="${escapeHtml(entry.id)}" aria-label="Editar ${escapeHtml(entry.title)}">Editar</button><button class="delete-button" data-delete="${escapeHtml(entry.id)}" aria-label="Excluir ${escapeHtml(entry.title)}">Excluir</button>` : '';
  return `<div class="record ${entry.type}"><span class="record-icon" aria-hidden="true">${entry.type === 'income' ? '+' : symbols[entry.category] || '◇'}</span><div class="record-main"><div class="event-title">${escapeHtml(entry.title)}</div><div class="event-detail">${escapeHtml(entry.category)} · ${entry.recurring ? 'Todo mês' : formatDate(entry.shownDate || entry.date)}</div>${note}</div><div class="record-right"><strong>${entry.type === 'income' ? '+' : '−'} ${money(entry.amount)}</strong><div class="record-actions">${buttons}</div></div></div>`;
}
function populateCategories(selected = 'Outros') {
  const categories = [...new Set([...defaultCategories, ...(state?.entries || []).map(entry => entry.category), selected])].filter(value => value && value !== '__new');
  $('entryCategory').innerHTML = categories.map(category => `<option value="${escapeHtml(category)}">${escapeHtml(category)}</option>`).join('') + '<option value="__new">+ Nova categoria</option>';
  $('entryCategory').value = selected;
}
function quickDraft(targetMonth = month) {
  if (!quickDrafts.has(targetMonth)) quickDrafts.set(targetMonth, { id: crypto.randomUUID(), amount: '', title: '',
    category: storage.get('tigas-quick-category') || 'Outros', date: null });
  return quickDrafts.get(targetMonth);
}
function investmentSettings() {
  const saved = state?.investments;
  if (!saved) return null;
  const draft = token && investmentDraft;
  return draft ? {
    amount: parseMoney(draft.amount || '0', { allowZero: true }),
    monthlyContribution: parseMoney(draft.contribution || '0', { allowZero: true }),
    monthlyRate: draft.rate.trim() === '' ? NaN : Math.round(Number(draft.rate) * 100) / 100,
    months: Number(draft.months)
  } : saved;
}
function renderInvestmentProjection() {
  const settings = investmentSettings();
  if (!settings) { $('investmentCombined').textContent = '—'; $('investmentProjection').textContent = '—'; return; }
  const totals = calculateTotals(entriesForMonth(state.entries, month));
  $('investmentCombined').textContent = settings.amount === null ? '—' : money(settings.amount + totals.balance);
  $('investmentProjectionLabel').textContent = `Estimativa em ${settings.months || '—'} meses`;
  try { $('investmentProjection').textContent = money(projectInvestments(settings).total); }
  catch { $('investmentProjection').textContent = '—'; }
}
function renderInvestments() {
  const saved = state?.investments;
  const draft = token && investmentDraft;
  const decimal = value => new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value);
  $('editInvestments').disabled = !ready || !saved || investmentSaving;
  for (const id of ['investmentAmount', 'investmentContribution', 'investmentRate', 'investmentMonths', 'investmentSave']) $(id).disabled = !token || !saved || investmentSaving;
  $('investmentActions').hidden = !token || !saved;
  $('investmentAmount').value = draft ? draft.amount : saved?.version ? decimal(saved.amount) : '';
  $('investmentContribution').value = draft ? draft.contribution : decimal(saved?.monthlyContribution || 0);
  $('investmentRate').value = draft ? draft.rate : saved?.monthlyRate ?? 0;
  $('investmentMonths').value = draft ? draft.months : String(saved?.months || 12);
  $('investmentSave').textContent = investmentSaving ? 'Salvando…' : 'Salvar investimentos';
  renderInvestmentProjection();
}
function rememberInvestmentDraft() {
  if (!state?.investments || !token) return;
  investmentDraft = { amount: $('investmentAmount').value, contribution: $('investmentContribution').value,
    rate: $('investmentRate').value, months: $('investmentMonths').value,
    version: investmentDraft?.version ?? state.investments.version, operationId: investmentDraft?.operationId || crypto.randomUUID() };
  $('investmentError').textContent = '';
  renderInvestmentProjection();
}
function renderQuickExpense() {
  const draft = quickDraft();
  const categories = [...new Set(['Outros', ...defaultCategories.filter(category => category !== 'Salário'),
    ...(state?.entries || []).filter(entry => entry.type === 'expense').map(entry => entry.category), draft.category])];
  $('quickCategory').innerHTML = categories.map(category => `<option value="${escapeHtml(category)}">${escapeHtml(category)}</option>`).join('');
  $('quickAmount').value = draft.amount;
  $('quickTitle').value = draft.title;
  $('quickCategory').value = draft.category;
  for (const id of ['quickAmount', 'quickTitle', 'quickCategory', 'quickExpenseSave', 'quickExpenseDetails']) $(id).disabled = !ready || saving;
  $('quickExpenseSave').textContent = quickSaving ? 'Salvando…' : 'Salvar gasto';
}
function rememberQuickDraft() {
  Object.assign(quickDraft(), { amount: $('quickAmount').value, title: $('quickTitle').value, category: $('quickCategory').value });
  $('quickAmount').setCustomValidity('');
  $('quickExpenseError').textContent = '';
}
function dateForMonth(targetMonth) {
  return targetMonth === monthKey(new Date()) ? new Date().toLocaleDateString('sv-SE') : `${targetMonth}-01`;
}
function startQuickExpense() {
  setTab('data');
  $('quickExpenseCard').scrollIntoView?.({ behavior: 'smooth', block: 'center' });
  $('quickAmount').focus();
}
async function saveQuickExpense() {
  if (saving || !ready) return;
  rememberQuickDraft();
  const targetMonth = month;
  const draft = quickDraft(targetMonth);
  const amount = parseMoney(draft.amount);
  if (amount === null) {
    $('quickExpenseError').textContent = 'Informe um valor válido, como 12,50.';
    $('quickAmount').setCustomValidity('Informe um valor válido.');
    $('quickAmount').focus();
    return;
  }
  draft.date ||= dateForMonth(targetMonth);
  if (!token) { resumeQuickExpense = true; openLogin(); return; }
  saving = true;
  quickSaving = true;
  ++loadSequence;
  renderQuickExpense();
  const input = { id: draft.id, type: 'expense', amount, title: draft.title.trim() || (draft.category === 'Outros' ? 'Gasto' : draft.category),
    category: draft.category, date: draft.date, recurring: false, note: '' };
  try {
    const saved = await request('/api/entries', { method: 'POST', body: JSON.stringify(input) });
    state.entries = state.entries.filter(entry => entry.id !== saved.entry.id).concat(saved.entry);
    storage.set('tigas-quick-category', draft.category);
    quickDrafts.set(targetMonth, { id: crypto.randomUUID(), amount: '', title: '', category: draft.category, date: null });
    $('quickExpenseError').textContent = '';
    render();
    toast('Gasto salvo.');
    loadState();
  } catch (error) {
    $('quickExpenseError').textContent = error.message;
    if (error.status === 401) { resumeQuickExpense = true; openLogin(); }
  } finally {
    saving = false;
    quickSaving = false;
    renderQuickExpense();
    if (month === targetMonth && !$('dataPanel').hidden && !$('adminDialog').open) $('quickAmount').focus();
  }
}
function openQuickDetails() {
  rememberQuickDraft();
  if (!token) { resumeQuickDetails = true; openLogin(); return; }
  const draft = quickDraft();
  openEntry({ id: draft.id, version: null, type: 'expense', title: draft.title, amount: parseMoney(draft.amount) || '',
    category: draft.category, date: draft.date || dateForMonth(month), recurring: false, note: '' });
  entryQuickMonth = month;
  $('entryDialogTitle').textContent = 'Novo gasto';
}
function renderTimeline(entries) {
  if (!entries.length) {
    $('timelineList').innerHTML = '<div class="empty"><div class="empty-icon">◇</div><strong>Nenhuma movimentação neste mês</strong>As entradas e saídas aparecerão aqui.</div>';
    return;
  }
  let lastDay = '';
  $('timelineList').innerHTML = entries.map(entry => {
    let heading = '';
    if (entry.shownDate !== lastDay) {
      lastDay = entry.shownDate;
      const label = new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: 'long', timeZone: 'UTC' }).format(new Date(`${lastDay}T12:00:00Z`));
      heading = `<div class="day-heading">${escapeHtml(label.toUpperCase())}</div>`;
    }
    const income = entry.type === 'income';
    const recurring = entry.recurring ? ' · Mensal' : '';
    const note = entry.note ? `<div class="event-note">${escapeHtml(entry.note)}</div>` : '';
    const buttons = token ? `<button class="edit-button" data-edit="${escapeHtml(entry.id)}" aria-label="Editar ${escapeHtml(entry.title)}" title="Editar">✎</button><button class="delete-button" data-delete="${escapeHtml(entry.id)}" aria-label="Excluir ${escapeHtml(entry.title)}" title="Excluir">×</button>` : '';
    return `${heading}<div class="event ${income ? 'income' : 'expense'}"><div class="event-icon" aria-hidden="true">${income ? '↗' : '↘'}</div><div class="event-main"><div class="event-title">${escapeHtml(entry.title)}</div><div class="event-detail">${escapeHtml(entry.category)}${recurring}</div>${note}</div><div class="event-value">${income ? '+' : '−'} ${money(entry.amount)}</div>${buttons}</div>`;
  }).join('');
}
function renderChart(entries, total) {
  const groups = new Map();
  for (const entry of entries.filter(entry => entry.type === 'expense')) groups.set(entry.category, (groups.get(entry.category) || 0) + Math.round(entry.amount * 100));
  const sorted = [...groups].sort((a, b) => b[1] - a[1]);
  $('donutTotal').textContent = money(total);
  if (!sorted.length) {
    $('donut').style.background = 'conic-gradient(#26334c 0 100%)';
    $('legend').innerHTML = '<p class="chart-empty">Nenhuma saída neste mês.</p>';
    $('categoryBars').innerHTML = '<p class="chart-empty">Suas categorias aparecerão após o primeiro gasto.</p>';
    return;
  }
  let position = 0;
  $('donut').style.background = `conic-gradient(${sorted.map(([, cents], index) => {
    const start = position;
    position += cents / (total * 100) * 100;
    return `${colors[index % colors.length]} ${start}% ${position}%`;
  }).join(',')})`;
  $('legend').innerHTML = sorted.map(([name, cents], index) => `<div class="legend-row"><i style="background:${colors[index % colors.length]}"></i><span>${escapeHtml(name)}</span><strong>${Math.round(cents / (total * 100) * 100)}%</strong></div>`).join('');
  $('categoryBars').innerHTML = sorted.map(([name, cents], index) => `<div class="category-bar"><div><span>${escapeHtml(name)}</span><strong>${money(cents / 100)}</strong></div><div class="bar-track"><i style="width:${cents / sorted[0][1] * 100}%;background:${colors[index % colors.length]}"></i></div></div>`).join('');
}
function formatTime(value) {
  return new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' }).format(new Date(value));
}
function renderLogs() {
  $('logList').innerHTML = logRows.length ? logRows.map(row => {
    const title = selectedLog === 'activity' ? row.action : 'Acesso anônimo';
    const detail = selectedLog === 'activity' ? `${row.detail} · ${formatTime(row.at)}` : formatTime(row.at);
    const restore = selectedLog === 'activity' && row.action === 'Lançamento excluído' && row.entryId && row.after?.version && token
      && !state.entries.some(entry => entry.id === row.entryId) && logRows.find(log => log.entryId === row.entryId) === row
      ? `<button class="text-button" data-restore="${escapeHtml(row.entryId)}" data-version="${row.after.version}">Restaurar</button>` : '';
    return `<div class="log-item"><span class="log-dot"></span><div><strong>${escapeHtml(title)}</strong><small>${escapeHtml(detail)}</small>${restore}</div></div>`;
  }).join('') : '<div class="empty">Nenhum registro ainda.</div>';
  $('moreLogs').hidden = !hasMoreLogs;
}
async function loadLogs(append = false) {
  const button = $('moreLogs');
  button.disabled = true;
  try {
    const kind = selectedLog;
    const logs = await request(`/api/logs?kind=${kind}&offset=${append ? logRows.length : 0}`);
    if (selectedLog !== kind) return;
    logRows = append ? [...logRows, ...logs.rows] : logs.rows;
    hasMoreLogs = logs.hasMore;
    renderLogs();
  } catch (error) { status(error.message); }
  finally { button.disabled = false; }
}
function openEntry(entry = null, kind = 'expense') {
  entryQuickMonth = null;
  $('entryForm').reset();
  entryId = entry?.id || crypto.randomUUID();
  entryVersion = entry?.version || null;
  $('entryDialogTitle').textContent = entry ? 'Editar lançamento' : kind === 'fixed' ? 'Nova conta fixa' : kind === 'income' ? 'Nova entrada' : 'Novo gasto';
  populateCategories(entry?.category || (kind === 'fixed' ? 'Moradia' : 'Outros'));
  $('newCategoryField').hidden = true;
  $('newCategory').disabled = true;
  $('newCategory').required = false;
  $('entryForm').querySelector(`[name="type"][value="${kind === 'income' ? 'income' : 'expense'}"]`).checked = true;
  $('entryRecurring').checked = kind === 'fixed';
  $('entryDate').value = entry?.date || dateForMonth(month);
  if (entry) {
    $('entryForm').querySelector(`[name="type"][value="${entry.type}"]`).checked = true;
    $('entryTitle').value = entry.title;
    $('entryAmount').value = entry.amount;
    $('entryCategory').value = entry.category;
    $('entryNote').value = entry.note;
    $('entryRecurring').checked = entry.recurring;
  }
  $('entryError').textContent = '';
  $('entryDialog').showModal();
  $('entryTitle').focus();
}
function openLogin() {
  $('adminError').textContent = '';
  $('adminDialog').showModal();
  $('adminToken').focus();
}
$('retryButton').addEventListener('click', () => initialize());
$('prevMonth').addEventListener('click', () => {
  const [year, number] = month.split('-').map(Number);
  month = monthKey(new Date(year, number - 2, 1)); $('salaryError').textContent = ''; $('quickExpenseError').textContent = ''; render();
});
$('nextMonth').addEventListener('click', () => {
  const [year, number] = month.split('-').map(Number);
  month = monthKey(new Date(year, number, 1)); $('salaryError').textContent = ''; $('quickExpenseError').textContent = ''; render();
});
function cancelLoginIntent() {
  resumeQuickExpense = false;
  resumeQuickDetails = false;
  resumeNewEntry = null;
  focusSalaryAfterLogin = false;
  resumeForm = false;
  focusInvestmentsAfterLogin = false;
}
document.querySelectorAll('[data-close]').forEach(button => button.addEventListener('click', () => {
  if (!saving) {
    if (button.closest('dialog').id === 'adminDialog') cancelLoginIntent();
    button.closest('dialog').close();
  }
}));
$('adminDialog').addEventListener('cancel', cancelLoginIntent);
$('entryDialog').addEventListener('cancel', event => { if (saving) event.preventDefault(); });
$('adminButton').addEventListener('click', async () => {
  if (!token) { openLogin(); return; }
  try { await request('/api/logout', { method: 'POST' }); }
  catch (error) { status('Não foi possível encerrar a sessão. Tente novamente.'); return; }
  token = '';
  storage.remove('tigas-admin-session');
  render();
});
$('adminForm').addEventListener('submit', async event => {
  event.preventDefault();
  const button = $('loginSubmit');
  button.disabled = true;
  $('adminError').textContent = '';
  try {
    const login = await request('/api/auth', { method: 'POST', body: JSON.stringify({ password: $('adminToken').value }) });
    token = login.token;
    storage.set('tigas-admin-session', token);
    $('adminDialog').close();
    $('adminForm').reset();
    render();
    if (resumeQuickExpense) { resumeQuickExpense = false; await saveQuickExpense(); }
    else if (resumeQuickDetails) { resumeQuickDetails = false; openQuickDetails(); }
    else if (resumeForm) { resumeForm = false; $('entryDialog').showModal(); }
    else if (resumeNewEntry) { const kind = resumeNewEntry; resumeNewEntry = null; openEntry(null, kind); }
    else if (focusSalaryAfterLogin) { focusSalaryAfterLogin = false; $('salaryAmount').focus(); }
    else if (focusInvestmentsAfterLogin) { focusInvestmentsAfterLogin = false; $('investmentAmount').focus(); }
  } catch (error) { $('adminError').textContent = error.message; }
  finally { button.disabled = false; }
});
function addEntry(kind) {
  if (token) openEntry(null, kind);
  else { resumeNewEntry = kind; openLogin(); }
}
$('addButton').addEventListener('click', () => addEntry('expense'));
$('addExpense').addEventListener('click', startQuickExpense);
$('addFixed').addEventListener('click', () => addEntry('fixed'));
$('addIncome').addEventListener('click', () => addEntry('income'));
$('editSalary').addEventListener('click', () => {
  if (!token) { focusSalaryAfterLogin = true; openLogin(); }
  else $('salaryAmount').focus();
});
$('editInvestments').addEventListener('click', () => {
  if (!token) { focusInvestmentsAfterLogin = true; openLogin(); }
  else $('investmentAmount').focus();
});
for (const id of ['investmentAmount', 'investmentContribution', 'investmentRate', 'investmentMonths']) {
  $(id).addEventListener('input', rememberInvestmentDraft);
  $(id).addEventListener('change', rememberInvestmentDraft);
}
$('investmentForm').addEventListener('submit', async event => {
  event.preventDefault();
  if (investmentSaving || !token || !state?.investments) return;
  rememberInvestmentDraft();
  const settings = investmentSettings();
  try { projectInvestments(settings); }
  catch { $('investmentError').textContent = 'Confira o valor guardado, o aporte, a taxa e o prazo.'; return; }
  const input = { ...settings, version: investmentDraft.version, operationId: investmentDraft.operationId };
  investmentSaving = true;
  ++loadSequence;
  renderInvestments();
  try {
    const saved = await request('/api/investments', { method: 'PUT', body: JSON.stringify(input) });
    state.investments = saved.investments;
    investmentDraft = null;
    $('investmentReload').hidden = true;
    $('investmentError').textContent = '';
    render();
    toast('Investimentos salvos.');
    loadState();
  } catch (error) {
    $('investmentError').textContent = error.message;
    $('investmentReload').hidden = error.status !== 409;
    if (error.status === 401) { focusInvestmentsAfterLogin = true; openLogin(); }
  } finally { investmentSaving = false; renderInvestments(); }
});
$('investmentReload').addEventListener('click', async () => {
  $('investmentReload').disabled = true;
  try {
    const latest = await request('/api/investments');
    state.investments = latest.investments;
    investmentDraft = null;
    $('investmentError').textContent = '';
    $('investmentReload').hidden = true;
    renderInvestments();
  } catch (error) { $('investmentError').textContent = error.message; }
  finally { $('investmentReload').disabled = false; }
});
for (const id of ['quickAmount', 'quickTitle', 'quickCategory']) {
  $(id).addEventListener('input', rememberQuickDraft);
  $(id).addEventListener('change', rememberQuickDraft);
}
$('quickExpenseForm').addEventListener('submit', event => { event.preventDefault(); saveQuickExpense(); });
$('quickExpenseDetails').addEventListener('click', openQuickDetails);
$('entryCategory').addEventListener('change', () => {
  const custom = $('entryCategory').value === '__new';
  $('newCategoryField').hidden = !custom;
  $('newCategory').disabled = !custom;
  $('newCategory').required = custom;
  if (custom) $('newCategory').focus();
});
function salaryDraft(value) {
  const ownEntry = displayedSalary && !displayedSalary.salaryInherited ? displayedSalary : null;
  return { value, entry: ownEntry, template: displayedSalary, id: ownEntry?.id || crypto.randomUUID() };
}
$('salaryAmount').addEventListener('input', () => {
  const previous = salaryDrafts.get(month);
  salaryDrafts.set(month, previous ? { ...previous, value: $('salaryAmount').value } : salaryDraft($('salaryAmount').value));
});
$('salaryForm').addEventListener('submit', async event => {
  event.preventDefault();
  if (saving || !token) return;
  const targetMonth = month;
  const draft = salaryDrafts.get(month) || salaryDraft($('salaryAmount').value);
  salaryDrafts.set(month, draft);
  const amount = Number(draft.value);
  if (!Number.isFinite(amount) || amount <= 0) { $('salaryError').textContent = 'Informe o valor do seu salário.'; return; }
  saving = true;
  ++loadSequence;
  $('salarySave').disabled = true;
  $('salarySave').textContent = 'Salvando…';
  $('salaryAmount').disabled = true;
  $('salaryError').textContent = '';
  renderQuickExpense();
  const input = draft.entry ? { ...draft.entry, amount, recurring: true }
    : { id: draft.id, type: 'income', title: draft.template?.title || 'Salário', category: draft.template?.category || 'Salário',
      amount, date: `${targetMonth}-01`, recurring: true, note: draft.template?.note || '' };
  try {
    const saved = await request(draft.entry ? `/api/entries/${draft.entry.id}` : '/api/entries', { method: draft.entry ? 'PUT' : 'POST', body: JSON.stringify(input) });
    state.entries = state.entries.filter(entry => entry.id !== saved.entry.id).concat(saved.entry);
    salaryDrafts.delete(targetMonth);
    render();
    toast('Salário salvo.');
    await loadState();
  } catch (error) {
    $('salaryError').textContent = error.message;
    if (error.status === 401) { focusSalaryAfterLogin = true; openLogin(); }
  } finally { saving = false; $('salarySave').disabled = false; $('salaryAmount').disabled = !token || !ready; $('salarySave').textContent = 'Salvar salário'; renderQuickExpense(); }
});
$('entryForm').addEventListener('submit', async event => {
  event.preventDefault();
  if (saving) return;
  saving = true;
  ++loadSequence;
  const button = $('entrySubmit');
  button.disabled = true;
  button.textContent = 'Salvando…';
  renderQuickExpense();
  const form = new FormData(event.currentTarget);
  const category = form.get('category') === '__new' ? String(form.get('newCategory') || '').trim() : form.get('category');
  const input = { id: entryId, version: entryVersion, type: form.get('type'), title: form.get('title'), amount: Number(form.get('amount')),
    date: form.get('date'), category, note: form.get('note'), recurring: form.has('recurring') };
  if (isSalary(input)) input.recurring = true;
  try {
    const saved = await request(entryVersion ? `/api/entries/${entryId}` : '/api/entries', { method: entryVersion ? 'PUT' : 'POST', body: JSON.stringify(input) });
    state.entries = state.entries.filter(entry => entry.id !== saved.entry.id).concat(saved.entry);
    if (entryQuickMonth) {
      storage.set('tigas-quick-category', saved.entry.category);
      quickDrafts.delete(entryQuickMonth);
      entryQuickMonth = null;
    }
    month = saved.entry.date.slice(0, 7);
    $('entryDialog').close();
    render();
    toast('Lançamento salvo.');
    await loadState();
  } catch (error) {
    $('entryError').textContent = error.message;
    if (error.status === 401) { resumeForm = true; $('entryDialog').close(); openLogin(); }
  } finally { saving = false; button.disabled = false; button.textContent = 'Salvar lançamento'; renderQuickExpense(); }
});
async function handleRecordClick(event) {
  const edit = event.target.closest('[data-edit]');
  const remove = event.target.closest('[data-delete]');
  if (!token || (!edit && !remove)) return;
  const entry = state.entries.find(entry => entry.id === (edit?.dataset.edit || remove.dataset.delete));
  if (!entry) return;
  if (edit) {
    const shown = entriesForMonth(state.entries, month).find(row => row.id === entry.id);
    if (shown?.salaryBase && shown.salaryInherited) openEntry({ ...entry, id: crypto.randomUUID(), version: null, date: `${month}-01`, recurring: true });
    else openEntry(entry);
    return;
  }
  if (!confirm(`Excluir “${entry.title}”${entry.recurring || isSalary(entry) ? ' de todos os meses' : ''}?`)) return;
  remove.disabled = true;
  ++loadSequence;
  try {
    await request(`/api/entries/${entry.id}`, { method: 'DELETE', body: JSON.stringify({ version: entry.version }) });
    state.entries = state.entries.filter(row => row.id !== entry.id);
    render();
    toast('Lançamento excluído. Você pode restaurá-lo em Atividades.');
    await loadState();
  } catch (error) { status(error.message); remove.disabled = false; }
}
for (const id of ['timelineList', 'fixedList', 'expenseList', 'otherIncomeList']) $(id).addEventListener('click', handleRecordClick);
$('logList').addEventListener('click', async event => {
  const button = event.target.closest('[data-restore]');
  if (!button || !token) return;
  button.disabled = true;
  try {
    await request(`/api/entries/${button.dataset.restore}/restore`, { method: 'POST', body: JSON.stringify({ version: Number(button.dataset.version) }) });
    await loadState();
    toast('Lançamento restaurado.');
  } catch (error) { status(error.message); button.disabled = false; }
});
document.querySelectorAll('[data-log]').forEach(button => button.addEventListener('click', () => {
  selectedLog = button.dataset.log;
  document.querySelectorAll('[data-log]').forEach(item => { item.classList.toggle('active', item === button); item.setAttribute('aria-pressed', String(item === button)); });
  logRows = state?.[selectedLog] || [];
  renderLogs();
  loadLogs();
}));
$('moreLogs').addEventListener('click', () => loadLogs(true));
function setTab(tab) {
  for (const button of document.querySelectorAll('[data-tab]')) {
    const active = button.dataset.tab === tab;
    button.classList.toggle('active', active);
    if (button.getAttribute('role') === 'tab') {
      button.setAttribute('aria-selected', String(active));
      button.tabIndex = active ? 0 : -1;
    } else button.setAttribute('aria-current', active ? 'page' : 'false');
  }
  for (const name of ['data', 'dashboard', 'logs']) $(`${name}Panel`).hidden = name !== tab;
}
document.querySelectorAll('[data-tab]').forEach(button => button.addEventListener('click', () => setTab(button.dataset.tab)));
document.querySelector('.tabs').addEventListener('keydown', event => {
  const buttons = [...document.querySelectorAll('.tabs [role=tab]')];
  const current = buttons.indexOf(document.activeElement);
  if (current < 0 || !['ArrowRight', 'ArrowLeft', 'Home', 'End'].includes(event.key)) return;
  event.preventDefault();
  const index = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1 : (current + (event.key === 'ArrowRight' ? 1 : -1) + buttons.length) % buttons.length;
  setTab(buttons[index].dataset.tab);
  buttons[index].focus();
});
let initialized = false;
async function initialize() {
  $('adminButton').disabled = true;
  status();
  try {
    if (location.hostname === 'localhost' || location.hostname === '127.0.0.1') apiBase = '';
    else {
      const response = await fetch('./config.json', { cache: 'no-store' });
      if (!response.ok) throw new Error('Configuração indisponível.');
      const config = await response.json();
      const url = new URL(config.apiBase);
      if (url.protocol !== 'https:') throw new Error('Endereço de acesso inválido.');
      apiBase = url.origin;
    }
    if (token) {
      try { await request('/api/auth'); }
      catch (error) { if (error.status === 401) { token = ''; storage.remove('tigas-admin-session'); } else throw error; }
    }
    if (!initialized) {
      await request('/api/visits', { method: 'POST', body: JSON.stringify({ id: crypto.randomUUID() }) });
      initialized = true;
    }
    await loadState();
  } catch (error) { status('Não foi possível carregar os dados. Confira a conexão e tente novamente.'); }
}
render();
initialize();
setInterval(() => { if (ready && !saving && !document.hidden) loadState(); }, 30000);
window.addEventListener('online', () => { if (ready) loadState(); else initialize(); });
