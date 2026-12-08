// Estados de auditoría, confianza, duplicados y precedencia de las decisiones humanas.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { evaluarPagina, relacionesDuplicado, totalAuditado, resumenAuditoria, confianzaPagina } from '../../src/lib/auditoria.js';

const pag = (o) => ({ i: 1, filas: 10, filasA: 10, filasB: 10, coinciden: true, tabla: true, revisar: false, motivos: [], filasImpresas: 17, blanco: 0.9, calidad: 1, filasDudosas: 0, filasSoloFirma: 0, filasNoLeidas: 0, h: '1'.repeat(64), huella: 'LLLLLLLLLLVVVVVVV', ...o });
const rec = (fp, paginas, clas = { sub: '8.1', fecha: '2026-07-01' }) => ({ fp, nombre: fp + '.pdf', paths: [fp], clas, conteo: { paginas } });

test('página limpia: verificada automáticamente', () => {
  const p = pag(); const e = evaluarPagina(rec('a', [p]), p);
  assert.equal(e.estado, 'verificada'); assert.equal(e.final, 10); assert.ok(e.confianza >= 0.85);
});
test('los dos métodos coinciden pero hay filas no leídas: parcial, no verificada', () => {
  const p = pag({ filasNoLeidas: 2, revisar: true, motivos: ['noLeidas'] });
  assert.equal(evaluarPagina(rec('a', [p]), p).estado, 'parcial');
});
test('coinciden pero hay una fila dudosa: pendiente', () => {
  const p = pag({ filasDudosas: 1 });
  assert.equal(evaluarPagina(rec('a', [p]), p).estado, 'pendiente');
});
test('firma sin nombre: pendiente', () => {
  const p = pag({ filasSoloFirma: 1, revisar: true, motivos: ['firmas'] });
  assert.equal(evaluarPagina(rec('a', [p]), p).estado, 'pendiente');
});
test('imagen de baja calidad: no se verifica aunque coincidan', () => {
  const p = pag({ calidad: 0.5 });
  assert.equal(evaluarPagina(rec('a', [p]), p).estado, 'pendiente');
  assert.ok(confianzaPagina(p) < 0.85);
});
test('registro de recepción: nunca se verifica solo', () => {
  const p = pag({ formato: 'registro' });
  assert.equal(evaluarPagina(rec('a', [p]), p).estado, 'pendiente');
});
test('más filas que las impresas: confianza 0', () => {
  assert.equal(confianzaPagina(pag({ filas: 20, filasA: 20, filasB: 20, filasImpresas: 17 })), 0);
});
test('error de procesamiento: estado error y no suma', () => {
  const p = { i: 2, error: 'PDF dañado', filas: 0 };
  const r = rec('a', [pag(), p]);
  assert.equal(evaluarPagina(r, p).estado, 'error');
  assert.equal(totalAuditado(r, new Map()), 10);
});
test('foto: sin lista', () => {
  const p = { i: 1, filas: 0, foto: true, tabla: false, blanco: 0.3 };
  assert.equal(evaluarPagina(rec('a', [p]), p).estado, 'sinLista');
});
test('página blanca sin tabla en un archivo sin listas: no verificable', () => {
  const p = { i: 1, filas: 0, tabla: false, blanco: 0.9 };
  assert.equal(evaluarPagina(rec('a', [p]), p).estado, 'noVerificable');
});
test('revisión humana manda y queda como revisada', () => {
  const p = pag({ coinciden: false, filasB: 12, revision: { valor: 11, fecha: '2026-12-07T10:00:00Z' } });
  const e = evaluarPagina(rec('a', [p]), p);
  assert.equal(e.estado, 'revisada'); assert.equal(e.final, 11);
});
test('compatibilidad: el campo antiguo "corregido" se respeta', () => {
  const p = pag({ corregido: 9 });
  assert.equal(evaluarPagina(rec('a', [p]), p).final, 9);
});

test('duplicado confirmado por huella criptográfica: se conserva y no suma', () => {
  const a = rec('a', [pag({ hc: 'abc' })]);
  const b = rec('b', [pag({ hc: 'abc' })]);
  const rel = relacionesDuplicado([a, b]);
  assert.equal(rel.get('b#1').tipo, 'confirmado');
  assert.equal(evaluarPagina(b, b.conteo.paginas[0], rel).estado, 'duplicado');
  assert.equal(totalAuditado(a, rel) + totalAuditado(b, rel), 10);
});
test('parecida (huella perceptual y mismas filas) en la misma jornada: posible duplicado, pendiente', () => {
  const a = rec('a', [pag({ hc: 'x1' })]);
  const b = rec('b', [pag({ hc: 'x2', h: '1'.repeat(60) + '0000' })]);
  const rel = relacionesDuplicado([a, b]);
  assert.equal(rel.get('b#1').tipo, 'probable');
  const e = evaluarPagina(b, b.conteo.paginas[0], rel);
  assert.equal(e.estado, 'posibleDuplicado'); assert.equal(e.final, 0); assert.equal(e.leidas, 10);
});
test('mismo aspecto pero distintas filas llenas: NO es duplicado', () => {
  const a = rec('a', [pag({ hc: 'x1' })]);
  const b = rec('b', [pag({ hc: 'x2', huella: 'LLLLLLLLLVLVVVVVV' })]);
  assert.equal(relacionesDuplicado([a, b]).has('b#1'), false);
});
test('distinta fecha: no se compara (no es duplicado)', () => {
  const a = rec('a', [pag({ hc: 'x1' })]);
  const b = rec('b', [pag({ hc: 'x2' })], { sub: '8.1', fecha: '2026-07-02' });
  assert.equal(relacionesDuplicado([a, b]).has('b#1'), false);
});
test('una persona dice "no es la misma hoja": vuelve a sumar', () => {
  const a = rec('a', [pag({ hc: 'x1' })]);
  const b = rec('b', [pag({ hc: 'x2', decisionDuplicado: 'no' })]);
  const rel = relacionesDuplicado([a, b]);
  assert.equal(evaluarPagina(b, b.conteo.paginas[0], rel).estado, 'verificada');
});
test('una corrección de conteo NO anula un duplicado confirmado', () => {
  const a = rec('a', [pag({ hc: 'h' })]);
  const b = rec('b', [pag({ hc: 'h', revision: { valor: 10, fecha: 'x' } })]);
  const rel = relacionesDuplicado([a, b]);
  assert.equal(evaluarPagina(b, b.conteo.paginas[0], rel).final, 0);
});
test('resumen: verificadas, provisionales y a revisar', () => {
  const r = rec('a', [pag(), pag({ i: 2, coinciden: false, filasB: 12 }), pag({ i: 3, revision: { valor: 4, fecha: 'x' } })]);
  const s = resumenAuditoria([r], new Map());
  assert.equal(s.porEstado.verificada.paginas, 1);
  assert.equal(s.porEstado.revisada.paginas, 1);
  assert.equal(s.aRevisar, 1);
  assert.equal(s.total, 24);
  assert.equal(s.filasVerificadas, 14);
  assert.equal(s.filasProvisionales, 10);
});
