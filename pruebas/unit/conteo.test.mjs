// Regresión del motor de conteo con planillas sintéticas (sin datos personales).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PNG } from 'pngjs';
import { contarFilasPagina } from '../../src/lib/conteo.js';
import { evaluarPagina } from '../../src/lib/auditoria.js';

const DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'sinteticas');
const { casos } = JSON.parse(fs.readFileSync(path.join(DIR, 'casos.json'), 'utf8'));
const contar = (f) => { const p = PNG.sync.read(fs.readFileSync(path.join(DIR, f))); return contarFilasPagina({ data: p.data, width: p.width, height: p.height }); };
const comoPagina = (r) => ({ i: 1, filas: r.filas, filasA: r.filasA, filasB: r.filasB, coinciden: r.coinciden, tabla: !!r.tabla, estimado: !!r.estimado, revisar: !!r.revisar, motivos: r.motivos || [], dosTablas: !!r.dosTablas, foto: !!r.foto, filasImpresas: r.filasImpresas || 0, blanco: r.blanco, calidad: r.calidad, filasDudosas: r.filasDudosas || 0, filasSoloFirma: r.filasSoloFirma || 0, filasNoLeidas: r.filasNoLeidas || 0 });

for (const c of casos) {
  test(`sintética ${c.archivo}`, () => {
    const r = contar(c.archivo);
    const e = evaluarPagina({ fp: 'x', conteo: { paginas: [comoPagina(r)] } }, comoPagina(r));
    if (c.foto) { assert.equal(r.foto, true); assert.equal(e.estado, 'sinLista'); return; }
    if (c.filas === 0) { assert.equal(r.filas, 0); return; }
    if (c.archivo.startsWith('ruido')) {
      // Escaneo granulado: el método B falla; lo que se exige es que la página NO quede verificada.
      assert.notEqual(e.estado, 'verificada');
      assert.ok(r.calidad < 0.8, `calidad ${r.calidad}`);
      return;
    }
    assert.equal(r.filas, c.filas, `filas de ${c.archivo}`);
    if (c.soloFirma) { assert.equal(r.filasSoloFirma, c.soloFirma); }
    if (c.verificable === true) assert.equal(e.estado, 'verificada');
    if (c.verificable === false) assert.notEqual(e.estado, 'verificada');
  });
}
