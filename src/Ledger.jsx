import { memo, useMemo, useState } from 'react';
import { ArrowRight, Check, ChevronRight, Download, Pencil, Plus, Share2, Trash2, UserRound, Users, X } from 'lucide-react';
import { memberMovements, suggestSettlements } from './domain.js';
import { translate as t } from './i18n.js';
import Modal from './Modal.jsx';

export const memberName = (group, id) => group.members.find(m => m.id === id)?.name || t('Integrante');
export const balanceLabel = value => value > 0 ? t('Te deben') : value < 0 ? t('Debes') : t('Al día');

export function Balance({ value, money, signed = false, unit = false }) {
  const sign = value > 0 ? '+' : value < 0 ? '−' : '';
  return <strong className={value > 0 ? 'positive' : value < 0 ? 'negative' : ''}>
    {signed && sign}{money.format(value)}{unit && ` ${money.currency}`}
  </strong>;
}

export function GroupTabs({ tab, onTab, children }) {
  return <div className="panel-tabs">
    <div className="segmented" role="tablist" aria-label={t('Vista del grupo')}>
      <button role="tab" aria-selected={tab === 'expenses'} onClick={() => onTab('expenses')}>{t('Gastos')}</button>
      <button role="tab" aria-selected={tab === 'balances'} onClick={() => onTab('balances')}>{t('Saldos')}</button>
    </div>
    {children}
  </div>;
}

function Transfer({ group, payment }) {
  return <span className="transfer-people"><span>{memberName(group, payment.from)}</span>
    <ArrowRight size={15} aria-hidden="true" /><span className="visually-hidden">{t('a')}</span>
    <span>{memberName(group, payment.to)}</span></span>;
}

// Expenses open the editor flow. A balance movement is read-only and shows the net change.
export const DatedRow = memo(function DatedRow({ group, expense, payment, me, dateLabel, money, net, onOpen }) {
  const date = (expense || payment).date;
  const { day, month } = dateLabel(date);
  const Row = onOpen ? 'button' : 'div';
  return <Row className="expense-row" onClick={onOpen && (() => onOpen(expense))}>
    <time dateTime={date}><b>{day}</b>{month}</time>
    <span className="expense-info">
      <strong>{expense ? expense.title : <Transfer group={group} payment={payment} />}</strong>
      <small>{payment ? t('Pago registrado') : expense.paidBy === me ? t('Pagaste tú') : t('{name} pagó', { name: memberName(group, expense.paidBy) })}</small>
    </span>
    {onOpen ? <strong>{money.format(expense.amount)}</strong> : <Balance value={net} money={money} signed />}
  </Row>;
});

export function GroupInfo({ group, saved, me, money, total, balances, syncLabel, setModal, onExport }) {
  return <Modal title={group.name} subtitle={syncLabel} onClose={() => setModal(null)} className="group-info">
    {group.description && <p className="muted">{group.description}</p>}
    <div className="mini-summary">{t('Total del grupo')}<strong>{money.format(total)} {money.currency}</strong></div>
    <h3>{t('Saldo por persona')}</h3>
    {group.members.map(member => <div className="ledger-row" key={member.id}>
      <span className="avatar">{member.name.slice(0, 1).toUpperCase()}</span>
      <span>{member.name}<small>{balances[member.id] > 0 ? t('Recibe') : balances[member.id] < 0 ? t('Debe') : t('Al día')}</small></span>
      <Balance value={balances[member.id]} money={money} />
    </div>)}
    <div className="group-options">
      {saved && group._shared && <button onClick={() => setModal({ type: 'identity' })}><UserRound size={17} />{me ? t('Soy {name}', { name: memberName(group, me) }) : t('Ver mi saldo')}</button>}
      <button onClick={() => setModal({ type: 'group', group })}><Pencil size={17} />{t('Editar grupo y personas')}</button>
      <button onClick={() => setModal({ type: 'payment', baseGroup: group })}><Plus size={17} />{t('Registrar un pago')}</button>
      <button onClick={() => { onExport(); setModal(null); }}><Download size={17} />{t('Exportar gastos CSV')}</button>
      {saved && <button className="danger" onClick={() => setModal({ type: 'deleteGroup', group })}><Trash2 size={17} />{group._shared ? t('Salir del grupo') : t('Eliminar grupo')}</button>}
    </div>
    <button className="button primary full-width" onClick={() => setModal({ type: 'share' })}><Share2 size={17} />{t('Compartir')}</button>
  </Modal>;
}

