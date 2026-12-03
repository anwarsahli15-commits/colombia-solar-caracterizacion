// Convierte los registros guardados (archivos clasificados + páginas leídas) en los
// indicadores del tablero. Todo se recalcula desde cero: así nada se cuenta dos veces.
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

const nuevoAgregado = () => ({ jornadas: 0, registros: 0, asistencias: 0, personas: new Set(), casas: new Set(), pendientes: 0, archivos: 0 });
function sumar(a, ev) {
  a.jornadas += 1;
  a.registros += ev.registros;
  a.asistencias += ev.asistencias;
  for (const p of ev.personas) a.personas.add(p);
  for (const c of ev.casas.keys()) a.casas.add(c);
  if (ev.pendientes) a.pendientes += 1;
  a.archivos += ev.archivos.length;
}
const cerrar = (a) => ({ ...a, personas: a.personas.size, casas: a.casas.size });

export function fechaFinal(r) {
  return r.lectura?.fechaContenido || r.clas.fecha || null;
}

export function mesDe(r) {
  return r.lectura?.fechaContenido?.slice(0, 7) || r.clas.mes || null;
}

export function construirModelo(registros, filtro = 'Todos', filtroMes = 'Todos') {
  const recs = registros.filter((r) => r.clas && r.clas.rol !== 'basura');
  const alertas = [];
  const supuestos = new Set();
  const enSector = (sectores) => filtro === 'Todos' || sectores.includes(filtro);
  const enMes = (mes) => filtroMes === 'Todos' || (filtroMes === 'sin fecha' ? !mes : mes === filtroMes);
  const enFiltro = (sectores, mes) => enSector(sectores) && enMes(mes);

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
        registros: 0, asistencias: 0, personas: new Set(), casas: new Map(), filas: [], pendientes: 0, manual: 0, duplicados: [],
      });
    }
    const ev = eventos.get(k);
    ev.archivos.push(r);
    c.etiquetas.forEach((e) => ev.etiquetas.add(e));
    if (r.lectura?.fechaContenido && c.fecha && r.lectura.fechaContenido !== c.fecha) {
      alertas.push({ tipo: 'Fecha', texto: `${r.nombre}: el contenido dice ${r.lectura.fechaContenido} y la carpeta o el nombre ${c.fecha}. Manda el contenido.`, sectores: c.sectores });
    }
  }

  // 2. Asistencia de cada jornada.
  for (const ev of eventos.values()) {
    const vistos = new Map();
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
          for (const f of p.filas || []) {
            ev.registros += 1;
            const kp = clavePersona(f);
            if (kp) {
              if (vistos.has(kp)) {
                // En casa a casa hay planillas por parejas de temas: misma persona, mismo día = una vez.
                if (!(ev.modalidad === 'casa' && vistos.get(kp).pagina !== `${r.fp}#${p.i}`))
                  ev.duplicados.push(f.nombre || f.documento);
              } else vistos.set(kp, { pagina: `${r.fp}#${p.i}` });
              ev.personas.add(kp);
            }
            const sector = ev.sectores[0];
            const kc = claveCasa(f.casa, sector);
            if (kc) {
              if (!ev.casas.has(kc)) ev.casas.set(kc, { temas: new Set(), personas: new Set(), texto: f.casa });
              const casa = ev.casas.get(kc);
              temas.forEach((t) => casa.temas.add(t));
              if (f.nombre) casa.personas.add(f.nombre);
            }
            ev.filas.push({ nombre: f.nombre, documento: f.documento, casa: f.casa, telefono: f.telefono, temas, archivo: r.nombre, pagina: p.i });
          }
        }
      } else if (r.manual?.registros >= 0 && r.manual.registros !== undefined) {
        ev.registros += r.manual.registros;
        ev.manual += r.manual.registros;
      } else if (/\.pdf$/i.test(r.nombre)) {
        ev.pendientes += 1;
      }
    }
    ev.asistencias = ev.personas.size + ev.manual;
    if (ev.duplicados.length) alertas.push({ tipo: 'Duplicado', texto: `${ev.tema} ${ev.fecha || ''} (${ev.sectores.join(' + ')}): ${ev.duplicados.length} persona(s) aparecen dos veces el mismo día; se cuentan una vez (${ev.duplicados.slice(0, 3).join(', ')}).`, sectores: ev.sectores });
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
      if (!porSector[s]) porSector[s] = { sector: s, '8.1': 0, '8.2': 0, '8.3': 0, total: 0, asistencias: 0, personas: new Set() };
      porSector[s][ev.sub] += 1;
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
    if (!porMes[m]) porMes[m] = { mes: m, '8.1': 0, '8.2': 0, '8.3': 0, total: 0 };
    porMes[m][ev.sub] += 1;
    porMes[m].total += 1;
  }
  const meses = Object.values(porMes).sort((a, b) => a.mes.localeCompare(b.mes));

  // 6. Capacitación: casa a casa frente a grupales.
  const casaEv = visibles.filter((e) => e.sub === '8.2' && e.modalidad === 'casa');
  const casasCap = new Map();
  for (const ev of casaEv) {
    for (const [kc, c] of ev.casas) {
      if (!casasCap.has(kc)) casasCap.set(kc, { clave: kc, sector: kc.split(':')[0], casa: kc.split(':')[1], texto: c.texto, temas: new Set(), fechas: new Set(), personas: new Set() });
      const x = casasCap.get(kc);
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
  }
  const casaSinCasa = casaEv.reduce((n, ev) => n + ev.filas.filter((f) => !claveCasa(f.casa, ev.sectores[0])).length, 0);
  if (casaSinCasa) supuestos.add(`${casaSinCasa} registro(s) casa a casa sin número de casa legible: cuentan como asistencia, no como casa capacitada.`);

  const agrupar = (evs) => { const a = nuevoAgregado(); evs.forEach((e) => sumar(a, e)); return cerrar(a); };
  const capacitacion = {
    casa: {
      ...agrupar(casaEv),
      casas: casasLista.length,
      capacitaciones: casasLista.reduce((n, c) => n + c.temas.length, 0),
      completas: casasLista.filter((c) => c.temas.length === 4).length,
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
  const pendientes = visibles.filter((e) => e.pendientes).length;
  if (pendientes) supuestos.add(`${pendientes} jornada(s) con planillas sin leer: sus asistentes aún no suman.`);
  supuestos.add('Las capturas de WhatsApp de los canales de difusión son convocatorias, no evidencia de ejecución (regla G7).');
  supuestos.add('Una jornada es sector + actividad + fecha: varios PDF de la misma fecha son una sola jornada.');

  return {
    filtro, filtroMes, eventos: visibles, eventosMes: delMes, todosEventos: lista,
    mesesDisponibles: [...new Set(lista.filter((e) => e.modalidad !== 'interna').map((e) => e.mes || 'sin fecha'))].sort(), total: cerrar(total),
    porSub: Object.fromEntries(Object.entries(porSub).map(([k, v]) => [k, cerrar(v)])),
    temas, sectores, meses, capacitacion, soportes, capturasPorMes, fotosPorTema,
    alertas: alertas.filter((a) => enSector(a.sectores)),
    supuestos: [...supuestos],
    resumenArchivos: {
      total: recs.length,
      leidos: recs.filter((r) => r.estado === 'leido').length,
      porLeer: recs.filter((r) => ROLES_EVIDENCIA.has(r.clas.rol) && /\.pdf$/i.test(r.nombre) && r.estado !== 'leido').length,
    },
  };
}
