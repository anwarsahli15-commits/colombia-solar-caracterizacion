// Lectura de ZIP archivo por archivo, sin cargar el ZIP completo en memoria.
// Soporta ZIP de más de 1 GB (zip64), ZIP dentro de ZIP y ZIP truncados de OneDrive.
import { ZipReader, BlobReader, BlobWriter, configure } from '@zip.js/zip.js';
import { fixName } from './classify.js';

configure({ useWebWorkers: false }); // sin workers por blob: compatible con la CSP estricta

const utf8 = new TextDecoder('utf-8', { fatal: true });
function nombreEntrada(e) {
  if (e.rawFilename) {
    try { return fixName(utf8.decode(e.rawFilename)); } catch { /* no es UTF-8 */ }
  }
  return fixName(e.filename);
}

const hex = (n) => (n >>> 0).toString(16).padStart(8, '0');
// Rutas que intentan salir de la carpeta (.., /, \, C:) o con caracteres de control.
const RUTA_INSEGURA = /(^|[\/\\])\.\.([\/\\]|$)|^[\/\\]|^[a-zA-Z]:|[\u0000-\u001f]/;

// Límites de seguridad (ZIP bombs, anidamiento infinito, archivos desmesurados).
export const LIMITES = {
  profundidad: 3, // ZIP dentro de ZIP dentro de ZIP
  zipInterno: 1024 * 1048576, // un ZIP interno se descomprime en memoria: máximo 1 GB
  archivo: 600 * 1048576, // un PDF o imagen de más de 600 MB no se procesa
  razon: 200, // más de 200 veces su tamaño comprimido, y por encima de 50 MB: sospechoso
  razonMinimo: 50 * 1048576,
};
export function motivoRechazo(nombre, usize, csize) {
  if (RUTA_INSEGURA.test(nombre)) return 'ruta insegura';
  if (usize > LIMITES.archivo && !/\.zip$/i.test(nombre)) return `demasiado grande (${Math.round(usize / 1048576)} MB)`;
  if (/\.zip$/i.test(nombre) && usize > LIMITES.zipInterno) return `ZIP interno demasiado grande (${Math.round(usize / 1048576)} MB)`;
  if (csize > 0 && usize > LIMITES.razonMinimo && usize / csize > LIMITES.razon) return `comprimido de forma sospechosa (${Math.round(usize / csize)}:1)`;
  return null;
}

// Recorre las entradas de un ZIP. onEntrada({ruta, tam, fp, leerBlob}) por cada archivo.
// Devuelve { modo: 'normal'|'recuperado', avisos: [] }.
export async function recorrerZip(blob, prefijo, onEntrada, opciones = {}) {
  const avisos = [];
  const nivel = opciones.nivel || 0;
  let entradas;
  let reader;
  try {
    reader = new ZipReader(new BlobReader(blob));
    entradas = await reader.getEntries();
  } catch (e) {
    avisos.push(`ZIP incompleto o dañado (${prefijo || 'ZIP'}): se intenta recuperar leyendo las cabeceras locales.`);
    const n = await recuperarZipTruncado(blob, prefijo, onEntrada, avisos, opciones);
    avisos.push(`ZIP incompleto: recuperados ${n} archivos.`);
    return { modo: 'recuperado', avisos };
  }
  for (const e of entradas) {
    if (opciones.cancelado?.()) break;
    if (e.directory) continue;
    const nombre = nombreEntrada(e);
    const rechazo = motivoRechazo(nombre, e.uncompressedSize || 0, e.compressedSize || 0);
    if (rechazo) { avisos.push(`Archivo ignorado (${rechazo}): ${nombre.slice(0, 200)}`); continue; }
    const ruta = prefijo ? `${prefijo}/${nombre}` : nombre;
    const leerBlob = () => e.getData(new BlobWriter());
    if (/\.zip$/i.test(nombre)) {
      if (nivel + 1 > LIMITES.profundidad) { avisos.push(`ZIP anidado demasiado profundo, ignorado: ${ruta}`); continue; }
      try {
        const interno = await leerBlob();
        const r = await recorrerZip(interno, ruta.replace(/\.zip$/i, ''), onEntrada, { ...opciones, nivel: nivel + 1 });
        avisos.push(...r.avisos);
      } catch {
        avisos.push(`No se pudo abrir el ZIP interno ${ruta}`);
      }
      continue;
    }
    await onEntrada({ ruta, tam: e.uncompressedSize, fp: `${hex(e.signature)}:${e.uncompressedSize}`, leerBlob });
  }
  await reader.close();
  return { modo: 'normal', avisos };
}

