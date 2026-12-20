import { useState } from 'react';
import { ArrowRight, Download, FileJson, HelpCircle, House, Moon, Pizza, Plane, Plus, RefreshCw, Sun, Upload, Users } from 'lucide-react';
import { calculateBalances } from './domain.js';
import { groupMoney, parseRate } from './currency.js';
import { selfMemberId } from './groups.js';
import { Balance, balanceLabel } from './Ledger.jsx';
import GoogleAccount from './GoogleAccount.jsx';
import AdminDashboard from './AdminDashboard.jsx';
import { actualizarApp, avisoPara, instaladaAhora, plataformaActual } from './pwa.js';
import { VERSION } from './version.js';
import CustomSelect from './CustomSelect.jsx';
import { useI18n } from './i18n.jsx';
import { translate as t } from './i18n.js';

const AVISO_ACTUALIZACION = {
  aldia: 'Ya tienes la versión {version}.',
  instalando: 'Descargando la versión nueva. Se aplicará al terminar.',
  error: 'No se pudo buscar la actualización.',
  'sin-soporte': 'Este navegador no puede actualizar la app.',
};

export function GroupList({ groups, preference, onOpen }) {
  return <div className="group-cards">{groups.map(group => {
    const self = selfMemberId(group);
    const balance = self ? calculateBalances(group)[self] : null;
    const money = groupMoney(group, preference);
    const Icon = /🏡|🏠/.test(group.emoji) ? House : /🌵|✈|🏖/.test(group.emoji) ? Plane : /🍕|🍽/.test(group.emoji) ? Pizza : Users;
    return <button className="group-card" key={group.id} onClick={() => onOpen(group)}>
      <span className="group-card-mark"><Icon size={22} strokeWidth={1.7} /></span>
      <span className="group-card-main"><strong>{group.name}</strong><small>
        {t('{count} personas', { count: group.members.length })} · {money.currency} · {group._shared ? t('Compartido') : t('Local')}{group.isDemo ? t(' · Ejemplo') : ''}
      </small></span>
      <span className="group-card-balance"><small>{balance === null ? t('Elegir nombre') : balanceLabel(balance)}</small>
        {!!balance && <Balance value={balance} money={money} />}
      </span>
    </button>;
  })}</div>;
}

export function HomeScreen({ groups, preference, onOpen, onCreate, onAdd }) {
  return <section className="mobile-home"><div className="home-heading"><h1>{t('Tus grupos')}</h1>
    {!!groups.length && <button className="text-button" onClick={onCreate}><Plus size={18} />{t('Nuevo grupo')}</button>}</div>
    {groups.length ? <><GroupList groups={groups} preference={preference} onOpen={item => onOpen(item.id)} />
      <footer className="action-bar"><button className="button primary" onClick={onAdd}><Plus size={20} />{t('Añadir gasto')}</button></footer>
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

export function SettingsScreen({ theme, onTheme, preference, onCurrency, onExport, onImport, onHelp, auth, accountSync, groups, sharedCount, onAddLocal }) {
  const { language, setLanguage } = useI18n();
  const instalada = instaladaAhora();
  const [buscando, setBuscando] = useState(false);
  const [avisoActualizacion, setAvisoActualizacion] = useState('');
  async function buscarActualizacion() {
    if (buscando) return;
    setBuscando(true);
    setAvisoActualizacion('');
    try {
      const resultado = await actualizarApp();
      if (resultado !== 'actualizando') setAvisoActualizacion(AVISO_ACTUALIZACION[resultado] || AVISO_ACTUALIZACION.error);
    } catch {
      setAvisoActualizacion(AVISO_ACTUALIZACION.error);
    } finally {
      setBuscando(false);
    }
  }
  const instalacion = instalada ? t("Splitcount está instalada en este dispositivo.") : avisoPara(plataformaActual()).texto;
  return <section className="settings-page">
    <CurrencySetting preference={preference} onCurrency={onCurrency} groups={groups} />
    <section className="settings-section"><h2>{t('Apariencia')}</h2><div className="segmented" role="group" aria-label={t('Tema de la aplicación')}><button aria-pressed={theme === 'dark'} onClick={() => onTheme('dark')}><Moon size={16} />{t('Oscuro')}</button><button aria-pressed={theme === 'light'} onClick={() => onTheme('light')}><Sun size={16} />{t('Claro')}</button></div></section>
    <GoogleAccount auth={auth} theme={theme} accountSync={accountSync} count={groups.length} sharedCount={sharedCount} onAddLocal={onAddLocal} />
    {auth.session && auth.access?.isAdmin && <AdminDashboard auth={auth} />}
    <section className="settings-section language-setting"><h2>{t('Idioma')}</h2><label htmlFor="settings-language" className="visually-hidden">{t('Idioma de la aplicación')}</label><CustomSelect id="settings-language" aria-label={t('Idioma de la aplicación')} value={language} onChange={setLanguage} options={[{ value: 'system', label: t('Sistema') }, { value: 'es', label: 'Español' }, { value: 'en', label: 'English' }, { value: 'fr', label: 'Français' }, { value: 'pt', label: 'Português' }, { value: 'it', label: 'Italiano' }]} /><p>{t('Usa el idioma de tu dispositivo o elige uno.')}</p></section>
    <section className="settings-section"><h2>{t("Tus datos")}</h2><button className="settings-action" onClick={onExport}><FileJson size={20} /><span><strong>{t("Descargar respaldo")}</strong><small>{t("Grupos, gastos y pagos en JSON")}</small></span><Download size={18} /></button><button className="settings-action" onClick={onImport}><Upload size={20} /><span><strong>{t("Importar respaldo")}</strong><small>{t("Recuperar datos en este dispositivo")}</small></span><ArrowRight size={18} /></button><p className="settings-note">{t("Los grupos compartidos se sincronizan en línea. Los locales se guardan aquí. El respaldo incluye los enlaces privados: consérvalo en un lugar seguro.")}</p></section>
    <section className="settings-section"><h2>{t("Tu dirección anterior")}</h2><p className="settings-note">{t("Si usabas Splitcount en github.io, recupera los grupos guardados en ese navegador. Los grupos sincronizados vuelven al entrar con Google.")}</p><a className="settings-action" href="https://raulmar0.github.io/splitcount-recovery/" target="_blank" rel="noopener noreferrer"><Download size={20} /><span><strong>{t("Recuperar grupos anteriores")}</strong><small>{t("Descarga una copia y luego impórtala aquí")}</small></span><ArrowRight size={18} /></a></section>
    <section className="settings-section"><h2>{t("Acerca de Splitcount")}</h2>{instalada && <button className="settings-action" onClick={buscarActualizacion} disabled={buscando}><RefreshCw size={20} /><span><strong>{buscando ? t("Buscando…") : t("Buscar actualización")}</strong><small>{t('Versión {version}', { version: VERSION })}</small></span></button>}<button className="settings-action" onClick={onHelp}><HelpCircle size={20} /><span><strong>{t("Cómo funciona")}</strong><small>{t("Grupos, gastos y cuentas saldadas")}</small></span><ArrowRight size={18} /></button><p className="settings-note">{t("Splitcount registra los gastos y pagos del grupo. Las transferencias de dinero se hacen por el medio que prefieran.")}</p><p className="settings-note">{t(instalacion)}</p>{avisoActualizacion && <p className="settings-note" role="status">{t(avisoActualizacion, { version: VERSION })}</p>}<p className="settings-version">{t('Versión {version}', { version: VERSION })}</p></section>
  </section>;
}
