// Convierte los registros guardados (archivos clasificados + páginas leídas) en los
// indicadores del tablero. Todo se recalcula desde cero: así nada se cuenta dos veces.
import { relacionesDuplicado, totalAuditado, evaluarPagina, A_REVISAR, CUENTAN } from './auditoria.js';
import { ROLES_EVIDENCIA, eventKey, norm, SUBS } from './classify.js';

export const TEMAS_CAP = [
  ['principios', 'Principios de la energía'],
  ['componentes', 'Componentes del sistema'],
  ['riesgos', 'Riesgos eléctricos y protocolos'],
  ['uso_eficiente', 'Uso eficiente de la energía'],
];

export const ORDEN_SECTORES = ['PB1', 'PB2', 'Etapa 1', 'Mukura', '7 de Abril', 'VSP general', 'Consorcio', 'Sin sector'];

export function clavePersona(f) {
  const doc = (f.documento || '').replace(/\D/g, '');
  if (doc.length >= 5 && !(f.documento || '').includes('?')) return 'D' + doc;
  const n = norm(f.nombre || '').replace(/[^A-Z ]/g, '').trim();
  if (n.split(' ').length >= 2) return 'N' + n;
  return null;
}

// "Casa 104", "CS 77", "Mz 3 casa 12", "#77" → identificador de casa dentro del sector.
export function claveCasa(texto, sector) {
  if (!texto) return null;
  const t = norm(texto).replace(/[.,]/g, ' ').replace(/\s+/g, ' ').trim();
  // Dirección de calle (7 de Abril y otros barrios): la dirección completa es la casa.
  if (/\b(CALLE|CLL|CL|CARRERA|CRA|KR|CR|DIAGONAL|DG|TRANSVERSAL|TV|AVENIDA|AV)\b/.test(t)) return `${sector}:DIR ${t.replace(/\s*(#|NO)\s*/g, ' # ')}`;
  let m = t.match(/\b(?:MZ|MANZANA)\s*([A-Z0-9]+)\D+?(?:CASA|CS|C|LOTE|LT)\s*#?\s*(\d+[A-Z]?)\b/);
  if (m) return `${sector}:M${m[1]}-${m[2]}`;
  m = t.match(/\b(?:CASA|CS|CAS|LOTE|LT|NO|N)\s*#?\s*(\d{1,4}[A-Z]?)\b/) || t.match(/#\s*(\d{1,4}[A-Z]?)\b/);
  if (m) return `${sector}:${m[1].replace(/^0+/, '')}`;
  m = t.match(/^\s*(\d{1,4}[A-Z]?)\s*$/);
  if (m) return `${sector}:${m[1].replace(/^0+/, '')}`;
  return null; // dirección de calle u otro texto: no se puede asegurar la casa
}

const nuevoAgregado = () => ({ jornadas: 0, registros: 0, asistencias: 0, personas: new Set(), casas: new Set(), pendientes: 0, archivos: 0, filasVerificadas: 0, filasProvisionales: 0, paginasError: 0, filasEnDuda: 0 });
function sumar(a, ev) {
  a.jornadas += 1;
  a.registros += ev.registros;
  a.asistencias += ev.asistencias;
  for (const p of ev.personas) a.personas.add(p);
  for (const c of ev.casas.keys()) a.casas.add(c);
  if (ev.pendientes) a.pendientes += 1;
  a.archivos += ev.archivos.length;
  a.filasVerificadas += ev.filasVerificadas || 0;
  a.filasProvisionales += ev.filasProvisionales || 0;
  a.paginasError += ev.paginasError || 0;
  a.filasEnDuda += ev.filasEnDuda || 0;
}
const cerrar = (a) => ({ ...a, personas: a.personas.size, casas: a.casas.size });

// Encuesta iconográfica: una hoja por persona encuestada, no una tabla de asistencia.
const esEncuesta = (r) => /Encuesta iconogr/i.test(r.clas.tema);
// Asistentes de un archivo según la auditoría automática (o páginas, en la encuesta iconográfica).
export function totalConteo(r, repetidas) {
  if (!r.conteo) return 0;
  if (esEncuesta(r)) return (r.conteo.paginas || []).filter((p) => !p.texto && !p.error && !repetidas?.has(`${r.fp}#${p.i}`) && (p.blanco ?? 1) > 0.45).length;
  return totalAuditado(r, repetidas);
}

export function fechaFinal(r) {
  return r.lectura?.fechaContenido || r.conteo?.fechaContenido || r.clas.fecha || null;
}

export function mesDe(r) {
  return fechaFinal(r)?.slice(0, 7) || r.clas.mes || null;
}

// Planillas casa a casa diligenciadas por parejas de temas (Principios + Componentes y
// Riesgos + Uso eficiente): las mismas personas firman dos planillas el mismo día (guía 5.4).
export const DIAS_PAREJAS = ['PB1|2026-09-08', 'PB1|2026-09-09', 'PB1|2026-09-10', 'PB1|2026-09-15', 'PB2|2026-09-09'];

export function construirModelo(registros, filtro = 'Todos', filtroMes = 'Todos') {
  const recs = registros.filter((r) => r.clas && r.clas.rol !== 'basura');
  const alertas = [];
  const supuestos = new Set();
  const enSector = (sectores) => filtro === 'Todos' || sectores.includes(filtro);
  const enMes = (mes) => filtroMes === 'Todos' || (filtroMes === 'sin fecha' ? !mes : mes === filtroMes);
  const enFiltro = (sectores, mes) => enSector(sectores) && enMes(mes);
  const repetidas = relacionesDuplicado(recs, fechaFinal); // hojas iguales o casi iguales (duplicados)

  // 1. Jornadas (eventos) a partir de las evidencias de ejecución.
  const eventos = new Map();
  for (const r of recs) {
    const c = r.clas;
    if (!ROLES_EVIDENCIA.has(c.rol) || !c.sub) continue;
    const fecha = fechaFinal(r);
    const k = eventKey({ ...c, fecha });
    if (!eventos.has(k)) {
      eventos.set(k, {
        key: k, sub: c.sub, tema: c.tema, codigo: c.codigo, modalidad: c.modalidad, sectores: [...c.sectores],
        fecha, mes: fecha ? fecha.slice(0, 7) : c.mes || null, etiquetas: new Set(c.etiquetas), archivos: [],
        registros: 0, asistencias: 0, personas: new Set(), casas: new Map(), filas: [], pendientes: 0, manual: 0, auto: 0, duplicados: [],
      });
    }
    const ev = eventos.get(k);
    ev.archivos.push(r);
    c.etiquetas.forEach((e) => ev.etiquetas.add(e));
    const fc = r.lectura?.fechaContenido || r.conteo?.fechaContenido;
    if (fc && c.fecha && fc !== c.fecha) {
      alertas.push({ tipo: 'Fecha', texto: `${r.nombre}: el contenido dice ${fc} y la carpeta o el nombre ${c.fecha}. Manda el contenido.`, sectores: c.sectores });
    }
  }

  // 2. Asistencia de cada jornada.
  // Casa a casa: una casa (o persona) se capacita una sola vez, porque cada visita cubre los 4 temas.
  // Se recorren las jornadas por fecha para saber cuál fue la primera visita.
  const casasVisitadas = new Map(); // clave casa -> jornada
  const personasCasa = new Map(); // clave persona -> jornada
  const ordenados = [...eventos.values()].sort((x, y) => (x.fecha || '9').localeCompare(y.fecha || '9'));
  for (const ev of ordenados) {
    const vistos = new Map();
    ev.repetidas = []; // misma persona dos veces en la misma jornada
    ev.yaCapacitadas = []; // casa a casa: casa o persona ya capacitada en otra jornada
    ev.sinNumero = 0;
    ev.anonimas = 0;
    const sector = ev.sectores[0];
    for (const r of ev.archivos) {
      if (r.lectura?.paginas) {
        for (const p of r.lectura.paginas) {
          if (p.fuente === 'duplicada' || p.fuente === 'error') continue;
          if (p.tipo === 'evaluacion' || p.tipo === 'foto') continue;
          let temas = TEMAS_CAP.filter(([k]) => p.temas?.[k]).map(([k]) => k);
          if (ev.modalidad === 'casa' && temas.length === 0) {
            temas = TEMAS_CAP.map(([k]) => k);
            supuestos.add('Planillas casa a casa sin temas legibles: se asumen los 4 temas (regla de la guía, sección 6.2).');
          }
          (p.filas || []).forEach((f, j) => {
            ev.registros += 1;
            const kp = clavePersona(f);
            const pagina = `${r.fp}#${p.i}`;
            const fila = { nombre: f.nombre, documento: f.documento, casa: f.casa, telefono: f.telefono, temas, archivo: r.nombre, pagina: p.i, fp: r.fp, j };
            if (kp && vistos.has(kp)) {
              const previo = vistos.get(kp);
              // Planillas por parejas (casa a casa): la misma persona en otra planilla del mismo día completa temas.
              if (ev.modalidad === 'casa' && previo.pagina !== pagina) {
                if (previo.kc && ev.casas.has(previo.kc)) temas.forEach((t) => ev.casas.get(previo.kc).temas.add(t));
                ev.filas.push({ ...fila, estado: 'otra planilla del mismo día' });
              } else {
                ev.repetidas.push(f.nombre || f.documento);
                ev.filas.push({ ...fila, estado: 'repetida en la misma lista' });
              }
              return;
            }
            const info = { pagina, kc: null };
            if (kp) vistos.set(kp, info);
            let cuenta = true;
            if (ev.modalidad === 'casa') {
              const corregida = r.casasCorregidas?.[`${p.i}-${j}`];
              const texto = corregida ?? f.casa;
              let kc = claveCasa(texto, sector);
              const sinNumero = !kc;
              if (!kc) kc = `${sector}:SIN:${kp || `${pagina}#${j}`}`;
              info.kc = kc;
              const previa = casasVisitadas.get(kc) || (kp && personasCasa.get(kp));
              if (previa && previa !== ev.key) {
                ev.yaCapacitadas.push(`${f.nombre || f.documento || 'sin nombre'}${sinNumero ? '' : ` (casa ${kc.split(':')[1]})`}`);
                ev.filas.push({ ...fila, estado: 'casa ya capacitada en otra jornada' });
                return;
              }
              casasVisitadas.set(kc, ev.key);
              if (kp) personasCasa.set(kp, ev.key);
              if (!ev.casas.has(kc)) ev.casas.set(kc, { temas: new Set(), personas: new Set(), texto, sinNumero, refs: [] });
              const casa = ev.casas.get(kc);
              temas.forEach((t) => casa.temas.add(t));
              if (f.nombre) casa.personas.add(f.nombre);
              if (sinNumero) { ev.sinNumero += 1; casa.refs.push({ fp: r.fp, pagina: p.i, j, nombre: f.nombre, documento: f.documento, archivo: r.nombre }); }
            } else {
              const kc = claveCasa(f.casa, sector);
              if (kc) {
                if (!ev.casas.has(kc)) ev.casas.set(kc, { temas: new Set(), personas: new Set(), texto: f.casa, refs: [] });
                if (f.nombre) ev.casas.get(kc).personas.add(f.nombre);
              }
            }
            if (cuenta) { if (kp) ev.personas.add(kp); else ev.anonimas += 1; }
            ev.filas.push(fila);
          });
        }
      } else if (r.manual?.registros >= 0 && r.manual.registros !== undefined) {
        ev.registros += r.manual.registros;
        ev.manual += r.manual.registros;
      } else if (r.conteo && !r.conteo.error) {
        const n = totalConteo(r, repetidas);
        ev.registros += n;
        ev.auto += n;
        // Trazabilidad: cuánto de lo contado está verificado y cuánto es provisional.
        if (!esEncuesta(r)) for (const p of r.conteo.paginas || []) {
          const e = evaluarPagina(r, p, repetidas);
          if (!e) continue;
          if (e.estado === 'verificada' || e.estado === 'revisada') ev.filasVerificadas = (ev.filasVerificadas || 0) + e.final;
          else if (CUENTAN.has(e.estado)) ev.filasProvisionales = (ev.filasProvisionales || 0) + e.final;
          if (e.estado === 'error') ev.paginasError = (ev.paginasError || 0) + 1;
          if (e.estado === 'posibleDuplicado') ev.filasEnDuda = (ev.filasEnDuda || 0) + e.leidas;
        }
      } else if (/\.pdf$/i.test(r.nombre)) {
        ev.pendientes += 1;
      }
    }
    // Conteo automático en días de planillas por parejas: cada persona aparece dos veces.
    ev.pareja = ev.modalidad === 'casa' && DIAS_PAREJAS.includes(`${ev.sectores[0]}|${ev.fecha}`);
    const autoAjustado = ev.pareja ? Math.ceil(ev.auto / 2) : ev.auto;
    if (ev.pareja && ev.auto) supuestos.add(`Días de planillas por parejas de temas (${DIAS_PAREJAS.map((d) => d.replace('|', ' ')).join(', ')}): en el conteo automático las filas se dividen entre 2 porque las mismas personas firman las dos planillas (guía 5.4).`);
    ev.asistencias = ev.personas.size + ev.anonimas + ev.manual + autoAjustado;
    ev.casasEstimadas = ev.modalidad === 'casa' ? ev.manual + autoAjustado : 0;
    ev.leida = ev.pendientes === 0;
    if (ev.repetidas.length) alertas.push({ tipo: 'Repetida en la lista', texto: `${ev.tema} ${ev.fecha || ''} (${ev.sectores.join(' + ')}): ${ev.repetidas.length} persona(s) aparecen dos veces en la misma lista; se cuentan una vez (${ev.repetidas.slice(0, 4).join(', ')}).`, sectores: ev.sectores });
    if (ev.yaCapacitadas.length) alertas.push({ tipo: 'Casa ya capacitada', texto: `${ev.tema} ${ev.fecha || ''} (${ev.sectores.join(' + ')}): ${ev.yaCapacitadas.length} registro(s) de casas o personas que ya habían recibido la capacitación casa a casa; no se vuelven a contar (${ev.yaCapacitadas.slice(0, 4).join(', ')}).`, sectores: ev.sectores });
  }

  const lista = [...eventos.values()].sort((a, b) => (a.fecha || '9').localeCompare(b.fecha || '9'));
  const visibles = lista.filter((e) => e.modalidad !== 'interna' && enFiltro(e.sectores, e.mes));
  const delMes = lista.filter((e) => e.modalidad !== 'interna' && enMes(e.mes)); // todos los sectores
  const delSector = lista.filter((e) => e.modalidad !== 'interna' && enSector(e.sectores)); // todos los meses

  // 3. Agregados por subcomponente y por tema.
  const porSub = {};
  const porTema = {};
  const total = nuevoAgregado();
  for (const s of Object.keys(SUBS)) porSub[s] = nuevoAgregado();
  for (const ev of visibles) {
    sumar(total, ev);
    sumar(porSub[ev.sub], ev);
    const kt = `${ev.sub}|${ev.tema}`;
    if (!porTema[kt]) porTema[kt] = { sub: ev.sub, tema: ev.tema, codigo: ev.codigo, modalidad: ev.modalidad, sectores: new Set(), ...nuevoAgregado(), eventos: [] };
    sumar(porTema[kt], ev);
    ev.sectores.forEach((s) => porTema[kt].sectores.add(s));
    porTema[kt].eventos.push(ev);
  }
  const temas = Object.values(porTema).map((t) => ({ ...cerrar(t), sectores: [...t.sectores] }))
    .sort((a, b) => a.sub.localeCompare(b.sub) || b.jornadas - a.jornadas);

  // 4. Jornadas por sector (siempre con todos los sectores, para comparar).
  const porSector = {};
  for (const ev of delMes) {
    for (const s of ev.sectores) {
      if (!porSector[s]) porSector[s] = { sector: s, '8.1': 0, '8.2': 0, '8.3': 0, total: 0, asistencias: 0, personas: new Set(), asist: { '8.1': 0, '8.2': 0, '8.3': 0, total: 0 } };
      porSector[s][ev.sub] += 1;
      porSector[s].asist[ev.sub] += ev.asistencias;
      porSector[s].asist.total += ev.asistencias;
      porSector[s].total += 1;
      porSector[s].asistencias += ev.asistencias;
      ev.personas.forEach((p) => porSector[s].personas.add(p));
    }
  }
  const sectores = Object.values(porSector).map((s) => ({ ...s, personas: s.personas.size }))
    .sort((a, b) => ORDEN_SECTORES.indexOf(a.sector) - ORDEN_SECTORES.indexOf(b.sector));

  // 5. Por mes.
  const porMes = {};
  for (const ev of delSector) {
    const m = ev.mes || 'sin fecha';
    if (!porMes[m]) porMes[m] = { mes: m, '8.1': 0, '8.2': 0, '8.3': 0, total: 0, asist: { mes: m, '8.1': 0, '8.2': 0, '8.3': 0, total: 0 } };
    porMes[m][ev.sub] += 1;
    porMes[m].total += 1;
    porMes[m].asist[ev.sub] += ev.asistencias;
    porMes[m].asist.total += ev.asistencias;
  }
  const meses = Object.values(porMes).sort((a, b) => a.mes.localeCompare(b.mes));

  // 6. Capacitación: casa a casa frente a grupales.
  const casaEv = visibles.filter((e) => e.sub === '8.2' && e.modalidad === 'casa');
  const casasCap = new Map();
  for (const ev of casaEv) {
    for (const [kc, c] of ev.casas) {
      if (!casasCap.has(kc)) casasCap.set(kc, { clave: kc, sector: kc.split(':')[0], casa: c.sinNumero ? 'sin número' : kc.split(':')[1], sinNumero: !!c.sinNumero, refs: [], texto: c.texto, temas: new Set(), fechas: new Set(), personas: new Set() });
      const x = casasCap.get(kc);
      x.refs.push(...(c.refs || []));
      c.temas.forEach((t) => x.temas.add(t));
      if (ev.fecha) x.fechas.add(ev.fecha);
      c.personas.forEach((p) => x.personas.add(p));
    }
  }
  const casasLista = [...casasCap.values()].map((c) => ({ ...c, temas: [...c.temas], fechas: [...c.fechas].sort(), personas: [...c.personas] }))
    .sort((a, b) => a.sector.localeCompare(b.sector) || (parseInt(a.casa.replace(/\D/g, ''), 10) || 0) - (parseInt(b.casa.replace(/\D/g, ''), 10) || 0));
  const casaPorSector = {};
  for (const c of casasLista) {
    if (!casaPorSector[c.sector]) casaPorSector[c.sector] = { sector: c.sector, casas: 0, capacitaciones: 0, completas: 0 };
    casaPorSector[c.sector].casas += 1;
    casaPorSector[c.sector].capacitaciones += c.temas.length;
    if (c.temas.length === 4) casaPorSector[c.sector].completas += 1;
  }
  for (const ev of casaEv) {
    const s = ev.sectores[0];
    if (!casaPorSector[s]) casaPorSector[s] = { sector: s, casas: 0, capacitaciones: 0, completas: 0 };
    casaPorSector[s].jornadas = (casaPorSector[s].jornadas || 0) + 1;
    casaPorSector[s].registros = (casaPorSector[s].registros || 0) + ev.registros;
    casaPorSector[s].pendientes = (casaPorSector[s].pendientes || 0) + (ev.pendientes ? 1 : 0);
    casaPorSector[s].casas += ev.casasEstimadas;
    casaPorSector[s].capacitaciones += 4 * ev.casasEstimadas;
    casaPorSector[s].completas += ev.casasEstimadas;
    casaPorSector[s].asistencias = (casaPorSector[s].asistencias || 0) + ev.asistencias;
  }
  const casaSinCasa = casasLista.filter((c) => c.sinNumero).length;
  if (casaEv.some((e) => e.casasEstimadas)) supuestos.add('Casa a casa sin lectura de nombres: cada fila diligenciada es una casa visitada que recibió los 4 temas (guía 6.2), así que capacitaciones = casas × 4.');
  if (casaSinCasa) alertas.unshift({ tipo: 'Falta número de casa', texto: `${casaSinCasa} casa(s) capacitada(s) sin número de casa en la lista: se cuentan como casa, pero falta escribir el número en 8.2 Capacitación → Casas sin número.`, sectores: [...new Set(casasLista.filter((c) => c.sinNumero).map((c) => c.sector))] });

  const agrupar = (evs) => { const a = nuevoAgregado(); evs.forEach((e) => sumar(a, e)); return cerrar(a); };
  const capacitacion = {
    casa: {
      ...agrupar(casaEv),
      // Con lectura IA: casas reales por dirección. Con conteo automático: una fila = una casa visitada
      // con los 4 temas (guía 6.2), tras unir las planillas por parejas.
      casasEstimadas: casaEv.reduce((n, e) => n + e.casasEstimadas, 0),
      casas: casasLista.length + casaEv.reduce((n, e) => n + e.casasEstimadas, 0),
      capacitaciones: casasLista.reduce((n, c) => n + c.temas.length, 0) + 4 * casaEv.reduce((n, e) => n + e.casasEstimadas, 0),
      completas: casasLista.filter((c) => c.temas.length === 4).length + casaEv.reduce((n, e) => n + e.casasEstimadas, 0),
      sinNumero: casaSinCasa,
      porSector: Object.values(casaPorSector).sort((a, b) => ORDEN_SECTORES.indexOf(a.sector) - ORDEN_SECTORES.indexOf(b.sector)),
      casasLista,
      eventos: casaEv,
    },
    grupal: { ...agrupar(visibles.filter((e) => e.sub === '8.2' && e.modalidad === 'grupal')), eventos: visibles.filter((e) => e.sub === '8.2' && e.modalidad === 'grupal') },
    aparte: { ...agrupar(visibles.filter((e) => e.sub === '8.2' && e.modalidad === 'aparte')), eventos: visibles.filter((e) => e.sub === '8.2' && e.modalidad === 'aparte') },
  };

  // 7. Divulgación y soportes que no son evidencia de ejecución.
  const soportes = { fotos: 0, capturas: 0, piezas: 0, videos: 0, evaluaciones: 0, fichas: 0, casasCerradas: new Set() };
  const capturasPorMes = {};
  const fotosPorTema = {};
  for (const r of recs) {
    const c = r.clas;
    if ((!enSector(c.sectores) && !c.sectores.includes('Sin sector')) || !enMes(mesDe(r))) continue;
    if (c.rol === 'foto') { soportes.fotos++; const k = `${c.sub}|${c.tema}`; fotosPorTema[k] = (fotosPorTema[k] || 0) + 1; }
    if (c.rol === 'captura') { soportes.capturas++; const m = mesDe(r) || 'sin fecha'; capturasPorMes[m] = (capturasPorMes[m] || 0) + 1; }
    if (c.rol === 'pieza') soportes.piezas++;
    if (c.rol === 'video') soportes.videos++;
    if (c.rol === 'evaluacion') soportes.evaluaciones++;
    if (c.rol === 'ficha') soportes.fichas++;
    if (c.rol === 'casa cerrada') {
      const m = norm(r.nombre).match(/\bCS\s*(\d+)/);
      soportes.casasCerradas.add(m ? `${c.sectores[0]}:${m[1]}` : r.fp);
    }
    if (c.rol === 'error') alertas.push({ tipo: 'Carpeta faltante', texto: `OneDrive no descargó la carpeta ${r.paths[0].split('/').slice(0, -1).join('/')}. Se reporta como no verificable, no como cero.`, sectores: c.sectores });
  }
  soportes.casasCerradas = soportes.casasCerradas.size;

  // 8. Alertas de calidad.
  for (const ev of visibles) {
    if (!ev.fecha) alertas.push({ tipo: 'Sin fecha', texto: `${ev.tema} (${ev.sectores.join(' + ')}): no se encontró fecha en la carpeta ni en el nombre (${ev.archivos[0].nombre}). Se completa al leer el documento.`, sectores: ev.sectores });
    if (ev.sectores.length > 1) alertas.push({ tipo: 'Jornada conjunta', texto: `${ev.tema} ${ev.fecha || ''}: un solo documento para ${ev.sectores.join(' + ')}. Suma en cada sector y una vez en el total.`, sectores: ev.sectores });
  }
  for (const r of recs) {
    if (r.paths?.length > 1) alertas.push({ tipo: 'Archivo repetido', texto: `${r.nombre} está ${r.paths.length} veces en los ZIP (mismo contenido). Se cuenta una vez.`, sectores: r.clas.sectores });
  }
  // Auditoría: listas con páginas que necesitan a una persona (pendientes, parciales, posibles
  // duplicados, errores o no verificables).
  const aRevisar = (r) => (r.conteo?.paginas || []).map((p) => ({ p, e: evaluarPagina(r, p, repetidas) })).filter((x) => x.e && A_REVISAR.has(x.e.estado));
  const porCorregir = recs.filter((r) => ROLES_EVIDENCIA.has(r.clas.rol) && r.conteo && !r.manual && !r.lectura
    && enSector(r.clas.sectores) && enMes(mesDe(r))
    && !esEncuesta(r)
    && aRevisar(r).length);
  for (const r of porCorregir) alertas.unshift({ tipo: 'Revisar conteo', texto: `${r.nombre} (${r.clas.tema}, ${r.clas.sectores.join(' + ')}): ${aRevisar(r).map((x) => `pág. ${x.p.i}`).join(', ')} no pasaron la auditoría automática. Se cuentan ${totalConteo(r, repetidas)} de forma provisional. Revísalas en la pestaña Verificación.`, sectores: r.clas.sectores, fp: r.fp });
  for (const r of recs) for (const p of r.conteo?.paginas || []) {
    const d = repetidas.get(`${r.fp}#${p.i}`);
    if (d && enSector(r.clas.sectores)) alertas.push({ tipo: d.tipo === 'confirmado' ? 'Hoja duplicada' : 'Posible hoja duplicada', texto: `${r.nombre}, página ${p.i}: ${d.tipo === 'confirmado' ? 'es idéntica a' : 'se parece mucho a'} ${d.de}. ${d.tipo === 'confirmado' ? 'Se conserva como evidencia y no se suma dos veces.' : 'No se suma hasta que alguien confirme en Verificación.'}`, sectores: r.clas.sectores });
    if (p.error && enSector(r.clas.sectores)) alertas.push({ tipo: 'Error de procesamiento', texto: `${r.nombre}, página ${p.i}: no se pudo procesar (${p.error}). No se cuenta como cero: queda pendiente.`, sectores: r.clas.sectores });
  }
  for (const r of recs) if (r.conteo?.error && enSector(r.clas.sectores)) alertas.push({ tipo: 'Error de procesamiento', texto: `${r.nombre}: no se pudo abrir (${r.conteo.error}). Queda como lista sin contar, no como cero.`, sectores: r.clas.sectores });
  const pendientes = visibles.filter((e) => e.pendientes).length;
  if (pendientes) supuestos.add(`${pendientes} jornada(s) con listas sin contar porque su ZIP no está cargado en esta sesión: vuelve a cargar los ZIP una vez y se cuentan solas.`);
  if (visibles.some((e) => /Encuesta iconogr/.test(e.tema) && e.auto)) supuestos.add('Encuesta iconográfica: cada hoja escaneada es una persona encuestada.');
  if (visibles.some((e) => e.auto)) supuestos.add('Asistentes contados automáticamente y auditados: cada lista se cuenta con dos métodos (tinta y trazos de letra a mano). Una página solo queda verificada si los dos coinciden, la tabla se leyó completa, no hay filas dudosas ni firmas sin nombre y la imagen es buena; si no, su número es provisional y queda para revisión humana. Una misma persona en dos jornadas suma dos asistencias; sin leer nombres no se detecta a una persona anotada dos veces en la misma lista.');
  supuestos.add('Las capturas de WhatsApp de los canales de difusión son convocatorias, no evidencia de ejecución (regla G7).');
  supuestos.add('Una jornada es sector + actividad + fecha: varios PDF de la misma fecha son una sola jornada.');

  return {
    filtro, filtroMes, eventos: visibles, eventosMes: delMes, todosEventos: lista,
    mesesDisponibles: [...new Set(lista.filter((e) => e.modalidad !== 'interna').map((e) => e.mes || 'sin fecha'))].sort(), total: cerrar(total),
    porSub: Object.fromEntries(Object.entries(porSub).map(([k, v]) => [k, cerrar(v)])),
    temas, sectores, meses, capacitacion, soportes, capturasPorMes, fotosPorTema,
    alertas: alertas.filter((a) => enSector(a.sectores)),
    supuestos: [...supuestos],
    porCorregir: porCorregir.map((r) => r.fp),
    repetidas,
    hayLecturaIA: recs.some((r) => r.lectura?.paginas?.some((p) => p.fuente === 'ia')),
    resumenArchivos: {
      total: recs.length,
      leidos: recs.filter((r) => r.estado === 'leido').length,
      porLeer: recs.filter((r) => ROLES_EVIDENCIA.has(r.clas.rol) && /\.pdf$/i.test(r.nombre) && r.estado !== 'leido').length,
    },
  };
}
