import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowUpRight, ArrowRight, Plus, Search, X, CheckCheck, Upload, Settings2, LayoutGrid, HelpCircle, Utensils, Car, BedDouble, ShoppingBag, Sparkles, ReceiptText, Trash2, Pencil, ShieldCheck, CircleCheck, Share2, CloudOff, ArrowLeft, Filter, Settings, Link2 } from 'lucide-react';
import { MAX_AMOUNT, calculateBalances, formatMoney, newestFirst, parseMoney, validateState, isDate } from './domain.js';
import { convertExpense, groupMoney, loadCurrency, saveCurrency } from './currency.js';
import { selfMemberId } from './groups.js';
import { Balance, Balances, GroupInfo, GroupTabs, DatedRow, balanceLabel, memberName } from './Ledger.jsx';
import GroupForm from './GroupForm.jsx';
import CustomSelect from './CustomSelect.jsx';
import Modal from './Modal.jsx';
import ExpenseForm from './ExpenseForm.jsx';
import { moneyInput, todayInMonterrey } from './expense-draft.js';
import useAppNavigation from './useAppNavigation.js';
import { GroupList, HomeScreen, PwaBanner, SettingsScreen } from './Screens.jsx';
import { ShareDialog, IdentityDialog, JoinDialog, InvitationBar, PasteInviteDialog } from './Sharing.jsx';
import { buildInviteLink, parseInvite } from './sync.js';
import { loadTheme, saveTheme } from './themes.js';
import useGroupSync from './useGroupSync.js';
import useGoogleAuth from './useGoogleAuth.js';
import GoogleSignIn from './GoogleSignIn.jsx';
import useAccountSync from './useAccountSync.js';
import { adoptWorkspace, asGuestWorkspace, guestImportOffer, loadWorkspace, missingGuestGroups, rememberGuestOffer, saveWorkspace, watchWorkspace } from './workspace-storage.js';
import AuthContext from './AuthContext.js';
import AccountImportDialog from './AccountImportDialog.jsx';
import usePwa from './usePwa.js';
import { assertSharedGroupCapacity, countSharedGroups, sharedCreationId } from './group-limits.js';
import { workspaceAccess } from './workspace-access.js';
import { useI18n } from './i18n.jsx';
import { translate as t, getLocale } from './i18n.js';

const CATEGORIES = {
  food: { name: 'Comida y bebida', icon: Utensils, color: 'peach' },
  stay: { name: 'Hospedaje', icon: BedDouble, color: 'lavender' },
  transport: { name: 'Transporte', icon: Car, color: 'blue' },
  shopping: { name: 'Compras', icon: ShoppingBag, color: 'pink' },
  fun: { name: 'Experiencias', icon: Sparkles, color: 'yellow' },
  other: { name: 'Otros', icon: ReceiptText, color: 'mint' },
};
const uid = () => globalThis.crypto.randomUUID();
const fullDate = (date) => new Date(`${date}T12:00:00`).toLocaleDateString(getLocale(), { day: 'numeric', month: 'long', year: 'numeric' });

function Avatar({ member, index = 0, small = false }) {
  return <span className={`avatar avatar-${index % 5} ${small ? 'small' : ''}`} title={member.name}>{member.name.slice(0, 1).toUpperCase()}</span>;
}

function PaymentForm({ group: sourceGroup, preference, transfer, onSave, onClose }) {
  const [group] = useState(() => sourceGroup);
  const view = groupMoney(group, preference);
  const shown = transfer && view.display(transfer.amount);
  const money = transfer && (!shown || shown > MAX_AMOUNT) ? groupMoney(group) : view;
  const [from, setFrom] = useState(transfer?.from || group.members[0].id);
  const [to, setTo] = useState(transfer?.to || group.members[1].id);
  const [amount, setAmount] = useState(transfer ? moneyInput(money.display(transfer.amount)) : '');
  const input = parseMoney(amount);
  // Paying the suggested amount must clear even a sub-cent conversion remainder.
  const cents = transfer && transfer.from === from && transfer.to === to && input === shown ? transfer.amount : money.original(input || 0);
  const [date, setDate] = useState(todayInMonterrey);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [draftId] = useState(() => uid());
  async function submit(e) {
    e.preventDefault();
    if (from === to) return setError(t("Elige dos personas diferentes."));
    if (!cents || cents > MAX_AMOUNT) return setError(t("Introduce un importe válido mayor a cero (máximo 100 millones)."));
    if (!isDate(date)) return setError(t("Elige una fecha válida."));
    setError(''); setBusy(true);
    try { await onSave({ id: draftId, from, to, amount: cents, date }); } catch (error) { setError(error.message); } finally { setBusy(false); }
  }
  return <Modal title={t("Registrar un pago")} subtitle={t("Registra un pago que ya se hizo fuera de Splitcount.")} onClose={onClose} closeDisabled={busy}>
    <form onSubmit={submit} className="form-stack" aria-busy={busy}><div className="form-grid"><label htmlFor="payment-from">{t("Quién pagó")}<CustomSelect id="payment-from" disabled={busy} aria-label={t("Quién pagó")} value={from} onChange={setFrom} options={group.members.map(m => ({value:m.id,label:m.name}))} /></label><label htmlFor="payment-to">{t("A quién")}<CustomSelect id="payment-to" disabled={busy} aria-label={t("A quién")} value={to} onChange={setTo} options={group.members.map(m => ({value:m.id,label:m.name}))} /></label></div>
      <div className="amount-field"><span>{money.currency}</span><input autoFocus aria-label={t("Importe del pago")} required disabled={busy} inputMode="decimal" value={amount} placeholder="0.00" onChange={e => setAmount(e.target.value)} /></div>
      {money.converted && !!input && <p className="field-hint">{t('Se guardará como {amount}.', { amount: `${formatMoney(cents, group.currency)} ${group.currency}` })}</p>}
      <label>{t("Fecha del pago")}<input type="date" required disabled={busy} value={date} onChange={e => setDate(e.target.value)} /></label>
      <p className="info-note"><ShieldCheck size={18} />{t("Splitcount lleva el registro. El dinero se transfiere por el medio que ustedes prefieran.")}</p>
      {error && <p role="alert" className="form-error">{t(error)}</p>}
      <div className="modal-actions"><button type="button" className="button secondary" onClick={onClose} disabled={busy}>{t("Cancelar")}</button><button className="button primary" type="submit" disabled={busy}><CheckCheck size={18} />{busy ? t("Guardando…") : t("Registrar pago")}</button></div>
    </form>
  </Modal>;
}

