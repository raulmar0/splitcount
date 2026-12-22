import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Archive, ArchiveRestore, ArrowRight, ChevronDown, CircleUserRound, Coins, Database, Download, FileJson, HelpCircle, House, Info, Languages, Moon, Pizza, Plane, Plus, RefreshCw, ShieldCheck, Sun, SunMoon, Trash2, Upload, Users, X } from 'lucide-react';
import { calculateBalances } from './domain.js';
import { groupMoney, parseRate } from './currency.js';
import { selfMemberId } from './groups.js';
import { Balance, balanceLabel } from './Ledger.jsx';
import GoogleAccount from './GoogleAccount.jsx';
import { VERSION } from './version.js';
import CustomSelect from './CustomSelect.jsx';
import { useI18n } from './i18n.jsx';
import { translate as t } from './i18n.js';

// A tab left open across a release asks for a file that no longer exists. Without this the whole app goes blank.
const AdminDashboard = lazy(() => import('./AdminDashboard.jsx').catch(() => ({ default: AdminUnavailable })));

function AdminUnavailable() {
  return <div className="form-stack">
    <p className="form-error" role="alert">{t('No se pudo abrir la administración. Revisa tu conexión y recarga la app.')}</p>
    <button className="button secondary" onClick={() => location.reload()}>{t('Recargar')}</button>
  </div>;
}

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
  useEffect(() => () => clearTimeout(start.current?.timer), []);
  function down(event) {
    // Safari can cancel the pointer stream mid-swipe. Track the finger through touchend instead.
    if (event.pointerType === 'touch') return;
    if (event.touches?.length > 1) return cancel();
    if (!event.touches && (!event.isPrimary || event.button !== 0)) return;
    const point = event.touches?.[0] ?? event;
    clearTimeout(start.current?.timer);
    start.current = { x: point.clientX, y: point.clientY, id: event.pointerId, width: event.currentTarget.lastElementChild.offsetWidth };
    moved.current = false;
    if (!open) start.current.timer = setTimeout(() => {
      moved.current = true;
      start.current = null;
      onToggle(true);
    }, 500);
  }
  function move(event) {
    if (!start.current || start.current.id !== event.pointerId) return;
    if (event.touches ? event.touches.length !== 1 : !event.buttons) return cancel();
    const point = event.touches?.[0] ?? event;
    const dx = start.current.x - point.clientX;
    if (!moved.current) {
      const dy = start.current.y - point.clientY;
      if (Math.max(Math.abs(dx), Math.abs(dy)) < 8) return;
      clearTimeout(start.current.timer);
      moved.current = true;
      if (Math.abs(dx) <= Math.abs(dy)) return cancel();
      if (!event.touches) event.currentTarget.setPointerCapture(event.pointerId);
    }
    setDrag(Math.min(1, Math.max(0, (open ? 1 : 0) + dx / start.current.width)));
  }
  function end(event) {
    if (!start.current || start.current.id !== event.pointerId) return;
    const point = event.changedTouches?.[0] ?? event;
    const dx = start.current.x - point.clientX;
    const dy = start.current.y - point.clientY;
    if (Math.abs(dx) >= 40 && Math.abs(dx) > Math.abs(dy)) {
      moved.current = true;
      onToggle(dx > 0);
    }
    cancel();
  }
  function cancel(event) {
    if (event?.pointerType === 'touch') return;
    clearTimeout(start.current?.timer);
    setDrag(null);
    start.current = null;
  }
  const ArchiveIcon = group._archived ? ArchiveRestore : Archive;
  return <div className={`group-row${open ? ' revealed' : ''}${drag !== null ? ' dragging' : ''}`}
    style={{ '--reveal': drag ?? (open ? 1 : 0) }}
    onTouchStart={down} onTouchMove={move} onTouchEnd={end} onTouchCancel={cancel}
    onPointerDown={down} onPointerMove={move} onPointerUp={end} onPointerCancel={cancel} onPointerLeave={cancel}
    onContextMenu={event => { if (event.nativeEvent.pointerType === 'touch') event.preventDefault(); }}
    onClickCapture={event => { if (event.detail && moved.current) event.stopPropagation(); }}
    onKeyDown={event => {
      if (event.key === 'ArrowLeft' || event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) {
        event.preventDefault(); onToggle(true);
      } else if (open && (event.key === 'Escape' || event.key === 'ArrowRight')) {
        event.currentTarget.firstElementChild.focus(); onToggle(false);
      }
    }}>
    {children}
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
    const card = <button className="group-card" key={group.id} aria-expanded={onArchive && revealed === group.id} aria-keyshortcuts={onArchive && 'ArrowLeft Shift+F10'}
      onClick={() => revealed ? setRevealed(null) : onOpen(group)}>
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

