// Orquesta la carga: recorre ZIP o carpetas archivo por archivo, clasifica, guarda la
// huella de cada archivo y, si hay sesión, lee las planillas página por página.
import { classify, ROLES_EVIDENCIA } from './classify.js';
import { recorrerZip, huellaArchivo } from './zipread.js';
import { paginasDePdf, contarPdf } from './pdfwork.js';
import { leerPagina, verificarPagina } from './servidor.js';
import { necesitaVerificacion, evaluarPagina } from './verificacion.js';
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
  return registros.filter((r) => ROLES_EVIDENCIA.has(r.clas.rol) && /\.pdf$/i.test(r.nombre)
    && (r.estado !== 'leido' || (r.lectura?.paginas || []).some((p) => p.fuente === 'error' || necesitaVerificacion(r, p)))
    && lectores.has(r.fp) && (alcance === 'todos' || r.clas.sub === alcance || (alcance === 'casa' && r.clas.modalidad === 'casa')));
}

function fechaMasComun(fechas) {
  const n = {};
  for (const f of fechas) if (f && /^202[5-7]-/.test(f)) n[f] = (n[f] || 0) + 1;
  return Object.entries(n).sort((a, b) => b[1] - a[1])[0]?.[0] || null;
}

// Lee con IA (filtro 2) y, cuando hace falta, verifica con un segundo lector (filtro 3).
// verificarTodo: aplica el tercer filtro a todas las páginas leídas (botón "Verificar").
// Lo ya leído o verificado no se repite: solo se trabajan las páginas que faltan.
export async function leerArchivos(lista, { onProgreso, cancelado, concurrencia = 6, verificarTodo = false } = {}) {
  const estado = { archivos: lista.length, hechos: 0, paginas: 0, paginasIA: 0, verificadas: 0, discrepancias: 0, errores: 0, tokens: { entrada: 0, salida: 0 } };
  const sumar = (uso) => { estado.tokens.entrada += uso?.entrada || 0; estado.tokens.salida += uso?.salida || 0; };
  const pideVerificacion = (rec, p) => p.fuente === 'ia' && !p.verificacion && !Number.isFinite(p.corregido) && (verificarTodo || necesitaVerificacion(rec, p));
  for (const rec of lista) {
    if (cancelado?.()) break;
    const previas = new Map((rec.lectura?.paginas || []).map((p) => [p.i, p]));
    let solo = null;
    if (rec.estado === 'leido' && rec.lectura) {
      solo = new Set([...previas.values()].filter((p) => p.fuente === 'error' || pideVerificacion(rec, p)).map((p) => p.i));
      if (!solo.size) { estado.hechos++; continue; }
    }
    onProgreso?.({ ...estado, actual: rec.nombre });
    const resultado = new Map();
    let error = null;
    try {
      const blob = await lectores.get(rec.fp)();
      const { paginas: pags, numPaginas } = await paginasDePdf(blob, { cancelado, solo });
      const ctx = { tema: rec.clas.tema, sector: rec.clas.sectores.join(' + '), fecha: rec.clas.fecha };
      const cola = [...pags];
      const trabajar = async () => {
        while (cola.length && !cancelado?.()) {
          const p = cola.shift();
          const previa = previas.get(p.i);
          let obj = previa?.fuente === 'ia' ? previa : null;
          if (!obj) {
            if (p.tipo === 'texto') { resultado.set(p.i, { i: p.i, fuente: 'texto', tipo: 'acta', fecha: p.fecha, filas: [], resumen: p.texto.slice(0, 600) }); continue; }
            if (p.duplicadaDe) { resultado.set(p.i, { i: p.i, fuente: 'duplicada', duplicadaDe: p.duplicadaDe, miniatura: p.miniatura, filas: [] }); continue; }
            try {
              const r = await leerPagina(p.b64, ctx);
              estado.paginasIA++;
              sumar(r.uso);
              obj = { i: p.i, fuente: 'ia', miniatura: p.miniatura, ...r.pagina };
            } catch (e) {
              if (e.status === 401 || e.status === 402) { cola.length = 0; throw e; }
              estado.errores++;
              resultado.set(p.i, { i: p.i, fuente: 'error', error: e.message, miniatura: p.miniatura, filas: [] });
              estado.paginas++;
              continue;
            }
          }
          if (pideVerificacion(rec, obj)) {
            onProgreso?.({ ...estado, actual: `${rec.nombre} · verificando página ${p.i}` });
            try {
              const v = await verificarPagina(p.b64);
              sumar(v.uso);
              obj = { ...obj, verificacion: { ...v.verificacion, en: new Date().toISOString() } };
              estado.verificadas++;
              if (evaluarPagina(rec, obj).estado === 'discrepancia') estado.discrepancias++;
            } catch (e) {
              if (e.status === 401 || e.status === 402) { cola.length = 0; throw e; }
              estado.errores++; // la página queda leída; la verificación se reintenta la próxima vez
            }
          }
          resultado.set(p.i, obj);
          estado.paginas++;
          onProgreso?.({ ...estado, actual: `${rec.nombre} · página ${p.i} de ${numPaginas}` });
        }
      };
      await Promise.all(Array.from({ length: concurrencia }, trabajar));
      const paginas = [...new Map([...previas, ...resultado]).values()].sort((a, b) => a.i - b.i);
      const fechaTexto = paginas.find((p) => p.fuente === 'texto' && p.fecha)?.fecha;
      const fechaIA = fechaMasComun(paginas.filter((p) => p.fuente === 'ia' && p.tipo !== 'foto').map((p) => p.fecha));
      const conError = paginas.some((p) => p.fuente === 'error');
      const incompleto = cancelado?.() || resultado.size < pags.length;
      await db.guardar({
        ...rec,
        estado: incompleto || conError ? 'parcial' : 'leido',
        lectura: { paginas, numPaginas, fechaContenido: fechaTexto || fechaIA || null, leidoEn: new Date().toISOString() },
        error: conError ? 'Algunas páginas no se pudieron leer; vuelve a intentarlo.' : null,
      });
    } catch (e) {
      error = e;
      if (e.status === 401 || e.status === 402) {
        // Guarda lo avanzado antes de detenerse.
        if (resultado.size) {
          const paginas = [...new Map([...previas, ...resultado]).values()].sort((a, b) => a.i - b.i);
          await db.guardar({ ...rec, estado: 'parcial', lectura: { ...(rec.lectura || {}), paginas, leidoEn: new Date().toISOString() } });
        }
        onProgreso?.({ ...estado, actual: e.status === 401 ? 'Sesión vencida' : 'Lectura detenida' });
        throw e;
      }
      await db.guardar({ ...rec, estado: 'error', error: e.message });
    }
    estado.hechos++;
    onProgreso?.({ ...estado, actual: error ? `Error en ${rec.nombre}` : rec.nombre });
  }
  return estado;
}

// Archivos de una selección que aún tienen algo por leer o por verificar (con su ZIP en memoria).
export function porVerificar(registros) {
  return registros.filter((r) => ROLES_EVIDENCIA.has(r.clas.rol) && /\.pdf$/i.test(r.nombre) && lectores.has(r.fp)
    && (r.estado !== 'leido' || (r.lectura?.paginas || []).some((p) => p.fuente === 'error' || (p.fuente === 'ia' && !p.verificacion && !Number.isFinite(p.corregido)))));
}

// Corrección a mano del número de asistentes de UNA página (después de mirarla).
export async function corregirPagina(rec, i, valor) {
  const paginas = (rec.lectura?.paginas || []).map((p) => {
    if (p.i !== i) return p;
    const { corregido, ...resto } = p;
    return valor === null || valor === '' ? resto : { ...resto, corregido: Math.max(0, Math.min(80, Math.round(Number(valor) || 0))) };
  });
  await db.guardar({ ...rec, lectura: { ...rec.lectura, paginas } });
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
