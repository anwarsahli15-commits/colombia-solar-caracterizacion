// Controles de integridad y reconciliación de totales. Recalculan cada cifra por un camino
// independiente del tablero y comparan: si algo no cuadra, se muestra, no se esconde.
import { construirModelo, totalConteo, fechaFinal } from './modelo.js';
import { relacionesDuplicado, evaluarPagina, valorHumano } from './auditoria.js';
import { ROLES_EVIDENCIA } from './classify.js';

const suma = (l, f) => l.reduce((n, x) => n + f(x), 0);

export function controlesIntegridad(registros, filtro = 'Todos', mes = 'Todos') {
  const recs = registros.filter((r) => r.clas && r.clas.rol !== 'basura');
  const m = construirModelo(recs, filtro, mes);
  const rel = relacionesDuplicado(recs, fechaFinal);
  const c = [];
  const add = (id, nombre, ok, detalle) => c.push({ id, nombre, ok: !!ok, detalle });

  // 1. Subcomponentes suman el total.
  const porSub = suma(Object.values(m.porSub), (x) => x.asistencias);
  add('subs', 'Los subcomponentes suman el total', porSub === m.total.asistencias, `${porSub} frente a ${m.total.asistencias}`);

  // 2. Cada jornada es la suma de sus archivos (recalculado aparte).
  const malas = m.eventos.filter((ev) => {
    const esperado = suma(ev.archivos, (r) => (r.lectura?.paginas ? 0 : r.manual ? r.manual.registros : r.conteo && !r.conteo.error ? totalConteo(r, rel) : 0));
    return !ev.lectura && !ev.archivos.some((r) => r.lectura?.paginas) && esperado !== ev.registros;
  });
  add('jornadas', 'Cada jornada suma exactamente sus listas', !malas.length, malas.length ? `${malas.length} jornada(s) no cuadran: ${malas.slice(0, 3).map((e) => `${e.tema} ${e.fecha || ''}`).join('; ')}` : `${m.eventos.length} jornadas revisadas`);

  // 3. Ningún archivo se cuenta en dos jornadas.
  const vistos = new Map();
  let dobles = 0;
  for (const ev of m.todosEventos) for (const r of ev.archivos) { if (vistos.has(r.fp)) dobles++; vistos.set(r.fp, ev.key); }
  add('unicos', 'Ningún archivo ni página se cuenta dos veces', dobles === 0, dobles ? `${dobles} archivo(s) en dos jornadas` : `${vistos.size} archivos, cada uno en una sola jornada`);

  // 4. Los duplicados no suman.
  let sumanDup = 0;
  for (const r of recs) for (const p of r.conteo?.paginas || []) {
    if (!rel.has(`${r.fp}#${p.i}`) || p.decisionDuplicado === 'no') continue;
    const e = evaluarPagina(r, p, rel);
    if (e && e.final > 0) sumanDup++;
  }
  add('duplicados', 'Las hojas duplicadas no se suman', sumanDup === 0, sumanDup ? `${sumanDup} hoja(s) duplicada(s) sumando` : `${rel.size} hoja(s) duplicada(s) o posibles, ninguna suma`);

  // 5. Los errores no se convierten en ceros: quedan como pendientes visibles.
  const conError = recs.filter((r) => ROLES_EVIDENCIA.has(r.clas.rol) && r.conteo?.error);
  const ocultos = conError.filter((r) => !m.todosEventos.some((ev) => ev.archivos.includes(r) && ev.pendientes > 0));
  const pagErr = suma(recs, (r) => (r.conteo?.paginas || []).filter((p) => p.error).length);
  add('errores', 'Los errores quedan pendientes, no como cero', !ocultos.length, `${conError.length} archivo(s) y ${pagErr} página(s) con error${ocultos.length ? `; ${ocultos.length} sin marcar como pendientes` : ', todos marcados como pendientes'}`);

  // 6. Correcciones humanas respetadas.
  let ignoradas = 0, corregidas = 0;
  for (const r of recs) for (const p of r.conteo?.paginas || []) {
    const v = valorHumano(p);
    if (v === null) continue;
    corregidas++;
    const e = evaluarPagina(r, p, rel);
    const esDup = e?.estado === 'duplicado' || e?.estado === 'posibleDuplicado';
    if (e && !esDup && e.final !== v) ignoradas++;
  }
  add('correcciones', 'Las correcciones humanas se respetan', ignoradas === 0, `${corregidas} página(s) corregidas${ignoradas ? `, ${ignoradas} ignoradas` : ''}`);

  // 7. Los meses suman lo mismo que las jornadas del sector (todos los meses).
  const delSector = construirModelo(recs, filtro, 'Todos');
  const porMes = suma(delSector.meses, (x) => x.asist.total);
  add('meses', 'Los meses suman el total del periodo', porMes === delSector.total.asistencias, `${porMes} frente a ${delSector.total.asistencias}`);

  // 8. Sectores: una jornada conjunta suma en cada sector y una vez en el total.
  const todo = construirModelo(recs, 'Todos', mes);
  const conjuntas = todo.eventos.filter((e) => e.sectores.length > 1);
  const esperadoSectores = todo.total.asistencias + suma(conjuntas, (e) => (e.sectores.length - 1) * e.asistencias);
  const porSectores = suma(todo.sectores, (s) => s.asist.total);
  add('sectores', 'Las jornadas conjuntas se cuentan bien por sector', porSectores === esperadoSectores, `${porSectores} en sectores = ${todo.total.asistencias} del total + ${porSectores - todo.total.asistencias} de ${conjuntas.length} jornada(s) conjunta(s)`);

  // 9. Lo exportado coincide con lo mostrado.
  const general = construirModelo(recs, 'Todos', 'Todos');
  const exportado = suma(general.todosEventos.filter((e) => e.modalidad !== 'interna'), (e) => e.asistencias);
  add('export', 'Lo exportado coincide con el tablero', exportado === general.total.asistencias, `CSV de jornadas ${exportado}, tablero ${general.total.asistencias}`);

  return { controles: c, ok: c.every((x) => x.ok) };
}
