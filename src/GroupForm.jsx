import { useI18n } from './i18n.jsx';
import { useState } from 'react';
import { ArrowRight, Cloud, InfinityIcon, Plus, X } from 'lucide-react';
import Modal from './Modal.jsx';
import CustomSelect from './CustomSelect.jsx';
import { normalizeMembers } from './groups.js';
import { sharedGroupLimit, sharedCreationId } from './group-limits.js';

const uid = () => globalThis.crypto.randomUUID();

export default function GroupForm({ group, defaultCurrency, onSave, onClose, selfName, signedIn = false, sharedCount = 0, accountGroups = [], canShare = true, pendingApproval = false }) {
  const { t } = useI18n();
  const [name, setName] = useState(group?.name || '');
  const currency = group?.currency || defaultCurrency;
  const [description, setDescription] = useState(group?.description || '');
  const [members, setMembers] = useState(group?.members || [{ id: 'you', name: selfName?.trim().slice(0, 40) || '' }, { id: uid(), name: '' }]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [draftId] = useState(uid);
  const [storage, setStorage] = useState(signedIn && canShare ? 'shared' : 'local');
  const canInvite = !group || members.length > group.members.length;
  const available = Math.max(0, sharedGroupLimit(true) - sharedCount);
  const atLimit = available === 0 && sharedCreationId(accountGroups, draftId) === draftId;
  const storageBlocked = !group && storage === 'shared' && (!canShare || atLimit);

  async function submit(event) {
    event.preventDefault();
    const cleaned = normalizeMembers(members);
    if (!name.trim()) return setError('Dale un nombre al grupo.');
    if (!cleaned) return setError('Añade al menos dos personas con nombres diferentes. Completa los nombres o quita las filas vacías.');
    if (storageBlocked) return setError('Tu cuenta tiene 6 grupos sincronizados. Sal de uno o elige guardar solo en este dispositivo.');
    const invite = event.nativeEvent?.submitter?.value === 'invite';
    setError(''); setBusy(true);
    try {
      await onSave({ ...(group || { id: draftId, expenses: [], settlements: [] }), name: name.trim(), emoji: group?.emoji || 'grupo', currency, description: description.trim(), members: cleaned }, storage, invite);
    } catch (failure) { setError(failure.message); } finally { setBusy(false); }
  }

  return <Modal title={group ? t("Editar grupo") : t("Crear grupo")} subtitle={group && t("Edita los detalles o suma a alguien más.")} onClose={onClose} closeDisabled={busy}>
    <form onSubmit={submit} className="form-stack" autoComplete="off">
      {!group && signedIn && <>
        <label>{t("Guardar en")}<CustomSelect className="group-storage" value={storage} onChange={setStorage} aria-label={t("Guardar en")} options={[
          { value: 'shared', disabled: !canShare, label: t('Mi cuenta en la nube'),
            badge: <small data-full={available === 0}><Cloud size={14} aria-hidden="true" />{t(available === 1 ? '{count} disponible' : '{count} disponibles', { count: available })}</small> },
          { value: 'local', label: t('Local en el dispositivo'),
            badge: <small><InfinityIcon size={14} aria-hidden="true" />{t('Ilimitados')}</small> },
        ]} /></label>
        {!canShare && <p className="settings-note">{t("Inicia sesión con una cuenta aprobada para sincronizar tus grupos.")}</p>}
        {storageBlocked && <p className="form-error" role="alert">{t("Tu cuenta tiene 6 grupos sincronizados. Sal de uno o elige guardar solo en este dispositivo.")}</p>}
      </>}
      {!group && !signedIn && <p className="settings-note">
        {t("Se guarda en este navegador. Puedes invitar a otras personas después.")} {t(pendingApproval
          ? '{used} de {limit} grupo compartido mientras esperas aprobación.' : '{used} de {limit} grupo compartido sin cuenta.',
        { used: sharedCount, limit: sharedGroupLimit(false) })}
      </p>}
      <label>{t("Nombre del grupo")}<input autoFocus required maxLength={60} placeholder={t("¿Cuál es el próximo plan?")} value={name} onChange={event => setName(event.target.value)} /></label>
      {group && <>
        <label>{t("Descripción")} <span className="optional">{t("opcional")}</span><input maxLength={200} placeholder={t("Unas palabras sobre este grupo")} value={description} onChange={event => setDescription(event.target.value)} /></label>
        <p className="field-hint">{t('Moneda')}: {currency}</p>
      </>}
      <div className="label-row"><span>{t("¿Quiénes se apuntan?")}</span><span className="muted">{t('{count} personas', { count: members.length })}</span></div>
      <div className="member-inputs">{members.map((member, index) => <div className="member-input" key={member.id}>
        <span className={`avatar avatar-${index % 5} small`} aria-hidden="true">{(member.name || '?').slice(0, 1).toUpperCase()}</span>
        <input aria-label={t('Nombre de integrante {number}', { number: index + 1 })} required={index < 2 || !!group?.members.find(existing => existing.id === member.id)} maxLength={40} value={member.name} placeholder={t('Nombre de la persona {number}', { number: index + 1 })} onChange={event => setMembers(members.map(item => item.id === member.id ? { ...item, name: event.target.value } : item))} />
        {!group?.members.find(existing => existing.id === member.id) && member.id !== 'you' && <button className="icon-button" type="button" aria-label={t('Quitar integrante {number}', { number: index + 1 })} onClick={() => setMembers(members.filter(item => item.id !== member.id))}><X size={16} /></button>}
      </div>)}</div>
      {members.length < 30 && <button type="button" className="text-button" onClick={() => setMembers([...members, { id: uid(), name: '' }])}><Plus size={16} />{t("Añadir persona")}</button>}
      {error && <p className="form-error" role="alert">{t(error)}</p>}
      <div className={`modal-actions ${canInvite ? 'invite-form-actions' : ''}`}>
        {canInvite ? <button type="submit" value="save" className="button secondary" disabled={busy || storageBlocked}>{t("Guardar sin invitar")}</button> : <button type="button" className="button secondary" onClick={onClose} disabled={busy}>{t("Cancelar")}</button>}
        <button type="submit" value={canInvite ? 'invite' : 'save'} className="button primary" disabled={busy || storageBlocked}>{busy ? t("Guardando…") : canInvite ? group ? t("Guardar e invitar") : t("Crear e invitar") : t("Guardar grupo")}<ArrowRight size={17} /></button>
      </div>
    </form>
  </Modal>;
}
