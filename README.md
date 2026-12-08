# Tablero Componente 8 · Colombia Solar

Tablero de seguimiento de lo que reporta el Consorcio Energy Solar en el Componente 8 del Programa Colombia Solar (contrato GGC-2144-2025, GECELCA):

- **8.1** Socialización y sensibilización
- **8.2** Capacitación (casa a casa, grupales y Reglas del juego aparte)
- **8.3** Divulgación

Por sector: PB1, PB2, Etapa 1, Mukura, 7 de Abril y cualquier otro que aparezca en los nombres (VSP general, Consorcio).

## Cómo se usa

1. En **Archivos y carga**, arrastra los ZIP de OneDrive (sirven de más de 1 GB) o elige la carpeta descomprimida. Los archivos se leen en el navegador, uno por uno; no se suben a ningún servidor.
2. El tablero clasifica cada archivo por subcomponente, tema, sector, fecha y tipo (acta, listado, evaluación, foto, captura, pieza) y cuenta las **jornadas** (sector + tema + fecha).
3. **Cuenta y audita los asistentes solo**, sin IA y sin costo, como lo haría una persona (ver *Método de lectura*). Las páginas dudosas quedan en la pestaña **Verificación**, con su imagen, para escribir el número real.
4. **Verificación**: por sector, mes y subcomponente muestra cuántas páginas quedaron verificadas por los dos métodos, cuáles hay que mirar y cuáles se corrigieron a mano; se exporta en CSV.
5. Lo leído se guarda en el navegador (IndexedDB) con la huella de cada archivo (CRC-32 + tamaño). Si vuelves a cargar el mismo ZIP o un ZIP nuevo que repite archivos, lo ya contado **no se suma dos veces**.
6. Filtra el tablero por **sector** y por **mes** (o todos los meses). Tocar una columna del gráfico de meses también filtra.
7. **Descargar soportes** arma un ZIP con los archivos del sector y mes elegidos (y del subcomponente de la pestaña abierta), renombrados así: `<Sector> <Subcomponente> <Tema> <fecha> <Tipo de documento>.pdf`, por ejemplo `PB1 Capacitación casa a casa 08 septiembre 2026 Listado de asistencia.pdf`. Trae un `Indice de soportes.csv` con la ruta original de cada archivo. Requiere que los ZIP del consorcio estén cargados en la sesión.
8. Exporta el respaldo (JSON) para pasar lo leído a otro computador, y las jornadas o los asistentes en CSV.

## Método de lectura (conteo.js y auditoria.js)

1. **¿Es una lista?** Las páginas con texto digital son actas. Las fotos del evento (poco papel blanco) no son listas.
2. **Tabla**: ubica las líneas, endereza la página (90° y ±8°), encuentra la columna "No." y descarta el encabezado impreso (títulos de columna, barra oscura o fila más alta).
3. **Dos lecturas por fila**, con criterios distintos:
   - **A · tinta**: hay tinta en las celdas de nombre o documento (la tinta que solo aparece en firma o correo suele venir de la fila de arriba, de un doblez o del borde).
   - **B · letra a mano**: se borra lo que está impreso igual en todas las filas de la columna (números, líneas, puntos guía) y se buscan trazos con altura de letra que crucen varias veces cada renglón; una raya, un doblez o un punto no cuentan.
4. **Auditoría**: si A y B coinciden, la página queda *Verificada*. Si no, se toma el menor (el error típico es contar de más) y queda *Revisar*. También va a *Revisar* si hay dos listas en la misma imagen o filas llenas separadas por varias vacías.
5. **Hojas repetidas**: la misma hoja escaneada dos veces (misma huella de imagen y mismo conteo con A y B), en el mismo archivo o en otro de la misma jornada, se cuenta una vez.
6. **Corrección humana**: en Verificación se ve la página en grande y se escribe el número real; ese número manda y se conserva aunque se vuelva a contar.

Validación contra conteo manual: actas de julio de 7 de Abril 108/109, 61/61 y 88/88 filas; planillas FO-SOC-004 de Mesa de ayuda y Taller de inquietudes 20/20, 16/16, 15/15, 17/17 y 16/15.

## Reglas de conteo

Siguen la guía de lectura de archivos del programa:

| Concepto | Regla |
|---|---|
| Jornada | Sector + tema + fecha con acta, listado o informe. Varios PDF de la misma fecha son una jornada. Un anuncio o captura de WhatsApp no es ejecución (G7). |
| Jornada conjunta | Un documento para dos sectores (p. ej. Reglas del juego E1 + PB2) suma en cada sector y una vez en el total. |
| Fecha | Manda la del contenido del documento; mientras no se lea, la de la carpeta. Si difieren, alerta. |
| Asistencias | Personas únicas por jornada (documento sin puntos; si no hay, nombre normalizado). |
| Casa a casa | Capacitaciones = suma de temas por casa (máximo 4); casas capacitadas = casas únicas. Las planillas por parejas de temas del mismo día se unen. |
| Personas y casas únicas | Una persona o casa alcanzada por varias actividades cuenta una vez en el total. |
| Carpeta con `_Error.txt` | Se reporta como no verificable, nunca como cero. |

## Despliegue en Vercel

Sitio estático (Vite). No necesita variables de entorno ni servidor: todo se procesa en el navegador.

## Seguridad y datos personales

- Los ZIP y las planillas no salen del computador de quien los carga: no hay servidor ni IA externa.
- Lo contado se guarda en el navegador (IndexedDB) y en los respaldos que se exporten; las miniaturas de las planillas contienen datos personales de beneficiarios: trátalos según la política de datos personales de GECELCA (Ley 1581 de 2012).
- Cabeceras: CSP estricta (`connect-src 'self'`), HSTS, `nosniff`, `frame-ancestors 'none'`, `noindex`.

## Desarrollo

```bash
npm install
npm run dev
npm run build
```
