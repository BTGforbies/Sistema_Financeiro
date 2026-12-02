const $ = id => document.getElementById(id);
const currency = value => new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(value || 0);
const compactCurrency = value => new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 }).format(value || 0);
const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
const monthKey = date => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
let selectedMonth = monthKey(new Date());
let state = { entries: [], activity: [], visits: [], visitCount: 0 };
const onPages = location.hostname.endsWith('.github.io');
let apiBase = '';
let liveMode = !onPages;
let token = sessionStorage.getItem('tigas-admin-session') || '';
let selectedLog = 'activity';
const colors = ['#5de4de', '#708fff', '#bd8cff', '#ff9bba', '#f1bb76', '#8ae29d', '#72b9ea', '#d1a3e8'];

function occurrence(entry) {
  if (!entry.recurring) return entry.date.slice(0, 7) === selectedMonth ? entry.date : null;
  if (entry.date.slice(0, 7) > selectedMonth) return null;
  const [year, month] = selectedMonth.split('-').map(Number);
  const day = Math.min(Number(entry.date.slice(8, 10)), new Date(year, month, 0).getDate());
  return `${selectedMonth}-${String(day).padStart(2, '0')}`;
}
function visibleEntries() {
  return state.entries.map(entry => ({ ...entry, shownDate: occurrence(entry) }))
    .filter(entry => entry.shownDate)
    .sort((a, b) => b.shownDate.localeCompare(a.shownDate) || b.createdAt.localeCompare(a.createdAt));
}
function showStatus(message) {
  $('status').textContent = message;
  $('status').hidden = !message;
}
async function request(url, options = {}) {
  const response = await fetch(`${apiBase}${url}`, { ...options, headers: { ...(options.body ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}), ...options.headers } });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || 'Não foi possível completar a operação.');
  return result;
}
async function loadState(refresh = false) {
  try {
    state = !liveMode
      ? await fetch('./public-data.json', { cache: 'no-store' }).then(response => {
          if (!response.ok) throw new Error('Dados públicos indisponíveis.');
          return response.json();
        })
      : await request(refresh ? '/api/state?refresh=1' : '/api/state');
    showStatus('');
    render();
  } catch (error) {
    showStatus(liveMode ? 'Não foi possível conectar ao servidor financeiro. Tente novamente mais tarde.' : 'Não foi possível carregar os dados públicos.');
  }
}
function render() {
  const [year, month] = selectedMonth.split('-').map(Number);
  $('monthLabel').textContent = new Intl.DateTimeFormat('pt-BR', { month: 'long', year: 'numeric' }).format(new Date(year, month - 1, 1));
  const entries = visibleEntries();
  const income = entries.filter(entry => entry.type === 'income').reduce((sum, entry) => sum + entry.amount, 0);
  const expense = entries.filter(entry => entry.type === 'expense').reduce((sum, entry) => sum + entry.amount, 0);
  const balance = income - expense;
  $('balance').textContent = currency(balance);
  $('balance').style.color = balance < 0 ? '#ff91aa' : '';
  $('income').textContent = currency(income);
  $('expense').textContent = currency(expense);
  $('visitCount').textContent = liveMode ? new Intl.NumberFormat('pt-BR').format(state.visitCount) : '—';
  $('addButton').hidden = !token;
  $('adminButton').hidden = !liveMode;
  $('adminButton').textContent = token ? 'Sair da edição' : 'Entrar com senha';
  $('privacyNote').textContent = liveMode
    ? 'Os acessos são anônimos. Nenhum IP é exibido ou armazenado no histórico.'
    : 'O GitHub Pages não registra acessos nesta página. O histórico financeiro publicado continua aberto para todos.';
  renderTimeline(entries);
  renderChart(entries, expense);
  renderLogs();
}
function renderTimeline(entries) {
  if (!entries.length) {
    $('timelineList').innerHTML = '<div class="empty"><div class="empty-icon">◇</div><strong>Nenhuma movimentação neste mês</strong>Os lançamentos aparecerão aqui assim que forem cadastrados.</div>';
    return;
  }
  let lastDay = '';
  $('timelineList').innerHTML = entries.map(entry => {
    let heading = '';
    if (entry.shownDate !== lastDay) {
      lastDay = entry.shownDate;
      const label = new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${lastDay}T12:00:00Z`));
      heading = `<div class="day-heading">${escapeHtml(label.toUpperCase())}</div>`;
    }
    const income = entry.type === 'income';
    const recurring = entry.recurring ? ' · Recorrente' : '';
    const note = entry.note ? ` · ${escapeHtml(entry.note)}` : '';
    const editButtons = token ? `<button class="edit-button" data-edit="${escapeHtml(entry.id)}" aria-label="Editar ${escapeHtml(entry.title)}" title="Editar lançamento">✎</button><button class="delete-button" data-delete="${escapeHtml(entry.id)}" aria-label="Excluir ${escapeHtml(entry.title)}" title="Excluir lançamento">×</button>` : '';
    return `${heading}<div class="event ${income ? 'income' : 'expense'}"><div class="event-icon" aria-hidden="true">${income ? '↗' : '↘'}</div><div class="event-main"><div class="event-title">${escapeHtml(entry.title)}</div><div class="event-detail">${escapeHtml(entry.category)}${recurring}${note}</div></div><div class="event-value">${income ? '+' : '−'} ${currency(entry.amount)}</div>${editButtons}</div>`;
  }).join('');
}
function renderChart(entries, total) {
  const expenses = entries.filter(entry => entry.type === 'expense');
  const groups = new Map();
  for (const entry of expenses) groups.set(entry.category, (groups.get(entry.category) || 0) + entry.amount);
  const sorted = [...groups].sort((a, b) => b[1] - a[1]);
  $('donutTotal').textContent = compactCurrency(total);
  if (!sorted.length) {
    $('donut').style.background = 'conic-gradient(#26334c 0 100%)';
    $('legend').innerHTML = '<div class="empty">Sem saídas para distribuir.</div>';
    return;
  }
  let position = 0;
  $('donut').style.background = `conic-gradient(${sorted.map(([, amount], index) => {
    const start = position;
    position += amount / total * 100;
    return `${colors[index % colors.length]} ${start}% ${position}%`;
  }).join(',')})`;
  $('legend').innerHTML = sorted.map(([name, amount], index) => `<div class="legend-row"><i style="background:${colors[index % colors.length]}"></i><span>${escapeHtml(name)}</span><strong>${Math.round(amount / total * 100)}%</strong></div>`).join('');
}
function renderLogs() {
  const rows = selectedLog === 'activity' ? state.activity : state.visits;
  $('logList').innerHTML = !liveMode && selectedLog === 'visits'
    ? '<div class="empty">O GitHub Pages não fornece registros de acesso por visitante.</div>'
    : rows.length ? rows.slice(0, 30).map(row => {
    const title = selectedLog === 'activity' ? row.action : 'Acesso anônimo';
    const detail = selectedLog === 'activity' ? `${row.detail} · ${formatTime(row.at)}` : formatTime(row.at);
    return `<div class="log-item"><span class="log-dot"></span><div><strong>${escapeHtml(title)}</strong><small>${escapeHtml(detail)}</small></div></div>`;
  }).join('') : '<div class="empty">Nenhum registro ainda.</div>';
}
function formatTime(value) {
  return new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' }).format(new Date(value));
}
function shiftMonth(offset) {
  const [year, month] = selectedMonth.split('-').map(Number);
  selectedMonth = monthKey(new Date(year, month - 1 + offset, 1));
  render();
}
function closeDialogs() { document.querySelectorAll('dialog[open]').forEach(dialog => dialog.close()); }
document.querySelectorAll('[data-close]').forEach(button => button.addEventListener('click', closeDialogs));
document.querySelectorAll('dialog').forEach(dialog => dialog.addEventListener('click', event => { if (event.target === dialog) dialog.close(); }));
$('prevMonth').addEventListener('click', () => shiftMonth(-1));
$('nextMonth').addEventListener('click', () => shiftMonth(1));
$('adminButton').addEventListener('click', async () => {
  if (token) {
    await request('/api/logout', { method: 'POST' }).catch(() => {});
    token = '';
    sessionStorage.removeItem('tigas-admin-session');
    render();
  }
  else { $('adminError').textContent = ''; $('adminDialog').showModal(); $('adminToken').focus(); }
});
$('adminForm').addEventListener('submit', async event => {
  event.preventDefault();
  const candidate = $('adminToken').value;
  try {
    const login = await request('/api/auth', { method: 'POST', body: JSON.stringify({ password: candidate }) });
    token = login.token;
    sessionStorage.setItem('tigas-admin-session', token);
    $('adminDialog').close();
    $('adminForm').reset();
    render();
  } catch (error) {
    $('adminError').textContent = error.message;
  }
});
$('addButton').addEventListener('click', () => {
  $('entryForm').reset();
  delete $('entryForm').dataset.entryId;
  $('entryDialogTitle').textContent = 'Adicionar lançamento';
  $('entryDate').value = selectedMonth === monthKey(new Date()) ? new Date().toLocaleDateString('sv-SE') : `${selectedMonth}-01`;
  $('entryError').textContent = '';
  $('entryDialog').showModal();
  $('entryTitle').focus();
});
$('entryForm').addEventListener('submit', async event => {
  event.preventDefault();
  const form = new FormData(event.currentTarget);
  const entry = { type: form.get('type'), title: form.get('title'), amount: Number(form.get('amount')), date: form.get('date'), category: form.get('category'), note: form.get('note'), recurring: form.has('recurring') };
  try {
    const entryId = event.currentTarget.dataset.entryId;
    await request(entryId ? `/api/entries/${encodeURIComponent(entryId)}` : '/api/entries', { method: entryId ? 'PUT' : 'POST', body: JSON.stringify(entry) });
    selectedMonth = entry.date.slice(0, 7);
    $('entryDialog').close();
    await loadState(true);
  } catch (error) { $('entryError').textContent = error.message; }
});
$('timelineList').addEventListener('click', async event => {
  const edit = event.target.closest('[data-edit]');
  if (edit) {
    const entry = state.entries.find(row => row.id === edit.dataset.edit);
    if (!entry) return;
    $('entryForm').reset();
    $('entryForm').dataset.entryId = entry.id;
    $('entryDialogTitle').textContent = 'Editar lançamento';
    $('entryForm').querySelector(`[name="type"][value="${entry.type}"]`).checked = true;
    $('entryTitle').value = entry.title;
    $('entryAmount').value = entry.amount;
    $('entryDate').value = entry.date;
    $('entryCategory').value = entry.category;
    $('entryNote').value = entry.note;
    $('entryRecurring').checked = entry.recurring;
    $('entryError').textContent = '';
    $('entryDialog').showModal();
    return;
  }
  const button = event.target.closest('[data-delete]');
  if (!button) return;
  const entry = state.entries.find(row => row.id === button.dataset.delete);
  if (!entry || !confirm(`Excluir “${entry.title}”${entry.recurring ? ' de todos os meses' : ''}?`)) return;
  try {
    await request(`/api/entries/${encodeURIComponent(entry.id)}`, { method: 'DELETE' });
    await loadState(true);
  } catch (error) { showStatus(error.message); }
});
document.querySelectorAll('[data-log]').forEach(button => button.addEventListener('click', () => {
  selectedLog = button.dataset.log;
  document.querySelectorAll('[data-log]').forEach(item => item.classList.toggle('active', item === button));
  renderLogs();
}));
async function initialize() {
  sessionStorage.removeItem('tigas-admin-token');
  if (onPages) {
    try {
      const config = await fetch('./config.json', { cache: 'no-store' }).then(response => response.json());
      const url = new URL(config.apiBase);
      if (url.protocol === 'https:') {
        apiBase = url.origin;
        liveMode = true;
      }
    } catch { /* Mantém a leitura do arquivo público enquanto a API não foi configurada. */ }
  }
  if (!liveMode) {
    token = '';
    sessionStorage.removeItem('tigas-admin-session');
  } else if (token) {
    try { await request('/api/auth'); }
    catch {
      token = '';
      sessionStorage.removeItem('tigas-admin-session');
    }
  }
  render();
  await loadState();
  if (liveMode) setInterval(() => loadState(true), 30000);
}
initialize();
