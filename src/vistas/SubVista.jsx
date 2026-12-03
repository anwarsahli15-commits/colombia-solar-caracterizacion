import React from 'react';
import { Kpi, Bloque, BarrasSimples, Columnas, COLOR_SUB, NOMBRE_SUB, mesCorto } from '../ui.jsx';
import { TablaTemas, ListaJornadas } from './Jornadas.jsx';

// Vista detallada de un subcomponente (8.1 o 8.3): total, luego discriminado por temas.
export default function SubVista({ m, sub, elegirMes }) {
  const a = m.porSub[sub];
  const temas = m.temas.filter((t) => t.sub === sub);
  const eventos = m.eventos.filter((e) => e.sub === sub);
    const meses = m.meses.map((x) => ({ mes: x.mes, total: x[sub], [sub]: x[sub] })).filter((x) => x.total);
  const capturas = Object.entries(m.capturasPorMes).sort().map(([k, v]) => ({ k: mesCorto(k), v, color: 'var(--azul-03)' }));
  const mesas = temas.find((t) => t.tema === 'Tu mesa de ayuda');

  return (
    <>
      <section className="rejilla" aria-label={`Totales ${sub}`}>
        <Kpi oscuro titulo={`${sub} ${NOMBRE_SUB[sub]} · jornadas`} valor={a.jornadas} origen="encontrado" nota={`Suma de ${temas.length} temas`} />
        <Kpi titulo="Asistentes" valor={a.asistencias} origen="calculado" nota={`${a.registros.toLocaleString('es-CO')} filas diligenciadas en las listas`} />
        {m.hayLecturaIA && <Kpi titulo="Personas únicas" valor={a.personas} origen="calculado" nota="Con nombres leídos: una persona en varias jornadas cuenta una vez" />}
        {m.hayLecturaIA && <Kpi titulo="Casas únicas" valor={a.casas} origen="calculado" nota="Con direcciones leídas: la misma casa cuenta una vez" />}
      </section>

      <Bloque titulo="Discriminado por tema" id={`temas-${sub}`} nota="Jornada = sector + tema + fecha">
        <BarrasSimples filas={temas.map((t) => ({ k: t.tema, v: t.asistencias, color: COLOR_SUB[sub] }))} />
        <p className="nota">Barras: asistentes por tema. La tabla trae jornadas y asistentes.</p>
        <TablaTemas temas={temas} conCasas={m.hayLecturaIA} conPersonas={m.hayLecturaIA} />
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