export function HomeScreen({ groups, archived, preference, onOpen, onAdd, onArchive, onDelete }) {
  const [revealed, setRevealed] = useState(null);
  const list = { preference, onOpen: item => onOpen(item.id), onArchive, onDelete, revealed, setRevealed };
  return <section className="mobile-home">
    {groups.length || archived.length ? <><GroupList groups={groups} {...list} />
      {!!archived.length && <details className="archived-groups">
        <summary onClick={() => setRevealed(null)}><Archive size={17} />{t('Archivados')} ({archived.length})<ChevronDown size={17} /></summary>
        <GroupList groups={archived} {...list} />
      </details>}
      {!!groups.length && <footer className="action-bar"><button className="button primary" onClick={onAdd}><Plus size={18} />{t('Añadir gasto')}</button></footer>}
    </> : <div className="home-empty"><Users size={32} /><h2>{t("Un grupo para cada plan")}</h2><p>{t("Añade a quienes participan y registra el primer gasto.")}</p></div>}
  </section>;
}

function CurrencyRate({ code, value, onSave }) {
  const [editing, setEditing] = useState(false);
  const [rate, setRate] = useState(value ? String(value / 10000) : '');
  const parsed = parseRate(rate);
  if (value && !editing) return <button className="text-button" onClick={() => setEditing(true)}>1 {code} = {value / 10000} MXN · {t('Editar')}</button>;
  return <form className="rate-form" onSubmit={event => {
    event.preventDefault();
    if (!parsed) return;
    onSave(parsed);
    setEditing(false);
  }}>
    <label>1 {code} = <input autoFocus={editing} inputMode="decimal" aria-label={t(code === 'USD' ? 'Pesos por dólar' : 'Pesos por euro')} value={rate} placeholder="0.00" onChange={event => setRate(event.target.value)} /> MXN</label>
    <button className="text-button" type="submit" disabled={!parsed}>{t('Aplicar')}</button>
  </form>;
}

function CurrencySetting({ preference, onCurrency, groups }) {
  const sources = new Set(groups.map(group => group.currency));
  sources.delete(preference.currency);
  const rates = Object.entries({ USD: 'rate', EUR: 'euroRate' }).filter(([code]) =>
    sources.size && (sources.has(code) || preference.currency === code));
  return <>
    <div className="segmented" role="group" aria-label={t('Moneda')}>{['MXN', 'USD', 'EUR'].map(code =>
      <button key={code} aria-pressed={preference.currency === code} onClick={() => onCurrency({ ...preference, currency: code })}>{code}</button>)}</div>
    <p className="settings-note">{t('Los grupos nuevos usan esta moneda. Los importes originales se conservan.')}</p>
    {rates.map(([code, key]) => <CurrencyRate key={code} code={code} value={preference[key]} onSave={rate => onCurrency({ ...preference, [key]: rate })} />)}
    {rates.some(([, key]) => !preference[key]) && <p className="settings-note">{t('Indica el tipo de cambio para ver gastos, pagos y saldos sin modificar los originales.')}</p>}
  </>;
}

function SettingsSection({ id, title, icon: Icon, value, section, onSection, children }) {
  const open = section === id;
  const panel = useRef(null);
  const [mounted, setMounted] = useState(open);
  useLayoutEffect(() => {
    if (open) setMounted(true);
    const node = panel.current;
    const transitions = node.getAnimations();
    let cancelled = false;
    // Unmount inactive forms only after the closing transition, even if reversed mid-flight.
    Promise.allSettled(transitions.map(transition => transition.finished)).then(() => {
      if (cancelled) return;
      if (open) node.parentElement.scrollIntoView({ block: 'nearest', behavior: transitions.length ? 'smooth' : 'auto' });
      else setMounted(false);
    });
    return () => { cancelled = true; };
  }, [open]);
  return <section className="settings-section">
    <h2><button className="settings-toggle" aria-expanded={open} aria-controls={`settings-${id}-panel`} onClick={() => onSection(open ? null : id)}>
      <Icon size={20} /><span>{title}</span>{value && <small>{value}</small>}<ChevronDown size={17} />
    </button></h2>
    <div id={`settings-${id}-panel`} ref={panel} className="settings-panel" inert={!open}>
      <div>{(open || mounted) && <div className="settings-content">{children}</div>}</div>
    </div>
  </section>;
}

