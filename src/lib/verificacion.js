// Triple filtro del conteo de asistentes, página por página.
//   F1 · conteo automático: visión por computador, sin IA (gratis, siempre disponible).
//   F2 · lectura con IA: transcribe nombre, documento y casa de cada fila.
//   F3 · verificación con IA: otro lector, otro modelo y otra instrucción, que solo cuenta.
// El número final es el que respaldan al menos dos filtros. Si los tres difieren, manda la
// verificación pero la página queda en "Discrepancia" para que una persona la mire.

export const ESTADOS = {
  verificada: { texto: 'Verificada', tono: 'ok', ayuda: 'La lectura y la verificación dan el mismo número.' },
  corregida: { texto: 'Verificada y corregida', tono: 'ok', ayuda: 'La verificación y el conteo automático coinciden; corrigen la lectura.' },
  mayoria: { texto: 'Verificada (2 de 3)', tono: 'ok', ayuda: 'La lectura y el conteo automático coinciden; la verificación no.' },
  discrepancia: { texto: 'Discrepancia', tono: 'error', ayuda: 'Los tres filtros dan números distintos: revísala y escribe el número real.' },
  coinciden: { texto: 'Coinciden', tono: 'ok', ayuda: 'El conteo automático y la lectura coinciden.' },
  porVerificar: { texto: 'Por verificar', tono: 'aviso', ayuda: 'El conteo automático y la lectura difieren; falta la verificación.' },
  unaLectura: { texto: 'Una sola lectura', tono: 'aviso', ayuda: 'Solo hay un filtro para esta página.' },
  manual: { texto: 'Corregida a mano', tono: 'ok', ayuda: 'Número escrito por una persona.' },
  sinLista: { texto: 'Sin lista', tono: '', ayuda: 'Foto, acta de texto o formato sin personas.' },
};

const num = (v) => (Number.isFinite(v) ? v : null);

// Filtro 1: filas del conteo automático para la página i del archivo.
export function conteoPagina(rec, i) {
  const p = rec?.conteo?.paginas?.find((x) => x.i === i);
  if (!p || p.texto || p.duplicadaDe) return null;
  return num(p.filas);
}

// Filtro 2: filas que transcribió la lectura.
export const lecturaPagina = (p) => (p && p.fuente === 'ia' ? ((p.tipo === 'foto' || p.tipo === 'evaluacion') ? 0 : (p.filas || []).length) : null);

// Filtro 3: total de la verificación.
export const verificacionPagina = (p) => (p?.verificacion ? num(p.verificacion.total) : null);

export function decidir({ cv, ia, ver, manual }) {
  if (Number.isFinite(manual)) return { final: manual, estado: 'manual' };
  if (ver !== null && ver !== undefined) {
    if (ia === ver) return { final: ver, estado: 'verificada' };
    if (cv === ver) return { final: ver, estado: ia === null || ia === undefined ? 'verificada' : 'corregida' };
    if (ia !== null && ia !== undefined && cv === ia) return { final: ia, estado: 'mayoria' };
    if (ver === 0 && (ia || 0) === 0) return { final: 0, estado: 'sinLista' };
    return { final: ver, estado: 'discrepancia' };
  }
  if (ia !== null && ia !== undefined) {
    if (cv === null || cv === undefined) return { final: ia, estado: 'unaLectura' };
    return cv === ia ? { final: ia, estado: 'coinciden' } : { final: ia, estado: 'porVerificar' };
  }
  if (cv !== null && cv !== undefined) return { final: cv, estado: 'unaLectura' };
  return { final: 0, estado: 'sinLista' };
}

// Estado completo de una página leída.
export function evaluarPagina(rec, p) {
  const cv = conteoPagina(rec, p.i);
  const ia = lecturaPagina(p);
  const ver = verificacionPagina(p);
  return { cv, ia, ver, ...decidir({ cv, ia, ver, manual: p.corregido }) };
}

