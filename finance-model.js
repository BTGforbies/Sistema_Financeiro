export const monthKey = date => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
const normalized = value => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase();
export const isSalary = entry => entry.type === 'income' && (normalized(entry.category) === 'salario' || normalized(entry.title) === 'salario');
function dateInMonth(date, month) {
  const [year, monthNumber] = month.split('-').map(Number);
  const day = Math.min(Number(date.slice(8)), new Date(year, monthNumber, 0).getDate());
  return `${month}-${String(day).padStart(2, '0')}`;
}
export function occurrenceForMonth(entry, month) {
  if (!entry.recurring) return entry.date.slice(0, 7) === month ? entry.date : null;
  if (entry.date.slice(0, 7) > month) return null;
  return dateInMonth(entry.date, month);
}
export function entriesForMonth(entries, month) {
  const active = entries.filter(entry => !entry.deletedAt);
  const salariesByMonth = new Map();
  for (const entry of active.filter(isSalary)) {
    const sourceMonth = entry.date.slice(0, 7);
    const group = salariesByMonth.get(sourceMonth) || [];
    group.push(entry);
    salariesByMonth.set(sourceMonth, group);
  }
  // Um salário-base por mês de origem. Recebimentos adicionais continuam intactos.
  const bases = [...salariesByMonth.entries()].map(([sourceMonth, group]) => ({ sourceMonth,
    entry: group.slice().sort((a, b) => Number(normalized(b.title) === 'salario') - Number(normalized(a.title) === 'salario')
      || b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id))[0]
  })).sort((a, b) => a.sourceMonth.localeCompare(b.sourceMonth));
  const baseIds = new Set(bases.map(base => base.entry.id));
  const regular = active.filter(entry => !baseIds.has(entry.id))
    .map(entry => ({ ...entry, shownDate: occurrenceForMonth(entry, month) })).filter(entry => entry.shownDate);
  // Usa o último valor vigente e preenche também meses anteriores ao primeiro cadastro.
  const source = bases.filter(base => base.sourceMonth <= month).at(-1) || bases[0];
  if (source) regular.push({ ...source.entry, recurring: true, salaryBase: true,
    salaryInherited: source.sourceMonth !== month, shownDate: dateInMonth(source.entry.date, month) });
  return regular.sort((a, b) => b.shownDate.localeCompare(a.shownDate) || b.createdAt.localeCompare(a.createdAt));
}
export function calculateTotals(entries) {
  let income = 0, expense = 0;
  for (const entry of entries) {
    if (entry.type === 'income') income += Math.round(entry.amount * 100);
    else expense += Math.round(entry.amount * 100);
  }
  return { income: income / 100, expense: expense / 100, balance: (income - expense) / 100 };
}
export function parseMoney(value, { allowZero = false } = {}) {
  const text = String(value ?? '').trim().replace(/^R\$\s*/, '').replace(/\s/g, '');
  let normalized;
  if (/^(?:\d{1,3}(?:\.\d{3})+|\d+)(?:,\d{1,2})?$/.test(text)) normalized = text.replace(/\./g, '').replace(',', '.');
  else if (/^\d+(?:\.\d{1,2})?$/.test(text)) normalized = text;
  else return null;
  const amount = Number(normalized);
  return Number.isFinite(amount) && (allowZero ? amount >= 0 : amount > 0) && amount <= 1e12 ? Math.round(amount * 100) / 100 : null;
}
export function projectInvestments({ amount, monthlyContribution, monthlyRate, months }) {
  if (![amount, monthlyContribution, monthlyRate].every(Number.isFinite) || amount < 0 || monthlyContribution < 0
    || monthlyRate < -100 || monthlyRate > 100 || !Number.isInteger(months) || months < 1 || months > 120) {
    throw new RangeError('Confira os valores da simulação.');
  }
  const rate = monthlyRate / 100;
  const invested = amount + monthlyContribution * months;
  const change = rate ? Math.expm1(months * Math.log1p(rate)) : 0;
  const future = rate ? amount * (change + 1) + monthlyContribution * change / rate : invested;
  const round = value => Math.round(value * 100) / 100;
  return { total: round(future), invested: round(invested), estimatedReturn: round(future - invested) };
}
