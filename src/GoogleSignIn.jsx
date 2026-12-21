import { useI18n } from './i18n.jsx';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowUpRight, Check, Copy, LoaderCircle } from 'lucide-react';
import { browserSignInUrl, initializeGoogle, loadGoogleIdentity, requestPairCode } from './google-auth.js';
import { instaladaAhora } from './pwa.js';
import { SESSION_ID } from './session.js';

// Mobile browsers may discard the app tab while the account chooser is open.
// Only the initiating tab keeps its nonce, never the code or Google credential.
const PAIR_KEY = 'splitcount-pair-v1';
function pendingPairing() {
  try {
    const saved = JSON.parse(sessionStorage.getItem(PAIR_KEY));
    if (saved?.until > Date.now() && SESSION_ID.test(saved.verifier)) return saved.verifier;
  } catch { /* Private browsing can block storage. */ }
  return null;
}

export default function GoogleSignIn({ auth, theme }) {
  const { t } = useI18n();
  const [external, setExternal] = useState(instaladaAhora);
  if (!external) return <GoogleButton auth={auth} theme={theme} />;
  return <>
    <AppPairing auth={auth} />
    <button className="text-button" disabled={auth.busy} onClick={() => setExternal(false)}>{t('Usar Google aquí')}</button>
  </>;
}

function AppPairing({ auth }) {
  const { t } = useI18n();
  const [resumed] = useState(pendingPairing);
  const [verifier] = useState(() => resumed || crypto.randomUUID());
  const [url, setUrl] = useState('');
  const [opened, setOpened] = useState(!!resumed);
  const [copied, setCopied] = useState(false);
  const [manual, setManual] = useState(false);
  const [code, setCode] = useState('');
  useEffect(() => {
    void browserSignInUrl(verifier).then(setUrl);
    return () => {
      try { sessionStorage.removeItem(PAIR_KEY); } catch { /* Memory only. */ }
    };
  }, [verifier]);
  function start() {
    setOpened(true);
    try { sessionStorage.setItem(PAIR_KEY, JSON.stringify({ verifier, until: Date.now() + 10 * 60000 })); }
    catch { /* The current tab can still complete the exchange. */ }
  }
  async function copy() {
    start();
    try { await navigator.clipboard.writeText(url); setCopied(true); }
    catch { setManual(true); }
  }
  return <div className="pairing">
    <p>{t('Elige tu cuenta de Google en el navegador y vuelve aquí con el código.')}</p>
    {url && <a className="button primary" href={url} target="_blank" rel="external noopener noreferrer" onClick={start}>
      {t('Abrir navegador')}<ArrowUpRight size={18} />
    </a>}
    {opened && <form className="form-stack" onSubmit={event => { event.preventDefault(); void auth.pair(verifier, code); }}>
      <label>{t('Código de 6 dígitos')}<input value={code} onChange={e => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} autoComplete="one-time-code" inputMode="numeric" pattern="[0-9]{6}" required disabled={auth.busy} /></label>
      {auth.error && <p className="form-error" role="alert">{t(auth.error)}</p>}
      <button className="button secondary" disabled={code.length !== 6 || auth.busy}>{t(auth.busy ? 'Verificando tu cuenta…' : 'Iniciar sesión')}</button>
      {auth.busy && <button type="button" className="text-button" onClick={auth.cancelSignIn}>{t('Cancelar verificación')}</button>}
    </form>}
    <small>{t('¿No ves tus cuentas? Copia el enlace y ábrelo donde usas Google.')}</small>
    <button className="text-button" disabled={!url} onClick={copy}>{copied ? <Check size={16} /> : <Copy size={16} />}{t(copied ? 'Copiado' : 'Copiar enlace')}</button>
    {manual && <input aria-label={t('Copiar enlace')} readOnly value={url} onFocus={e => e.target.select()} />}
  </div>;
}

