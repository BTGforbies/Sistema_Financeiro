import test from 'node:test';
import assert from 'node:assert/strict';
import { entriesForMonth, calculateTotals, occurrenceForMonth, parseMoney, projectInvestments } from '../finance-model.js';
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
test('salário existente preenche todos os meses sem duplicar registros nem somar aumentos anteriores', () => {
  const base = { id: 'salary-dec', type: 'income', title: 'Salário', category: 'Salário', note: '',
    amount: 5000, date: '2026-12-01', recurring: false, createdAt: '2026-12-01T10:00:00Z' };
  const before = structuredClone(base);
  for (const month of ['2025-01', '2026-11', '2026-12', '2027-01', '2029-12']) {
    const rows = entriesForMonth([base], month);
    assert.equal(rows.length, 1);
    assert.equal(rows[0].shownDate.slice(0, 7), month);
    assert.equal(calculateTotals(rows).income, 5000);
  }
  assert.deepEqual(base, before);
  const increase = { ...base, id: 'salary-jan', amount: 5500, date: '2027-01-01', recurring: true, createdAt: '2027-01-01T10:00:00Z' };
  const bonus = { ...base, id: 'bonus', title: '13º salário', amount: 2000, date: '2026-12-15', createdAt: '2026-12-15T10:00:00Z' };
  assert.equal(calculateTotals(entriesForMonth([base, increase, bonus], '2026-12')).income, 7000);
  assert.equal(calculateTotals(entriesForMonth([base, increase, bonus], '2027-01')).income, 5500);
  assert.equal(calculateTotals(entriesForMonth([base, increase, bonus], '2027-02')).income, 5500);
  assert.equal(calculateTotals(entriesForMonth([{ ...base, deletedAt: '2026-12-03' }], '2027-01')).income, 0);
});
test('valor rápido aceita vírgula e centavos, recusando erros de digitação', () => {
  for (const [text, amount] of [['12,50', 12.5], ['1.234,56', 1234.56], ['1234.56', 1234.56], ['R$ 20,00', 20], ['0,01', 0.01], ['15', 15]]) {
    assert.equal(parseMoney(text), amount);
  }
  for (const text of ['', '0', '-5', '1,2,3', '12abc', 'NaN', '1e3', '1000000000001']) assert.equal(parseMoney(text), null);
});
test('investimentos projetam aportes no fim do mês sem presumir rendimento', () => {
  assert.deepEqual(projectInvestments({ amount: 1000, monthlyContribution: 100, monthlyRate: 0, months: 12 }), { total: 2200, invested: 2200, estimatedReturn: 0 });
  assert.deepEqual(projectInvestments({ amount: 1000, monthlyContribution: 100, monthlyRate: 1, months: 2 }), { total: 1221.1, invested: 1200, estimatedReturn: 21.1 });
  assert.deepEqual(projectInvestments({ amount: 1000, monthlyContribution: 100, monthlyRate: -10, months: 2 }), { total: 1000, invested: 1200, estimatedReturn: -200 });
  assert.equal(projectInvestments({ amount: 0, monthlyContribution: 0, monthlyRate: 0, months: 12 }).total, 0);
  assert.equal(projectInvestments({ amount: 1000, monthlyContribution: 0, monthlyRate: -100, months: 12 }).total, 0);
  assert.equal(parseMoney('0,00', { allowZero: true }), 0);
  assert.throws(() => projectInvestments({ amount: -1, monthlyContribution: 0, monthlyRate: 0, months: 12 }), RangeError);
  assert.throws(() => projectInvestments({ amount: 1, monthlyContribution: 0, monthlyRate: 0, months: 0 }), RangeError);
});
