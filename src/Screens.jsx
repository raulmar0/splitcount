import { useRef, useState } from 'react';
import { Archive, ArchiveRestore, ArrowRight, ChevronDown, Download, Ellipsis, FileJson, HelpCircle, House, Moon, Pizza, Plane, Plus, RefreshCw, Sun, Trash2, Upload, Users, X } from 'lucide-react';
import { calculateBalances } from './domain.js';
import { groupMoney, parseRate } from './currency.js';
import { selfMemberId } from './groups.js';
import { Balance, balanceLabel } from './Ledger.jsx';
import GoogleAccount from './GoogleAccount.jsx';
import AdminDashboard from './AdminDashboard.jsx';
import { VERSION } from './version.js';
import CustomSelect from './CustomSelect.jsx';
import { useI18n } from './i18n.jsx';
import { translate as t } from './i18n.js';

export function PwaBanner({ pwa, showInstall }) {
  const [steps, setSteps] = useState(false);
  if (pwa.mostrarActualizacion) return <section className="pwa-banner" aria-label={t('Nueva versión disponible')}>
    <RefreshCw size={18} />
    <strong role="status">{t('Nueva versión disponible')}</strong>
    <button className="text-button" onClick={pwa.buscarActualizacion} disabled={pwa.buscando}>{pwa.buscando ? t('Actualizando…') : t('Actualizar')}</button>
    <button className="icon-button" aria-label={t('Ahora no')} onClick={pwa.posponer} disabled={pwa.buscando}><X size={16} /></button>
    {pwa.avisoActualizacion && <p role="status">{t(pwa.avisoActualizacion, { version: VERSION })}</p>}
  </section>;
  if (!showInstall || !pwa.mostrarInstalacion) return null;
  return <section className="pwa-banner" aria-label={t(pwa.aviso.titulo)}>
    <Download size={18} />
    <strong>{pwa.instalar ? t('Usa Splitcount como app') : t(pwa.aviso.titulo)}</strong>
    {pwa.instalar ? <button className="text-button" onClick={pwa.instalar} disabled={pwa.instalando}>{t('Instalar')}</button>
      : <button className="text-button" aria-expanded={steps} onClick={() => setSteps(!steps)}>{t('Ver pasos')}<ChevronDown size={15} /></button>}
    <button className="icon-button" aria-label={t('Ahora no')} onClick={pwa.descartar}><X size={16} /></button>
    {steps && !pwa.instalar && <p>{t(pwa.aviso.texto)}</p>}
  </section>;
}

function GroupRow({ group, open, onToggle, onArchive, onDelete, children }) {
  const start = useRef(null);
  const moved = useRef(false);
  const [drag, setDrag] = useState(null);
  function down(event) {
    if (!event.isPrimary || event.button !== 0) return;
    start.current = { x: event.clientX, y: event.clientY, id: event.pointerId, width: event.currentTarget.lastElementChild.offsetWidth };
    moved.current = false;
  }
  function move(event) {
    if (start.current?.id !== event.pointerId) return;
    if (!event.buttons) { start.current = null; setDrag(null); return; }
    const dx = start.current.x - event.clientX;
    if (!moved.current) {
      if (Math.abs(dx) < 8) return;
      if (Math.abs(dx) <= Math.abs(start.current.y - event.clientY)) { start.current = null; return; }
      moved.current = true;
      event.currentTarget.setPointerCapture(event.pointerId);
    }
    setDrag(Math.min(1, Math.max(0, (open ? 1 : 0) + dx / start.current.width)));
  }
  function end(event) {
    if (start.current?.id !== event.pointerId) return;
    const dx = start.current.x - event.clientX;
    if (event.type === 'pointerup' && moved.current && Math.abs(dx) >= 40) onToggle(dx > 0);
    setDrag(null);
    start.current = null;
  }
  const ArchiveIcon = group._archived ? ArchiveRestore : Archive;
  return <div className={`group-row${open ? ' revealed' : ''}${drag !== null ? ' dragging' : ''}`}
    style={{ '--reveal': drag ?? (open ? 1 : 0) }} onPointerDown={down} onPointerMove={move} onPointerUp={end} onPointerCancel={end}
    onClickCapture={event => { if (event.detail && moved.current) event.stopPropagation(); }}
    onKeyDown={event => { if (event.key === 'Escape') onToggle(false); }}>
    {children}
    <button className="icon-button group-more" aria-label={t('Opciones de {name}', { name: group.name })} aria-expanded={open} onClick={() => onToggle(!open)}><Ellipsis size={19} /></button>
    <div className="group-actions" inert={!open} aria-hidden={!open}>
      <button onClick={() => { onToggle(false); onArchive(group); }}><ArchiveIcon size={19} />{t(group._archived ? 'Desarchivar' : 'Archivar')}</button>
      <button className="danger" onClick={() => { onToggle(false); onDelete(group); }}><Trash2 size={19} />{t('Eliminar')}</button>
    </div>
  </div>;
}

