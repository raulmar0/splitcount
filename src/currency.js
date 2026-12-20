import { getLocale } from './i18n.js';
import { MAX_AMOUNT, splitAmount } from './domain.js';

const key = 'splitcount-currency-v1';
const validRate = rate => Number.isSafeInteger(rate) && rate > 0 && rate <= 10000000;
const validPreference = value => ['MXN', 'USD', 'EUR'].includes(value?.currency)
  && (value.rate === null || validRate(value.rate)) && (value.euroRate == null || validRate(value.euroRate));

// Rates are ten-thousandths of a peso per unit. Keep the original USD storage key.
export function parseRate(text) {
  const match = /^(\d+)(?:[.,](\d{1,4}))?$/.exec(text.trim());
  if (!match) return null;
  const rate = Number(match[1]) * 10000 + Number((match[2] || '').padEnd(4, '0'));
  return validRate(rate) ? rate : null;
}

export function loadCurrency(storage) {
  try {
    const value = JSON.parse((storage ?? globalThis.localStorage)?.getItem(key));
    if (validPreference(value)) return value;
  } catch { /* Use the original group currencies when storage is unavailable. */ }
  return { currency: 'MXN', rate: null };
}

export function saveCurrency(value, storage) {
  if (!validPreference(value)) return false;
  try {
    (storage ?? globalThis.localStorage).setItem(key, JSON.stringify(value));
    return true;
  } catch { return false; }
}

function convert(cents, numerator, denominator) {
  const scaled = BigInt(Math.abs(cents)) * BigInt(numerator);
  return Math.sign(cents) * Number((scaled + BigInt(Math.floor(denominator / 2))) / BigInt(denominator));
}

export function groupMoney(group, preference) {
  const rates = { MXN: 10000, USD: preference?.rate, EUR: preference?.euroRate };
  const n = rates[group.currency], d = rates[preference?.currency];
  const converted = !!(n && d) && preference.currency !== group.currency;
  const currency = converted ? preference.currency : group.currency;
  const rateLabel = converted ? [group.currency, currency].filter(code => code !== 'MXN')
    .map(code => `1 ${code} = ${rates[code] / 10000} MXN`).join(' · ') : null;
  const display = cents => converted ? convert(cents, n, d) : cents;
  const original = cents => converted ? convert(cents, d, n) : cents;
  const formatter = new Intl.NumberFormat(getLocale(), {
    style: 'currency', currency, currencyDisplay: 'narrowSymbol', trailingZeroDisplay: 'stripIfInteger',
  });
  function format(cents) {
    const value = display(Math.abs(cents));
    if (cents && !value) return `<${formatter.format(0.01)}`;
    return formatter.format(value / 100);
  }
  return { currency, converted, display, original, format, rateLabel };
}

// Round running totals, not individual shares, so the displayed parts sum to the total.
export function convertExpense(expense, exchange, previous, shown) {
  const { participants, splitMode } = expense;
  const sameTotal = previous && expense.amount === shown.amount;
  const amount = sameTotal ? previous.amount : exchange(expense.amount);
  if (!amount || amount > MAX_AMOUNT) return null;
  if (sameTotal && splitMode === previous.splitMode &&
      participants.length === previous.participants.length && participants.every((id, i) =>
        id === previous.participants[i] && expense.shares[id] === shown.shares[id])) {
    return { ...expense, amount, shares: previous.shares };
  }
  let subtotal = 0;
  const portion = cents => convert(cents, amount, expense.amount);
  const shares = splitMode === 'equal' ? splitAmount(amount, participants) : Object.fromEntries(participants.map(id => {
    const before = portion(subtotal);
    subtotal += expense.shares[id];
    return [id, portion(subtotal) - before];
  }));
  return { ...expense, amount, shares };
}
