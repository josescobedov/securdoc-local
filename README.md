# SecurDoc Local

Herramienta web diseñada para proteger documentos sensibles (como DNI, NIE, pasaportes, facturas o contratos) antes de compartirlos por medios digitales. Permite, de forma independiente y opcional, convertir a blanco y negro con ajuste de contraste, añadir marcas de agua de seguridad diagonales y reducir el peso del archivo (exportando como PDF o como imagen JPG), ejecutándose íntegramente en el navegador sin transferir archivos a ningún servidor externo.

**Demo en vivo (GitHub Pages):** [https://josescobedov.github.io/securdoc-local/](https://josescobedov.github.io/securdoc-local/)

---

## Privacidad y Seguridad

- **Operaciones 100% en local:** toda la manipulación de imágenes y páginas PDF ocurre en la memoria de tu navegador (Canvas API y JavaScript). El documento nunca se envía a ningún servidor.
- **Conexiones bloqueadas:** la página declara una política de seguridad (CSP) con `connect-src 'none'` y `form-action 'none'`. El navegador impide cualquier conexión saliente, así que ningún archivo puede salir de la página aunque alguna librería tuviera código malicioso.
- **Sin CDN ni terceros:** PDF.js, jsPDF, el CSS y las fuentes están incluidos en el repositorio (`vendor/` y `assets/`). La página no carga nada de Google, Cloudflare ni ningún otro servicio.
- **Sin scripts en línea ni `eval`:** la CSP solo permite scripts del propio sitio, y Trusted Types bloquea la inyección de HTML o de código como texto.
- **PDF.js endurecido:** versión actual (sin la vulnerabilidad CVE-2024-4367 de la serie 3.x), sin formularios XFA, sin WebAssembly y sin descargas externas.
- **Metadatos eliminados:** la imagen o el PDF resultante se genera de nuevo a partir de los píxeles, así que no conserva los metadatos del original (por ejemplo, la ubicación GPS de las fotos del móvil) ni su texto oculto.
- **Borrar documento:** un botón quita el documento de la memoria de la página en cualquier momento.
- **Funciona sin internet:** si descargas el repositorio y abres `index.html`, no necesita conexión.
- **Prevención de suplantación:** convierte copias en color a blanco y negro contrastado y sobreimprime marcas de agua diagonales sin degradar el texto del documento.

---

## Características Principales

1. **Formatos soportados:**
   - Documentos PDF multipágina.
   - Imágenes en formato JPG, PNG y WebP.

2. **Capa Blanco y Negro:**
   - Algoritmo de luminancia perceptual (Rec. 709).
   - Control de contraste ajustable para garantizar legibilidad de sellos y textos pequeños.

3. **Marca de Agua Diagonal:**
   - Modo única diagonal con ajuste automático al largo de la página.
   - Modo mosaico repetido con rotación angular.
   - Delineado bicolor (halo claro y relleno oscuro) para visibilidad en fondos claros y oscuros.
   - Reparto en dos líneas para textos largos.

4. **Formato y peso (reducción de tamaño):**
   - Descarga como PDF (con el tamaño físico de la página original) o como imágenes JPG.
   - Niveles de calidad: Alta, Media y Ligera.
   - Peso máximo total (5 MB, 2 MB, 1 MB, 500 KB, 200 KB): baja la calidad y, si hace falta, la resolución hasta que el archivo quepa.
   - Muestra el peso original y el peso aproximado del resultado antes de descargar.
   - El blanco y negro y la marca de agua son opcionales: se puede usar solo para reducir el peso de una foto o un PDF.

---

## Cómo utilizar el proyecto

### Uso local inmediato
No requiere instalación de Node.js, compilación ni conexión a internet:
1. Clona este repositorio o descarga los archivos.
2. Abre `index.html` en cualquier navegador web moderno (Chrome, Firefox, Safari, Edge).

### Publicación en GitHub Pages
Para utilizarlo desde cualquier dispositivo o móvil:
1. En tu repositorio de GitHub, ve a **Settings** > **Pages**.
2. En **Build and deployment**, selecciona **Source: Deploy from a branch**.
3. Elige la rama `main` y la carpeta `/(root)`.
4. Haz clic en **Save** y en un minuto tendrás tu enlace público listo.

---

## Tecnologías empleadas

- **HTML5 y JavaScript sin frameworks** (`assets/app.js`): lógica de eventos y procesamiento de Canvas en memoria.
- **Tailwind CSS 3**, compilado en `assets/app.css`.
- **PDF.js 6** (`vendor/pdfjs/`): rasterizado local de páginas PDF.
- **jsPDF 4** (`vendor/jspdf/`): generación del PDF final.
- **Fuentes Inter y JetBrains Mono** (licencia OFL) en `assets/fonts/`.

### Regenerar librerías y CSS
Solo hace falta si cambias clases de Tailwind o actualizas las librerías. Las versiones están fijadas en `tools/package.json`:

```bash
cd tools
npm ci
npm run build
```

---

## Licencia

Este proyecto se distribuye bajo la [licencia MIT](LICENSE): puedes usarlo, modificarlo y compartirlo libremente, también con fines comerciales, manteniendo el aviso de copyright. Se ofrece "tal cual", sin garantía de ningún tipo.

Las librerías incluidas conservan sus propias licencias: PDF.js (Apache 2.0, `vendor/pdfjs/LICENSE`), jsPDF (MIT, `vendor/jspdf/LICENSE`) y las fuentes Inter y JetBrains Mono (SIL OFL 1.1, `assets/fonts/`).
