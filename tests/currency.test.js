import test from 'node:test';
import assert from 'node:assert/strict';
import { convertExpense, groupMoney, loadCurrency, parseRate, saveCurrency } from '../src/currency.js';

test('the device stores a valid MXN/USD rate to four decimal places', () => {
  const values = new Map();
  const storage = { getItem: key => values.get(key), setItem: (key, value) => values.set(key, value) };
  assert.deepEqual(loadCurrency(storage), { currency: 'MXN', rate: null });
  assert.equal(parseRate(' 17,8425 '), 178425);
  assert.equal(parseRate('17.8'), 178000);
  for (const input of ['0', '0.00001', '-18', '', '17.4.2', '1e2']) assert.equal(parseRate(input), null);
  const preference = { currency: 'USD', rate: 178425 };
  assert.ok(saveCurrency(preference, storage));
  assert.equal(saveCurrency({ currency: 'EUR', rate: 0 }, storage), false);
  assert.deepEqual(loadCurrency(storage), preference);
});

test('without a rate or for a legacy euro group, the original currency stays visible', () => {
  const dollars = groupMoney({ currency: 'USD' }, { currency: 'MXN', rate: null });
  assert.equal(dollars.currency, 'USD');
  assert.equal(dollars.format(1230), '$12.30');
  const euros = groupMoney({ currency: 'EUR' }, { currency: 'USD', rate: 180000 });
  assert.equal(euros.currency, 'EUR');
  assert.equal(euros.display(1230), 1230);
});

test('conversions round to the nearest cent in both directions without losing small debts', () => {
  const dollars = groupMoney({ currency: 'MXN' }, { currency: 'USD', rate: 180000 });
  assert.equal(dollars.format(1), '<$0.01');
  assert.equal(dollars.format(3600), '$2');
  assert.equal(dollars.display(-9), -1);
  assert.equal(dollars.original(521), 9378);
  const pesos = groupMoney({ currency: 'USD' }, { currency: 'MXN', rate: 178425 });
  assert.equal(pesos.display(10000), 178425);
  assert.equal(pesos.original(178425), 10000);
});

test('converted shares add up, while renaming an expense retains the original cents', () => {
  const dollars = groupMoney({ currency: 'MXN' }, { currency: 'USD', rate: 180000 });
  const expense = { title: 'Comida', amount: 1001, participants: ['ana', 'bea', 'car'],
    splitMode: 'exact', shares: { ana: 333, bea: 333, car: 335 } };
  const shown = convertExpense(expense, dollars.display);
  assert.equal(shown.amount, 56);
  assert.deepEqual(shown.shares, { ana: 19, bea: 18, car: 19 });
  const renamed = convertExpense({ ...shown, title: 'Cena' }, dollars.original, expense, shown);
  assert.deepEqual(renamed, { ...expense, title: 'Cena' });
  const changed = convertExpense({ ...shown, splitMode: 'equal' }, dollars.original, expense, shown);
  assert.equal(changed.amount, 1001);
  assert.deepEqual(changed.shares, { ana: 334, bea: 334, car: 333 });
  assert.equal(convertExpense({ ...expense, amount: 1 }, dollars.display), null);
  assert.equal(convertExpense({ ...expense, amount: 1_000_000_000 }, dollars.original), null);
});