function ExpenseDetail({ group, preference, expense: original, onClose, onEdit, onDelete }) {
  const view = groupMoney(group, preference);
  const expense = view.converted ? convertExpense(original, view.display) || original : original;
  const currency = expense === original ? group.currency : view.currency;
  const cat = CATEGORIES[expense.category] || CATEGORIES.other; const Icon = cat.icon;
  return <Modal className="compact-dialog expense-detail" title={expense.title} subtitle={`${t(cat.name)} · ${fullDate(expense.date)}`} onClose={onClose}>
    <div className="detail-total"><div className={`category-icon ${cat.color}`}><Icon size={26} /></div><strong>{formatMoney(expense.amount, currency)}</strong><span className="muted">{t('Pagó {name}', { name: memberName(group, expense.paidBy) })} · {currency}</span>
      {expense !== original && <small>{formatMoney(original.amount, group.currency)} {group.currency}</small>}</div>
    <h3>{t("Así se repartió")}</h3><div className="split-members">{expense.participants.map(id => { const index = group.members.findIndex(m => m.id === id); return <div className="split-member" key={id}><span className="person-label"><Avatar member={group.members[index]} index={index} small />{memberName(group, id)}</span><strong>{formatMoney(expense.shares[id], currency)}</strong></div>; })}</div>
    {expense.note && <p className="detail-note">{expense.note}</p>}
    <div className="modal-actions spread"><button className="text-button danger" onClick={onDelete}><Trash2 size={17} />{t("Eliminar gasto")}</button><button className="button primary" onClick={onEdit}><Pencil size={16} />{t("Editar gasto")}</button></div>
  </Modal>;
}

function ConfirmDialog({ title, message, label = t("Eliminar"), onConfirm, onClose }) {
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  async function confirm() { setBusy(true);setError('');try { await onConfirm(); } catch(error) {setError(error.message);} finally {setBusy(false);} }
  return <Modal className="compact-dialog" title={title} onClose={onClose} closeDisabled={busy}><p className="confirm-message">{message}</p>{error && <p className="form-error" role="alert">{t(error)}</p>}<div className="modal-actions"><button className="button secondary" onClick={onClose} disabled={busy}>{t("Cancelar")}</button><button className="button destructive" onClick={confirm} disabled={busy}>{busy ? t("Guardando…") : label}</button></div></Modal>;
}

function EmptyState({ filtered }) {
  return <div className="empty-state">
    <span className="empty-icon"><ReceiptText size={30} /></span>
    <h3>{filtered ? t('Por aquí no hay coincidencias.') : t('El plan empieza aquí.')}</h3>
    <p>{filtered ? t('Prueba con otro nombre o cambia la categoría.') : t('Añade el primer gasto y empieza a compartir.')}</p>
  </div>;
}

function SignInDialog({ auth, onClose, resume, saveInvite }) {
  return <Modal className="compact-dialog sign-in-dialog" title={t('Iniciar sesión')} onClose={onClose} closeDisabled={auth.busy} showRenewal={false}>
    <GoogleSignIn auth={auth} resume={resume} saveInvite={saveInvite} />
  </Modal>;
}

export default function App({ resume: initialSignIn }) {
  const pwa = usePwa();
  const auth = useGoogleAuth();
  // An explicit save survives the guest → account workspace change, never a new link.
  const [resume, setResume] = useState(() => auth.restore ? null : initialSignIn);
  const saveIntent = useRef(resume?.saveInvite ? parseInvite(location.hash) : null);
  useEffect(() => {
    const clear = () => { saveIntent.current = null; setResume(null); };
    window.addEventListener('hashchange', clear);
    return () => window.removeEventListener('hashchange', clear);
  }, []);
  useEffect(() => {
    if (auth.account) setResume(null);
    if ((!auth.account && !resume) || auth.access?.status === 'rejected') saveIntent.current = null;
  }, [auth.account, auth.access?.status, resume]);
  // On cold start finish sign-in before the guest workspace consumes the invitation.
  if (resume && !auth.account) return <SignInDialog auth={auth} resume={resume} onClose={() => setResume(null)} />;
  if (auth.restore === 'checking' || auth.restore === 'unavailable') return <main className="session-check">
    <span className="mobile-brand"><img className="brand-image" src={`${import.meta.env.BASE_URL}brand/icon-192.png`} alt="" />Splitcount</span>
    {auth.restore === 'checking' ? <p role="status">{t('Verificando tu cuenta…')}</p> : <>
      <p role="status">{t('No pudimos comprobar tu sesión. Revisa tu conexión.')}</p>
      <button className="button primary" onClick={auth.retryRestore}>{t('Reintentar')}</button>
      <button className="text-button" onClick={auth.useGuest}>{t('Continuar como invitado')}</button>
    </>}
  </main>;
  return <AuthContext.Provider value={auth}><Workspace key={workspaceAccess(auth).key} auth={auth} pwa={pwa} saveIntent={saveIntent} /></AuthContext.Provider>;
}

