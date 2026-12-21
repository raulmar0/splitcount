import { useI18n } from './i18n.jsx';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ArrowLeft, Check, Copy, LoaderCircle } from 'lucide-react';
import { browserSignInUrl, initializeGoogle, loadGoogleIdentity, requestPairCode } from './google-auth.js';
import { instaladaAhora, plataformaActual } from './pwa.js';
import { browserLinks, forgetPairing, rememberPairing } from './sign-in-flow.js';
import { parseInvite } from './sync.js';

export default function GoogleSignIn({ auth, resume, saveInvite }) {
  if (!instaladaAhora() || resume?.direct) return <GoogleButton auth={auth} />;
  return <AppPairing auth={auth} resume={resume} saveInvite={saveInvite} />;
}

function AppPairing({ auth, resume, saveInvite = resume?.saveInvite }) {
  const { t } = useI18n();
  const [verifier] = useState(() => resume?.verifier || crypto.randomUUID());
  const [url, setUrl] = useState('');
  const [pair, setPair] = useState(resume);
  const [direct, setDirect] = useState(false);
  const [code, setCode] = useState('');
  const links = browserLinks(url, plataformaActual());
  useEffect(() => {
    void browserSignInUrl(verifier).then(setUrl, () => setDirect(true));
  }, [verifier]);
  useLayoutEffect(() => {
    if (!pair) return;
    rememberPairing(pair);
    return forgetPairing;
  }, [pair]);
  function start() {
    setCode('');
    setPair({
      verifier, until: Date.now() + 10 * 60000, route: history.state?.buenpar,
      hash: parseInvite(location.hash) ? location.hash : '', saveInvite,
    });
  }
  if (direct) return <div className="pairing">
    <GoogleButton auth={auth} />
    {pair && !auth.busy && <button className="text-button" type="button" onClick={() => setDirect(false)}><ArrowLeft size={16} />{t('Volver')}</button>}
  </div>;
  return <div className="pairing">
    {pair && <form className="form-stack" onSubmit={event => { event.preventDefault(); void auth.pair(verifier, code); }}>
      <label>{t('Código de 6 dígitos')}<input value={code} onChange={e => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} autoComplete="one-time-code" inputMode="numeric" pattern="[0-9]{6}" required disabled={auth.busy} /></label>
      {auth.error && <p className="form-error" role="alert">{t(auth.error)}</p>}
      <button className="button primary" disabled={code.length !== 6 || auth.busy}>{t(auth.busy ? 'Verificando tu cuenta…' : 'Iniciar sesión')}</button>
      {auth.busy && <button type="button" className="text-button" onClick={auth.cancelSignIn}>{t('Cancelar verificación')}</button>}
    </form>}
    {pair && !auth.busy && <div className="pairing-options">
      {url && <a className="text-button" href={links.chrome || links.primary} target={links.target} rel="external noopener noreferrer" onClick={start}>
        {t(links.chrome ? 'Abrir en Chrome' : 'Volver a abrir Google')}
      </a>}
      <button type="button" className="text-button" onClick={() => { if (auth.error) auth.cancelSignIn(); setDirect(true); }}>{t('Entrar aquí')}</button>
    </div>}
    {url && !pair && !auth.busy && <a className="button google-continue" href={links.primary} target={links.target} rel="external noopener noreferrer" onClick={start}>
      <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true">
        <path fill="#4285F4" d="M17.64 9.205c0-.639-.057-1.252-.164-1.841H9v3.481h4.844a4.14 4.14 0 0 1-1.796 2.716v2.258h2.909c1.702-1.567 2.683-3.875 2.683-6.614Z" />
        <path fill="#34A853" d="M9 18c2.43 0 4.468-.806 5.957-2.181l-2.909-2.258c-.806.54-1.836.859-3.048.859-2.344 0-4.328-1.583-5.036-3.711H.957v2.332A9 9 0 0 0 9 18Z" />
        <path fill="#FBBC05" d="M3.964 10.709a5.41 5.41 0 0 1 0-3.418V4.959H.957a9.01 9.01 0 0 0 0 8.082Z" />
        <path fill="#EA4335" d="M9 3.58c1.321 0 2.508.454 3.441 1.346l2.581-2.581C13.464.892 11.426 0 9 0A9 9 0 0 0 .957 4.959l3.007 2.332C4.672 5.163 6.656 3.58 9 3.58Z" />
      </svg>
      {t('Continuar con Google')}
    </a>}
  </div>;
}