// --- Recuperación de ZIP sin directorio central ---------------------------------
async function leerBytes(blob, desde, n) {
  return new Uint8Array(await blob.slice(desde, Math.min(blob.size, desde + n)).arrayBuffer());
}
const u16 = (b, i) => b[i] | (b[i + 1] << 8);
const u32 = (b, i) => (b[i] | (b[i + 1] << 8) | (b[i + 2] << 16) | (b[i + 3] << 24)) >>> 0;

async function buscarDescriptor(blob, desde) {
  const VENTANA = 8 * 1024 * 1024;
  let pos = desde;
  while (pos < blob.size) {
    const b = await leerBytes(blob, pos, VENTANA + 16);
    for (let i = 0; i + 16 <= b.length; i++) {
      if (b[i] === 0x50 && b[i + 1] === 0x4b && b[i + 2] === 0x07 && b[i + 3] === 0x08) {
        const csize = u32(b, i + 8);
        if (pos + i - desde === csize) return { crc: u32(b, i + 4), csize, usize: u32(b, i + 12), fin: pos + i + 16 };
      }
    }
    if (b.length < VENTANA) break;
    pos += VENTANA;
  }
  return null;
}

async function recuperarZipTruncado(blob, prefijo, onEntrada, avisos, opciones) {
  let pos = 0;
  let n = 0;
  while (pos + 30 <= blob.size) {
    if (opciones.cancelado?.()) break;
    const h = await leerBytes(blob, pos, 30);
    if (u32(h, 0) !== 0x04034b50) break;
    const flags = u16(h, 6);
    const metodo = u16(h, 8);
    let crc = u32(h, 14);
    let csize = u32(h, 18);
    let usize = u32(h, 22);
    const nlen = u16(h, 26);
    const xlen = u16(h, 28);
    const nombreBytes = await leerBytes(blob, pos + 30, nlen);
    let nombre;
    try { nombre = utf8.decode(nombreBytes); } catch { nombre = String.fromCharCode(...nombreBytes); }
    nombre = fixName(nombre);
    const inicio = pos + 30 + nlen + xlen;
    let fin = inicio + csize;
    if ((flags & 8) && csize === 0) {
      const d = await buscarDescriptor(blob, inicio);
      if (!d) { avisos.push(`El archivo ${nombre} quedó cortado y no se pudo recuperar.`); break; }
      ({ crc, csize, usize } = d);
      fin = d.fin;
    } else if (flags & 8) {
      fin = inicio + csize + 16;
    }
    if (inicio + csize > blob.size) { avisos.push(`El archivo ${nombre} quedó cortado y no se pudo recuperar.`); break; }
    const rechazo = motivoRechazo(nombre, usize, csize);
    if (rechazo && !nombre.endsWith('/')) avisos.push(`Archivo ignorado (${rechazo}): ${nombre.slice(0, 200)}`);
    if (!nombre.endsWith('/') && !rechazo) {
      const datos = blob.slice(inicio, inicio + csize);
      const leerBlob = async () => {
        if (metodo === 0) return datos;
        if (metodo === 8) return new Response(datos.stream().pipeThrough(new DecompressionStream('deflate-raw'))).blob();
        throw new Error('Método de compresión no soportado');
      };
      const ruta = prefijo ? `${prefijo}/${nombre}` : nombre;
      await onEntrada({ ruta, tam: usize, fp: `${hex(crc)}:${usize}`, leerBlob });
      n++;
    }
    pos = fin;
  }
  return n;
}

// Para una carpeta seleccionada (input con webkitdirectory) en vez de un ZIP.
// Se calcula el mismo CRC-32 que guarda el ZIP, para que un archivo cargado desde
// carpeta o desde ZIP tenga la misma huella y no se cuente dos veces.
const TABLA = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

export async function huellaArchivo(file) {
  let crc = 0xffffffff;
  const PARTE = 8 * 1024 * 1024;
  for (let pos = 0; pos < file.size; pos += PARTE) {
    const b = new Uint8Array(await file.slice(pos, pos + PARTE).arrayBuffer());
    for (let i = 0; i < b.length; i++) crc = TABLA[(crc ^ b[i]) & 0xff] ^ (crc >>> 8);
  }
  return `${hex(crc ^ 0xffffffff)}:${file.size}`;
}
