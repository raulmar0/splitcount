import { useState } from 'react';
import { ArrowRight, Check, Copy, Link2, Plus, RefreshCw, Share2 } from 'lucide-react';
import Modal from './Modal.jsx';
import { buildInviteLink } from './sync.js';
import { sharedGroupLimit, sharedGroupLimitMessage } from './group-limits.js';
import { useI18n } from './i18n.jsx';

export function ShareDialog({ group, onShare, onClose, sharedCount, signedIn, onSignIn, alreadyRegistered, blockedReason, pendingApproval }) {
  const { t } = useI18n();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  const [manual, setManual] = useState(false);
  const link = group._shared && buildInviteLink(group._shared);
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
      {link ? <>
        <p className="share-intro">{t('Cualquier persona con este enlace puede ver y editar el grupo. Compártelo solo con quienes participan.')}</p>
        {native && <button className="button primary" onClick={share}><Share2 size={18} />{t('Compartir enlace')}</button>}
        <button className={`button ${native ? 'secondary' : 'primary'}`} onClick={copy} aria-live="polite">
          {copied ? <Check size={18} /> : <Copy size={18} />}{t(copied ? 'Copiado' : 'Copiar enlace')}
        </button>
        {manual && <label>{t('Selecciona y copia el enlace del campo de abajo.')}
          <input autoFocus aria-label={t('Enlace de invitación')} readOnly value={link} onFocus={e => e.target.select()} />
        </label>}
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

export function InvitationBar({ auth, onSignIn, onAdd }) {
  const { t } = useI18n();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const pending = auth.access?.status === 'pending';
  async function run(action) {
    setBusy(true); setError('');
    try { await action(); } catch (failure) { setError(failure.message); } finally { setBusy(false); }
  }
  return <section className="invitation-bar">
    <button className="add-invitation" onClick={() => run(onAdd)} disabled={busy}>
      <Plus size={19} />
      <span>{t(busy ? 'Guardando…' : 'Agregar a mis grupos')}
        <small>{auth.session && !pending ? auth.account.email : t(pending ? 'Solo en este dispositivo mientras esperas aprobación.' : 'Solo en este dispositivo')}</small>
      </span>
    </button>
    {!auth.session ? <button className="text-button" onClick={onSignIn} disabled={busy}>{t('Iniciar sesión')}</button>
      : pending && <button className="text-button" onClick={() => run(auth.refreshAccess)} disabled={busy}>{t('Comprobar aprobación')}</button>}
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
