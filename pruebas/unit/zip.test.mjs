// Lectura de ZIP: anidados, rutas inseguras, límites de profundidad y de compresión, ZIP truncados.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ZipWriter, BlobWriter, TextReader, BlobReader, configure } from '@zip.js/zip.js';
import { recorrerZip, motivoRechazo, LIMITES } from '../../src/lib/zipread.js';

configure({ useWebWorkers: false });
async function zip(entradas) {
  const w = new ZipWriter(new BlobWriter('application/zip'));
  for (const [nombre, contenido] of entradas) await w.add(nombre, contenido instanceof Blob ? new BlobReader(contenido) : new TextReader(contenido));
  return w.close();
}
async function listar(blob) {
  const vistos = [];
  const r = await recorrerZip(blob, '', async (e) => { vistos.push(e); });
  return { vistos, avisos: r.avisos };
}

test('ZIP con ZIP adentro: se leen los archivos internos con su ruta', async () => {
  const interno = await zip([['b/lista.pdf', 'PDF2']]);
  const { vistos } = await listar(await zip([['a/acta.pdf', 'PDF1'], ['sub/interno.zip', interno]]));
  assert.deepEqual(vistos.map((v) => v.ruta).sort(), ['a/acta.pdf', 'sub/interno/b/lista.pdf']);
});
test('mismo archivo en dos carpetas: misma huella (se cuenta una vez)', async () => {
  const { vistos } = await listar(await zip([['PB2/x.pdf', 'IGUAL'], ['E1/y.pdf', 'IGUAL']]));
  assert.equal(vistos[0].fp, vistos[1].fp);
});
test('rutas inseguras se ignoran con aviso', async () => {
  const { vistos, avisos } = await listar(await zip([['../fuera.pdf', 'X'], ['ok.pdf', 'Y']]));
  assert.deepEqual(vistos.map((v) => v.ruta), ['ok.pdf']);
  assert.ok(avisos.some((a) => /ruta insegura/.test(a)));
});
test(`anidamiento de más de ${LIMITES.profundidad} niveles se corta`, async () => {
  let z = await zip([['hondo.pdf', 'X']]);
  for (let i = 0; i < LIMITES.profundidad + 1; i++) z = await zip([[`n${i}.zip`, z]]);
  const { vistos, avisos } = await listar(z);
  assert.equal(vistos.length, 0);
  assert.ok(avisos.some((a) => /demasiado profundo/.test(a)));
});
test('ZIP bomb: compresión sospechosa o tamaño excesivo se rechaza', () => {
  assert.match(motivoRechazo('a.pdf', 300 * 1048576, 1048576), /sospechosa/);
  assert.match(motivoRechazo('a.pdf', 700 * 1048576, 600 * 1048576), /demasiado grande/);
  assert.equal(motivoRechazo('a.pdf', 20 * 1048576, 18 * 1048576), null);
});
test('ZIP truncado: se recuperan los archivos completos', async () => {
  const z = await zip([['uno.pdf', 'A'.repeat(5000)], ['dos.pdf', 'B'.repeat(5000)]]);
  const cortado = z.slice(0, z.size - 120); // sin directorio central
  const { vistos, avisos } = await listar(cortado);
  assert.ok(vistos.length >= 1, 'recupera al menos un archivo');
  assert.ok(avisos.some((a) => /incompleto|recuperados/.test(a)));
  const txt = await (await vistos[0].leerBlob()).text();
  assert.ok(/^A+$/.test(txt));
});
