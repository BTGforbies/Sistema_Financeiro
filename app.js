import { monthKey, entriesForMonth, calculateTotals } from './finance-model.js';

const $ = id => document.getElementById(id);
const money = value => new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(value);
const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
const colors = ['#5de4de', '#708fff', '#bd8cff', '#ff9bba', '#f1bb76', '#8ae29d', '#72b9ea', '#d1a3e8'];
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
  if (!state) return;
  const entries = entriesForMonth(state.entries, month);
  const totals = calculateTotals(entries);
  $('balance').textContent = money(totals.balance);
  $('balance').classList.toggle('negative', totals.balance < 0);
  $('income').textContent = money(totals.income);
  $('expense').textContent = money(totals.expense);
  $('visitCount').textContent = new Intl.NumberFormat('pt-BR').format(state.visitCount);
  $('timelineCount').textContent = `${entries.length} ${entries.length === 1 ? 'lançamento' : 'lançamentos'}`;
  renderTimeline(entries);
  renderChart(entries, totals.expense);
  renderLogs();
  const categories = [...new Set(['Moradia', 'Alimentação', 'Transporte', 'Saúde', 'Lazer', 'Educação', 'Salário', 'Outros', ...state.entries.map(entry => entry.category)])];
  $('categories').innerHTML = categories.map(category => `<option value="${escapeHtml(category)}"></option>`).join('');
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
    return;
  }
  let position = 0;
  $('donut').style.background = `conic-gradient(${sorted.map(([, cents], index) => {
    const start = position;
    position += cents / (total * 100) * 100;
    return `${colors[index % colors.length]} ${start}% ${position}%`;
  }).join(',')})`;
  $('legend').innerHTML = sorted.map(([name, cents], index) => `<div class="legend-row"><i style="background:${colors[index % colors.length]}"></i><span>${escapeHtml(name)}</span><strong>${Math.round(cents / (total * 100) * 100)}%</strong></div>`).join('');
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
function openEntry(entry = null) {
  $('entryForm').reset();
  entryId = entry?.id || crypto.randomUUID();
  entryVersion = entry?.version || null;
  $('entryDialogTitle').textContent = entry ? 'Editar lançamento' : 'Adicionar lançamento';
  $('entryDate').value = entry?.date || (month === monthKey(new Date()) ? new Date().toLocaleDateString('sv-SE') : `${month}-01`);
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
  month = monthKey(new Date(year, number - 2, 1)); render();
});
$('nextMonth').addEventListener('click', () => {
  const [year, number] = month.split('-').map(Number);
  month = monthKey(new Date(year, number, 1)); render();
});
document.querySelectorAll('[data-close]').forEach(button => button.addEventListener('click', () => {
  if (!saving) button.closest('dialog').close();
}));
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
    if (resumeForm) { resumeForm = false; $('entryDialog').showModal(); }
  } catch (error) { $('adminError').textContent = error.message; }
  finally { button.disabled = false; }
});
$('addButton').addEventListener('click', () => openEntry());
$('entryForm').addEventListener('submit', async event => {
  event.preventDefault();
  if (saving) return;
  saving = true;
  ++loadSequence;
  const button = $('entrySubmit');
  button.disabled = true;
  button.textContent = 'Salvando…';
  const form = new FormData(event.currentTarget);
  const input = { id: entryId, version: entryVersion, type: form.get('type'), title: form.get('title'), amount: Number(form.get('amount')),
    date: form.get('date'), category: form.get('category'), note: form.get('note'), recurring: form.has('recurring') };
  try {
    const saved = await request(entryVersion ? `/api/entries/${entryId}` : '/api/entries', { method: entryVersion ? 'PUT' : 'POST', body: JSON.stringify(input) });
    state.entries = state.entries.filter(entry => entry.id !== saved.entry.id).concat(saved.entry);
    month = saved.entry.date.slice(0, 7);
    $('entryDialog').close();
    render();
    toast('Lançamento salvo.');
    await loadState();
  } catch (error) {
    $('entryError').textContent = error.message;
    if (error.status === 401) { resumeForm = true; $('entryDialog').close(); openLogin(); }
  } finally { saving = false; button.disabled = false; button.textContent = 'Salvar lançamento'; }
});
$('timelineList').addEventListener('click', async event => {
  const edit = event.target.closest('[data-edit]');
  const remove = event.target.closest('[data-delete]');
  if (!token || (!edit && !remove)) return;
  const entry = state.entries.find(entry => entry.id === (edit?.dataset.edit || remove.dataset.delete));
  if (!entry) return;
  if (edit) { openEntry(entry); return; }
  if (!confirm(`Excluir “${entry.title}”${entry.recurring ? ' de todos os meses' : ''}?`)) return;
  remove.disabled = true;
  ++loadSequence;
  try {
    await request(`/api/entries/${entry.id}`, { method: 'DELETE', body: JSON.stringify({ version: entry.version }) });
    state.entries = state.entries.filter(row => row.id !== entry.id);
    render();
    toast('Lançamento excluído. Você pode restaurá-lo em Atividades.');
    await loadState();
  } catch (error) { status(error.message); remove.disabled = false; }
});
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
document.querySelectorAll('.nav-link').forEach(link => link.addEventListener('click', () => {
  document.querySelectorAll('.nav-link').forEach(item => item.classList.toggle('active', item === link));
}));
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