// This tab never adopts, replaces, or reads a Splitcount session from the browser.
export function BrowserPairing({ challenge, returned }) {
  const { t } = useI18n();
  const [grant, setGrant] = useState(returned?.grant ?? null);
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(returned && !grant ? 'No pudimos verificar tu cuenta con el servidor. Vuelve a intentarlo.' : '');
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
  }, challenge), [challenge]);
  useEffect(() => {
    if (!grant) return;
    const timer = setTimeout(() => { setGrant(null); setError('Código incorrecto o vencido. Compruébalo o pide otro en el navegador.'); }, grant.expiresAt - Date.now());
    return () => clearTimeout(timer);
  }, [grant]);
  async function copyCode() {
    try { await navigator.clipboard.writeText(grant.code); setCopied(true); }
    catch { setError('Mantén presionado el código para copiarlo.'); }
  }
  function back() {
    pending.current?.abort();
    // Never return to the account picker or WebKit's initial about:blank.
    const canReturn = window.navigation?.canGoBack ?? document.referrer.startsWith(`${location.origin}/`);
    if (!returned && canReturn) return history.back();
    window.close();
    if (!window.closed) location.replace('./');
  }
  return <main className="session-check browser-pairing">
    <button type="button" className="text-button pairing-back" onClick={back}><ArrowLeft size={18} />{t('Volver')}</button>
    <span className="mobile-brand"><img className="brand-image" src={`${import.meta.env.BASE_URL}brand/icon-192.png`} alt="" />Splitcount</span>
    {grant ? <>
      <p>{grant.email}</p><strong className="pair-code">{grant.code}</strong>
      <p>{t('Vuelve a la app e introduce este código en 5 minutos. No lo compartas.')}</p>
      <button className="button primary" onClick={copyCode}>{copied ? <Check size={16} /> : <Copy size={16} />}{t(copied ? 'Copiado' : 'Copiar código')}</button>
      {error && <p role="status">{t(error)}</p>}
      <button className="text-button" onClick={() => { setError(''); setGrant(null); }}>{t('Cambiar de cuenta')}</button>
    </> : <GoogleButton challenge={challenge} auth={{ initialize, busy, error, cancelSignIn() { pending.current?.abort(); } }} />}
  </main>;
}

function GoogleButton({ auth, challenge }) {
  const { t, resolvedLanguage } = useI18n();
  const button = useRef(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let cancelled = false, observer;
    setLoading(true); setLoadError('');
    loadGoogleIdentity(resolvedLanguage).then(sdk => {
      if (cancelled || !button.current) return;
      auth.initialize(sdk);
      let lastWidth;
      function render() {
        if (cancelled || !button.current) return;
        const width = button.current.parentElement.clientWidth;
        if (!width) return;
        if (width === lastWidth) return;
        lastWidth = width;
        button.current.replaceChildren();
        sdk.renderButton(button.current, { type: 'standard', theme: 'outline', size: 'large', text: 'continue_with', locale: resolvedLanguage, shape: 'pill', width, state: challenge });
      }
      render();
      if (globalThis.ResizeObserver) {
        observer = new ResizeObserver(render);
        observer.observe(button.current.parentElement);
      }
      setLoading(false);
    }).catch(error => { if (!cancelled) { setLoading(false); setLoadError(error.message); } });
    return () => { cancelled = true; observer?.disconnect(); };
  }, [auth.initialize, attempt, resolvedLanguage, challenge]);
  return <>
    <div className="google-signin" hidden={!!loadError} aria-busy={loading || auth.busy}>
      <div className="google-signin-button" ref={button} hidden={loading || auth.busy} />
      {(loading || auth.busy) && <p className="google-signin-status" role="status"><LoaderCircle size={18} aria-hidden="true" />{auth.busy ? t("Verificando tu cuenta…") : t("Conectando con Google…")}</p>}
    </div>
    {(loadError || auth.error) && <p className="form-error" role="alert">{t(loadError || auth.error)}</p>}
    {loadError && <button className="button secondary" onClick={() => setAttempt(value => value + 1)}>{t("Reintentar conexión")}</button>}
    {auth.busy && <button className="text-button" onClick={auth.cancelSignIn}>{t("Cancelar verificación")}</button>}
  </>;
}
