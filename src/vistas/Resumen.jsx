import React from 'react';
import { Kpi, Mini, Bloque, BarrasApiladas, BarrasSimples, Columnas, Leyenda, SupuestosAlertas, COLOR_SUB, NOMBRE_SUB } from '../ui.jsx';

export default function Resumen({ m, ir, elegirMes }) {
  const hayLectura = m.total.registros > 0;
  const cc = m.capacitacion.casa;
  const sinLeerCasa = cc.jornadas > 0 && cc.casas === 0;
  const temasDe = (sub) => m.temas.filter((t) => t.sub === sub).map((t) => ({ k: t.tema, v: t.jornadas, color: COLOR_SUB[sub] }));

  return (
    <>
      <section aria-label="Totales del componente 8" className="rejilla">
        <Kpi oscuro titulo="Jornadas reportadas · Componente 8" valor={m.total.jornadas} origen="encontrado"
          nota="Con acta, listado o informe como evidencia de ejecución" />
        <Kpi titulo="Asistencias registradas" valor={m.total.asistencias} pendiente={!hayLectura} origen="calculado"
          nota={hayLectura ? `${m.total.registros.toLocaleString('es-CO')} filas diligenciadas; misma persona el mismo día cuenta una vez` : 'Se calculan al leer las planillas'} />
        <Kpi titulo="Personas únicas alcanzadas" valor={m.total.personas} pendiente={!hayLectura} origen="calculado"
          nota="Por número de documento; si no hay documento, por nombre" />
        <Kpi titulo="Casas únicas alcanzadas" valor={m.total.casas} pendiente={!hayLectura} origen="calculado"
          nota="Una casa visitada por varias actividades cuenta una vez" />
      </section>

      <section aria-label="Totales por subcomponente" className="rejilla">
        {['8.1', '8.2', '8.3'].map((s) => {
          const a = m.porSub[s];
          const nTemas = m.temas.filter((t) => t.sub === s).length;
          return (
            <Kpi key={s} punto={COLOR_SUB[s]} titulo={`${s} ${NOMBRE_SUB[s]}`} valor={a.jornadas} origen="encontrado"
              nota={`${nTemas} temas · ${a.registros ? `${a.asistencias.toLocaleString('es-CO')} asistencias · ${a.personas.toLocaleString('es-CO')} personas` : 'asistencia pendiente de lectura'}${a.pendientes ? ` · ${a.pendientes} jornadas sin leer` : ''}`}
              onClick={() => ir(s === '8.1' ? 'socializacion' : s === '8.2' ? 'capacitacion' : 'divulgacion')} />
          );
        })}
      </section>

      <Bloque titulo="8.2 Capacitación por modalidad" id="cap-mod" nota="Casa a casa: una casa con los 4 temas = 4 capacitaciones y 1 casa capacitada">
        <div className="dos">
          <div className="panel-casa">
            <h3>Casa a casa</h3>
            <Mini items={[
              { l: 'jornadas', n: cc.jornadas },
              { l: 'capacitaciones (casas × temas)', n: cc.capacitaciones, pend: sinLeerCasa },
              { l: 'casas capacitadas', n: cc.casas, pend: sinLeerCasa },
              { l: 'casas con los 4 temas', n: cc.completas, pend: sinLeerCasa },
            ]} />
          </div>
          <div className="panel-grupal">
            <h3>Grupales (por tema, en salón)</h3>
            <Mini items={[
              { l: 'jornadas', n: m.capacitacion.grupal.jornadas },
              { l: 'asistencias', n: m.capacitacion.grupal.asistencias, pend: m.capacitacion.grupal.jornadas > 0 && !m.capacitacion.grupal.registros },
              { l: 'Reglas del juego (aparte, se cuenta una vez)', n: m.capacitacion.aparte.jornadas },
            ]} />
          </div>
        </div>
        <a href="#/capacitacion">Ver casas, temas y jornadas de capacitación</a>
      </Bloque>

      <div className="dos">
        <Bloque titulo="8.1 Socialización y sensibilización por tema" id="t81" nota="Jornadas">
          {temasDe('8.1').length ? <BarrasSimples filas={temasDe('8.1')} /> : <p className="nota">Sin jornadas para este sector.</p>}
        </Bloque>
        <Bloque titulo="8.3 Divulgación por tema" id="t83" nota="Jornadas con evidencia">
          {temasDe('8.3').length ? <BarrasSimples filas={temasDe('8.3')} /> : <p className="nota">Sin jornadas con evidencia para este sector.</p>}
          <p className="nota">Además: {m.soportes.capturas} capturas de convocatoria, {m.soportes.piezas} piezas y {m.soportes.videos} videos (no cuentan como ejecución).</p>
        </Bloque>
      </div>

      <div className="dos">
        <Bloque titulo="Jornadas por sector" id="sec" nota={`${m.filtroMes === 'Todos' ? 'Todos los meses' : 'Solo el mes elegido'} · una jornada conjunta suma en cada sector y una vez en el total`}>
          <Leyenda />
          <BarrasApiladas filas={m.sectores} />
        </Bloque>
        <Bloque titulo="Jornadas por mes" id="mes" nota="Toca un mes para filtrar el tablero; tócalo otra vez para ver todos">
          <Columnas filas={m.meses} onElegir={elegirMes} activo={m.filtroMes} />
        </Bloque>
      </div>

      <SupuestosAlertas m={m} limite={8} />
    </>
  );
}
