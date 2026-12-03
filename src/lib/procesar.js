// Orquesta la carga: recorre ZIP o carpetas archivo por archivo, clasifica, guarda la
// huella de cada archivo y, si hay sesión, lee las planillas página por página.
import { classify, ROLES_EVIDENCIA } from './classify.js';
import { recorrerZip, huellaArchivo } from './zipread.js';
import { paginasDePdf, contarPdf } from './pdfwork.js';
import { leerPagina } from './servidor.js';
import * as db from './db.js';

// Lectores de contenido de esta sesión (no se guardan: el ZIP vive solo en memoria).
const lectores = new Map();
export const hayContenido = (fp) => lectores.has(fp);

function unirSectores(a, b) {
  const s = [...new Set([...a, ...b])];
  return s.length > 1 ? s.filter((x) => x !== 'Sin sector') : s;
}

export async function cargarFuentes(archivos, { onProgreso, cancelado } = {}) {
  const existentes = new Map((await db.todos()).map((r) => [r.fp, r]));
  const cambiados = new Map();
  const resumen = { fuentes: [], vistos: 0, nuevos: 0, yaRegistrados: 0, yaLeidos: 0, repetidosEnCarga: 0, avisos: [] };
  const vistosEnCarga = new Set();
  const ahora = new Date().toISOString();

  const registrar = async ({ ruta, tam, fp, leerBlob }, fuente) => {
    const c = classify(ruta);
    if (c.rol === 'basura') return;
    resumen.vistos++;
    if (leerBlob) lectores.set(fp, leerBlob);
    if (vistosEnCarga.has(fp)) resumen.repetidosEnCarga++;
    vistosEnCarga.add(fp);
    let r = cambiados.get(fp) || existentes.get(fp);
    if (r) {
      if (!cambiados.has(fp)) { // primera vez en esta carga de un archivo ya registrado antes
        resumen.yaRegistrados++;
        if (r.estado === 'leido') resumen.yaLeidos++;
      }
      if (!r.paths.includes(c.path)) {
        r = { ...r, paths: [...r.paths, c.path], clas: { ...r.clas, sectores: unirSectores(r.clas.sectores, c.sectores) } };
      }
      r = { ...r, ultimaVez: ahora, fuentes: [...new Set([...(r.fuentes || []), fuente])] };
    } else {
      resumen.nuevos++;
      r = { fp, paths: [c.path], nombre: c.nombre, tam, clas: c, estado: 'clasificado', primeraVez: ahora, ultimaVez: ahora, fuentes: [fuente] };
    }
    cambiados.set(fp, r);
    if (cambiados.size % 150 === 0) onProgreso?.({ ...resumen, actual: c.path });
  };

  // Separa ZIP de archivos sueltos (carpeta seleccionada).
  const zips = archivos.filter((f) => /\.zip$/i.test(f.name));
  const sueltos = archivos.filter((f) => !/\.zip$/i.test(f.name));

  for (const z of zips) {
    if (cancelado?.()) break;
    onProgreso?.({ ...resumen, actual: `Abriendo ${z.name} (${(z.size / 1048576).toFixed(0)} MB)` });
    const r = await recorrerZip(z, '', (e) => registrar(e, z.name), { cancelado });
    resumen.avisos.push(...r.avisos);
    resumen.fuentes.push({ nombre: z.name, tam: z.size, modo: r.modo });
  }
  if (sueltos.length) {
    let i = 0;
    for (const f of sueltos) {
      if (cancelado?.()) break;
      const ruta = f.webkitRelativePath || f.name;
      if (i++ % 20 === 0) onProgreso?.({ ...resumen, actual: `Calculando huellas: ${ruta}` });
      const fp = await huellaArchivo(f);
      await registrar({ ruta, tam: f.size, fp, leerBlob: async () => f }, 'carpeta');
    }
    resumen.fuentes.push({ nombre: `${sueltos.length} archivos de carpeta`, tam: sueltos.reduce((n, f) => n + f.size, 0), modo: 'carpeta' });
  }

  await db.guardarVarios([...cambiados.values()]);
  await db.guardar({ fecha: ahora, ...resumen, avisos: resumen.avisos.slice(0, 50) }, 'cargas');
  return resumen;
}

// Archivos que se pueden leer ahora: evidencia en PDF, no leídos y con contenido en memoria.
export function porLeer(registros, alcance = 'todos') {
  return registros.filter((r) => ROLES_EVIDENCIA.has(r.clas.rol) && /\.pdf$/i.test(r.nombre) && r.estado !== 'leido'
    && lectores.has(r.fp) && (alcance === 'todos' || r.clas.sub === alcance || (alcance === 'casa' && r.clas.modalidad === 'casa')));
}

function fechaMasComun(fechas) {
  const n = {};
  for (const f of fechas) if (f && /^202[5-7]-/.test(f)) n[f] = (n[f] || 0) + 1;
  return Object.entries(n).sort((a, b) => b[1] - a[1])[0]?.[0] || null;
}

