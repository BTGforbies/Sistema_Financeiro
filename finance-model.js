export const monthKey = date => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
export function occurrenceForMonth(entry, month) {
  if (!entry.recurring) return entry.date.slice(0, 7) === month ? entry.date : null;
  if (entry.date.slice(0, 7) > month) return null;
  const [year, monthNumber] = month.split('-').map(Number);
  const day = Math.min(Number(entry.date.slice(8)), new Date(year, monthNumber, 0).getDate());
  return `${month}-${String(day).padStart(2, '0')}`;
}
export function entriesForMonth(entries, month) {
  return entries.filter(entry => !entry.deletedAt).map(entry => ({ ...entry, shownDate: occurrenceForMonth(entry, month) }))
    .filter(entry => entry.shownDate).sort((a, b) => b.shownDate.localeCompare(a.shownDate) || b.createdAt.localeCompare(a.createdAt));
}
export function calculateTotals(entries) {
  let income = 0, expense = 0;
  for (const entry of entries) {
    if (entry.type === 'income') income += Math.round(entry.amount * 100);
    else expense += Math.round(entry.amount * 100);
  }
  return { income: income / 100, expense: expense / 100, balance: (income - expense) / 100 };
}
