# Inscribo

[English](README.md) · [Español](README_es.md) · [日本語](README_ja.md) · [Latina](README_la.md) · [简体中文](README_zh.md)

Notas privadas en los márgenes de la web, guardadas como marcadores normales de Chrome.

Las notas nuevas se escriben en la página sin abrir el panel lateral. Si falta la preparación, el editor enlaza a la inicialización del panel y conserva el borrador. Una selección ya anotada abre su editor. Guardar mantiene la nota abierta; Cancelar descarta el borrador nuevo. Recargar la página pierde el borrador.

Selecciona un pasaje, haz clic derecho en **Añadir nota** y escribe directamente junto al pasaje seleccionado. Inscribo resalta el texto y coloca un marcador a su lado. Pasa el cursor o haz clic para leer la nota. No requiere cuenta, servidor, hoja de cálculo ni otra aplicación.

## Instalación y desarrollo

Creado con WXT, Svelte, Skeleton y TypeScript. Usa Node.js 26 y npm 12.2.2 o posterior, según `package.json` y `mise.toml`.

```sh
npm ci
npm run build
```

En `chrome://extensions`, activa el modo de desarrollador, elige Cargar descomprimida y selecciona `extension/.output/chrome-mv3`. Abre Inscribo desde su botón en la barra de herramientas. Tras cambiar el código, vuelve a compilar y recarga la extensión; recarga también las páginas abiertas para sustituir su script.

- `npm run dev`: modo de desarrollo de WXT.
- `npm run check`: linter, comprobación de tipos, pruebas unitarias y compilación de producción.
- `npm run test:browser`: pruebas con perfiles aislados de Chromium.
- `npm run zip`: genera `extension/.output/inscribo-0.2.1-chrome.zip`.
- `node scripts/capture-tutorial.mjs`: después de compilar, regenera las capturas recortadas con datos desechables de Chromium.

La versión actual es `0.2.1`. Compilar o generar un ZIP no publica una versión ni una ficha en Chrome Web Store.

Las pruebas de navegador se agrupan por función y usan como máximo cuatro instancias aisladas de Chromium a la vez. La secuencia del logotipo usa un reloj virtual; las comprobaciones visuales de animación conservan el tiempo real. CI se ejecuta en solicitudes de incorporación y envíos a main, cancela ejecuciones obsoletas y permite ejecución manual. Las etiquetas de versión ejecutan solo el flujo Release.

## Escribir y leer notas

Primero, pulsa **Inicializar Inscribo** para permitir el acceso a los marcadores y preparar la carpeta `inscribo`. Solo es necesario una vez, salvo que se retire el permiso o se elimine la carpeta. Se adopta una carpeta existente; si hay varias con el mismo nombre, eliges una. Una carpeta nueva o vacía recibe una nota de ejemplo editable enlazada a este README si la URL del repositorio GitHub está disponible durante la compilación. Los marcadores existentes se conservan. Al adoptar una carpeta con contenido o actualizar los marcadores manualmente, aparece una notificación breve; no aparece durante las cargas habituales.

La guía vertical Primeros pasos tiene cinco etapas: inicializar, abrir una nota guardada, crear una nota, cambiar su visibilidad y abrir los ajustes. Cuatro indicadores locales independientes conservan los hitos aunque borres las notas. La creación se registra al guardar correctamente una nota nueva; editar el ejemplo o importar marcadores no cuenta. Los cambios automáticos de visibilidad al abrir una nota tampoco completan ese paso. La guía incluye una captura de los controles inferiores y una ilustración del menú del icono de la extensión. En los ajustes puedes personalizar el icono y abrir la carpeta de marcadores para renombrarla o moverla en Chrome. Si borras el ejemplo, puedes crear y abrir otra nota. La guía desaparece después de mostrar todos los efectos de finalización; si falta permiso o carpeta, vuelve a mostrarse la preparación. La lista de notas aparece después de la inicialización.

La apertura se registra cuando se muestra el editor de detalles de una nota guardada o su texto en la página. Un borrador nuevo sin guardar no cuenta. Los pasos tienen identificadores estables; un estado del panel gestiona la carga, la sincronización y los eventos duplicados.

