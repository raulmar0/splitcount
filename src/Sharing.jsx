import { useEffect, useState } from 'react';
import { ArrowRight, Check, Copy, Link2, Plus, RefreshCw, Share2 } from 'lucide-react';
import Modal from './Modal.jsx';
import { buildInviteLink, parseInvite, publishInvite, SYNC_API } from './sync.js';
import { sharedGroupLimit, sharedGroupLimitMessage } from './group-limits.js';
import { useI18n } from './i18n.jsx';

export function ShareDialog({ group, onShare, onClose, sharedCount, signedIn, onSignIn, alreadyRegistered, blockedReason, pendingApproval }) {
  const { t } = useI18n();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  const [manual, setManual] = useState(false);
  const [card, setCard] = useState(null);
  const [attempt, setAttempt] = useState(0);
  const direct = group._shared && buildInviteLink(group._shared);
  const preview = direct && SYNC_API === '/api' && !blockedReason;
  const signature = JSON.stringify([direct, group.name, group.members.map(member => member.name)]);
  const current = card?.signature === signature ? card : null;
  const link = preview ? current?.url : direct;
  useEffect(() => {
    if (!preview || current?.ready) return;
    const controller = new AbortController();
    const { signal } = controller;
    const timer = setTimeout(() => {
      controller.abort();
      setCard({ signature, url: direct, ready: false });
    }, 25000);
    async function prepare() {
      try {
        const url = await publishInvite(group._shared, async () => {
          const { inviteImage } = await import('./invite-image.js');
          return inviteImage(group);
        }, { signal });
        if (!signal.aborted) setCard({ signature, url, ready: true });
      } catch {
        if (!signal.aborted) setCard({ signature, url: direct, ready: false });
      } finally { clearTimeout(timer); }
    }
    void prepare();
    return () => { clearTimeout(timer); controller.abort(); };
  }, [preview, signature, attempt, group._shared?.revision]);
  const data = { title: `${group.name} · Splitcount`, url: link };
  const native = link && !!navigator.share && (!navigator.canShare || navigator.canShare(data));
  const atLimit = !alreadyRegistered && sharedCount >= sharedGroupLimit(signedIn);

  async function createLink() {
    setBusy(true); setError('');
    try { await onShare(); } catch (failure) { setError(failure.message); } finally { setBusy(false); }
  }
  async function share() {
    setError('');
    try { await navigator.share(data); }
    catch (failure) {
      if (failure.name !== 'AbortError') setError('No se pudo compartir. Copia el enlace para enviarlo.');
    }
  }
  async function copy() {
    setError(''); setCopied(false);
    try { await navigator.clipboard.writeText(link); setCopied(true); setManual(false); }
    catch { setManual(true); }
  }

  return <Modal className="compact-dialog" title={t('Compartir grupo')} subtitle={group.name} onClose={onClose} closeDisabled={busy}>
    <div className="share-form">
      {direct && !link ? <p className="share-intro" role="status">{t('Preparando enlace…')}</p> : link ? <>
        {current?.ready && <p className="share-intro">{t('La vista previa incluye el nombre del grupo y sus integrantes.')}</p>}
        <p className="share-intro">{t('Cualquier persona con este enlace puede ver y editar el grupo. Compártelo solo con quienes participan.')}</p>
        {native && <button className="button primary" onClick={share}><Share2 size={18} />{t('Compartir enlace')}</button>}
        <button className={`button ${native ? 'secondary' : 'primary'}`} onClick={copy} aria-live="polite">
          {copied ? <Check size={18} /> : <Copy size={18} />}{t(copied ? 'Copiado' : 'Copiar enlace')}
        </button>
        {manual && <label>{t('Selecciona y copia el enlace del campo de abajo.')}
          <input autoFocus aria-label={t('Enlace de invitación')} readOnly value={link} onFocus={e => e.target.select()} />
        </label>}
        {current?.ready === false && <div role="status">
          <p className="share-intro">{t('El enlace funciona sin la vista previa del grupo.')}</p>
          <button className="text-button" onClick={() => { setCard(null); setCopied(false); setAttempt(attempt + 1); }}><RefreshCw size={16} />{t('Reintentar')}</button>
        </div>}
      </> : blockedReason || atLimit ? <>
        <p className="share-intro" role="status">{t('El grupo está guardado.')} {t(blockedReason || sharedGroupLimitMessage(signedIn))}</p>
        {(!signedIn || blockedReason) && <button className="button primary" onClick={onSignIn}>{t(pendingApproval ? 'Ver aprobación' : signedIn ? 'Ver mi cuenta' : 'Iniciar sesión con Google')}</button>}
      </> : <>
        <p className="share-intro">{t('Este grupo se guardará en línea. Quienes tengan el enlace podrán ver y editar sus movimientos.')}</p>
        <button className="button primary" onClick={createLink} disabled={busy}><Link2 size={18} />{t(busy ? 'Preparando enlace…' : 'Crear enlace')}</button>
      </>}
      {error && <p className="form-error" role="alert">{t(error)}</p>}
    </div>
  </Modal>;
}

