// Arma en el navegador un ZIP con los soportes elegidos, renombrados por sector,
// subcomponente, tema, fecha y tipo de documento. Incluye un índice CSV con la ruta original.
import { ZipWriter, BlobWriter, BlobReader, TextReader } from '@zip.js/zip.js';
import { lectorDe } from './procesar.js';
import { nombreSoporte, nombreZip, NOMBRE_SUB } from './soportes.js';
import { fechaFinal } from './modelo.js';

export const disponibles = (lista) => lista.filter((r) => lectorDe(r.fp));

const csv = (filas) => '﻿' + filas.map((f) => f.map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`).join(';')).join('\r\n');

export async function descargarSoportes(lista, filtro, { onProgreso, cancelado } = {}) {
  const usar = disponibles(lista).sort((a, b) => (a.clas.sub || '9').localeCompare(b.clas.sub || '9') || a.paths[0].localeCompare(b.paths[0]));
  const zip = new ZipWriter(new BlobWriter('application/zip'), { level: 0, bufferedWrite: false, useWebWorkers: false });
  const usados = new Set();
  const indice = [['Archivo en el ZIP', 'Subcomponente', 'Tema', 'Sector', 'Fecha', 'Tipo', 'Ruta original en el consorcio']];
  let hechos = 0;
  for (const r of usar) {
    if (cancelado?.()) break;
    const { carpeta, nombre } = nombreSoporte(r, usados);
    const blob = await lectorDe(r.fp)();
    await zip.add(`${carpeta}/${nombre}`, new BlobReader(blob), { level: 0 });
    indice.push([`${carpeta}/${nombre}`, r.clas.sub ? `${r.clas.sub} ${NOMBRE_SUB[r.clas.sub]}` : '', r.clas.tema, r.clas.sectores.join(' + '), fechaFinal(r) || r.clas.mes || '', r.clas.rol, r.paths.join(' | ')]);
    onProgreso?.({ hechos: ++hechos, total: usar.length, actual: nombre });
  }
  await zip.add('Indice de soportes.csv', new TextReader(csv(indice)));
  const salida = await zip.close();
  const url = URL.createObjectURL(salida);
  const a = document.createElement('a');
  a.href = url;
  a.download = nombreZip(filtro);
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
  return { hechos, total: usar.length, omitidos: lista.length - usar.length };
}