export async function leerArchivos(lista, { onProgreso, cancelado, concurrencia = 6 } = {}) {
  const estado = { archivos: lista.length, hechos: 0, paginas: 0, paginasIA: 0, errores: 0, tokens: { entrada: 0, salida: 0 } };
  for (const rec of lista) {
    if (cancelado?.()) break;
    onProgreso?.({ ...estado, actual: rec.nombre });
    const paginas = [];
    let error = null;
    try {
      const blob = await lectores.get(rec.fp)();
      const { paginas: pags, numPaginas } = await paginasDePdf(blob, { cancelado });
      const ctx = { tema: rec.clas.tema, sector: rec.clas.sectores.join(' + '), fecha: rec.clas.fecha };
      const cola = [...pags];
      const trabajar = async () => {
        while (cola.length && !cancelado?.()) {
          const p = cola.shift();
          if (p.tipo === 'texto') { paginas.push({ i: p.i, fuente: 'texto', tipo: 'acta', fecha: p.fecha, filas: [], resumen: p.texto.slice(0, 600) }); continue; }
          if (p.duplicadaDe) { paginas.push({ i: p.i, fuente: 'duplicada', duplicadaDe: p.duplicadaDe, miniatura: p.miniatura, filas: [] }); continue; }
          try {
            const r = await leerPagina(p.b64, ctx);
            estado.paginasIA++;
            estado.tokens.entrada += r.uso?.entrada || 0;
            estado.tokens.salida += r.uso?.salida || 0;
            paginas.push({ i: p.i, fuente: 'ia', miniatura: p.miniatura, ...r.pagina });
          } catch (e) {
            if (e.status === 401 || e.status === 402) { cola.length = 0; throw e; }
            estado.errores++;
            paginas.push({ i: p.i, fuente: 'error', error: e.message, miniatura: p.miniatura, filas: [] });
          }
          estado.paginas++;
          onProgreso?.({ ...estado, actual: `${rec.nombre} · página ${p.i} de ${numPaginas}` });
        }
      };
      await Promise.all(Array.from({ length: concurrencia }, trabajar));
      paginas.sort((a, b) => a.i - b.i);
      const fechaTexto = paginas.find((p) => p.fuente === 'texto' && p.fecha)?.fecha;
      const fechaIA = fechaMasComun(paginas.filter((p) => p.fuente === 'ia' && p.tipo !== 'foto').map((p) => p.fecha));
      const conError = paginas.some((p) => p.fuente === 'error');
      const nuevo = {
        ...rec,
        estado: cancelado?.() ? 'parcial' : conError ? 'parcial' : 'leido',
        lectura: { paginas, numPaginas, fechaContenido: fechaTexto || fechaIA || null, leidoEn: new Date().toISOString() },
        error: conError ? 'Algunas páginas no se pudieron leer; vuelve a intentarlo.' : null,
      };
      await db.guardar(nuevo);
    } catch (e) {
      error = e;
      await db.guardar({ ...rec, estado: 'error', error: e.message });
      if (e.status === 401 || e.status === 402) { onProgreso?.({ ...estado, actual: e.status === 401 ? 'Sesión vencida' : 'Lectura detenida' }); throw e; }
    }
    estado.hechos++;
    onProgreso?.({ ...estado, actual: error ? `Error en ${rec.nombre}` : rec.nombre });
  }
  return estado;
}

// Conteo manual de registros de un archivo (cuando no hay lectura con IA).
export async function guardarManual(rec, registros) {
  if (registros === null) { const { manual, ...resto } = rec; await db.guardar(resto); return; } // quitar corrección
  const n = Math.max(0, Math.min(5000, Math.round(Number(registros) || 0)));
  await db.guardar({ ...rec, manual: { registros: n, en: new Date().toISOString() } });
}

// Lector del contenido de un archivo cargado en esta sesión (para descargar soportes).
export const lectorDe = (fp) => lectores.get(fp);

// --- Conteo automático de asistentes (sin IA) ---------------------------------
export const VERSION_CONTEO = 4;
export function porContar(registros) {
  return registros.filter((r) => ROLES_EVIDENCIA.has(r.clas.rol) && /\.pdf$/i.test(r.nombre)
    && r.conteo?.v !== VERSION_CONTEO && lectores.has(r.fp));
}

export async function contarArchivos(lista, { onProgreso, cancelado } = {}) {
  const estado = { archivos: lista.length, hechos: 0, filas: 0, errores: 0 };
  for (const rec of lista) {
    if (cancelado?.()) break;
    onProgreso?.({ ...estado, actual: rec.nombre });
    try {
      const blob = await lectores.get(rec.fp)();
      // Registros de recepción (renglones dobles, líneas tenues): se permite contar renglones de escritura.
      const renglones = /Cuidemos nuestro sistema|material pedag/i.test(rec.clas.tema);
      const c = await contarPdf(blob, { cancelado, renglones });
      if (cancelado?.()) break;
      estado.filas += c.total;
      await db.guardar({ ...rec, conteo: { v: VERSION_CONTEO, ...c, en: new Date().toISOString() } });
    } catch (e) {
      estado.errores++;
      await db.guardar({ ...rec, conteo: { v: VERSION_CONTEO, total: 0, error: e.message, paginas: [], en: new Date().toISOString() } });
    }
    estado.hechos++;
    onProgreso?.({ ...estado, actual: rec.nombre });
  }
  return estado;
}
