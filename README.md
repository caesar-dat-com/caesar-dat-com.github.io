# caesar-dat-com.github.io
# 🌟 Estructura del Proyecto Web / Web Project Structure

mi-proyecto/             <- 📁 Carpeta raíz del proyecto / Project root folder
│
├── index.html           <- 🌐 Archivo principal de la web / Main web file
├── css/                 <- 🎨 Archivos de estilos / Styles folder
│   └── estilos.css       <- 🎨 Estilos principales / Main styles
├── js/                  <- 🚀 Archivos de JavaScript / JavaScript folder
│   └── animaciones.js    <- 🚀 Animaciones y scripts / Animations and scripts
├── img/                 <- 🖼️ Imágenes del proyecto / Project images
│   └── logo.png          <- 🖼️ Logo de la página / Page logo
├── fonts/               <- 🔤 Fuentes personalizadas / Custom fonts
│   └── inter-regular.ttf <- 🔤 Fuente 'Inter Regular' / 'Inter Regular' font
├── assets/              <- 📂 Otros recursos (videos, íconos, etc.) / Other resources (videos, icons, etc.)
│   └── video.mp4         <- 🎥 Video de demostración / Demo video
└── README.md            <- 📘 Explicación breve del proyecto / Project explanation

## Entrada animada de Hades

Una lluvia de caracteres reconstruye una multitud de Hades que permanece en ASCII. Las filas están juntas, escalonadas y se dibujan de atrás hacia delante: cada fila inferior oculta parte de la anterior. Cada copia reproduce el GIF 12 con 97 ms de desfase por columna y 61 ms por fila, conservando las proporciones de los 86 tiempos del original, a una velocidad del 70 % y con fundidos entre dibujos.

Después de unos 7,2 segundos, Hades se desintegra en caracteres. Esas partículas se dispersan y convergen sobre las posiciones reales del menú, el título y el contenido; la construcción del portfolio dura otros 4,6 segundos. Las secciones posteriores se reconstruyen al entrar en pantalla. La página utiliza el contenido real durante toda la transición.

La carga no muestra títulos, porcentajes ni mensajes. Sus tres controles son iconos con etiquetas accesibles: pausa, háptica y entrada directa. La flecha y Escape permiten saltar la secuencia. La preferencia de movimiento reducido permite entrar directamente, incluso si cambia durante la explosión. Un fallo de carga tampoco bloquea el sitio. La navegación permanece inactiva hasta concluir la transición y se restaura el foco al terminar.

`/?hades=preview` reproduce la secuencia completa. `/?hades=hold` conserva la multitud ASCII para inspección. El pie del portfolio permite repetir la entrada sin recargar.

La háptica reutiliza el módulo existente: pulsos breves después de un gesto del usuario, en dispositivos compatibles, con opción de desactivación. Los cuadros ASCII se calculan una sola vez. Las partículas tienen un límite de 1.200 en escritorio y 650 en móvil; los recursos y los observadores de construcción se liberan al repetir o desmontar la escena.

La identidad de Hades continúa después de la carga: lila en controles, señales activas, títulos y luna ASCII, y magenta en estados y reflejos de las tarjetas. El modo claro usa equivalentes más oscuros de esos acentos para conservar la legibilidad.

Validación:

```sh
npm run build
node --test tests/hades-wave.test.mjs
```

## Cielo e interacción

La luna ASCII conserva su rotación y alterna, en un ciclo de 92 segundos, con un ojo que mira y parpadea, una boca dentada que se abre y cierra, un pentagrama de invocación y dos animaciones ASCII de Hades (GIF 07 y 16). Cada transformación se funde durante 2,2 segundos y regresa periódicamente a la luna. El ojo combina miradas autónomas con la posición del puntero. Los dibujos usan la máscara de contenido existente para no tapar textos ni tarjetas.

El botón orbital del menú permite adelantar la forma del cielo, pausar/reanudarlo y desactivar la háptica donde existe Vibrate API. Si no existe, muestra «Vibración no disponible». Las preferencias se guardan localmente. Los enlaces, botones, tarjetas y etiquetas responden con una onda visual; los toques y cambios de sección añaden pulsos breves en dispositivos compatibles después de un gesto. Se respeta el movimiento reducido y se libera todo al desmontar.

Para inspección visual se admiten `/?sky=eye`, `/?sky=mouth`, `/?sky=invocation` y `/?sky=hades`. El control de siguiente forma vuelve al ciclo automático.

En móvil, el cielo conserva un disco gigante en el lateral derecho, parcialmente fuera de pantalla y detrás del contenido. La misma geometría se aplica a todas las formas; la máscara por línea protege los textos y no se reserva espacio entre la insignia y el nombre.

## Sonido, cristal y crescendo

El micrófono se solicita al entrar, con permiso del navegador, y conserva la captura al pasar de la carga al portfolio. El menú orbital y el icono de la carga permiten apagarlo o reconectarlo. Web Audio analiza amplitud y ataques del sonido localmente, sin MediaRecorder ni envío de audio. Los ataques producen destellos suaves y pulsos hápticos espaciados al menos 480 ms. Apagar, cancelar, pausar efectos, ocultar la página o activar movimiento reducido libera las pistas y el contexto. La preferencia de apagado se guarda localmente y se respeta al volver. Si Safari mantiene suspendido AudioContext hasta un gesto, la petición de captura no queda bloqueada esperando resume(): el primer toque reanuda el análisis. No se graba ni se transmite audio.

Las tarjetas GlassCard y MissionPatch tienen un botón para romperse en polígonos de cristal y ASCII extraído de su contenido. Conservan su espacio, desactivan sus enlaces mientras están rotas y mantienen los fragmentos flotando hasta reconstruirse. Hay un máximo de cuatro campos flotantes. Se pueden restaurar una a una o desde el menú; repetir la entrada también las restaura. El modo de movimiento reducido oculta esta interacción.

La carga emite pulsos que crecen de 4 a 32 ms y acortan su separación de 780 a 170 ms hasta un patrón de estallido. Requiere un gesto del usuario y un dispositivo/navegador con Vibrate API. La API controla duración y pausas, no la potencia física del motor. Se conserva la opción de apagar la háptica.

La aurora usa una capa fija compartida por toda la página; las nebulosas de la cabecera terminan con transparencia para evitar la franja de separación.

Safari en iPhone no ofrece Vibrate API: no se promete vibración física en ese navegador. Los destellos y la interacción visual permanecen disponibles. Toda la paleta ASCII y de interfaz usa violeta, lila y magenta, sin los anteriores acentos verdes.