export function Balances({ group, me, balances, money, dateLabel, modal, setModal, onTab, onAdd }) {
  const [selected, setSelected] = useState(null);
  const [history, setHistory] = useState(false);
  const member = group.members.find(person => person.id === selected);
  const pending = useMemo(() => {
    const order = new Map(group.members.map(({ id }, i) => [id, i]));
    return suggestSettlements(group, balances).sort((a, b) => order.get(a.from) - order.get(b.from));
  }, [group, balances]);
  const movements = useMemo(() => member ? memberMovements(group, member.id) : [], [group, member]);
  const due = member ? pending.filter(p => p.from === selected || p.to === selected) : pending;
  const registered = group.settlements.length;
  const showHistory = history && registered > 0;
  const value = balances[selected];
  const openPayment = transfer => setModal({ type: 'payment', transfer, baseGroup: group });
  function filter(id) {
    setSelected(id);
    setHistory(false);
    setModal(null);
    window.scrollTo(0, 0);
  }
  function transferRow(payment, index, paying = false) {
    const other = payment.from === me ? payment.to : payment.from;
    const date = payment.date && dateLabel(payment.date);
    return <button className="ledger-row due" key={payment.id || index} onClick={() => paying ? openPayment(payment) : filter(other)}>
      <span><Transfer group={group} payment={payment} />
        {date && <small><time dateTime={payment.date}>{date.day} {date.month}</time></small>}
      </span>
      <strong>{money.format(payment.amount)}</strong>
      {!paying && <span className="visually-hidden">{t('Movimientos de {name}', { name: memberName(group, other) })}</span>}
    </button>;
  }
  return <>
    {member && <div className="mini-summary"><span>{selected === me ? balanceLabel(value) :
      t(value > 0 ? '{name} recibe' : value < 0 ? '{name} debe' : '{name} está al día', { name: member.name })}</span>
      <Balance value={value} money={money} unit /></div>}
    <GroupTabs tab="balances" onTab={onTab}>
      <button className="icon-button" aria-label={t('Filtrar por persona')} onClick={() => setModal({ type: 'memberFilter' })}><Users size={20} /></button>
    </GroupTabs>
    {member ? <section>
      <div className="ledger-heading"><h3>{selected === me ? t('Tus movimientos') : t('Movimientos de {name}', { name: member.name })}</h3>
        <button className="icon-button" aria-label={t('Quitar filtro')} onClick={() => filter(null)}><X size={20} /></button></div>
      {movements.length ? movements.map(item => <DatedRow key={item.payment ? `p:${item.payment.id}` : `e:${item.expense.id}`}
        {...item} group={group} me={me} dateLabel={dateLabel} money={money} />) : <p className="muted">{t('Aún no hay movimientos.')}</p>}
    </section> : <>
      <section><div className="ledger-heading">
        <h3>{showHistory ? t('Pagos registrados') : pending.length ? t(pending.length === 1 ? '{count} pago pendiente' : '{count} pagos pendientes', { count: pending.length }) : <span className="settled"><Check size={17} />{t('Sin pendientes')}</span>}</h3>
        {showHistory ? <button className="icon-button" aria-label={t('Volver a pendientes')} onClick={() => setHistory(false)}><X size={20} /></button>
          : !!registered && <button className="text-button" onClick={() => setHistory(true)}>{t(registered === 1 ? '{count} registrado' : '{count} registrados', { count: registered })}<ChevronRight size={15} /></button>}
      </div>
      {showHistory ? group.settlements.map(payment => <div className="payment-row" key={payment.id}>
        {transferRow(payment)}
        <button className="icon-button" aria-label={t('Eliminar pago de {name}', { name: memberName(group, payment.from) })} onClick={() => setModal({ type: 'deletePayment', payment })}><Trash2 size={16} /></button>
      </div>) : pending.map((payment, i) => transferRow(payment, i))}</section>
      <section className="balances-list"><h3>{t('Saldo por persona')}</h3>
        {group.members.map(person => <button className="ledger-row" key={person.id} onClick={() => filter(person.id)}>
          <span>{person.name}</span><Balance value={balances[person.id]} money={money} signed />
          <span className="visually-hidden">{t('Movimientos de {name}', { name: person.name })}</span>
        </button>)}
      </section>
    </>}
    {money.converted && <small className="muted">1 USD = {money.rate} MXN · {t('Importes redondeados')}</small>}
    <footer className="action-bar">
      {due.length ? <button className="button primary" onClick={() => due.length === 1 ? openPayment(due[0]) : setModal({ type: 'choosePayment' })}><Check size={18} />{t('Registrar pago')}</button>
        : member ? <button className="button secondary" onClick={() => filter(null)}>{t('Ver todos los saldos')}</button>
          : <button className="button primary" onClick={onAdd}><Plus size={18} />{t('Añadir gasto')}</button>}
    </footer>
    {modal?.type === 'memberFilter' && <Modal title={t('Ver movimientos de')} onClose={() => setModal(null)}>
      {group.members.map(person => <button className="ledger-row" key={person.id} onClick={() => filter(person.id)}>
        <span className="avatar">{person.name.slice(0, 1).toUpperCase()}</span><span>{person.name}</span>{person.id === selected && <Check size={18} />}
      </button>)}
    </Modal>}
    {modal?.type === 'choosePayment' && <Modal title={t('Registrar pago')} subtitle={t('Elige el pago que ya se hizo.')} onClose={() => setModal(null)}>
      {due.map((payment, i) => transferRow(payment, i, true))}
      <button className="text-button" onClick={() => openPayment()}><Plus size={17} />{t('Otro pago')}</button>
    </Modal>}
  </>;
}
