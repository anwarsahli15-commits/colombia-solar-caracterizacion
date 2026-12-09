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

## Método de lectura (conteo.js) y auditoría (auditoria.js)

Todo corre en el navegador, sin IA ni servicios externos. El conteo pesado va en un Web Worker (`conteoWorker.js`) para que la pantalla no se congele; si el navegador no lo permite, corre en la página.

1. **¿Es una lista?** Las páginas con texto digital son actas. Las fotos del evento (poco papel blanco) no son listas.
2. **Tabla**: máscara de tinta adaptativa, orientación (0°/90°) y enderezado (±8°), líneas horizontales (con respaldo por trazos largos en tablas pequeñas), extensión de la rejilla cuando las últimas líneas salen tenues, descarte del borde de la hoja, columnas verticales, columna "No." y encabezado impreso (títulos, barra oscura o fila más alta).
3. **Dos lecturas por fila**, con criterios distintos:
   - **A · tinta**: hay tinta en las celdas de nombre o documento.
   - **B · letra a mano**: se borra lo impreso igual en todas las filas y se buscan trazos con altura de letra que crucen varias veces el renglón; una raya, un doblez o un punto no cuentan.
4. **Cada fila queda clasificada**: llena (los dos métodos), dudosa (uno solo), firma sin nombre, vacía, encabezado o no leída. La página trae además calidad de imagen (papel, inclinación, regularidad de filas, ruido), huella de filas y geometría para dibujarla en Verificación.
5. **Estados de cada página** (auditoria.js): *Verificada automáticamente*, *Verificada por una persona*, *Pendiente de revisión*, *Parcial*, *Posible duplicado*, *Duplicado confirmado*, *Sin lista*, *Error* y *No verificable*. Solo se verifica sola si A y B coinciden, no hay filas dudosas, firmas sin nombre ni filas sin leer, la imagen es buena y la confianza llega a 85 %. Los formatos de recepción con renglones dobles nunca se verifican solos.
6. **Duplicados**: *confirmado* si la página es idéntica byte a byte después de rasterizar (SHA-256); *posible* si la huella perceptual es casi igual, coinciden A y B y la huella de filas, dentro de la misma jornada (subcomponente y fecha). Nada se borra: el duplicado se conserva con su evidencia y no suma; el posible queda para que una persona decida ("es la misma hoja" / "no es la misma hoja").
7. **Revisión humana**: en Verificación se ve la página como la leyó el motor (girada y enderezada) con las filas marcadas por color, zoom, número, motivo, observación y responsable. Cada cambio guarda valor anterior, nuevo, fecha, motivo y responsable. Una corrección de conteo no anula un duplicado.
8. **Controles de integridad**: subcomponentes, jornadas, archivos únicos, duplicados, errores (pendientes, nunca cero), correcciones, meses, sectores (jornadas conjuntas) y exportación CSV = tablero.

9. **Páginas que no son listas**: una foto del evento pegada en una hoja con márgenes blancos (franja grande de tonos medios) y un acta, encuesta o formulario (sin columna "No." y con casillas de alto irregular) quedan como *Sin lista* automáticamente. En Verificación, el botón **No es lista de asistencia** deja cualquier página en 0 con historial.
10. **Filas vacías**: una celda de firma con solo una línea torcida o la tinta que baja de la fila de arriba (rabos de letras, firmas largas) ya no cuenta como "firma sin nombre" ni como fila dudosa.
11. **La misma lista dos veces en el mismo PDF**: además de la imagen idéntica, se compara lo escrito a mano fila por fila (perfil de 48 tramos sin lo impreso). Dos escaneos de la misma hoja dan 0,96 o más; hojas distintas con las mismas personas (casa a casa, un tema por hoja) hasta 0,84. Desde 0,9 la página queda como *Posible duplicado* y no suma hasta que una persona decida.

### Capacitación (8.2): regla estricta y revisión por archivo
- Una página de capacitación solo se verifica sola con confianza ≥ 95 % e imagen ≥ 85 % de calidad.
- En la pestaña **8.2 Capacitación**, *Revisión de soportes de capacitación* lista cada PDF con su estado (sin revisar, con observaciones, aprobado). Al abrirlo se ven todas sus páginas (también las actas digitales), se corrige cualquier número ahí mismo y el archivo se **aprueba** o se marca **con observaciones**, con fecha, responsable y motivo. Para aprobar primero se deciden los posibles duplicados y errores.
- Al contar, se guarda la imagen de todas las páginas de capacitación para revisarlas en cualquier momento sin volver a cargar el ZIP.

### Enlace de SharePoint
En la cabecera se pega una vez el enlace de la carpeta de SharePoint del consorcio; queda guardado en ese navegador y el botón **Descargar de SharePoint** lo abre en otra pestaña. Solo acepta direcciones https.

### Límites conocidos
- No hay OCR de nombres ni documentos: no detecta a la misma persona escrita dos veces en una lista ni lee identidades.
- Fotos curvas o con sombras fuertes y listas con dos tablas en la misma imagen quedan para revisión (no se verifican solas).
- El conteo de referencia de las pruebas lo hizo Claude mirando las páginas; falta la confirmación de una persona.

## Pruebas

```bash
npm test                                   # 52 pruebas unitarias (node --test) + clasificador
npm run dev                                # en otra terminal, para las dos siguientes
python3 pruebas/e2e.py                     # ZIP sintético de punta a punta (ZIP anidado, PDF dañado, copia en dos carpetas, reescaneo, misma hoja dos veces en un PDF, foto con márgenes, aprobación de capacitación, enlace de SharePoint)
python3 pruebas/evaluar.py <carpeta ZIP>   # contra el conteo de referencia (pruebas/referencia.json), con conjuntos de ajuste y de evaluación separados
```

Las planillas de `pruebas/sinteticas` son trazos aleatorios generados por `generar_sinteticas.py`: no tienen datos personales. Las listas reales **no** se versionan.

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
npm test
```

Los respaldos de versiones anteriores se pueden importar: el campo antiguo `corregido` se respeta como revisión humana y la importación une revisiones, decisiones e historial sin perder nada.
