// Auditoría automática del conteo, sin IA y sin costo. Corre sola al cargar los ZIP.
// Cada página de una lista se cuenta con dos métodos independientes (ver conteo.js):
//   A · cantidad de tinta en nombre y documento
//   B · trazos de letra a mano sobre la plantilla impresa de la columna
// y se revisa lo que una persona revisaría: dos tablas en la misma imagen, filas sueltas lejos
// del resto, la misma hoja escaneada dos veces (en el mismo archivo o en otro de la misma jornada).
import { eventKey } from './classify.js';

export const ESTADOS = {
  verificada: { texto: 'Verificada', tono: 'ok', ayuda: 'Los dos métodos de conteo dan el mismo número.' },
  revisar: { texto: 'Revisar', tono: 'error', ayuda: 'Los métodos no coinciden o la página tiene algo raro (dos tablas, filas sueltas, foto inclinada). Mírala y escribe el número real.' },
  unMetodo: { texto: 'Un método', tono: 'aviso', ayuda: 'Formato sin tabla regular (registro de entrega): se contó con un solo método.' },
  corregida: { texto: 'Corregida a mano', tono: 'ok', ayuda: 'Número escrito por una persona después de mirar la página.' },
  repetida: { texto: 'Hoja repetida', tono: '', ayuda: 'Es la misma hoja de otra página o de otro archivo de la misma jornada: no se cuenta dos veces.' },
  sinLista: { texto: 'Sin lista', tono: '', ayuda: 'Página sin asistentes (foto del evento, formato vacío o acta).' },
};

const distancia = (a, b) => { let n = 0; for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) n++; return n; };

// Páginas que repiten una hoja de OTRO archivo de la misma jornada: "fp#i" -> página original.
export function paginasRepetidas(registros, fechaDe = (r) => r.clas.fecha) {
  const grupos = new Map();
  for (const r of registros) {
    if (!r.conteo?.paginas || !r.clas?.sub) continue;
    const k = eventKey({ ...r.clas, fecha: fechaDe(r) });
    if (!grupos.has(k)) grupos.set(k, []);
    grupos.get(k).push(r);
  }
  const repetidas = new Map();
  for (const lista of grupos.values()) {
    if (lista.length < 2) continue;
    const vistas = [];
    for (const r of [...lista].sort((a, b) => a.paths[0].localeCompare(b.paths[0]))) {
      for (const p of r.conteo.paginas) {
        if (!p.h || p.duplicadaDe || p.texto || !(p.filas > 0)) continue;
        const igual = vistas.find((v) => v.fp !== r.fp && distancia(v.h, p.h) <= 3 && v.filasA === p.filasA && v.filasB === p.filasB);
        if (igual) repetidas.set(`${r.fp}#${p.i}`, `${igual.nombre}, página ${igual.i}`);
        else vistas.push({ fp: r.fp, nombre: r.nombre, i: p.i, h: p.h, filasA: p.filasA, filasB: p.filasB });
      }
    }
  }
  return repetidas;
}

const MOTIVOS = {
  metodos: 'los dos métodos no coinciden',
  huecos: 'hay filas llenas separadas por varias vacías',
  barra: 'aparece un encabezado en medio de la tabla (dos listas en la imagen)',
  dosTablas: 'hay dos listas en la misma imagen (puede ser la misma hoja fotografiada dos veces)',
  rejilla: 'formato sin tabla regular',
};
function motivoTexto(p, sinTabla) {
  const m = (p.motivos || []).map((k) => MOTIVOS[k]).filter(Boolean);
  if (sinTabla && !p.tabla) m.push('no se encontró la tabla y el archivo no tiene otra lista contada');
  return m.join('; ');
}

// Estado y número final de una página contada.
export function evaluarPagina(rec, p, repetidas) {
  const A = p.filasA ?? p.filas ?? 0, B = p.filasB ?? p.filas ?? 0;
  if (p.texto) return null;
  if (Number.isFinite(p.corregido)) return { A, B, final: p.corregido, estado: 'corregida' };
  const otra = repetidas?.get(`${rec.fp}#${p.i}`);
  if (p.duplicadaDe || otra) return { A: p.filasLeidas ?? A, B: p.filasLeidas ?? B, final: 0, estado: 'repetida', de: otra || `página ${p.duplicadaDe}` };
  // Página blanca sin tabla reconocible: si el archivo no tiene ninguna lista contada, puede ser
  // una lista que no se pudo leer (foto inclinada): se revisa. Si el archivo sí tiene listas, es
  // una hoja de acta (agenda, compromisos) y no lleva asistentes.
  const sinTabla = !p.tabla && !p.estimado && (p.blanco ?? 1) > 0.55 && !p.foto;
  const archivoSinListas = !(rec.conteo?.paginas || []).some((q) => q.tabla && (q.filas ?? 0) > 0);
  if (p.coinciden === false || p.revisar || p.dosTablas || (sinTabla && archivoSinListas)) return { A, B, final: p.filas ?? 0, estado: 'revisar', motivo: motivoTexto(p, sinTabla) };
  if ((p.filas ?? 0) === 0) return { A, B, final: 0, estado: 'sinLista' };
  if (p.coinciden === true) return { A, B, final: p.filas, estado: 'verificada' };
  return { A, B, final: p.filas, estado: 'unMetodo' };
}

// Total de un archivo según la auditoría (correcciones por página incluidas).
export function totalAuditado(rec, repetidas) {
  return (rec.conteo?.paginas || []).reduce((n, p) => n + (evaluarPagina(rec, p, repetidas)?.final || 0), 0);
}

// Resumen para un conjunto de archivos (sector, mes, subcomponente).
export function resumenAuditoria(registros, repetidas) {
  const paginas = [];
  for (const r of registros) {
    if (r.manual) continue; // número del archivo corregido a mano: manda sobre las páginas
    for (const p of r.conteo?.paginas || []) {
      const e = evaluarPagina(r, p, repetidas);
      if (e) paginas.push({ rec: r, p, ...e });
    }
  }
  const cuenta = (k) => paginas.filter((x) => x.estado === k);
  const suma = (l) => l.reduce((n, x) => n + x.final, 0);
  return {
    paginas,
    total: suma(paginas),
    verificadas: cuenta('verificada').length, filasVerificadas: suma(cuenta('verificada')),
    revisar: cuenta('revisar').length, filasRevisar: suma(cuenta('revisar')),
    corregidas: cuenta('corregida').length,
    unMetodo: cuenta('unMetodo').length,
    repetidas: cuenta('repetida').length,
    manuales: registros.filter((r) => r.manual).length,
  };
}