export function PasteInviteDialog({ onOpen, onClose }) {
  const { t } = useI18n();
  const [link, setLink] = useState('');
  const [invalid, setInvalid] = useState(false);
  function submit(event) {
    event.preventDefault();
    const capability = parseInvite(link.slice(link.indexOf('#')));
    if (!capability) return setInvalid(true);
    onOpen(capability);
  }
  return <Modal className="compact-dialog" fitKeyboard title={t('Abrir enlace de grupo')} onClose={onClose}>
    <form className="form-stack" onSubmit={submit}>
      <label>
        {invalid ? <span role="alert" className="negative">{t('El enlace del grupo no es válido.')}</span> : t('Enlace de invitación')}
        <input type="url" aria-label={t('Enlace de invitación')} placeholder="https://splitcount.raulmar.com/…" autoComplete="off" spellCheck={false}
          value={link} onChange={event => { setLink(event.target.value.trim()); setInvalid(false); }} required aria-invalid={invalid} />
      </label>
      <button className="button primary" disabled={!link}>{t('Abrir grupo')}<ArrowRight size={18} /></button>
    </form>
  </Modal>;
}

export function InvitationBar({ auth, capability, saved, saveIntent, onResume, onSignIn, onAdd }) {
  const { t } = useI18n();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const pending = auth.session && auth.access?.status === 'pending';
  const approved = auth.session && auth.access?.status === 'approved';
  async function run(action) {
    setBusy(true); setError('');
    try { await action(); } catch (failure) { setError(failure.message); } finally { setBusy(false); }
  }
  useEffect(() => {
    if (!approved || saved || saveIntent.current?.id !== capability.id || saveIntent.current.token !== capability.token) return;
    saveIntent.current = null;
    void run(onAdd);
  }, [approved, saved, capability, saveIntent, onAdd]);
  function addToAccount() {
    if (approved) return run(onAdd);
    saveIntent.current = capability;
    onResume();
    if (!pending) return onSignIn();
    return run(async () => {
      const result = await auth.refreshAccess();
      if (result.access.status === 'pending') setError('Tu cuenta sigue pendiente de aprobación.');
    });
  }
  return <section className="invitation-bar">
    <button className="add-invitation" onClick={addToAccount} disabled={busy || auth.busy}>
      {pending ? <RefreshCw size={19} /> : <Plus size={19} />}
      <span>{t(pending ? busy ? 'Consultando…' : 'Comprobar aprobación' : busy ? 'Guardando…' : 'Añadir a mi cuenta')}
        {approved && <small>{auth.account.email}</small>}
        {pending && <small>{t('Si ya tienes acceso, el grupo se guardará en tu cuenta.')}</small>}
      </span>
    </button>
    {!saved && !approved && <button className="text-button" onClick={() => { saveIntent.current = null; return run(onAdd); }} disabled={busy || auth.busy}>{t('Solo en este dispositivo')}</button>}
    {error && <p className="form-error" role="alert">{t(error)}</p>}
  </section>;
}

export function IdentityDialog({ group, onChoose, onClose }) {
  const { t } = useI18n();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function choose(id) {
    setBusy(true); setError('');
    try { await onChoose(id); } catch (error) { setError(error.message); } finally { setBusy(false); }
  }
  return <Modal className="compact-dialog" title={t('Ver mi saldo')} onClose={onClose} closeDisabled={busy}>
    <div className="share-identity">{group.members.map(m => <button key={m.id} className="identity-choice" onClick={() => choose(m.id)} disabled={busy}><span className="avatar">{m.name.slice(0, 1)}</span><strong>{m.name}</strong>{group._selfId === m.id ? <Check size={18} /> : <ArrowRight size={17} />}</button>)}</div>
    {error && <p className="form-error" role="alert">{t(error)}</p>}
  </Modal>;
}

export function JoinDialog({ error, onRetry, onClose }) {
  const { t } = useI18n();
  return <Modal className="compact-dialog" title={t(error ? 'No pudimos abrir el grupo' : 'Abriendo el grupo')} onClose={onClose}><div className="join-group-card">{error ? <><p className="form-error" role="alert">{t(error)}</p><button className="button primary" onClick={onRetry}><RefreshCw size={17} />{t('Reintentar')}</button></> : <><span className="join-skeleton" /><span className="join-skeleton short" /><p>{t('Estamos buscando la versión más reciente.')}</p></>}</div></Modal>;
}
