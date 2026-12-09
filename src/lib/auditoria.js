// Auditoría del conteo de cada página: estado, confianza, duplicados y decisiones humanas.
// Corre en el navegador, sin IA y sin costo. Principio: la app no da por verificada una cifra
// solo porque dos métodos coinciden; exige además que la estructura de la tabla se haya leído
// completa, que no haya filas dudosas ni firmas sin nombre y que la imagen tenga buena calidad.
// Si la evidencia no alcanza, la página va a revisión humana.

export const ESTADOS = {
  verificada: { texto: 'Verificada automáticamente', corto: 'Verificada', tono: 'ok', ayuda: 'Los dos métodos coinciden, la tabla se leyó completa, no hay filas dudosas y la imagen es buena.' },
  revisada: { texto: 'Verificada por revisión humana', corto: 'Revisada', tono: 'ok', ayuda: 'Una persona miró la página y fijó el número.' },
  pendiente: { texto: 'Pendiente de revisión', corto: 'Pendiente', tono: 'error', ayuda: 'La app contó la página pero no tiene certeza suficiente: mírala y fija el número.' },
  parcial: { texto: 'Lectura parcialmente exitosa', corto: 'Parcial', tono: 'error', ayuda: 'Una parte de la tabla no se pudo leer (filas fusionadas, dos listas en la imagen): lo contado puede quedarse corto.' },
  posibleDuplicado: { texto: 'Posible duplicado', corto: 'Posible duplicado', tono: 'aviso', ayuda: 'Se parece mucho a otra página (misma imagen aproximada y mismas filas): no se suma hasta que una persona confirme.' },
  duplicado: { texto: 'Duplicado confirmado', corto: 'Duplicado', tono: '', ayuda: 'Es la misma hoja que otra página (imagen idéntica o confirmado por una persona): se conserva como evidencia y no se suma dos veces.' },
  sinLista: { texto: 'Página sin lista de asistencia', corto: 'Sin lista', tono: '', ayuda: 'Foto del evento, acta, formato vacío u hoja sin personas.' },
  error: { texto: 'Error de procesamiento', corto: 'Error', tono: 'error', ayuda: 'La página no se pudo procesar: no se cuenta como cero, queda pendiente.' },
  noVerificable: { texto: 'Documento no verificable automáticamente', corto: 'No verificable', tono: 'error', ayuda: 'Parece un formato o una lista, pero no se encontró una tabla legible: necesita revisión humana.' },
};

// Estados cuyo número entra a los totales (los pendientes entran como provisionales y se señalan).
export const CUENTAN = new Set(['verificada', 'revisada', 'pendiente', 'parcial', 'noVerificable']);
// Estados que necesitan a una persona.
export const A_REVISAR = new Set(['pendiente', 'parcial', 'posibleDuplicado', 'error', 'noVerificable']);
export const UMBRAL_CONFIANZA = 0.85;
export const UMBRAL_CAPACITACION = 0.95;
export const esCapacitacion = (rec) => rec?.clas?.sub === '8.2';

const MOTIVOS = {
  metodos: 'los dos métodos de conteo no coinciden',
  huecos: 'hay filas llenas separadas por varias vacías',
  barra: 'aparece un encabezado en medio de la tabla (dos listas en la imagen)',
  dosTablas: 'hay dos listas en la misma imagen (puede ser la misma hoja fotografiada dos veces)',
  rejilla: 'formato sin tabla regular',
  firmas: 'hay filas con firma pero sin nombre ni documento',
  noLeidas: 'algunas filas de la tabla no se pudieron leer',
};

const distancia = (a, b) => { if (!a || !b || a.length !== b.length) return 64; let n = 0; for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) n++; return n; };
const clave = (rec, p) => `${rec.fp}#${p.i}`;
const leidas = (p) => (Number.isFinite(p.filasLeidas) ? p.filasLeidas : p.filas ?? 0);

const correlacion = (x, y) => {
  const n = x.length;
  if (!n || n !== y.length) return 0;
  const mx = x.reduce((s, v) => s + v, 0) / n, my = y.reduce((s, v) => s + v, 0) / n;
  let sxy = 0, sxx = 0, syy = 0;
  for (let i = 0; i < n; i++) { sxy += (x[i] - mx) * (y[i] - my); sxx += (x[i] - mx) ** 2; syy += (y[i] - my) ** 2; }
  return sxx > 0 && syy > 0 ? sxy / Math.sqrt(sxx * syy) : 0;
};

