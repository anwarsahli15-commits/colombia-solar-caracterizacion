import React, { useMemo, useRef, useState } from 'react';
import { seleccionarSoportes, mesLargo, NOMBRE_SUB } from '../lib/soportes.js';
import { fmt } from '../ui.jsx';

// Descarga los soportes del sector y mes elegidos (y del subcomponente de la pestaña).
export default function BotonSoportes({ registros, sector, mes, sub }) {
  const [estado, setEstado] = useState(null);
  const cancelar = useRef(false);
  const lista = useMemo(() => seleccionarSoportes(registros, { sector, mes, sub }), [registros, sector, mes, sub]);
  const mb = lista.reduce((n, r) => n + (r.tam || 0), 0) / 1048576;

  async function descargar() {
    cancelar.current = false;
    setEstado({ texto: 'Preparando…' });
    try {
      const { disponibles, descargarSoportes } = await import('../lib/descargas.js');
      const hay = disponibles(lista).length;
      if (!hay) {
        setEstado({ error: true, texto: 'Para descargar soportes, carga primero los ZIP del consorcio en esta sesión (pestaña Archivos y carga). Los ZIP no se guardan en el navegador, solo su registro.' });
        return;
      }
      if (hay < lista.length && !window.confirm(`${lista.length - hay} de ${lista.length} archivos no tienen su ZIP cargado en esta sesión. ¿Descargar los ${hay} disponibles?`)) { setEstado(null); return; }
      const r = await descargarSoportes(lista, { sector, mes, sub }, {
        onProgreso: (p) => setEstado({ texto: `Empaquetando ${p.hechos} de ${p.total}: ${p.actual}`, pct: p.hechos / p.total }),
        cancelado: () => cancelar.current,
      });
      setEstado({ ok: true, texto: `Listo: ${fmt(r.hechos)} soportes descargados${r.omitidos ? ` · ${fmt(r.omitidos)} sin ZIP cargado` : ''}. El ZIP trae un índice con la ruta original de cada archivo.` });
    } catch (e) {
      setEstado({ error: true, texto: `No se pudo armar el ZIP: ${e.message}` });
    }
  }

  const alcance = `${sub ? `${NOMBRE_SUB[sub]} · ` : ''}${sector === 'Todos' ? 'todos los sectores' : sector} · ${mesLargo(mes)}`;
  const enCurso = estado && !estado.ok && !estado.error;
  return (
    <div className="soportes">
      <button type="button" className="btn sec" onClick={descargar} disabled={!lista.length || enCurso} title={`Soportes de ${alcance}`}>
        <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 4v12" /><path d="M6 10l6 6 6-6" /><path d="M4 20h16" /></svg>
        Descargar soportes ({fmt(lista.length)} · {mb >= 1 ? `${fmt(Math.round(mb))} MB` : '<1 MB'})
      </button>
      {enCurso && <button type="button" className="btn peligro" onClick={() => { cancelar.current = true; }}>Detener</button>}
      {estado && (
        <p className={`aviso-caja ${estado.error ? 'error' : estado.ok ? 'ok' : 'info'}`} role="status" style={{ flexBasis: '100%' }}>
          {estado.texto}
          {estado.pct !== undefined && <span className="progreso" style={{ display: 'block', marginTop: 8 }}><span style={{ transform: `scaleX(${estado.pct})` }} /></span>}
        </p>
      )}
    </div>
  );
}