Los números completados brillan con el tono cálido de Inscribo antes de convertirse en marcas. Cinco indicadores locales separados del progreso recuerdan los efectos terminados. El panel cerrado, los ajustes, los detalles, los documentos ocultos y los indicadores fuera de pantalla aplazan la reproducción. Los efectos interrumpidos se repiten al volver a verse. Las marcas avanzan estrictamente por orden, aunque las condiciones posteriores ya se hayan cumplido. El efecto empieza 900 ms después de hacerse visible, con una pausa de 650 ms entre efectos. Al salir de la vista se cancela la espera y al volver comienza de nuevo. Con movimiento reducido solo se cambia brevemente a la marca, sin destellos ni desplazamientos. La descripción de cada paso permanece durante el efecto de la marca y luego se pliega. Tras cerrar la última descripción, la guía permanece un segundo y después se desvanece y se pliega durante medio segundo. Con movimiento reducido solo se usa un breve fundido, sin animar la altura.

1. Selecciona texto en una página HTML normal y elige **Añadir nota** en el menú contextual.
2. Las notas nuevas empiezan con el título de la página y un salto de línea, todo seleccionado. Escribe para sustituirlo o ve al final para conservarlo. Este texto inicial por sí solo no cuenta como una edición sin guardar. Nunca se vuelve a añadir el título a notas existentes.
3. Guarda la nota. Las notas existentes nunca se sobrescriben sin avisar.
4. Los tres controles del pie ocultan todas las notas, muestran sus marcadores (por defecto) o muestran también sus textos. Las notas reaparecen automáticamente al volver a la página.

El icono de la barra de Chrome sigue los tres estados de visibilidad del panel, también al reiniciar Chrome. Su descripción indica el estado actual. El icono de administración de extensiones no cambia. Haz clic derecho en el icono de la barra para elegir notas ocultas, marcadores o texto. La selección se sincroniza con los controles del panel y de la página.

Al abrir una nota, su editor sustituye la lista. **Volver a las notas** recupera el ámbito y la posición anteriores, con confirmación antes de descartar cambios. Guardar deja el editor abierto. Abrir los ajustes conserva el borrador, pero este puede perderse si Chrome destruye el panel.

En la página, el marcador abre edición, eliminación y controles globales. Al confirmar la eliminación solo aparecen Eliminar y Cancelar. Los borradores sobreviven al reindexado y se rechazan las ediciones en conflicto. Durante la edición o el guardado se ocultan Cerrar y los controles de visibilidad; solo quedan Guardar y Cancelar. Los controles habituales vuelven al guardar o cancelar. Usa el pie o **Mostrar notas en esta página** para recuperar las notas ocultas.

## Explorar la lista

- **Todo (All)**: todas las notas, con «Notas de todas las páginas» sobre la lista.
- **Esta página (This page)**: la lista y la insignia del icono agrupan las notas por URL, conservando la consulta y omitiendo todo el fragmento. Al abrir, mostrar o editar una nota en la página se usa su fragmento guardado.

En una sola fila aparecen el selector de ámbito, la descripción o URL de la página y el recuento. Las URL largas se abrevian. Pasa el puntero por la URL o enfócala con el teclado para verla completa. El ámbito sigue los cambios de pestaña y la navegación. Las páginas internas del navegador no tienen coincidencias. Los resultados vacíos muestran un mensaje breve; la guía inicial explica cómo empezar. La búsqueda compara parcialmente el texto de las notas, las citas guardadas y las URL dentro del ámbito seleccionado. Ignora mayúsculas y diferencias de ancho completo/medio; todos los términos separados por espacios deben coincidir (AND), incluso en campos distintos. Las citas largas solo permiten buscar su inicio/final guardado, y los títulos solo si se conservan en el texto. Los acentos se distinguen. El contador muestra coincidencias / notas del ámbito. Sin resultados aparece un mensaje específico; borrar la búsqueda restaura la lista. El texto se mantiene al cambiar de ámbito o volver de detalles, pero se vacía al reabrir o recargar el documento del panel. El índice se actualiza en memoria al cambiar las notas, sin llamadas a la API de marcadores al escribir ni historial persistente. Añade etiquetas separadas por espacios al final del texto, por ejemplo `#trabajo #ideas`. Admiten letras (incluido japonés), números, emojis (incluidos tonos de piel, banderas y secuencias unidas), `_` y `-`; se normalizan mayúsculas y ancho. Los hashtags dentro de frases o URL no son metadatos. Escribe `#` en la búsqueda para ver etiquetas del ámbito actual, sigue escribiendo para filtrar y selecciona con un clic o ↑/↓ y Enter. Escape cierra las sugerencias. Las etiquetas elegidas aparecen como fichas eliminables y coinciden exactamente; todas las etiquetas y palabras deben coincidir (AND). Borrar la búsqueda elimina ambas. Las etiquetas permanecen como texto del título del marcador, sin almacenamiento adicional. En la lista, las etiquetas finales reconocidas aparecen como insignias bajo el texto y no se repiten en la vista previa; la edición y la exportación conservan el texto original. Los filtros no modifican los datos guardados ni las exportaciones.