// Parecido de contenido entre dos páginas (0 a 1): correlación del perfil de lo escrito a mano en
// cada fila llena (24 tramos por fila, sin lo impreso). Dos escaneos de la MISMA hoja dan 0,97 o
// más aunque cambien el brillo o el encuadre. Dos hojas distintas con las mismas personas (casa a
// casa: un tema por hoja, reescritas a mano) dan hasta 0,83; listas distintas, menos de 0,7
// (medido en el corpus del consorcio). Se prueba un corrimiento de una fila arriba o abajo.
// Si las dos traen escrito el encabezado (fecha, lugar, tema) y no se parece, no es la misma hoja.
export function parecidoContenido(a, b, encA = null, encB = null) {
  if (!Array.isArray(a) || !Array.isArray(b)) return 0;
  const llenasA = a.filter(Boolean).length, llenasB = b.filter(Boolean).length;
  if (llenasA < 2 || llenasB < 2 || Math.abs(llenasA - llenasB) > 1) return 0;
  // Suavizado [1 2 1] de cada fila y un corrimiento horizontal de hasta 2 tramos: absorbe que el
  // borde de la tabla se detecte unos píxeles más a la izquierda o a la derecha en cada escaneo.
  const suave = (f) => f.map((v, k) => (2 * v + (f[k - 1] ?? v) + (f[k + 1] ?? v)) / 4);
  const A2 = a.map((f) => f && suave(f)), B2 = b.map((f) => f && suave(f));
  let mejor = 0;
  for (const d of [-1, 0, 1]) {
    for (const h of [-2, -1, 0, 1, 2]) {
      const x = [], y = [];
      let pares = 0;
      for (let i = 0; i < A2.length; i++) {
        const u = A2[i], v = B2[i + d];
        if (!u || !v || u.length !== v.length) continue;
        pares++;
        for (let k = 2; k < u.length - 2; k++) { x.push(u[k]); y.push(v[k + h]); }
      }
      if (pares < 2 || pares < 0.8 * Math.max(llenasA, llenasB)) continue;
      mejor = Math.max(mejor, correlacion(x, y));
    }
  }
  const tinta = (e) => (Array.isArray(e) ? e.reduce((s, v) => s + v, 0) : 0);
  if (mejor > 0 && tinta(encA) > 500 && tinta(encB) > 500 && correlacion(encA, encB) < 0.5) mejor = Math.min(mejor, 0.5);
  return Math.round(mejor * 1000) / 1000;
}
export const UMBRAL_CONTENIDO = 0.9;

// Relaciones de duplicado entre páginas de todos los archivos.
//   confirmado: imagen idéntica (huella criptográfica igual) a una página anterior.
//   probable: la misma hoja otra vez, por una de dos vías:
//     · huella perceptual casi igual (≤ 6 de 64 bits) Y mismo conteo con los dos métodos Y misma
//       secuencia de filas llenas/vacías (reescaneo casi idéntico);
//     · contenido igual: perfil de lo escrito en las filas con parecido ≥ 0,9 (otra foto u otro escaneo
//       de la misma lista: cambia la imagen, no lo escrito).
//   Se compara cada página con todas las del mismo PDF y con las de otros archivos del mismo
//   subcomponente y fecha. Nunca se elimina sola: una persona confirma.
export function relacionesDuplicado(registros, fechaDe = (r) => r.clas?.fecha) {
  const rel = new Map();
  const porHash = new Map();
  const grupos = new Map();
  const orden = [...registros].filter((r) => r.conteo?.paginas).sort((a, b) => (a.paths?.[0] || '').localeCompare(b.paths?.[0] || ''));
  for (const r of orden) {
    const g = `${r.clas?.sub || ''}|${fechaDe(r) || 'sin-fecha'}`;
    if (!grupos.has(g)) grupos.set(g, []);
    const vistas = grupos.get(g);
    const encuesta = /Encuesta iconogr/i.test(r.clas?.tema || '');
    for (const p of r.conteo.paginas) {
      if (p.texto || p.error) continue;
      const k = clave(r, p);
      const desc = `${r.nombre}, página ${p.i}`;
      if (p.hc) {
        const igual = porHash.get(p.hc);
        if (igual) { rel.set(k, { tipo: 'confirmado', de: igual.desc, origen: igual.k, mismoArchivo: igual.fp === r.fp }); continue; }
        porHash.set(p.hc, { k, desc, fp: r.fp });
      }
      if (!(leidas(p) > 0) && !(p.filasB > 0)) continue;
      const A = p.filasA ?? p.filas, B = p.filasB ?? p.filas;
      let parecida = null, como = '';
      for (const v of vistas) {
        if (p.h && v.h && distancia(v.h, p.h) <= 6 && v.A === A && v.B === B && (v.huella || '') === (p.huella || '')) { parecida = v; como = 'imagen casi igual y mismas filas'; break; }
        if (p.formulario || v.formulario || encuesta) continue; // actas y encuestas: el formato impreso se parece siempre
        const sim = parecidoContenido(v.perfil, p.perfil, v.perfilEnc, p.perfilEnc);
        if (sim >= UMBRAL_CONTENIDO) { parecida = v; como = `mismo contenido escrito (parecido ${Math.round(sim * 100)} %)`; break; }
      }
      if (parecida) rel.set(k, { tipo: 'probable', de: parecida.desc, origen: parecida.k, como, mismoArchivo: parecida.fp === r.fp });
      else vistas.push({ fp: r.fp, k, desc, h: p.h, A, B, huella: p.huella, perfil: p.perfil, perfilEnc: p.perfilEnc, formulario: p.formulario });
    }
  }
  return rel;
}

