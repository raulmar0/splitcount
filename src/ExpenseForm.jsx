import { useEffect, useRef, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { formatMoney, parseMoney, splitAmount } from './domain.js';
import { convertExpense, groupMoney } from './currency.js';
import { selfMemberId } from './groups.js';
import { moneyInput, parseExactShares, prepareExpense, todayInMonterrey } from './expense-draft.js';
import Modal from './Modal.jsx';
import CustomSelect from './CustomSelect.jsx';
import { useI18n } from './i18n.jsx';

const CATEGORIES = {
  food: 'Comida y bebida',
  stay: 'Hospedaje',
  transport: 'Transporte',
  shopping: 'Compras',
  fun: 'Experiencias',
  other: 'Otros',
};

function exactInputs(members, shares) {
  return Object.fromEntries(members.map(({ id }) => [id, Object.hasOwn(shares, id) ? moneyInput(shares[id]) : '']));
}

export default function ExpenseForm({ group, preference, expense, onSave, onClose }) {
  const { t } = useI18n();
  // The open form owns its baseline, even if a shared group refreshes while typing.
  const [baseline] = useState(() => {
    const money = groupMoney(group, preference);
    const shown = expense && money.converted ? convertExpense(expense, money.display) : expense;
    return { group, original: expense, expense: shown || expense, money: expense && !shown ? groupMoney(group) : money };
  });
  const members = baseline.group.members;
  const { currency, converted, original } = baseline.money;
  const preview = groupMoney({ currency });
  const [draftId] = useState(() => baseline.expense?.id || globalThis.crypto.randomUUID());
  const [title, setTitle] = useState(baseline.expense?.title || '');
  const [amount, setAmount] = useState(baseline.expense ? moneyInput(baseline.expense.amount) : '');
  const [paidBy, setPaidBy] = useState(() => {
    if (baseline.expense) return baseline.expense.paidBy;
    const { _lastPaidBy, expenses, _shared } = baseline.group;
    const last = members.find(member => member.id === _lastPaidBy);
    return last?.id ?? expenses?.at(_shared ? -1 : 0)?.paidBy ?? selfMemberId(baseline.group) ?? members[0].id;
  });
  const [participants, setParticipants] = useState(() => [...(baseline.expense?.participants || members.map(member => member.id))]);
  const [mode, setMode] = useState(baseline.expense?.splitMode || 'equal');
  const [exact, setExact] = useState(() => mode === 'exact' ? exactInputs(members, baseline.expense.shares) : null);
  const [category, setCategory] = useState(baseline.expense?.category || 'food');
  const [date, setDate] = useState(() => baseline.expense?.date || todayInMonterrey());
  const [note, setNote] = useState(baseline.expense?.note || '');
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [focusRequest, setFocusRequest] = useState({ field: 'amount' });
  const fields = useRef({});
  const saving = useRef(false);

  const cents = parseMoney(amount);
  const storedAmount = baseline.expense && cents === baseline.expense.amount ? baseline.original.amount : original(cents || 0);
  const shares = mode === 'equal' && cents > 0 && participants.length ? splitAmount(cents, participants) : {};
  const split = mode === 'exact' ? parseExactShares(participants, exact) : null;
  const remaining = split && cents - split.total;
  const matches = remaining === 0 && !split.invalidId;
  const invalidShare = id => t('Escribe un importe válido para {name}.', { name: members.find(member => member.id === id).name });
  const details = { amount, title, paidBy, date };

  useEffect(() => {
    fields.current[focusRequest.field]?.focus();
  }, [focusRequest]);

  function clearError() { setError(null); }

  function showError(nextError) {
    setError(nextError);
    if (nextError.field === 'date') setDetailsOpen(true);
    const field = nextError.field === 'exact' ? `exact-${nextError.memberId}`
      : nextError.field === 'shares' ? `exact-${participants[0]}` : nextError.field;
    setFocusRequest({ field });
  }

  function chooseMode(nextMode) {
    if (nextMode === 'exact' && !exact) setExact(exactInputs(members, shares));
    setMode(nextMode);
    clearError();
  }

  async function submit(event) {
    event.preventDefault();
    if (saving.current) return;
    const prepared = prepareExpense({
      id: draftId, ...details, participants, splitMode: mode, exact, category, note,
    }, members);
    if (prepared.error) return showError(prepared.error);
    const saved = converted ? convertExpense(prepared.expense, original, baseline.original, baseline.expense) : prepared.expense;
    if (!saved) return showError({ field: 'amount', message: 'El importe convertido debe ser mayor a cero y de hasta 100 millones.' });

    saving.current = true;
    setBusy(true);
    setError(null);
    try {
      await onSave(saved);
    } catch (saveError) {
      setError({ field: 'save', message: saveError?.message || 'No se pudo guardar el gasto. Inténtalo de nuevo.' });
      setFocusRequest({ field: 'error' });
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }

  const invalid = field => error?.field === field || undefined;
  const describedBy = field => error?.field === field ? 'expense-form-error' : undefined;

  return <Modal
    title={t(baseline.expense ? 'Editar gasto' : 'Añadir gasto')}
    subtitle={baseline.group.name}
    onClose={() => { if (!saving.current) onClose(); }}
    className="expense-dialog"
    closeDisabled={busy}
  >
    <form className="expense-flow" onSubmit={submit} noValidate aria-busy={busy} autoComplete="off">
      <section className="flow-step">
        <label className="flow-amount" htmlFor="expense-amount">
          <span>{t('Importe')}</span>
          <span className="flow-amount-input"><span>{currency === 'EUR' ? '€' : '$'}</span><input
            ref={element => { fields.current.amount = element; }} id="expense-amount"
            aria-label={t('Importe total en {currency}', { currency })} aria-invalid={invalid('amount')} aria-describedby={describedBy('amount')}
            inputMode="decimal" autoComplete="off" autoFocus placeholder="0.00" value={amount}
            onChange={event => { setAmount(event.target.value); clearError(); }}
          /><small>{currency}</small></span>
        </label>
        {converted && !!cents && <small className="muted">{t('Se guardará como {amount}.', { amount: `${formatMoney(storedAmount, baseline.group.currency)} ${baseline.group.currency}` })}</small>}
        <label htmlFor="expense-title">{t('Concepto')}<input
          ref={element => { fields.current.title = element; }} id="expense-title"
          maxLength={100} placeholder={t('Ej. Cena')} value={title}
          aria-invalid={invalid('title')} aria-describedby={describedBy('title')}
          onChange={event => { setTitle(event.target.value); clearError(); }}
        /></label>
        <label htmlFor="expense-payer">{t('Pagó')}<CustomSelect
          ref={element => { fields.current.paidBy = element; }} id="expense-payer" value={paidBy}
          aria-label={t('¿Quién pagó?')} aria-invalid={invalid('paidBy')} aria-describedby={describedBy('paidBy')}
          onChange={value => { setPaidBy(value); clearError(); }}
          options={members.map(member => ({ value: member.id, label: member.name }))}
        /></label>
      </section>
      <section className="flow-split" aria-label={t('Repartir entre')}>
          <div className="segmented" role="group" aria-label={t('Cómo repartir el gasto')}>
            <button type="button" disabled={busy} className={mode === 'equal' ? 'selected' : ''} aria-pressed={mode === 'equal'} onClick={() => chooseMode('equal')}>{t('Por igual')}</button>
            <button type="button" disabled={busy} className={mode === 'exact' ? 'selected' : ''} aria-pressed={mode === 'exact'} onClick={() => chooseMode('exact')}>{t('Importes exactos')}</button>
          </div>
        <div className="split-members" role="group" aria-label={t('Personas del reparto')} aria-describedby={describedBy('participants')}>
          {members.map((member, index) => {
            const included = participants.includes(member.id);
            const exactError = error?.field === 'exact' && error.memberId === member.id;
            return <div className={`split-member ${included ? '' : 'excluded'}`} key={member.id}>
              <label className="check-label"><input
                type="checkbox" disabled={busy} checked={included} aria-label={t('Incluir a {name} en el reparto', { name: member.name })}
                ref={element => { if (index === 0) fields.current.participants = element; }}
                onChange={event => { setParticipants(current => event.target.checked ? [...current, member.id] : current.filter(id => id !== member.id)); clearError(); }}
              /><span>{member.name}</span></label>
              {included ? mode === 'exact' ? <div className="exact-field"><span aria-hidden="true">{currency === 'EUR' ? '€' : '$'}</span><input
                ref={element => { fields.current[`exact-${member.id}`] = element; }}
                aria-label={t('Parte de {name} en {currency}', { name: member.name, currency })} inputMode="decimal" autoComplete="off" disabled={busy}
                aria-invalid={exactError || undefined} aria-describedby={exactError || error?.field === 'shares' ? 'expense-form-error' : undefined}
                placeholder="0.00" value={exact[member.id]} onChange={event => { setExact(current => ({ ...current, [member.id]: event.target.value })); clearError(); }}
              /></div> : <span>{cents ? preview.format(shares[member.id]) : formatMoney(0, currency)}</span> : null}
            </div>;
          })}
        </div>
        {split && cents > 0 && error?.field !== 'exact' && <p className={`split-remainder ${matches ? 'positive' : ''}`} role="status">
          {matches ? t('El reparto suma el total.')
            : remaining === 0 ? invalidShare(split.invalidId)
            : remaining < 0 ? t('Te pasaste por {amount}.', { amount: formatMoney(-remaining, currency) })
            : t('Faltan por repartir {amount}.', { amount: formatMoney(remaining, currency) })}
        </p>}
      </section>
      <details className="flow-details" open={detailsOpen} onToggle={event => setDetailsOpen(event.currentTarget.open)}>
        <summary>{t('Más detalles')}<ChevronDown size={18} aria-hidden="true" /></summary>
        <div className="form-stack">
          <label htmlFor="expense-date">{t('Fecha')}<input
            ref={element => { fields.current.date = element; }} id="expense-date" type="date" value={date}
            aria-invalid={invalid('date')} aria-describedby={describedBy('date')}
            onChange={event => { setDate(event.target.value); clearError(); }}
          /></label>
          <label htmlFor="expense-category">{t('Categoría')}<CustomSelect id="expense-category" aria-label={t('Categoría')} value={category} onChange={value => { setCategory(value); clearError(); }}
            options={Object.entries(CATEGORIES).map(([value, label]) => ({ value, label: t(label) }))}
          /></label>
          <label htmlFor="expense-note">{t('Nota')} <span className="optional">{t('opcional')}</span><textarea id="expense-note" maxLength={300} rows={2} placeholder={t('Algo que quieras recordar')} value={note} onChange={event => { setNote(event.target.value); clearError(); }} /></label>
        </div>
      </details>
      {error && <p className="form-error" id="expense-form-error" role="alert" tabIndex={-1} ref={element => { fields.current.error = element; }}>{error.field === 'exact' ? invalidShare(error.memberId) : t(error.message)}</p>}
      <footer className="flow-actions">
        <button type="submit" className="button primary" disabled={busy}>
          {t(busy ? 'Guardando…' : baseline.expense ? 'Guardar cambios' : 'Guardar gasto')}
        </button>
      </footer>
    </form>
  </Modal>;
}