// This tab never adopts, replaces, or reads a Splitcount session from the browser.
export function BrowserPairing({ challenge }) {
  const { t } = useI18n();
  const [grant, setGrant] = useState(null);
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const pending = useRef(null);
  const initialize = useCallback(sdk => initializeGoogle(sdk, async credential => {
    if (pending.current) return;
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true); setError(''); setCopied(false);
    try {
      const result = await requestPairCode(credential, challenge, AbortSignal.any([controller.signal, AbortSignal.timeout(25000)]));
      if (!controller.signal.aborted) setGrant(result);
    } catch {
      if (!controller.signal.aborted) setError('No pudimos comprobar tu sesión. Revisa tu conexión.');
    } finally {
      if (pending.current === controller) { pending.current = null; setBusy(false); }
    }
  }), [challenge]);
  useEffect(() => {
    if (!grant) return;
    const timer = setTimeout(() => { setGrant(null); setError('Código incorrecto o vencido. Compruébalo o pide otro en el navegador.'); }, grant.expiresAt - Date.now());
    return () => clearTimeout(timer);
  }, [grant]);
  async function copyCode() {
    try { await navigator.clipboard.writeText(grant.code); setCopied(true); }
    catch { setError('Mantén presionado el código para copiarlo.'); }
  }
  return <main className="session-check browser-pairing">
    <span className="mobile-brand"><img className="brand-image" src={`${import.meta.env.BASE_URL}brand/icon-192.png`} alt="" />Splitcount</span>
    {grant ? <>
      <p>{grant.email}</p><strong className="pair-code">{grant.code}</strong>
      <p>{t('Vuelve a la app e introduce este código en 5 minutos. No lo compartas.')}</p>
      <button className="button primary" onClick={copyCode}>{copied ? <Check size={16} /> : <Copy size={16} />}{t(copied ? 'Copiado' : 'Copiar código')}</button>
      {error && <p role="status">{t(error)}</p>}
      <button className="text-button" onClick={() => { setError(''); setGrant(null); }}>{t('Cambiar de cuenta')}</button>
    </> : <>
      <p>{t('Elige la cuenta que quieres usar en la app de Splitcount.')}</p>
      <GoogleButton auth={{ initialize, busy, error, cancelSignIn() { pending.current?.abort(); } }} />
    </>}
  </main>;
}

function GoogleButton({ auth, theme }) {
  const { t, resolvedLanguage } = useI18n();
  const button = useRef(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const activeTheme = theme || globalThis.document?.documentElement.dataset.theme || 'dark';
  useEffect(() => {
    let cancelled = false, observer;
    setLoading(true); setLoadError('');
    loadGoogleIdentity(resolvedLanguage).then(sdk => {
      if (cancelled || !button.current) return;
      auth.initialize(sdk);
      let lastWidth;
      function render() {
        if (cancelled || !button.current) return;
        const width = Math.max(200, Math.min(400, Math.floor(button.current.parentElement.clientWidth)));
        if (width === lastWidth) return;
        lastWidth = width;
        button.current.replaceChildren();
        sdk.renderButton(button.current, { type: 'standard', theme: activeTheme === 'dark' ? 'filled_black' : 'outline', size: 'large', text: 'continue_with', locale: resolvedLanguage, shape: 'rectangular', width });
      }
      render();
      if (globalThis.ResizeObserver) {
        observer = new ResizeObserver(render);
        observer.observe(button.current.parentElement);
      }
      setLoading(false);
    }).catch(error => { if (!cancelled) { setLoading(false); setLoadError(error.message); } });
    return () => { cancelled = true; observer?.disconnect(); };
  }, [auth.initialize, activeTheme, attempt, resolvedLanguage]);
  return <>
    <div className="google-signin" data-theme={activeTheme} hidden={!!loadError} aria-busy={loading || auth.busy}>
      <div className="google-signin-button" ref={button} hidden={loading || auth.busy} />
      {(loading || auth.busy) && <p className="google-signin-status" role="status"><LoaderCircle size={18} aria-hidden="true" />{auth.busy ? t("Verificando tu cuenta…") : t("Conectando con Google…")}</p>}
    </div>
    {(loadError || auth.error) && <p className="form-error" role="alert">{t(loadError || auth.error)}</p>}
    {loadError && <button className="button secondary" onClick={() => setAttempt(value => value + 1)}>{t("Reintentar conexión")}</button>}
    {auth.busy && <button className="text-button" onClick={auth.cancelSignIn}>{t("Cancelar verificación")}</button>}
  </>;
}