function Workspace({ auth, pwa, saveIntent }) {
  const { locale } = useI18n();
  const user = auth.session?.user;
  const dateLabel = useMemo(() => {
    const formatter = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short' });
    return date => Object.fromEntries(formatter.formatToParts(new Date(`${date}T12:00:00`)).map(({ type, value }) => [type, value.replace('.', '')]));
  }, [locale]);
  const { accountId, canSyncAccount, pendingApproval, groupSyncEnabled, groupSyncSignal } = workspaceAccess(auth);
  const approvalBlocked = !!accountId && !!auth.session && !canSyncAccount;
  const disabledReason = approvalBlocked ? { code: auth.access?.status === 'rejected' ? 'account_rejected' : 'account_pending', message: auth.access?.status === 'rejected' ? t("Esta cuenta no tiene autorización para sincronizar. Puedes seguir usando grupos locales.") : t("Tu cuenta espera aprobación del administrador. Puedes seguir usando grupos locales.") } : undefined;
  const [state, setState] = useState(() => loadWorkspace(accountId));
  const [theme, setTheme] = useState(() => loadTheme());
  const [preference, setPreference] = useState(loadCurrency);
  const [tab, setTab] = useState('expenses');
  const overlayHistory = useRef(null);
  const { status: syncStatus, error: syncError, joinState, preview, openInvite, joinGroup, dismissJoin, retrySync, saveGroup, shareGroup } = useGroupSync({
    state, setState, enabled: groupSyncEnabled, disabledReason, signal: groupSyncSignal,
    registerShared: accountId ? remote => accountSync.registerShared(remote) : undefined,
    onPreview: () => { setTab('expenses'); setModal(null); },
    onJoined: remote => { openGroup(remote.id, { replace: true }); setTab('expenses'); },
  });
  const dismissInvite = useCallback(() => { saveIntent.current = null; dismissJoin(); }, [saveIntent, dismissJoin]);
  const { screen: route, navigate, openGroup, goBack } = useAppNavigation({ state, setState, onPop: handleOverlayBack, onNavigate: dismissInvite });
  const screen = preview ? 'group' : route;
  const [settingsSection, setSettingsSection] = useState(null);
  const showSettings = useCallback((section, replace = false) => {
    setSettingsSection(section);
    navigate('settings', { replace: replace || screen === 'settings' });
  }, [navigate, screen]);
  const adminIntentHandled = useRef(false);
  useEffect(() => {
    if (!adminIntentHandled.current && new URLSearchParams(globalThis.location?.search).get('admin') === '1') {
      adminIntentHandled.current = true;
      showSettings('admin', true);
    }
    const openAdmin = event => { if (event.data?.type === 'OPEN_ADMIN_DASHBOARD') showSettings('admin'); };
    globalThis.navigator?.serviceWorker?.addEventListener('message', openAdmin);
    return () => globalThis.navigator?.serviceWorker?.removeEventListener('message', openAdmin);
  }, [showSettings]);
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('all');
  const [sort, setSort] = useState('recent');
  const [modal, setModal] = useState(null);
  useEffect(() => {
    if (user && modal?.type === 'signIn') setModal(null);
  }, [user, modal]);
  const [toast, setToast] = useState('');
  const [storageError, setStorageError] = useState(false);
  const [filtersOpen,setFiltersOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const searchInput = useRef(null);
  useEffect(() => {
    if (searchOpen) searchInput.current?.focus({ preventScroll: true });
  }, [searchOpen]);
  const importRef = useRef(null);
  const activeGroups = state.groups.filter(item => !item._archived);
  const group = preview ?? state.groups.find(g => g.id === state.activeGroupId) ?? state.groups[0];
  const visibleGroup = screen === 'group' ? group : null;
  const balances = useMemo(() => visibleGroup ? calculateBalances(visibleGroup) : {}, [visibleGroup]);
  const money = useMemo(() => visibleGroup && groupMoney(visibleGroup, preference), [visibleGroup, preference, locale]);
  const total = useMemo(() => visibleGroup?.expenses.reduce((sum, exp) => sum + exp.amount, 0) ?? 0, [visibleGroup]);
  const me = group && selfMemberId(group);
  const myBalance = balances[me] || 0;
  useEffect(() => { setStorageError(!saveWorkspace(state, accountId)); }, [state, accountId]);
  useEffect(() => {
    // Changes that could not be stored exist only in this tab.
    if (!storageError) return watchWorkspace(accountId, saved => setState(current => adoptWorkspace(current, saved)));
  }, [accountId, storageError]);
  useEffect(() => { if (!toast) return; const t = setTimeout(() => setToast(''), 3800); return () => clearTimeout(t); }, [toast]);
  function clearSearch() {
    setSearchOpen(false);
    setQuery('');
    setCategory('all');
    setSort('recent');
  }
  useEffect(clearSearch, [visibleGroup?.id]);
  const accountSync = useAccountSync({ auth, state, setState, paused: !!modal || !!joinState });
  const checkedGuestGroups = useRef(false);
  useEffect(() => {
    if (checkedGuestGroups.current || !canSyncAccount || accountSync.status !== 'synced' || accountSync.busy) return;
    if (modal || joinState || filtersOpen || screen !== 'groups') return;
    checkedGuestGroups.current = true;
    const groups = guestImportOffer(accountId, state.groups);
    if (groups.length) setModal({ type: 'accountImport', groups });
  }, [accountId, canSyncAccount, accountSync.status, accountSync.busy, state.groups, modal, joinState, filtersOpen, screen]);
  function closeAccountImport() {
    rememberGuestOffer(accountId, modal.groups);
    setModal(null);
  }
  async function importGuestGroups(groups, storage) {
    if (storage === 'local') await accountSync.restoreBackup(groups);
    else await accountSync.incorporate(groups);
    closeAccountImport();
    navigate('groups', { replace: true });
    setToast(storage === 'local' ? t('Guardado en este dispositivo') : t('Grupos añadidos a tu cuenta.'));
  }
  if(modal || filtersOpen || joinState) overlayHistory.current={state:globalThis.history?.state,url:globalThis.location?.href};
  function handleOverlayBack(event) {
    if(!modal && !filtersOpen && !joinState)return true;
    const busy = globalThis.document?.querySelector('dialog[open][data-close-disabled="true"]');
    // Following an invitation in this tab also fires popstate, but on a new entry without state.
    if (!busy && !event.state && parseInvite(globalThis.location?.hash)) {
      saveIntent.current = null;
      setModal(null);
      setFiltersOpen(false);
      return true;
    }
    const snapshot=overlayHistory.current;
    if(snapshot)globalThis.history?.pushState(snapshot.state,'',snapshot.url);
    if(busy)return false;
    if (modal?.type === 'signIn' || joinState) saveIntent.current = null;
    if (modal?.type === 'accountImport') closeAccountImport();
    else setModal(null);
    setFiltersOpen(false);
    if (joinState) dismissJoin();
    return false;
  }
  const updateGroup = (updated, before = group) => saveGroup(updated, before);
  useEffect(() => { document.documentElement.dataset.theme = theme; saveTheme(theme); }, [theme]);
  const syncLabel = group?._shared ? ({synced:t("Grupo sincronizado"),pending:t("Sincronizando…"),offline:t("Sin conexión"),error:t("No se pudo sincronizar")}[syncStatus] || t("Conectando…")) : storageError ? t("Cambios sin guardar") : t("Guardado en este dispositivo");
  function openExpenseFor(selected) { selectGroup(selected.id); setModal({ type: 'expense', baseGroup: selected }); }
  function addExpense() {
    if (screen === 'group') setModal({ type: 'expense', baseGroup: group });
    else if (activeGroups.length === 1) openExpenseFor(activeGroups[0]);
    else setModal({ type: 'chooseGroup' });
  }
  async function chooseIdentity(id) {
    if (accountId) await accountSync.chooseIdentity(group, id);
    else setState(current => ({ ...current, groups: current.groups.map(item => item.id === group.id ? { ...item, _selfId: id } : item) }));
    setModal(null);
  }
  async function saveGroupForm(saved, storage, invite) {
    let result = saved;
    if (modal.group) result = await updateGroup(saved, modal.group);
    else if (accountId && storage === 'shared') {
      assertSharedGroupCapacity(state.groups, [sharedCreationId(state.groups, saved.id)], true);
      result = await accountSync.createGroup(saved);
    } else if (accountId) result = accountSync.addLocalGroup(saved);
    else setState(current => ({ ...current, activeGroupId: saved.id, groups: [...current.groups, saved] }));
    if (!preview || !modal.group) openGroup(result.id, { replace: !!modal.group });
    setTab('expenses'); clearSearch();
    setModal(invite ? { type: 'share' } : null);
    if (!invite) setToast(modal.group ? t('Grupo actualizado.') : t('Grupo creado.'));
  }
  function toggleArchive(selected) {
    setState(current => ({ ...current, groups: current.groups.map(item => item.id === selected.id ? { ...item, _archived: !item._archived } : item) }));
    setToast(selected._archived ? t('Grupo desarchivado') : t('Grupo archivado'));
  }
  const deleting = modal?.type === 'deleteGroup' && modal.group;
  async function deleteGroup() {
    if (deleting._account) await accountSync.leaveGroup(deleting);
    else setState(current => {
      const groups = current.groups.filter(item => item.id !== deleting.id);
      return { ...current, groups, activeGroupId: current.activeGroupId === deleting.id ? groups[0]?.id ?? null : current.activeGroupId };
    });
    if (screen === 'group') navigate('groups', { replace: true });
    setModal(null);
    setToast(deleting._account ? t('Saliste del grupo en tu cuenta.') : deleting._shared ? t('Saliste del grupo en este dispositivo.') : t('Grupo eliminado.'));
  }
  function selectGroup(id) { openGroup(id); setTab('expenses'); clearSearch(); }
  function exportFile(data, filename, type) { const url = URL.createObjectURL(new Blob([data], { type })); const a = document.createElement('a'); a.href = url; a.download = filename; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000); }
  function exportJSON() { exportFile(JSON.stringify(state, null, 2), 'splitcount-respaldo.json', 'application/json'); setToast(t("Respaldo descargado. Tus planes, a salvo.")); }
  function exportCSV() {
    const escape = value => { const text = String(value ?? ''); return `"${/^[=+\-@\t\r]/.test(text) ? "'" : ''}${text.replaceAll('"', '""')}"`; };
    const rows = [[t("Fecha"), t("Descripción"), t("Categoría"), t("Pagó"), t("Importe"), t("Moneda"), ...group.members.map(m => t('Parte de {name}', { name: m.name }))], ...group.expenses.map(exp => [exp.date, exp.title, t((CATEGORIES[exp.category] || CATEGORIES.other).name), memberName(group, exp.paidBy), moneyInput(exp.amount), group.currency, ...group.members.map(m => moneyInput(exp.shares[m.id] || 0))])];
    exportFile('\uFEFF' + rows.map(row => row.map(escape).join(',')).join('\r\n'), `splitcount-${group.name.replace(/[^\p{L}\p{N}]/gu, '-')}.csv`, 'text/csv;charset=utf-8'); setToast(t("Gastos exportados a CSV."));
  }
  async function importJSON(event) {
    const file = event.target.files?.[0]; event.target.value = ''; if (!file) return;
    if (file.size > 5_000_000) return setToast(t("El respaldo debe pesar menos de 5 MB."));
    let data;
    try { data = JSON.parse(await file.text()); if (!validateState(data)) throw new Error('invalid'); } catch { setToast(t("Este archivo no es un respaldo válido de Splitcount.")); return; }
    try {
      if (!accountId) assertSharedGroupCapacity([], data.groups.filter(item => item._shared).map(item => item.id));
      setModal({ type: 'import', data: accountId ? data : asGuestWorkspace(data) });
    } catch (error) { setToast(error.message); }
  }
  const openDetail = useCallback(expense => setModal({ type: 'detail', expense, baseGroup: group }), [group]);
  const sortedExpenses = useMemo(() => {
    if (!visibleGroup || tab !== 'expenses') return [];
    const recent = newestFirst(visibleGroup, visibleGroup.expenses);
    return sort === 'amount' ? recent.sort((a, b) => b.amount - a.amount) : recent;
  }, [visibleGroup, tab, sort]);
  const filteredExpenses = useMemo(() => {
    if (!query && category === 'all') return sortedExpenses;
    const search = query.toLocaleLowerCase();
    return sortedExpenses.filter(exp => (category === 'all' || exp.category === category)
      && (!search || `${exp.title} ${memberName(group, exp.paidBy)} ${exp.note}`.toLocaleLowerCase().includes(search)));
  }, [sortedExpenses, group, category, query]);

  const openSettings = () => showSettings(null);
  const openAccount = () => showSettings('account');
  const openSignIn = () => setModal({ type: 'signIn', saveInvite: !!saveIntent.current });
  const accountName = user?.name?.trim() || user?.email;
  const { accountLabel, initials } = useMemo(() => {
    if (!accountName) return {};
    const words = accountName.split(/\s+/, 2);
    const shortName = words.join(' ');
    const segmenter = new Intl.Segmenter();
    const cutoff = [...segmenter.segment(shortName)][25];
    return {
      accountLabel: cutoff ? `${shortName.slice(0, cutoff.index).trimEnd()}...` : shortName,
      initials: words.map(word => segmenter.segment(word).containing(0).segment).join('').toUpperCase(),
    };
  }, [accountName]);
  const accountStatus = <button className="account-status" onClick={user ? openAccount : openSignIn} aria-label={accountName}
    title={user ? t('Ajustes') : t('Iniciar sesión con Google')} aria-haspopup={user ? undefined : 'dialog'}>
    {accountLabel || t('Sin sesión')}
  </button>;

  return <div className="app-shell">
    <aside className="sidebar">
      <a className="brand" href="#" onClick={e => {e.preventDefault();navigate('groups');}} aria-label={t("Splitcount, inicio")}><img className="brand-image" src={`${import.meta.env.BASE_URL}brand/icon-192.png`} alt="" width="36" height="36" />Splitcount</a>

      <nav className="main-nav" aria-label={t("Navegación principal")}><button className={screen === 'groups' || screen === 'group' ? 'active' : ''} onClick={() => navigate('groups')}><LayoutGrid size={19} />{t("Tus grupos")}</button><button className={screen === 'settings' ? 'active' : ''} onClick={openSettings}><Settings size={19} />{t("Ajustes")}</button></nav>
      <div className="sidebar-section"><span>{t("Tus grupos")}</span><button className="icon-button" aria-label={t("Crear grupo")} onClick={() => { setModal({ type: 'group' }); }}><Plus size={17} /></button></div>
      <div className="group-nav">{activeGroups.map(g => <button key={g.id} className={g.id === group?.id ? 'selected' : ''} onClick={() => selectGroup(g.id)}><span className={`group-emoji ${g.id === 'oaxaca' ? 'sand' : g.id === 'casa' ? 'sage' : 'rose'}`}>{g.name.split(' ').filter(word => word.length > 2).slice(0,2).map(word => word[0]).join('')}</span><span>{g.name}</span>{g.id === group?.id && <span className="selected-dot" />}</button>)}</div>
      <button className="new-group" onClick={() => { setModal({ type: 'group' }); }}><Plus size={16} />{t("Crear un grupo")}</button>
      <div className="sidebar-bottom"><button className="help-link" onClick={() => setModal({ type: 'help' })}><HelpCircle size={18} />{t("Cómo funciona")}<ArrowUpRight size={15} /></button>
        <div className="profile">{accountStatus}
          <button className="icon-button" onClick={openSettings} aria-label={t('Ajustes')}><Settings2 size={17} /></button>
        </div>
      </div>
    </aside>

    <div className="workspace">
      <header className={`topbar topbar-${screen}`}>
        {visibleGroup ? <>
          <button className="icon-button" aria-label={t('Volver')} onClick={preview ? () => navigate('groups', { replace: true }) : goBack}><ArrowLeft size={20} /></button>
          <h1><button className="group-heading" title={t('Opciones del grupo')} onClick={() => setModal({ type: 'info' })}>
            {group.name}<small>{t('{count} personas', { count: group.members.length })} · {money.currency}</small>
          </button></h1>
          {group._shared && <span className={`sync-status ${syncStatus}`} role="status">{syncLabel}</span>}
          <button className="icon-button" aria-label={t('Compartir')} onClick={() => setModal({ type: 'share' })}><Share2 size={20} /></button>
        </> : screen === 'settings' ? <>
          <h1>{t('Ajustes')}</h1>
          <button className="icon-button" aria-label={t('Volver')} onClick={goBack}><X size={20} /></button>
        </> : <>
          <h1 className="home-title"><img className="brand-image" src={`${import.meta.env.BASE_URL}brand/icon-192.png`} alt="" />{t('Tus grupos')}</h1>
          <div className="home-account">
            {!user && accountStatus}
            <button className="icon-button" onClick={openSettings} aria-label={t('Ajustes')} title={accountName}>
              {initials ? <span className="avatar">{initials}</span> : <Settings size={20} />}
            </button>
          </div>
          <div className="home-actions">
            <button className="text-button" onClick={() => setModal({ type: 'pasteInvite' })}><Link2 size={16} />{t('Unirme con enlace')}</button>
            <button className="button create-group" onClick={() => setModal({ type: 'group' })}><Plus size={17} />{t('Crear grupo')}</button>
          </div>
        </>}
      </header>
      <main>
        <PwaBanner pwa={pwa} showInstall={screen !== 'settings' && !preview} />
        {canSyncAccount && !auth.remembered && screen !== 'settings' && <p className="sync-error-banner" role="status">{t('Este navegador no pudo recordar tu sesión. Tendrás que volver a entrar al recargar.')}</p>}
        {approvalBlocked && screen !== 'settings' && <div className="sync-error-banner" role="status">{t(disabledReason.message)}<button onClick={openAccount}>{t("Ver mi cuenta")}</button></div>}
        {accountId && !auth.session && <div className="sync-error-banner" role="status">{t("Tu sesión venció. Conservamos tus grupos y formularios.")}<button onClick={openSignIn}>{t("Volver a iniciar sesión")}</button></div>}
        {accountId && auth.session && accountSync.error && screen !== 'settings' && <div className="sync-error-banner" role="status">{t(accountSync.error)}<button onClick={() => { void accountSync.refresh(); }}>{t("Reintentar")}</button></div>}
        {accountId && accountSync.status === 'pending' && screen === 'groups' && <p className="account-loading" role="status">{t("Recuperando tus grupos de la cuenta…")}</p>}
        {storageError && <div className="storage-warning" role="alert">{t("No se pudieron guardar los cambios en este navegador. Descarga un respaldo antes de salir.")}<button onClick={exportJSON}>{t("Descargar respaldo")}</button></div>}
        {screen === 'groups' ? <HomeScreen groups={activeGroups} archived={state.groups.filter(item => item._archived)} preference={preference} onOpen={selectGroup} onAdd={addExpense}
          onArchive={toggleArchive} onDelete={group => setModal({ type: 'deleteGroup', group })} />
          : screen === 'settings' ? <SettingsScreen section={settingsSection} onSection={setSettingsSection} pwa={pwa} theme={theme} onTheme={setTheme} preference={preference} onCurrency={next => {
            setPreference(next);
            if (!saveCurrency(next)) setToast(t('No se pudo guardar la preferencia en este dispositivo.'));
          }} onExport={exportJSON} onImport={() => importRef.current.click()} onHelp={() => setModal({ type: 'help' })}
            auth={auth} accountSync={accountSync} groups={state.groups} sharedCount={countSharedGroups(state.groups)}
            onAddLocal={() => setModal({ type: 'accountImport', groups: loadWorkspace(null).groups })} /> : group ? <>
          {group._shared && (syncStatus === 'offline' || syncStatus === 'error') && <div className="sync-error-banner" role="status"><CloudOff size={17} /><span>{t(syncError) || t("Mostrando la última copia del grupo.")}</span><button onClick={retrySync}>{t("Reintentar")}</button></div>}
          {(preview || (!accountId && group._shared)) && <InvitationBar key={group.id} auth={auth} capability={group._shared}
            saveIntent={saveIntent} saved={!preview} onSignIn={openSignIn} onAdd={async () => {
              await joinGroup();
              setToast(accountId ? t('Grupo guardado en tu cuenta') : t('Guardado en este dispositivo'));
            }} onResume={() => {
              if (!preview) history.replaceState(history.state, '', new URL(buildInviteLink(group._shared)).hash);
            }} />}
          {me && <div className="mini-summary">{balanceLabel(myBalance)}<Balance value={myBalance} money={money} unit /></div>}
          {tab === 'expenses' ? <>
            <GroupTabs tab={tab} onTab={setTab}>
              <button className="icon-button" aria-label={t('Buscar gastos')} aria-expanded={searchOpen} aria-controls="expense-search" onClick={searchOpen ? clearSearch : () => setSearchOpen(true)}>
                {searchOpen ? <X size={20} /> : <Search size={20} />}
              </button>
            </GroupTabs>
            <div id="expense-search" className="expense-search" inert={!searchOpen}>
              <div>
                <div className="expense-toolbar">
                  <div className="search-field"><Search size={17} /><input ref={searchInput} aria-label={t('Buscar gastos')} placeholder={t('Buscar un gasto...')} value={query} onChange={e => setQuery(e.target.value)} />
                    {query && <button className="icon-button" aria-label={t('Limpiar búsqueda')} onClick={() => setQuery('')}><X size={14} /></button>}</div>
                  <button className="icon-button filter-toggle" aria-label={t('Filtrar y ordenar gastos')} onClick={() => setFiltersOpen(true)}><Filter size={19} />{(category !== 'all' || sort !== 'recent') && <span className="filter-dot" />}</button>
                </div>
                <small className="muted">{t(filteredExpenses.length === 1 ? '{count} resultado' : '{count} resultados', { count: filteredExpenses.length })}</small>
              </div>
            </div>
            {filteredExpenses.length ? <div className="expense-list">{filteredExpenses.map(exp =>
              <DatedRow key={exp.id} expense={exp} group={group} me={me} dateLabel={dateLabel} money={money} onOpen={openDetail} />
            )}</div> : <EmptyState filtered={!!query || category !== 'all'} />}
            <footer className="action-bar">
              <div>{query || category !== 'all' ? <><small>{t('Total filtrado')}</small><strong>{money.format(filteredExpenses.reduce((sum, exp) => sum + exp.amount, 0))}</strong></>
                : <><small>{t('Total del grupo')}</small><strong>{money.format(total)}</strong></>}</div>
              <button className="button primary" onClick={addExpense}><Plus size={20} />{t(group.expenses.length ? 'Añadir gasto' : 'Añadir primer gasto')}</button>
            </footer>
          </> : <Balances key={group.id} group={group} me={me} balances={balances} money={money} dateLabel={dateLabel} modal={modal} setModal={setModal} onTab={setTab} onAdd={addExpense} />}
          {modal?.type === 'info' && <GroupInfo group={group} saved={!preview} me={me} money={money} total={total} balances={balances} syncLabel={syncLabel} setModal={setModal} onExport={exportCSV} />}
        </> : <div className="welcome-empty"><h1>{t("Crea tu primer grupo")}</h1><p>{t("Viajes, cenas o el depa. Comparte los momentos")}<br />{t("y reparte los gastos sin complicaciones.")}</p><button className="button primary" onClick={() => setModal({ type: 'group' })}><Plus size={18} />{t("Crear mi primer grupo")}</button><button className="text-button" onClick={() => importRef.current.click()}><Upload size={16} />{t("Importar un respaldo")}</button></div>}
      </main>
    </div>

    {modal?.type === 'pasteInvite' && <PasteInviteDialog onClose={() => setModal(null)} onOpen={capability => {
      setModal(null);
      history.replaceState(history.state, '', new URL(buildInviteLink(capability)).hash);
      void openInvite(capability);
    }} />}
    {modal?.type === 'signIn' && !user && <SignInDialog auth={auth} saveInvite={modal.saveInvite}
      onClose={() => { saveIntent.current = null; setModal(null); }} />}
    {modal?.type === 'chooseGroup' && <Modal title={t('¿En qué grupo fue el gasto?')} onClose={() => setModal(null)}>
      <GroupList groups={activeGroups} preference={preference} onOpen={openExpenseFor} />
    </Modal>}
    {filtersOpen && <Modal title={t("Filtrar y ordenar")} onClose={() => setFiltersOpen(false)}><form className="form-stack filter-form" onSubmit={event => {event.preventDefault();setFiltersOpen(false);}}><label>{t("Categoría")}<CustomSelect aria-label={t("Categoría del filtro")} value={category} onChange={setCategory} options={[{value:"all",label:t("Todas las categorías")},...Object.entries(CATEGORIES).map(([value,cat]) => ({value,label:t(cat.name)}))]} /></label><label>{t("Orden")}<CustomSelect aria-label={t("Orden del filtro")} value={sort} onChange={setSort} options={[{value:"recent",label:t("Más recientes")},{value:"amount",label:t("Mayor importe")}]} /></label><div className="flow-actions"><button className="button secondary" type="button" onClick={() => {setCategory('all');setSort('recent');}}>{t("Restablecer")}</button><button className="button primary" type="submit">{t("Ver resultados")}</button></div></form></Modal>}

    <input className="visually-hidden" type="file" accept="application/json,.json" ref={importRef} onChange={importJSON} aria-label={t("Importar respaldo JSON")} tabIndex={-1} />
    {toast && <div className="toast" role="status"><CircleCheck size={19} /><span>{t(toast)}</span><button aria-label={t("Cerrar aviso")} onClick={() => setToast('')}><X size={16} /></button></div>}
    {joinState && <JoinDialog error={joinState.error} onRetry={() => openInvite()} onClose={() => navigate('groups', { replace: true })} />}
    {modal?.type === 'share' && group && <ShareDialog pendingApproval={pendingApproval} group={group} blockedReason={disabledReason?.message}
      alreadyRegistered={!!accountId && sharedCreationId(state.groups, group.id) !== group.id} sharedCount={countSharedGroups(state.groups)} signedIn={!!accountId}
      onSignIn={() => { setModal(null); openAccount(); }} onClose={() => setModal(null)} onShare={async () => {
        const shared = accountId ? await accountSync.createGroup(group) : await shareGroup(group);
        openGroup(shared.id, { replace: true });
      }} />}
    {modal?.type === 'identity' && group && <IdentityDialog group={group} onChoose={chooseIdentity} onClose={() => setModal(null)} />}
    {modal?.type === 'expense' && group && <ExpenseForm preference={preference} group={modal.baseGroup} expense={modal.expense} onClose={() => setModal(null)} onSave={async expense => {
      const base = modal.baseGroup;
      const expenses = modal.expense ? base.expenses.map(exp => exp.id === expense.id ? expense : exp) : [expense, ...base.expenses];
      await updateGroup({ ...base, expenses, ...(!modal.expense && { _lastPaidBy: expense.paidBy }) }, base);
      setModal(null); setToast(modal.expense ? t('Gasto actualizado.') : t('Gasto añadido.'));
    }} />}
    {modal?.type === 'group' && <GroupForm defaultCurrency={preference.currency} pendingApproval={pendingApproval} canShare={canSyncAccount} group={modal.group} selfName={auth.account?.name} signedIn={!!accountId} accountGroups={state.groups} sharedCount={countSharedGroups(state.groups)} onClose={() => setModal(null)} onSave={saveGroupForm} />}
    {modal?.type === 'payment' && group && <PaymentForm preference={preference} group={modal.baseGroup || group} transfer={modal.transfer} onClose={() => setModal(null)} onSave={async payment => { const base=modal.baseGroup||group;await updateGroup({ ...base, settlements: [payment, ...base.settlements] },base); setModal(null); setToast(t("Pago registrado.")); }} />}
    {modal?.type === 'detail' && <ExpenseDetail preference={preference} group={modal.baseGroup || group} expense={modal.expense} onClose={() => setModal(null)} onEdit={() => setModal({ ...modal,type: 'expense' })} onDelete={() => setModal({ ...modal,type: 'deleteExpense' })} />}
    {modal?.type === 'deleteExpense' && <ConfirmDialog title={t("¿Eliminar este gasto?")} message={t(group._shared ? 'Se eliminará “{title}” y se recalcularán los balances para todo el grupo.' : 'Se eliminará “{title}” y se recalcularán los balances.', { title: modal.expense.title })} onClose={() => setModal({ ...modal,type: 'detail' })} onConfirm={async () => { const base=modal.baseGroup || group; await updateGroup({ ...base, expenses: base.expenses.filter(exp => exp.id !== modal.expense.id) },base); setModal(null); setToast(t("Gasto eliminado.")); }} />}
    {deleting && <ConfirmDialog title={t(deleting._shared ? '¿Salir de este grupo?' : '¿Eliminar este grupo?')}
      message={t(deleting._account ? '“{name}” se quitará de tu cuenta en todos tus dispositivos. Los demás conservarán su acceso; puedes volver con el enlace.'
        : deleting._shared ? '“{name}” se quitará de este dispositivo. Los demás conservarán su acceso; puedes volver con el enlace.'
          : '“{name}” y sus movimientos se eliminarán de este dispositivo. Puedes descargar un respaldo antes.', { name: deleting.name })}
      label={t(deleting._shared ? 'Salir del grupo' : 'Eliminar')} onClose={() => setModal(null)} onConfirm={deleteGroup} />}
    {modal?.type === 'deletePayment' && <ConfirmDialog title={t("¿Eliminar este pago?")} message={t("Los balances volverán a incluir el importe de este pago.")} onClose={() => setModal(null)} onConfirm={async () => { await updateGroup({ ...group, settlements: group.settlements.filter(p => p.id !== modal.payment.id) }); setModal(null); setToast(t("Pago eliminado.")); }} />}
    {modal?.type === 'import' && <ConfirmDialog title={t("Tu respaldo está listo.")} message={accountId ? t('Se añadirán {shared} grupos compartidos a tu cuenta y {local} locales a este navegador, sin borrar los existentes. Los compartidos cuentan dentro del límite de 6; los locales son ilimitados. Si falla una incorporación, las anteriores se conservan.', { shared: modal.data.groups.filter(item => item._shared).length, local: modal.data.groups.filter(item => !item._shared).length }) : t('Se importarán {count} grupos. Esto reemplazará los datos actuales de este dispositivo. Descarga un respaldo primero si quieres conservarlos.', { count: modal.data.groups.length })} label={accountId ? t("Añadir a mi cuenta") : t("Importar respaldo")} onClose={() => setModal(null)} onConfirm={async () => { if(accountId) {await accountSync.restoreBackup(modal.data.groups);} else {assertSharedGroupCapacity([],modal.data.groups.filter(item => item._shared).map(item => item.id));setState(modal.data);}navigate('groups',{replace:true});setTab('expenses'); setQuery(''); setCategory('all'); setModal(null); setToast(t("Respaldo importado. Todo en su lugar.")); }} />}
    {modal?.type === 'accountImport' && <AccountImportDialog email={auth.account.email} groups={missingGuestGroups(modal.groups, state.groups)} sharedCount={countSharedGroups(state.groups)} onClose={closeAccountImport} onImport={importGuestGroups} />}
    {modal?.type === 'help' && <Modal title={t("Compartir, así de fácil.")} subtitle={t("Tres pasos para que las cuentas no se interpongan.")} onClose={() => setModal(null)}><div className="help-steps">{[[t("Armen el grupo"), t("Ponle nombre al plan y añade a las personas que lo comparten.")], [t("Anoten los gastos"), t("Elige quién pagó y reparte por igual o con importes exactos.")], [t("Queden a mano"), t("Splitcount calcula quién debe a quién. Registren los pagos que hagan por fuera.")]].map(([title, text]) => <div key={title}><div><h3>{t(title)}</h3><p>{t(text)}</p></div></div>)}</div>
      <p className="info-note"><ShieldCheck size={19} />{t('Quien tenga el enlace puede ver y editar los gastos sin identificarse. Para guardar el grupo, toca «Añadir a mi cuenta».')}</p>
      <button className="button primary full-width" onClick={() => setModal(null)}>{t("Vamos al plan")}<ArrowRight size={17} /></button></Modal>}
  </div>;
}
