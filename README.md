# Tablero Componente 8 · Colombia Solar

Tablero de seguimiento de lo que reporta el Consorcio Energy Solar en el Componente 8 del Programa Colombia Solar (contrato GGC-2144-2025, GECELCA):

- **8.1** Socialización y sensibilización
- **8.2** Capacitación (casa a casa, grupales y Reglas del juego aparte)
- **8.3** Divulgación

Por sector: PB1, PB2, Etapa 1, Mukura, 7 de Abril y cualquier otro que aparezca en los nombres (VSP general, Consorcio).

## Cómo se usa

1. En **Archivos y carga**, arrastra los ZIP de OneDrive (sirven de más de 1 GB) o elige la carpeta descomprimida. Los archivos se leen en el navegador, uno por uno; no se suben a ningún servidor.
2. El tablero clasifica cada archivo por subcomponente, tema, sector, fecha y tipo (acta, listado, evaluación, foto, captura, pieza) y cuenta las **jornadas** (sector + tema + fecha).
3. **Cuenta los asistentes solo**, sin IA y sin costo: en cada lista (actas, listados, informes) ubica la tabla, endereza la página si viene girada, descarta el encabezado y cuenta las filas con nombre o documento escritos. Validado con las actas del 7, 8 y 9 de julio de 7 de Abril (257 de 258 filas) y las listas casa a casa (450 casas frente a 453 de la revisión manual). Las listas que no se pueden leer (fotos inclinadas) quedan marcadas para escribir el número a mano en Archivos → Corregir.
4. Opcional, con la clave de acceso, **lee nombres y documentos con IA**: cada página escaneada se convierte en imagen y se envía a `/api/leer`, que la transcribe con la API de Claude. Las páginas con texto digital se leen sin IA y las páginas escaneadas dos veces se omiten.
5. Lo leído se guarda en el navegador (IndexedDB) con la huella de cada archivo (CRC-32 + tamaño). Si vuelves a cargar el mismo ZIP o un ZIP nuevo que repite archivos, lo ya contado **no se suma dos veces**.
6. Filtra el tablero por **sector** y por **mes** (o todos los meses). Tocar una columna del gráfico de meses también filtra.
7. **Descargar soportes** arma un ZIP con los archivos del sector y mes elegidos (y del subcomponente de la pestaña abierta), renombrados así: `<Sector> <Subcomponente> <Tema> <fecha> <Tipo de documento>.pdf`, por ejemplo `PB1 Capacitación casa a casa 08 septiembre 2026 Listado de asistencia.pdf`. Trae un `Indice de soportes.csv` con la ruta original de cada archivo. Requiere que los ZIP del consorcio estén cargados en la sesión.
8. Exporta el respaldo (JSON) para pasar lo leído a otro computador, y las jornadas o los asistentes en CSV.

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

Variables de entorno (tipo **Secret**, solo servidor; nunca con prefijo `VITE_`):

| Variable | Uso |
|---|---|
| `ANTHROPIC_API_KEY` | Clave de la API de Claude para leer las planillas |
| `APP_ACCESS_KEY` | Clave que se escribe en el tablero para habilitar la lectura |
| `SESSION_SECRET` | Cadena aleatoria de 64 caracteres para firmar la cookie de sesión |
| `ANTHROPIC_MODEL` | Opcional; modelo de la lectura (filtro 2). Por defecto `claude-sonnet-5-5` |
| `ANTHROPIC_MODEL_VERIFICACION` | Opcional; modelo de la verificación (filtro 3). Por defecto `claude-opus-5-5`; si no existe en la cuenta usa el de lectura |

Sin estas variables el tablero funciona igual para contar jornadas; la lectura con IA queda deshabilitada y se pueden registrar conteos manuales.

## Seguridad y datos personales

- La clave de la IA vive solo en la función `/api/leer`. El navegador recibe una cookie `HttpOnly; Secure; SameSite=Strict` firmada, válida 12 horas.
- `/api/leer` exige sesión, valida la imagen, limita peticiones por IP (en memoria, por instancia) y devuelve solo campos filtrados.
- Las imágenes de las planillas pasan por la API de Claude para transcribirse y no se guardan en el servidor. Nombres, documentos y teléfonos de beneficiarios quedan en el navegador de quien carga y en los respaldos que exporte: trátalos según la política de datos personales de GECELCA (Ley 1581 de 2012).
- Cabeceras: CSP estricta, HSTS, `nosniff`, `frame-ancestors 'none'`, `noindex`.

## Desarrollo

```bash
npm install
npm run dev      # interfaz (sin /api)
npm run build
```
