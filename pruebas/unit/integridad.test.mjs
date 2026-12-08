// Controles de integridad sobre registros sintéticos: jornadas, sectores, errores y duplicados.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { controlesIntegridad } from '../../src/lib/integridad.js';
import { construirModelo } from '../../src/lib/modelo.js';
import { classify } from '../../src/lib/classify.js';

const pag = (i, filas, o = {}) => ({ i, filas, filasA: filas, filasB: filas, coinciden: true, tabla: true, revisar: false, motivos: [], filasImpresas: 28, blanco: 0.9, calidad: 1, h: String(i).repeat(64).slice(0, 64), huella: 'L'.repeat(filas), hc: `${i}-${filas}-${Math.random()}`, ...o });
function rec(ruta, paginas, extra = {}) {
  const c = classify(ruta);
  return { fp: ruta, paths: [ruta], nombre: c.nombre, clas: c, conteo: { v: 7, paginas }, ...extra };
}
const R = [
  rec('Parques de Bolivar 2 PB2/ACTA TALLER DE INQUIETUDES/1. ACTA TALLER DE INQUIETUDES 8.1.1 PB2 20 junio 2026.pdf', [{ i: 1, texto: true, filas: 0 }, pag(2, 16), pag(3, 17)]),
  rec('Etapa 1/ACTA DE MESA DE AYUDA/2. ACTA TU MESA DE AYUDA 8.3.2 - 8.1.1 Etapa 1 - 01 JULIO 2026.pdf', [pag(2, 20)]),
  rec('Mukura/ACTA PRESENTACION DEL PROGRAMA/3. ACTA PRESENTACION DEL PROGRAMA 8.1.1 Mukura 27 junio 2026.pdf', [pag(2, 17), pag(3, 17, { hc: 'igual' }), pag(4, 17, { hc: 'igual' })]),
  rec('Etapa 1/ACTA DE CIERRE DE BRECHAS/3. ACTA CIERRE DE BRECHAS 8.1.1 Parques de Bolivar 2 y Etapa 1 - 24 junio 2026.pdf', [pag(2, 14)]),
  rec('Parques de Bolivar 2 PB2/ACTA MESA DE AYUDA/ACTA MESA DE AYUDA 10 JULIO 2026.pdf', [], { conteo: { v: 7, error: 'PDF dañado', paginas: [] } }),
];

test('todos los controles cumplen en un conjunto consistente', () => {
  const { controles, ok } = controlesIntegridad(R);
  assert.ok(ok, JSON.stringify(controles.filter((c) => !c.ok)));
});
test('la página duplicada no suma: Mukura cuenta 34, no 51', () => {
  const m = construirModelo(R, 'Mukura', 'Todos');
  assert.equal(m.total.asistencias, 34);
});
test('un archivo con error queda pendiente, no como cero escondido', () => {
  const m = construirModelo(R, 'Todos', 'Todos');
  assert.ok(m.eventos.some((e) => e.pendientes > 0));
  assert.ok(m.alertas.some((a) => a.tipo === 'Error de procesamiento'));
});
test('jornada conjunta: suma en cada sector y una vez en el total', () => {
  const m = construirModelo(R, 'Todos', 'Todos');
  const conj = m.eventos.find((e) => e.sectores.length > 1);
  assert.ok(conj, 'hay una jornada conjunta');
  const enSectores = m.sectores.reduce((n, s) => n + s.asist.total, 0);
  assert.equal(enSectores, m.total.asistencias + conj.asistencias * (conj.sectores.length - 1));
});
test('una corrección humana cambia el total y se respeta', () => {
  const R2 = R.map((r) => ({ ...r, conteo: { ...r.conteo, paginas: r.conteo.paginas.map((p) => (r === R[1] && p.i === 2 ? { ...p, revision: { valor: 19, fecha: 'x' } } : p)) } }));
  const antes = construirModelo(R, 'Todos', 'Todos').total.asistencias;
  const despues = construirModelo(R2, 'Todos', 'Todos').total.asistencias;
  assert.equal(antes - despues, 1);
  assert.ok(controlesIntegridad(R2).ok);
});
