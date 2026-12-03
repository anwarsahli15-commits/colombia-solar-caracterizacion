import React from 'react';
import { Kpi, Bloque, BarrasSimples, Columnas, COLOR_SUB, NOMBRE_SUB, mesCorto } from '../ui.jsx';
import { TablaTemas, ListaJornadas } from './Jornadas.jsx';

// Vista detallada de un subcomponente (8.1 o 8.3): total, luego discriminado por temas.
export default function SubVista({ m, sub, elegirMes }) {
  const a = m.porSub[sub];
  const temas = m.temas.filter((t) => t.sub === sub);
  const eventos = m.eventos.filter((e) => e.sub === sub);
  const hay = a.registros > 0;
  const meses = m.meses.map((x) => ({ mes: x.mes, total: x[sub], [sub]: x[sub] })).filter((x) => x.total);
  const capturas = Object.entries(m.capturasPorMes).sort().map(([k, v]) => ({ k: mesCorto(k), v, color: 'var(--azul-03)' }));
  const mesas = temas.find((t) => t.tema === 'Tu mesa de ayuda');

  return (
    <>
      <section className="rejilla" aria-label={`Totales ${sub}`}>
        <Kpi oscuro titulo={`${sub} ${NOMBRE_SUB[sub]} · jornadas`} valor={a.jornadas} origen="encontrado" nota={`Suma de ${temas.length} temas`} />
        <Kpi titulo="Asistencias" valor={a.asistencias} pendiente={!hay} origen="calculado" nota={hay ? `${a.registros.toLocaleString('es-CO')} filas diligenciadas` : 'Se calculan al leer las planillas'} />
        <Kpi titulo="Personas únicas" valor={a.personas} pendiente={!hay} origen="calculado" nota="Una persona en varias jornadas cuenta una vez" />
        <Kpi titulo="Casas únicas" valor={a.casas} pendiente={!hay} origen="calculado" nota="Socialización o divulgación repetida a la misma casa cuenta una vez" />
      </section>

      <Bloque titulo="Discriminado por tema" id={`temas-${sub}`} nota="Jornada = sector + tema + fecha">
        <BarrasSimples filas={temas.map((t) => ({ k: t.tema, v: t.jornadas, color: COLOR_SUB[sub] }))} />
        <TablaTemas temas={temas} />
      </Bloque>

      {sub === '8.3' && (
        <div className="dos">
          <Bloque titulo="Mesas de ayuda" id="mesas" nota="Realizada = acta, listado o informe">
            <p><strong className="num" style={{ fontSize: 34, color: 'var(--text)' }}>{mesas?.jornadas || 0}</strong> realizadas con evidencia en este filtro.</p>
            <p className="nota">Las invitaciones y capturas de WhatsApp solo prueban que se convocó (regla G7). La línea de la Mesa de Ayuda es 324 266 6249; esas atenciones deben quedar en la matriz de PQRS.</p>
          </Bloque>
          <Bloque titulo="Convocatorias por canal de difusión" id="capturas" nota={`${m.soportes.capturas} capturas · por mes del mensaje`}>
            {capturas.length ? <BarrasSimples filas={capturas} /> : <p className="nota">Sin capturas para este filtro.</p>}
            <p className="nota">{m.soportes.piezas} piezas de divulgación e invitación · {m.soportes.videos} videos.</p>
          </Bloque>
        </div>
      )}

      <Bloque titulo="Jornadas por mes" id={`mes-${sub}`} nota="Toca un mes para filtrar">
        <Columnas filas={meses} onElegir={elegirMes} activo={m.filtroMes} />
      </Bloque>

      <Bloque titulo="Detalle de jornadas y asistentes" id={`det-${sub}`} nota="Abre un tema para ver cada jornada y sus asistentes">
        {temas.map((t) => (
          <ListaJornadas key={t.tema} titulo={t.tema} eventos={eventos.filter((e) => e.tema === t.tema)} />
        ))}
      </Bloque>
    </>
  );
}
