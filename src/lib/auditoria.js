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

// Relaciones de duplicado entre páginas de todos los archivos.
//   confirmado: imagen idéntica (huella criptográfica igual) a una página anterior.
//   probable: huella perceptual casi igual (≤ 6 de 64 bits) Y mismo conteo con los dos métodos Y
//             misma secuencia de filas llenas/vacías, dentro del mismo archivo o de otro archivo
//             del mismo subcomponente y fecha. Nunca se elimina sola: una persona confirma.
export function relacionesDuplicado(registros, fechaDe = (r) => r.clas?.fecha) {
  const rel = new Map();
  const porHash = new Map();
  const grupos = new Map();
  const orden = [...registros].filter((r) => r.conteo?.paginas).sort((a, b) => (a.paths?.[0] || '').localeCompare(b.paths?.[0] || ''));
  for (const r of orden) {
    const g = `${r.clas?.sub || ''}|${fechaDe(r) || 'sin-fecha'}`;
    if (!grupos.has(g)) grupos.set(g, []);
    for (const p of r.conteo.paginas) {
      if (p.texto || p.error) continue;
      const k = clave(r, p);
      const desc = `${r.nombre}, página ${p.i}`;
      if (p.hc) {
        const igual = porHash.get(p.hc);
        if (igual) { rel.set(k, { tipo: 'confirmado', de: igual.desc, origen: igual.k }); continue; }
        porHash.set(p.hc, { k, desc });
      }
      if (!p.h || !(leidas(p) > 0)) continue;
      const vistas = grupos.get(g);
      const parecida = vistas.find((v) => distancia(v.h, p.h) <= 6
        && v.A === (p.filasA ?? p.filas) && v.B === (p.filasB ?? p.filas) && (v.huella || '') === (p.huella || ''));
      if (parecida) rel.set(k, { tipo: 'probable', de: parecida.desc, origen: parecida.k });
      else vistas.push({ fp: r.fp, k, desc, h: p.h, A: p.filasA ?? p.filas, B: p.filasB ?? p.filas, huella: p.huella });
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
    if (dup.tipo === 'confirmado' || p.decisionDuplicado === 'si') return { ...base, final: 0, estado: 'duplicado', de: dup.de, motivo: `repite ${dup.de}` };
    return { ...base, final: 0, estado: 'posibleDuplicado', de: dup.de, motivo: `se parece a ${dup.de}: confirma si es la misma hoja` };
  }
  const humano = valorHumano(p);
  if (humano !== null) return { ...base, final: humano, estado: 'revisada', confianza: 1, motivo: p.revision?.motivo || '' };
  const filas = leidas(p);
  const sinTabla = !p.tabla && !p.estimado && !p.foto && (p.blanco ?? 1) > 0.55;
  const archivoSinListas = !(rec.conteo?.paginas || []).some((q) => q.tabla && leidas(q) > 0);
  if (sinTabla && archivoSinListas) return { ...base, final: 0, estado: 'noVerificable', motivo: 'no se encontró la tabla y el archivo no tiene otra lista contada' };
  if (p.foto || (!p.tabla && !p.estimado && filas === 0)) return { ...base, final: 0, estado: 'sinLista' };
  const confianza = confianzaPagina(p);
  if (p.filasNoLeidas || p.dosTablas) return { ...base, final: filas, estado: 'parcial', confianza, motivo: motivoTexto(p) };
  if (filas === 0 && !(p.filasDudosas || p.filasSoloFirma || (p.motivos || []).length)) return { ...base, final: 0, estado: 'sinLista' };
  const limpio = p.coinciden === true && !p.revisar && !p.filasDudosas && !p.filasSoloFirma;
  if (limpio && confianza >= UMBRAL_CONFIANZA) return { ...base, final: filas, estado: 'verificada', confianza };
  return { ...base, final: filas, estado: 'pendiente', confianza, motivo: motivoTexto(p, confianza < UMBRAL_CONFIANZA && limpio ? [`confianza ${Math.round(confianza * 100)} %`] : []) };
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