// Confianza (0 a 1) de un conteo automático y los motivos que la bajan.
export function confianzaPagina(p) {
  let c = 1;
  const m = new Set(p.motivos || []);
  if (p.coinciden === false) c -= 0.5;
  c -= 0.12 * (p.filasDudosas || 0);
  if (p.filasSoloFirma) c -= 0.2;
  if (m.has('huecos')) c -= 0.25;
  if (m.has('barra') || p.dosTablas) c -= 0.4;
  if (p.filasNoLeidas) c -= 0.4;
  if (Number.isFinite(p.calidad)) c *= 0.5 + 0.5 * p.calidad;
  if (p.coinciden !== true && (p.filas ?? 0) > 0) c = Math.min(c, 0.6); // un solo método (registros, respaldo)
  if (p.filasImpresas && (p.filas ?? 0) > p.filasImpresas) c = 0;
  // Registros de recepción (renglones dobles): formato con validación insuficiente (19 de 21 filas en
  // noviembre, 5 frente a 4 en octubre). Nunca se verifican solos.
  if (p.formato === 'registro') c = Math.min(c, 0.8);
  return Math.max(0, Math.min(1, Math.round(c * 100) / 100));
}

function motivoTexto(p, extra = []) {
  const m = [...new Set(p.motivos || [])].map((k) => MOTIVOS[k]).filter(Boolean);
  if (p.formato === 'registro') m.push('registro de recepción: formato que siempre se revisa a mano');
  if (p.filasDudosas && !m.includes(MOTIVOS.metodos)) m.push(`${p.filasDudosas} fila(s) dudosa(s)`);
  if (Number.isFinite(p.calidad) && p.calidad < 0.7) m.push('imagen de baja calidad (sombras, inclinación o filas irregulares)');
  return [...m, ...extra].join('; ');
}

// Valor fijado por una persona (nuevo formato `revision` o el antiguo `corregido`).
export const valorHumano = (p) => (p.revision && Number.isFinite(p.revision.valor) ? p.revision.valor : Number.isFinite(p.corregido) ? p.corregido : null);