export function GroupList({ groups, preference, onOpen, onArchive, onDelete, revealed, setRevealed }) {
  return <div className="group-cards">{groups.map(group => {
    const self = selfMemberId(group);
    const balance = self ? calculateBalances(group)[self] : null;
    const money = groupMoney(group, preference);
    const Icon = /🏡|🏠/.test(group.emoji) ? House : /🌵|✈|🏖/.test(group.emoji) ? Plane : /🍕|🍽/.test(group.emoji) ? Pizza : Users;
    const card = <button className="group-card" key={group.id} onClick={() => revealed ? setRevealed(null) : onOpen(group)}>
      <span className="group-card-mark"><Icon size={22} strokeWidth={1.7} /></span>
      <span className="group-card-main"><strong>{group.name}</strong><small>
        {t('{count} personas', { count: group.members.length })} · {money.currency}<span> · {group._shared ? t('Compartido') : t('Local')}{group.isDemo ? t(' · Ejemplo') : ''}</span>
      </small></span>
      {balance !== null && <span className="group-card-balance"><small>{balanceLabel(balance)}</small>
        {!!balance && <Balance value={balance} money={money} />}
      </span>}
    </button>;
    return onArchive ? <GroupRow key={group.id} group={group} open={revealed === group.id} onToggle={open => setRevealed(open ? group.id : null)}
      onArchive={onArchive} onDelete={onDelete}>{card}</GroupRow> : card;
  })}</div>;
}

export function HomeScreen({ groups, archived, preference, onOpen, onCreate, onAdd, onArchive, onDelete }) {
  const [revealed, setRevealed] = useState(null);
  const list = { preference, onOpen: item => onOpen(item.id), onArchive, onDelete, revealed, setRevealed };
  return <section className="mobile-home"><div className="home-heading"><h1>{t('Tus grupos')}</h1>
    {!!(groups.length || archived.length) && <button className="text-button" onClick={onCreate}><Plus size={18} />{t('Nuevo grupo')}</button>}</div>
    {groups.length || archived.length ? <><GroupList groups={groups} {...list} />
      {!!archived.length && <details className="archived-groups">
        <summary onClick={() => setRevealed(null)}><Archive size={17} />{t('Archivados')} ({archived.length})<ChevronDown size={17} /></summary>
        <GroupList groups={archived} {...list} />
      </details>}
      {!!groups.length && <footer className="action-bar"><button className="button primary" onClick={onAdd}><Plus size={20} />{t('Añadir gasto')}</button></footer>}
    </> : <div className="home-empty"><Users size={32} /><h2>{t("Un grupo para cada plan")}</h2><p>{t("Añade a quienes participan y registra el primer gasto.")}</p><button className="button primary" onClick={onCreate}><Plus size={18} />{t("Crear grupo")}</button></div>}
  </section>;
}

function CurrencySetting({ preference, onCurrency, groups }) {
  const [editing, setEditing] = useState(null);
  const [rate, setRate] = useState(preference.rate ? String(preference.rate / 10000) : '');
  const parsed = parseRate(rate);
  function choose(currency) {
    const needsRate = groups.some(group => group.currency !== currency && group.currency !== 'EUR');
    if (needsRate && !preference.rate) return setEditing(currency);
    onCurrency({ ...preference, currency });
    setEditing(null);
  }
  return <section className="settings-section"><h2>{t('Moneda')}</h2>
    <div className="segmented" role="group" aria-label={t('Moneda')}>{['MXN', 'USD'].map(code =>
      <button key={code} aria-pressed={(editing || preference.currency) === code} onClick={() => choose(code)}>{code}</button>)}</div>
    {editing ? <form className="rate-form" onSubmit={event => {
      event.preventDefault();
      if (!parsed) return;
      onCurrency({ currency: editing, rate: parsed });
      setEditing(null);
    }}>
      <label>1 USD = <input autoFocus inputMode="decimal" aria-label={t('Pesos por dólar')} value={rate} placeholder="0.00" onChange={event => setRate(event.target.value)} /> MXN</label>
      <button className="text-button" type="submit" disabled={!parsed}>{t('Aplicar')}</button>
      <p>{t('Indica el tipo de cambio para ver gastos, pagos y saldos sin modificar los originales.')}</p>
    </form> : <>
      <p className="settings-note">{t('Los grupos nuevos usan esta moneda. Los importes originales se conservan.')}</p>
      {preference.rate && <button className="text-button" onClick={() => setEditing(preference.currency)}>1 USD = {preference.rate / 10000} MXN · {t('Editar')}</button>}
    </>}
  </section>;
}

