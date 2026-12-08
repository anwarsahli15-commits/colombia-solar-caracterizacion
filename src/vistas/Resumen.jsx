import React from 'react';
import { Kpi, Mini, Bloque, BarrasApiladas, BarrasSimples, Columnas, Leyenda, SupuestosAlertas, COLOR_SUB, NOMBRE_SUB, fmt } from '../ui.jsx';

// Resumen general: cuenta personas registradas en las listas de asistencia (asistentes),
// no jornadas. Las jornadas se ven en las pestañas de cada subcomponente.
export default function Resumen({ m, ir, elegirMes }) {
  const cc = m.capacitacion.casa;
  const sinContar = m.eventos.filter((e) => e.pendientes).length;
  const asistTema = (sub) => m.temas.filter((t) => t.sub === sub && t.asistencias > 0)
    .sort((a, b) => b.asistencias - a.asistencias).map((t) => ({ k: t.tema, v: t.asistencias, color: COLOR_SUB[sub] }));
  const sectores = m.sectores.map((s) => ({ sector: s.sector, ...s.asist }));
  const meses = m.meses.map((x) => x.asist);

  return (
    <>
      {sinContar > 0 && (
        <p className="aviso-caja aviso">{sinContar} jornada(s) tienen listas sin contar porque su ZIP no está cargado en esta sesión. Carga los ZIP en “Archivos y carga” y se cuentan solas.</p>
      )}
      {m.porCorregir.length > 0 && (
        <p className="aviso-caja aviso">{m.porCorregir.length} lista(s) tienen páginas que no pasaron la auditoría automática: su número es provisional. <a href="#/verificacion">Revisarlas en Verificación</a>.</p>
      )}
      <section aria-label="Asistentes del componente 8" className="rejilla">
        <Kpi oscuro titulo="Asistentes · Componente 8" valor={m.total.asistencias} origen="calculado"
          nota={m.total.filasProvisionales || m.total.paginasError || m.total.filasEnDuda
            ? `${fmt(m.total.filasVerificadas)} filas verificadas · ${fmt(m.total.filasProvisionales)} provisionales por revisar${m.total.filasEnDuda ? ` · ${fmt(m.total.filasEnDuda)} en posibles duplicados (no sumadas)` : ''}${m.total.paginasError ? ` · ${fmt(m.total.paginasError)} páginas con error (no sumadas)` : ''}`
            : 'Personas registradas en las listas de asistencia de todas las actividades'} />
        {['8.1', '8.2', '8.3'].map((s) => (
          <Kpi key={s} punto={COLOR_SUB[s]} titulo={`${s} ${NOMBRE_SUB[s]}`} valor={m.porSub[s].asistencias} origen="calculado"
            nota={`asistentes · ${m.temas.filter((t) => t.sub === s).length} temas`}
            onClick={() => ir(s === '8.1' ? 'socializacion' : s === '8.2' ? 'capacitacion' : 'divulgacion')} />
        ))}
      </section>

      <Bloque titulo="8.2 Capacitación por modalidad" id="cap-mod" nota="Casa a casa: una casa con los 4 temas = 4 capacitaciones y 1 casa capacitada">
        <div className="dos">
          <div className="panel-casa">
            <h3>Casa a casa</h3>
            <Mini items={[
              { l: 'casas capacitadas', n: cc.casas },
              { l: 'capacitaciones (casas × temas)', n: cc.capacitaciones },
              { l: 'asistentes', n: cc.asistencias },
            ]} />
            {cc.sinNumero > 0 && <p className="nota"><a href="#/capacitacion">{cc.sinNumero} casa(s) sin número: escribirlo</a></p>}
          </div>
          <div className="panel-grupal">
            <h3>Grupales (por tema, en salón)</h3>
            <Mini items={[
              { l: 'asistentes', n: m.capacitacion.grupal.asistencias },
              { l: 'asistentes Reglas del juego (aparte)', n: m.capacitacion.aparte.asistencias },
            ]} />
          </div>
        </div>
        <a href="#/capacitacion">Ver casas, temas y jornadas de capacitación</a>
      </Bloque>

      <div className="dos">
        <Bloque titulo="8.1 Socialización y sensibilización por tema" id="t81" nota="Asistentes">
          {asistTema('8.1').length ? <BarrasSimples filas={asistTema('8.1')} /> : <p className="nota">Sin asistentes para este filtro.</p>}
        </Bloque>
        <Bloque titulo="8.3 Divulgación por tema" id="t83" nota="Asistentes">
          {asistTema('8.3').length ? <BarrasSimples filas={asistTema('8.3')} /> : <p className="nota">Sin asistentes para este filtro.</p>}
          <p className="nota">Además: {fmt(m.soportes.capturas)} capturas de convocatoria, {fmt(m.soportes.piezas)} piezas y {fmt(m.soportes.videos)} videos (no tienen lista de asistencia).</p>
        </Bloque>
      </div>

      <div className="dos">
        <Bloque titulo="Asistentes por sector" id="sec" nota={`${m.filtroMes === 'Todos' ? 'Todos los meses' : 'Mes elegido'} · una lista conjunta suma en cada sector y una vez en el total`}>
          <Leyenda />
          <BarrasApiladas filas={sectores} />
        </Bloque>
        <Bloque titulo="Asistentes por mes" id="mes" nota="Toca un mes para filtrar el tablero; tócalo otra vez para ver todos">
          <Columnas filas={meses} onElegir={elegirMes} activo={m.filtroMes} unidad="asistentes" />
        </Bloque>
      </div>

      <SupuestosAlertas m={m} limite={8} />
    </>
  );
}