// ¿Esta página necesita el tercer filtro? Sí cuando los dos primeros no coinciden o la
// propia lectura avisa dudas (su recuento no cuadra, hoja repetida, foto con filas).
export function necesitaVerificacion(rec, p) {
  if (p.fuente !== 'ia' || p.verificacion || Number.isFinite(p.corregido)) return false;
  const ia = lecturaPagina(p);
  const cv = conteoPagina(rec, p.i);
  if (cv !== null && cv !== ia) return true;
  if (Number.isFinite(p.total_verificado) && p.total_verificado !== ia) return true;
  if (p.duplicada_aviso) return true;
  return cv === null && ia > 0; // sin conteo automático: un solo filtro no basta
}

const primera = (s) => (s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/[^A-Z ]/g, ' ').trim().split(/\s+/)[0] || '';

// Filas que entran al tablero para una página leída: las de la lectura, ajustadas al número final.
// Si sobran, se quitan las que la verificación no vio (por número impreso o por nombre);
// si faltan, se agregan las que vio la verificación (con el nombre que leyó) o filas sin nombre.
export function filasDePagina(rec, p) {
  const base = (p.tipo === 'foto' || p.tipo === 'evaluacion') ? [] : (p.filas || []);
  const { final, estado } = evaluarPagina(rec, p);
  if (estado === 'coinciden' || estado === 'unaLectura' || estado === 'porVerificar' || final === base.length) return base;
  const vf = p.verificacion?.filas || [];
  if (final < base.length) {
    const ns = new Set(vf.map((f) => f.n).filter(Number.isFinite));
    const nombres = new Set(vf.map((f) => primera(f.nombre)).filter(Boolean));
    let quedan = base;
    if (ns.size || nombres.size) {
      const vistas = base.filter((f) => (Number.isFinite(f.n) && ns.has(f.n)) || (nombres.size && nombres.has(primera(f.nombre))));
      if (vistas.length >= final) quedan = vistas;
    }
    return quedan.slice(0, final);
  }
  const salida = [...base];
  const ns = new Set(base.map((f) => f.n).filter(Number.isFinite));
  const nombres = new Set(base.map((f) => primera(f.nombre)).filter(Boolean));
  for (const f of vf) {
    if (salida.length >= final) break;
    const ya = (Number.isFinite(f.n) && ns.has(f.n)) || (f.nombre && nombres.has(primera(f.nombre)));
    if (!ya) salida.push({ n: f.n, nombre: f.nombre, documento: null, telefono: null, casa: null, firma: false, agregada: 'verificación' });
  }
  while (salida.length < final) salida.push({ n: null, nombre: null, documento: null, telefono: null, casa: null, firma: false, agregada: 'sin nombre legible' });
  return salida;
}

// Resumen del triple filtro para un conjunto de archivos (sector, mes, subcomponente).
export function resumenVerificacion(registros) {
  const paginas = [];
  for (const r of registros) {
    for (const p of r.lectura?.paginas || []) {
      if (p.fuente !== 'ia') continue;
      const e = evaluarPagina(r, p);
      paginas.push({ rec: r, p, ...e });
    }
  }
  const sinLeer = registros.filter((r) => /\.pdf$/i.test(r.nombre) && !r.lectura?.paginas?.some((p) => p.fuente === 'ia') && r.conteo?.paginas?.some((p) => !p.texto && !p.duplicadaDe && p.filas > 0));
  const cuenta = (k) => paginas.filter((x) => x.estado === k).length;
  return {
    paginas,
    sinLeer,
    antes: paginas.reduce((n, x) => n + (x.ia ?? x.cv ?? 0), 0),
    automatico: paginas.reduce((n, x) => n + (x.cv ?? 0), 0),
    final: paginas.reduce((n, x) => n + x.final, 0),
    triple: cuenta('verificada') + cuenta('corregida') + cuenta('mayoria'),
    doble: cuenta('coinciden'),
    manuales: cuenta('manual'),
    discrepancias: cuenta('discrepancia'),
    porVerificar: cuenta('porVerificar') + cuenta('unaLectura'),
  };
}