export function SettingsScreen({ section, onSection, theme, onTheme, preference, onCurrency, onExport, onImport, onHelp, auth, accountSync, groups, sharedCount, onAddLocal, pwa }) {
  const { language, setLanguage } = useI18n();
  const menu = { section, onSection };
  const languages = [{ value: 'system', label: t('Sistema') }, { value: 'es', label: 'Español' }, { value: 'en', label: 'English' }, { value: 'fr', label: 'Français' }, { value: 'pt', label: 'Português' }, { value: 'it', label: 'Italiano' }];
  return <section className="settings-page">
    <SettingsSection {...menu} id="account" icon={CircleUserRound} title={t('Cuenta')} value={auth.session ? auth.account.name || auth.account.email : t('Sin sesión')}>
      <GoogleAccount auth={auth} accountSync={accountSync} count={groups.length} sharedCount={sharedCount} onAddLocal={onAddLocal} />
    </SettingsSection>
    {auth.session && auth.access?.isAdmin && <SettingsSection {...menu} id="admin" icon={ShieldCheck} title={t('Administración')}>
      <Suspense fallback={<p role="status">{t('Consultando…')}</p>}><AdminDashboard auth={auth} /></Suspense>
    </SettingsSection>}
    <SettingsSection {...menu} id="currency" icon={Coins} title={t('Moneda')} value={preference.currency}>
      <CurrencySetting preference={preference} onCurrency={onCurrency} groups={groups} />
    </SettingsSection>
    <SettingsSection {...menu} id="theme" icon={SunMoon} title={t('Apariencia')} value={t(theme === 'dark' ? 'Oscuro' : 'Claro')}>
      <div className="segmented" role="group" aria-label={t('Tema de la aplicación')}>
        <button aria-pressed={theme === 'dark'} onClick={() => onTheme('dark')}><Moon size={16} />{t('Oscuro')}</button>
        <button aria-pressed={theme === 'light'} onClick={() => onTheme('light')}><Sun size={16} />{t('Claro')}</button>
      </div>
    </SettingsSection>
    <SettingsSection {...menu} id="language" icon={Languages} title={t('Idioma')} value={languages.find(option => option.value === language).label}>
      <div className="language-setting"><CustomSelect id="settings-language" aria-label={t('Idioma de la aplicación')} value={language} onChange={setLanguage} options={languages} />
        <p>{t('Usa el idioma de tu dispositivo o elige uno.')}</p></div>
    </SettingsSection>
    <SettingsSection {...menu} id="data" icon={Database} title={t('Tus datos')}>
      <button className="settings-action" onClick={onExport}><FileJson size={20} /><span><strong>{t("Descargar respaldo")}</strong><small>{t("Grupos, gastos y pagos en JSON")}</small></span><Download size={18} /></button>
      <button className="settings-action" onClick={onImport}><Upload size={20} /><span><strong>{t("Importar respaldo")}</strong><small>{t("Recuperar datos en este dispositivo")}</small></span><ArrowRight size={18} /></button>
      <p className="settings-note">{t("Los grupos compartidos se sincronizan en línea. Los locales se guardan aquí. El respaldo incluye los enlaces privados: consérvalo en un lugar seguro.")}</p>
    </SettingsSection>
    <SettingsSection {...menu} id="about" icon={Info} title={t('Acerca de Splitcount')} value={VERSION}>
      {pwa.instalar && <button className="settings-action" onClick={pwa.instalar} disabled={pwa.instalando}><Download size={20} /><strong>{t(pwa.aviso.titulo)}</strong></button>}
      <button className="settings-action" onClick={pwa.buscarActualizacion} disabled={pwa.buscando}><RefreshCw size={20} /><span><strong>{pwa.buscando ? t('Buscando…') : t('Buscar actualización')}</strong><small>{t('Versión {version}', { version: VERSION })}</small></span></button>
      <button className="settings-action" onClick={onHelp}><HelpCircle size={20} /><span><strong>{t('Cómo funciona')}</strong><small>{t('Grupos, gastos y cuentas saldadas')}</small></span><ArrowRight size={18} /></button>
      {pwa.avisoActualizacion && <p className="settings-note" role="status">{t(pwa.avisoActualizacion, { version: VERSION })}</p>}
      {!pwa.instalar && <p className="settings-note">{pwa.instalada ? t('Splitcount está instalada en este dispositivo.') : t(pwa.aviso.texto)}</p>}
      <p className="settings-note">{t('Splitcount registra los gastos y pagos del grupo. Las transferencias de dinero se hacen por el medio que prefieran.')}</p>
    </SettingsSection>
  </section>;
}