El enlace para abrir una nota abre su URL con Text Fragment en otra pestaña. Si las notas estaban ocultas, activa los marcadores y abre solo esa nota; los modos de marcadores o texto ya activos se conservan. La solicitud se limita a esa pestaña y página, caduca a los dos minutos y se consume al localizar el pasaje. No añade parámetros a la URL guardada ni vuelve a abrir la nota tras una recarga normal. Los pasajes ausentes o ambiguos no se asocian a otro lugar.

El pequeño círculo junto al recuento muestra la proporción de coincidencias y gira mientras se leen los marcadores. La insignia de Chrome muestra las notas de la página actual, independientemente del modo de visualización: se oculta con cero y muestra `99+` por encima de 99. No se guardan imágenes para cada número.

La búsqueda se oculta si el ámbito All/This page no contiene notas. Si una búsqueda no encuentra coincidencias dentro de un ámbito con notas, el campo permanece visible para borrar el filtro.

## Explorar marcadores

Abre **Marcadores** para ver la barra de marcadores de Chrome. Cada tarjeta muestra los primeros cuatro elementos de la carpeta. Puedes abrir un enlace directamente, entrar en una carpeta para verla entera o volver mediante la ruta superior. Para ver la URL de un marcador, pasa el puntero sobre el enlace o selecciónalo con la tecla Tab. La búsqueda incluye títulos y URL de toda la carpeta y sus subcarpetas, y muestra la ruta de cada resultado. Los cambios en Chrome aparecen automáticamente. Pulsa **Actualizar** en la cabecera del panel para volver a cargar las notas y los marcadores y conservar la carpeta y la búsqueda. Para organizar la carpeta, abre el administrador de marcadores de Chrome.

## Ajustes

La interfaz, los menús contextuales y los controles de página están disponibles en inglés, español, japonés, latín y chino simplificado. **Automático** sigue las preferencias ordenadas del navegador y usa inglés si ninguna es compatible. Actualmente las variantes regionales del chino usan chino simplificado. La selección manual tiene prioridad. Las opciones siguen el orden de códigos: en, es, ja, la, zh.

La descripción de la extensión y la ayuda inicial del botón siguen el idioma de la interfaz de Chrome mediante catálogos estándar `_locales` (en, es, ja, zh_CN; inglés como alternativa). Se generan al compilar desde las mismas traducciones de `extension/locales/*.js`; no edites los archivos generados. La selección de idioma dentro de la aplicación es independiente. El latín sigue disponible en la aplicación, aunque Chrome no lo admite como idioma de extensión.

**Icono de las notas** acepta PNG, JPEG o WebP sin animación, hasta 5 MB y 4096 píxeles por lado. Las API del navegador lo convierten a PNG de 128 × 128, como máximo 100 KB, respetando las proporciones con márgenes transparentes. No se admiten SVG ni imágenes animadas. Solo se guarda localmente la imagen convertida; no se sube, no se guarda en marcadores ni se sincroniza. Se elimina al desinstalar. La vista previa tiene el tamaño real del marcador. **Restaurar icono original** actualiza también las páginas abiertas.

**Elegir imagen** y **Elegir emoji** son botones de icono adyacentes con descripciones emergentes. El emoji se introduce en un diálogo; el botón para restaurar el icono predeterminado aparece debajo solo cuando hay uno personalizado.

También puedes pegar un solo emoji, incluidas secuencias unidas y banderas. Se convierte localmente al mismo PNG de 128 × 128; su aspecto depende de la fuente de emojis del dispositivo. Cambiar el marcador no cambia los tres símbolos de visibilidad.

Los botones de icono incluyen descripciones emergentes. Importar lee HTML y Exportar lo escribe.

**Almacenamiento de notas** incluye el enlace a la carpeta, **Exportar** e **Importar**. `inscribo-bookmarks.html` usa el formato Netscape compatible con Chrome e incluye todos los marcadores de la carpeta seleccionada, subcarpetas vacías o con contenido, enlaces normales, títulos y URL Text Fragment. Los filtros no afectan la exportación. No incluye ajustes ni iconos personalizados. Las notas locales antiguas también pueden exportarse como HTML.

