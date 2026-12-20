import { useI18n } from './i18n.jsx';
import { useState } from 'react';
import { CloudUpload, Copy, ShieldCheck } from 'lucide-react';
import Modal from './Modal.jsx';
import CustomSelect from './CustomSelect.jsx';
import { ACCOUNT_SHARED_GROUP_LIMIT, sharedGroupLimitMessage } from './group-limits.js';

export default function AccountImportDialog({ groups, email, onImport, onClose, sharedCount = 0 }) {
  const { t } = useI18n();
  const available = Math.max(0, ACCOUNT_SHARED_GROUP_LIMIT - sharedCount);
  const locals = groups.filter(group => !group._shared);
  const [storage, setStorage] = useState(!available && locals.length ? 'local' : 'shared');
  const local = storage === 'local';
  const candidates = local ? locals : groups;
  const limit = local ? locals.length : available;
  const [selected, setSelected] = useState(() => new Set(candidates.filter(group => !group.isDemo).slice(0, limit).map(group => group.id)));
  const chosen = candidates.filter(group => selected.has(group.id));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  function changeStorage(value) {
    setStorage(value);
    setError('');
    const eligible = value === 'local' ? locals : groups;
    const capacity = value === 'local' ? locals.length : available;
    setSelected(new Set(eligible.filter(group => selected.has(group.id)).slice(0, capacity).map(group => group.id)));
  }

  function toggle(id, checked) {
    const next = new Set(selected);
    if (checked) next.add(id); else next.delete(id);
    setSelected(next);
  }

  async function submit(event) {
    event.preventDefault();
    if (!chosen.length || chosen.length > limit || busy) return;
    setBusy(true); setError('');
    try { await onImport(chosen, storage); }
    catch (error) { setError(error.message); }
    finally { setBusy(false); }
  }

  return <Modal title={t('¿Importar tus grupos?')} subtitle={email} onClose={onClose} closeDisabled={busy} className="account-import">
    <form className="form-stack" onSubmit={submit} aria-busy={busy}>
      {groups.length ? <>
        <p>{t('Encontramos grupos que usaste sin cuenta. Elige cuáles añadir con sus gastos y pagos.')}</p>
        {!!locals.length && <label>{t('Guardar en')}<CustomSelect value={storage} disabled={busy} aria-label={t('Guardar en')} aria-describedby="import-destination" onChange={changeStorage} options={[
          { value: 'shared', label: t('Mi cuenta · sincronizado'), disabled: !available },
          { value: 'local', label: t('Este dispositivo') },
        ]} /></label>}
        <p id="import-destination" className="field-hint">{local
          ? t('Solo grupos locales, sin subirlos a la cuenta.')
          : available ? t('{used} de {limit} grupos sincronizados en tu cuenta.', { used: sharedCount, limit: ACCOUNT_SHARED_GROUP_LIMIT }) : t(sharedGroupLimitMessage(true))}</p>
        <div className="account-import-list">{[false, true].map(demo => {
          const items = candidates.filter(group => !!group.isDemo === demo);
          if (!items.length) return null;
          return <section key={String(demo)}>
            <h3>{demo ? t('Ejemplos de este dispositivo') : t('Tus grupos de este dispositivo')}</h3>
            {items.map(group => <label className="account-import-choice" key={group.id}>
              <input type="checkbox" checked={selected.has(group.id)} disabled={busy || (!selected.has(group.id) && chosen.length >= limit)} onChange={event => toggle(group.id, event.target.checked)} />
              <span><strong>{group.name}</strong><small>
                {t('{count} personas', { count: group.members.length })} · {group.currency} · {group.expenses.length} {t(group.expenses.length === 1 ? 'gasto' : 'gastos')} · {group.settlements.length} {t(group.settlements.length === 1 ? 'pago' : 'pagos')}
              </small></span>
            </label>)}
          </section>;
        })}</div>
        <p className="info-note"><ShieldCheck /><span>{t('Los originales se quedan en modo invitado. Puedes importar después desde Ajustes → Cuenta.')}</span></p>
      </> : <p>{t('No hay grupos pendientes de importar en este navegador.')}</p>}
      {error && <p className="form-error" role="alert">{t(error)}</p>}
      <div className={groups.length ? 'flow-actions' : 'modal-actions'}>
        <button type="button" className="button secondary" disabled={busy} onClick={onClose}>{groups.length ? t('Ahora no') : t('Listo')}</button>
        {!!groups.length && <button type="submit" className="button primary" disabled={busy || !chosen.length || chosen.length > limit}>
          {local ? <Copy size={17} /> : <CloudUpload size={17} />}
          {busy ? t('Añadiendo grupos…') : t(chosen.length === 1 ? 'Añadir {count} grupo' : 'Añadir {count} grupos', { count: chosen.length })}
        </button>}
      </div>
    </form>
  </Modal>;
}
