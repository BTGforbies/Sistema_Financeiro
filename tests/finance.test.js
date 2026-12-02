import test from 'node:test';
import assert from 'node:assert/strict';
import { entriesForMonth, calculateTotals, occurrenceForMonth } from '../finance-model.js';
const entry = { id: '1', type: 'expense', amount: 0.1, date: '2026-01-31', recurring: true, createdAt: '2026-01-01T12:00:00Z' };
test('recorrências respeitam o início e o último dia do mês', () => {
  assert.equal(occurrenceForMonth(entry, '2025-12'), null);
  assert.equal(occurrenceForMonth(entry, '2026-02'), '2026-02-28');
  assert.equal(occurrenceForMonth(entry, '2028-02'), '2028-02-29');
  assert.equal(occurrenceForMonth({ ...entry, recurring: false }, '2026-02'), null);
  assert.equal(entriesForMonth([{ ...entry, deletedAt: '2026-01-01' }], '2026-02').length, 0);
});
test('totais usam centavos, com entradas e saídas no mês correto', () => {
  const rows = entriesForMonth([entry, { ...entry, id: '2', amount: 0.2 }, { ...entry, id: '3', type: 'income', amount: 10 },
    { ...entry, id: '4', amount: 500, recurring: false }], '2026-02');
  assert.deepEqual(calculateTotals(rows), { income: 10, expense: 0.3, balance: 9.7 });
});
