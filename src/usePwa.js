import { useEffect, useState } from 'react';
import { actualizarApp, almacenamiento, avisoCerrado, avisoPara, cerrarAviso, instaladaAhora, observarActualizaciones, plataformaActual } from './pwa.js';

const AVISO_ACTUALIZACION = {
  aldia: 'Ya tienes la versión {version}.',
  instalando: 'Descargando la versión nueva. Se aplicará al terminar.',
  error: 'No se pudo buscar la actualización.',
  'sin-soporte': 'Este navegador no puede actualizar la app.',
};

// Escucha desde el arranque, incluso mientras se comprueba la cuenta. El
// navegador puede ofrecer la instalación una sola vez por navegación.
export default function usePwa() {
  const [aviso] = useState(() => avisoPara(plataformaActual()));
  const [instalada, setInstalada] = useState(instaladaAhora);
  const [cerrado, setCerrado] = useState(() => avisoCerrado(almacenamiento()));
  const [peticion, setPeticion] = useState(null);
  const [instalando, setInstalando] = useState(false);
  const [pendiente, setPendiente] = useState(null);
  const [pospuesta, setPospuesta] = useState(null);
  const [buscando, setBuscando] = useState(false);
  const [avisoActualizacion, setAvisoActualizacion] = useState('');

  useEffect(() => {
    if (instaladaAhora()) return;
    let activo = true;
    const ofrecer = event => {
      event.preventDefault();
      setInstalada(false);
      setPeticion(event);
    };
    const yaInstalada = () => { setInstalada(true); setPeticion(null); };
    navigator.getInstalledRelatedApps?.().then(apps => {
      if (activo && apps.some(app => app.platform === 'webapp')) yaInstalada();
    }).catch(() => { /* Puede no estar disponible en navegación privada. */ });
    window.addEventListener('beforeinstallprompt', ofrecer);
    window.addEventListener('appinstalled', yaInstalada);
    return () => {
      activo = false;
      window.removeEventListener('beforeinstallprompt', ofrecer);
      window.removeEventListener('appinstalled', yaInstalada);
    };
  }, []);

  useEffect(() => {
    let activo = true, detener;
    navigator.serviceWorker?.ready.then(registro => {
      if (activo) detener = observarActualizaciones(registro, worker => {
        setPendiente(worker);
        setAvisoActualizacion('');
      });
    });
    return () => { activo = false; detener?.(); };
  }, []);

  async function buscarActualizacion() {
    if (buscando) return;
    setBuscando(true);
    setAvisoActualizacion('');
    try {
      const resultado = await actualizarApp(pendiente);
      if (resultado === 'aldia') setPendiente(null);
      if (resultado !== 'actualizando') setAvisoActualizacion(AVISO_ACTUALIZACION[resultado]);
    } catch {
      setAvisoActualizacion(AVISO_ACTUALIZACION.error);
    } finally {
      setBuscando(false);
    }
  }

  async function instalar() {
    if (!peticion || instalando) return;
    const evento = peticion;
    setInstalando(true);
    try {
      await evento.prompt();
      const { outcome } = await evento.userChoice;
      if (outcome === 'accepted') setInstalada(true);
      else descartar();
    } catch {
      // Si el navegador no abre el diálogo, quedan los pasos manuales.
    } finally {
      setPeticion(actual => actual === evento ? null : actual);
      setInstalando(false);
    }
  }

  function descartar() {
    setCerrado(true);
    cerrarAviso(almacenamiento());
  }

  return {
    aviso, instalada, instalando, instalar: peticion && instalar, descartar,
    mostrarInstalacion: !instalada && !cerrado && !pendiente,
    mostrarActualizacion: pendiente && pendiente !== pospuesta,
    posponer: () => setPospuesta(pendiente), buscando, buscarActualizacion, avisoActualizacion,
  };
}