// Estado, número final y confianza de una página.
export function evaluarPagina(rec, p, rel = new Map()) {
  if (p.texto) return null;
  const A = p.filasA ?? leidas(p), B = p.filasB ?? leidas(p);
  const base = { A, B, leidas: leidas(p), confianza: null };
  if (p.error) return { ...base, final: 0, estado: 'error', motivo: `no se pudo procesar: ${p.error}` };
  const dup = rel.get(clave(rec, p)) || (p.duplicadaDe ? { tipo: 'confirmado', de: `página ${p.duplicadaDe}` } : p.parecidaA ? { tipo: 'probable', de: `página ${p.parecidaA}` } : null);
  if (dup && p.decisionDuplicado !== 'no') {
    if (dup.tipo === 'confirmado' || p.decisionDuplicado === 'si') return { ...base, final: 0, estado: 'duplicado', de: dup.de, motivo: `repite ${dup.de}${dup.mismoArchivo ? ' (en el mismo PDF)' : ''}` };
    return { ...base, final: 0, estado: 'posibleDuplicado', de: dup.de, motivo: `se parece a ${dup.de}${dup.como ? ` (${dup.como})` : ''}${dup.mismoArchivo ? ', dentro del mismo PDF' : ''}: confirma si es la misma hoja` };
  }
  if (p.revision?.noEsLista) return { ...base, final: 0, estado: 'sinLista', humano: true, confianza: 1, motivo: 'una persona indicó que no es una lista de asistencia' };
  const humano = valorHumano(p);
  if (humano !== null) return { ...base, final: humano, estado: 'revisada', confianza: 1, motivo: p.revision?.motivo || '' };
  if (p.formulario) return { ...base, final: 0, estado: 'sinLista', motivo: 'parece un acta, encuesta o formulario (casillas de alto irregular y sin columna No.): no es una lista de asistencia' };
  const filas = leidas(p);
  const sinTabla = !p.tabla && !p.estimado && !p.foto && (p.blanco ?? 1) > 0.55;
  const archivoSinListas = !(rec.conteo?.paginas || []).some((q) => q.tabla && leidas(q) > 0);
  if (sinTabla && archivoSinListas) return { ...base, final: 0, estado: 'noVerificable', motivo: 'no se encontró la tabla y el archivo no tiene otra lista contada' };
  if (p.foto || (!p.tabla && !p.estimado && filas === 0)) return { ...base, final: 0, estado: 'sinLista' };
  const confianza = confianzaPagina(p);
  if (p.filasNoLeidas || p.dosTablas) return { ...base, final: filas, estado: 'parcial', confianza, motivo: motivoTexto(p) };
  if (filas === 0 && !(p.filasDudosas || p.filasSoloFirma || (p.motivos || []).length)) return { ...base, final: 0, estado: 'sinLista' };
  // Capacitaciones (8.2): regla más estricta. Además de lo general, la imagen tiene que ser buena
  // (calidad ≥ 85 %) y la confianza llegar a 95 %.
  const cap = esCapacitacion(rec);
  const umbral = cap ? UMBRAL_CAPACITACION : UMBRAL_CONFIANZA;
  const limpio = p.coinciden === true && !p.revisar && !p.filasDudosas && !p.filasSoloFirma && !(cap && Number.isFinite(p.calidad) && p.calidad < 0.85);
  if (limpio && confianza >= umbral) return { ...base, final: filas, estado: 'verificada', confianza };
  const extra = [];
  if (limpio === false && cap && Number.isFinite(p.calidad) && p.calidad < 0.85 && p.coinciden === true && !p.filasDudosas && !p.filasSoloFirma && !p.revisar) extra.push('capacitación: la imagen no alcanza la calidad exigida (85 %)');
  if (limpio && confianza < umbral) extra.push(`confianza ${Math.round(confianza * 100)} %${cap ? ' (capacitación exige 95 %)' : ''}`);
  return { ...base, final: filas, estado: 'pendiente', confianza, motivo: motivoTexto(p, extra) };
}

// Total de un archivo según la auditoría (solo estados que cuentan).
export function totalAuditado(rec, rel) {
  return (rec.conteo?.paginas || []).reduce((n, p) => {
    const e = evaluarPagina(rec, p, rel);
    return n + (e && CUENTAN.has(e.estado) ? e.final : 0);
  }, 0);
}

// Resumen para un conjunto de archivos.
export function resumenAuditoria(registros, rel) {
  const paginas = [];
  for (const r of registros) {
    if (r.manual) continue; // número del archivo corregido a mano: manda sobre las páginas
    for (const p of r.conteo?.paginas || []) {
      const e = evaluarPagina(r, p, rel);
      if (e) paginas.push({ rec: r, p, ...e });
    }
  }
  const de = (k) => paginas.filter((x) => x.estado === k);
  const suma = (l) => l.reduce((n, x) => n + x.final, 0);
  const porEstado = Object.fromEntries(Object.keys(ESTADOS).map((k) => [k, { paginas: de(k).length, filas: suma(de(k)), leidas: de(k).reduce((n, x) => n + x.leidas, 0) }]));
  const cuentan = paginas.filter((x) => CUENTAN.has(x.estado));
  return {
    paginas,
    porEstado,
    total: suma(cuentan),
    verificadas: porEstado.verificada.paginas + porEstado.revisada.paginas,
    filasVerificadas: porEstado.verificada.filas + porEstado.revisada.filas,
    filasProvisionales: porEstado.pendiente.filas + porEstado.parcial.filas + porEstado.noVerificable.filas,
    aRevisar: paginas.filter((x) => A_REVISAR.has(x.estado)).length,
    manuales: registros.filter((r) => r.manual).length,
  };
}

// --- Compatibilidad con la versión anterior (mismo nombre de funciones) -----------------
export const paginasRepetidas = relacionesDuplicado;