export function SettingsScreen({ theme, onTheme, preference, onCurrency, onExport, onImport, onHelp, auth, accountSync, groups, sharedCount, onAddLocal, pwa }) {
  const { language, setLanguage } = useI18n();
  return <section className="settings-page">
    <CurrencySetting preference={preference} onCurrency={onCurrency} groups={groups} />
    <section className="settings-section"><h2>{t('Apariencia')}</h2><div className="segmented" role="group" aria-label={t('Tema de la aplicación')}><button aria-pressed={theme === 'dark'} onClick={() => onTheme('dark')}><Moon size={16} />{t('Oscuro')}</button><button aria-pressed={theme === 'light'} onClick={() => onTheme('light')}><Sun size={16} />{t('Claro')}</button></div></section>
    <GoogleAccount auth={auth} theme={theme} accountSync={accountSync} count={groups.length} sharedCount={sharedCount} onAddLocal={onAddLocal} />
    {auth.session && auth.access?.isAdmin && <AdminDashboard auth={auth} />}
    <section className="settings-section language-setting"><h2>{t('Idioma')}</h2><label htmlFor="settings-language" className="visually-hidden">{t('Idioma de la aplicación')}</label><CustomSelect id="settings-language" aria-label={t('Idioma de la aplicación')} value={language} onChange={setLanguage} options={[{ value: 'system', label: t('Sistema') }, { value: 'es', label: 'Español' }, { value: 'en', label: 'English' }, { value: 'fr', label: 'Français' }, { value: 'pt', label: 'Português' }, { value: 'it', label: 'Italiano' }]} /><p>{t('Usa el idioma de tu dispositivo o elige uno.')}</p></section>
    <section className="settings-section"><h2>{t("Tus datos")}</h2><button className="settings-action" onClick={onExport}><FileJson size={20} /><span><strong>{t("Descargar respaldo")}</strong><small>{t("Grupos, gastos y pagos en JSON")}</small></span><Download size={18} /></button><button className="settings-action" onClick={onImport}><Upload size={20} /><span><strong>{t("Importar respaldo")}</strong><small>{t("Recuperar datos en este dispositivo")}</small></span><ArrowRight size={18} /></button><p className="settings-note">{t("Los grupos compartidos se sincronizan en línea. Los locales se guardan aquí. El respaldo incluye los enlaces privados: consérvalo en un lugar seguro.")}</p></section>
    <section className="settings-section"><h2>{t("Tu dirección anterior")}</h2><p className="settings-note">{t("Si usabas Splitcount en github.io, recupera los grupos guardados en ese navegador. Los grupos sincronizados vuelven al entrar con Google.")}</p><a className="settings-action" href="https://raulmar0.github.io/splitcount-recovery/" target="_blank" rel="noopener noreferrer"><Download size={20} /><span><strong>{t("Recuperar grupos anteriores")}</strong><small>{t("Descarga una copia y luego impórtala aquí")}</small></span><ArrowRight size={18} /></a></section>
    <section className="settings-section"><h2>{t('Acerca de Splitcount')}</h2>
      {pwa.instalar && <button className="settings-action" onClick={pwa.instalar} disabled={pwa.instalando}><Download size={20} /><strong>{t(pwa.aviso.titulo)}</strong></button>}
      <button className="settings-action" onClick={pwa.buscarActualizacion} disabled={pwa.buscando}><RefreshCw size={20} /><span><strong>{pwa.buscando ? t('Buscando…') : t('Buscar actualización')}</strong><small>{t('Versión {version}', { version: VERSION })}</small></span></button>
      <button className="settings-action" onClick={onHelp}><HelpCircle size={20} /><span><strong>{t('Cómo funciona')}</strong><small>{t('Grupos, gastos y cuentas saldadas')}</small></span><ArrowRight size={18} /></button>
      {pwa.avisoActualizacion && <p className="settings-note" role="status">{t(pwa.avisoActualizacion, { version: VERSION })}</p>}
      {!pwa.instalar && <p className="settings-note">{pwa.instalada ? t('Splitcount está instalada en este dispositivo.') : t(pwa.aviso.texto)}</p>}
      <p className="settings-note">{t('Splitcount registra los gastos y pagos del grupo. Las transferencias de dinero se hacen por el medio que prefieran.')}</p>
    </section>
  </section>;
}