La importación muestra una vista previa y combina los datos en la carpeta actual. Los archivos de Inscribo restauran el contenido sin duplicar la carpeta contenedora; otros archivos conservan su jerarquía superior. Se reutilizan las subcarpetas del mismo nombre. Las parejas URL/título idénticas se omiten en todo el destino. Si el texto difiere, debes elegir; por defecto se conserva el existente. Las sustituciones no mueven el marcador. Nunca se sobrescriben URL con varios marcadores de destino. Si el destino cambia, vuelve a seleccionar el archivo. Un fallo puede dejar cambios parciales; al revisar y reintentar se omiten las copias idénticas. Límite: 5 MB, 5.000 entradas y 32 niveles. Se omiten esquemas de URL ejecutables, data y no compatibles. El HTML se analiza de forma inerte, sin mostrarlo como código activo. Los nuevos marcadores reciben la fecha de creación actual. No hay importación ni exportación JSON.

## Almacenamiento y migración

Cada nota es un marcador: la URL es el enlace estándar Text Fragment al pasaje y el título es el texto de la nota. Los saltos de línea se codifican con dos espacios ASCII y los tabuladores con uno. Dos espacios se decodifican como salto de línea; por ello no se conservan los espacios dobles literales.

Los marcadores Text Fragment válidos de la carpeta elegida y todas sus subcarpetas forman una lista plana. Los marcadores normales no se modifican. Al editar se conserva la subcarpeta; las notas nuevas van a la raíz. La clasificación automática por dominio no está implementada. Las URL de notas duplicadas impiden editar hasta resolverlas en Chrome.

Se identifica la carpeta por su ID local de marcador, por lo que puede renombrarse o moverse. Si se elimina, elige otra. Una instalación nueva busca el nombre `inscribo`; restáuralo si es necesario. Los marcadores sobreviven a la desinstalación y usan la sincronización de Chrome si está habilitada para su carpeta. Los ajustes y los ID de carpeta permanecen locales en cada perfil.

La lista se ordena por fecha de creación; Chrome no proporciona la fecha de edición de los marcadores. Las ediciones, movimientos, eliminaciones e importaciones realizadas en Chrome actualizan automáticamente las listas y páginas abiertas. Solo se mantiene una copia de visualización en memoria, no una copia persistente de las notas. Las revisiones evitan sobrescribir desde editores desactualizados.

Para migrar desde la extensión original, usa primero su versión con almacenamiento en marcadores y mueve las notas locales a `inscribo`. Las copias se verifican antes de eliminar los originales; si hay conflictos, se conservan para reintentar o exportar. Inscribo no puede leer el almacenamiento privado de otra extensión. Conserva la carpeta y adóptala durante la inicialización. Abre las notas existentes antes de editarlas, y oculta las anotaciones de la extensión antigua o desactívala. Los demás ajustes no se transfieren.

## Permisos y límites

- `sidePanel`, `storage`, `contextMenus`, `activeTab` y `scripting` proporcionan el editor y la interfaz en páginas.
- `favicon` carga iconos gestionados por Chrome mediante su recurso interno `/_favicon/`, sin Text Fragments, servicio externo ni caché propia de imágenes.
- El acceso HTTP(S) restaura notas automáticamente. Los scripts solo se registran en sitios con notas guardadas y se retiran en modo oculto.
- El permiso opcional `bookmarks` se solicita al permitir la consulta de marcadores o al inicializar la carpeta de notas. Chrome permite acceso general a marcadores; Inscribo limita las escrituras de notas a la carpeta elegida.
- Los scripts de contenido solo reciben notas de su página. El almacenamiento se restringe a contextos de confianza de la extensión. La página no puede guardar mediante `postMessage` ni clics sintéticos. Sus controles solo editan notas existentes de su propia página principal. Crear una nota requiere además una autorización del menú contextual nativo, limitada a la pestaña, documento y selección durante 30 minutos. Guardar o cancelar la consume; otro documento no puede reutilizarla.
- Las notas son texto plano en una capa con estilos aislados. Las notas visibles forman parte del DOM y no son secretas para la página.
- No se usan analíticas, API remotas, iframes ni servicios de terceros.

El anclaje admite texto HTML normal, espacios normalizados y coincidencias sin distinguir mayúsculas; no implementa todas las reglas Text Fragment del navegador. En Notion también puedes seleccionar texto en los bloques editables de la página. No admite formularios, otras regiones editables, marcos, PDF, canvas ni texto en Shadow DOM. Las citas cortas se conservan completas; las largas usan términos iniciales/finales y contexto cuando hace falta. El índice se limita a un millón de unidades UTF-16. Las actualizaciones responden a eventos y se agrupan, sin sondeo periódico.

## Licencia

Extraído originalmente de My Portal Extension. MIT; consulta [LICENSE](LICENSE). Los avisos de los iconos de terceros están incluidos en los archivos SVG.

[Política de privacidad (inglés)](PRIVACY.md) · [Material para Chrome Web Store (inglés)](store/README.md)
