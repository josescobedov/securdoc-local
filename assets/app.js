'use strict';

// Trusted Types: la CSP prohíbe pasar texto a sitios peligrosos (innerHTML, eval, URLs de
// scripts...). Esta política solo deja cargar los dos scripts del motor de PDF; todo lo demás
// (HTML o código como texto) queda bloqueado.
if (window.trustedTypes && window.trustedTypes.createPolicy) {
    const allowedScriptUrls = new Set(
        ['vendor/pdfjs/pdf.worker.min.mjs', 'vendor/pdfjs/pdf.worker.iife.js']
            .map(p => new URL(p, document.baseURI).href)
    );
    window.trustedTypes.createPolicy('default', {
        createScriptURL(url) {
            if (allowedScriptUrls.has(new URL(url, document.baseURI).href)) return url;
            throw new TypeError(`Script no permitido: ${url}`);
        }
    });
}

// PDF.js se sirve desde el propio sitio. Por http(s) usa un Web Worker; al abrir index.html
// como archivo local (file://) los navegadores no permiten ese worker, así que se carga su
// código en la página y PDF.js lo ejecuta en el hilo principal.
pdfjsLib.GlobalWorkerOptions.workerSrc = 'vendor/pdfjs/pdf.worker.min.mjs';

let pdfWorkerFallback = null;
function ensurePdfWorker() {
    if (location.protocol !== 'file:') return Promise.resolve();
    if (!pdfWorkerFallback) {
        pdfWorkerFallback = new Promise((resolve, reject) => {
            const s = document.createElement('script');
            s.src = 'vendor/pdfjs/pdf.worker.iife.js';
            s.onload = resolve;
            s.onerror = () => reject(new Error('No se pudo cargar el motor de PDF'));
            document.head.appendChild(s);
        });
    }
    return pdfWorkerFallback;
}

// Límites para no agotar la memoria del navegador (sobre todo en móviles)
const MAX_PAGES = 60;
const MAX_FILE_BYTES = 150 * 1024 * 1024;

// Estado de la aplicación
const state = {
    rawPages: [], // Almacena objetos { imageData: ImageData, width: number, height: number } originales en alta resolución
    fileName: 'documento_protegido',
    bwEnabled: true,
    contrast: 110,
    watermarkText: 'Texto',
    pattern: 'single', // 'single' | 'tiled'
    opacity: 0.28,
    fontSize: 95,
    autoFit: true,
    multiLine: false,
    watermarkEnabled: true,
    format: 'pdf', // 'pdf' | 'jpg'
    quality: 'media', // clave de QUALITY_PRESETS
    maxBytes: 0, // 0 = sin límite
    originalBytes: 0
};

// Lado mayor máximo (px) y calidad JPEG de cada nivel
const QUALITY_PRESETS = {
    alta: { maxDim: 2200, quality: 0.88 },
    media: { maxDim: 1600, quality: 0.75 },
    ligera: { maxDim: 1200, quality: 0.6 }
};

const OPTION_ACTIVE = 'border-emeraldNeon bg-emeraldDim text-emeraldNeon';
const OPTION_INACTIVE = 'border-borderDark bg-surface text-gray-400 hover:text-white';

// Marca un botón de un grupo como activo y el resto como inactivos
function setActiveOption(activeBtn, allBtns) {
    allBtns.forEach(btn => {
        btn.classList.remove(...OPTION_ACTIVE.split(' '), ...OPTION_INACTIVE.split(' '));
        btn.classList.add(...(btn === activeBtn ? OPTION_ACTIVE : OPTION_INACTIVE).split(' '));
        btn.setAttribute('aria-pressed', btn === activeBtn ? 'true' : 'false');
    });
}

function formatBytes(bytes) {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1048576) return `${Math.round(bytes / 1024)} KB`;
    return `${(bytes / 1048576).toFixed(2)} MB`;
}

// Tamaño de página en puntos para una imagen: encajada en un A4 con su misma proporción
function fitToA4Pt(w, h) {
    const boxW = w > h ? 842 : 595;
    const boxH = w > h ? 595 : 842;
    const r = Math.min(boxW / w, boxH / h);
    return { pageWidthPt: w * r, pageHeightPt: h * r };
}

// Referencias DOM
const fileInput = document.getElementById('fileInput');
const dropZone = document.getElementById('dropZone');
const fileNameDisplay = document.getElementById('fileNameDisplay');
const loadedInfo = document.getElementById('loadedInfo');
const clearBtn = document.getElementById('clearBtn');
const pageCountBadge = document.getElementById('pageCountBadge');
const statusIndicator = document.getElementById('statusIndicator');
const previewContainer = document.getElementById('previewContainer');
const emptyState = document.getElementById('emptyState');

const bwToggle = document.getElementById('bwToggle');
const contrastSlider = document.getElementById('contrastSlider');
const contrastVal = document.getElementById('contrastVal');

const watermarkText = document.getElementById('watermarkText');
const patternSingleBtn = document.getElementById('patternSingleBtn');
const patternTiledBtn = document.getElementById('patternTiledBtn');
const sizeSlider = document.getElementById('sizeSlider');
const sizeVal = document.getElementById('sizeVal');
const fitDiagonalBtn = document.getElementById('fitDiagonalBtn');
const multiLineToggle = document.getElementById('multiLineToggle');
const downloadPdfBtn = document.getElementById('downloadPdfBtn');
const downloadBtnLabel = document.getElementById('downloadBtnLabel');
const bwControls = document.getElementById('bwControls');
const watermarkToggle = document.getElementById('watermarkToggle');
const watermarkControls = document.getElementById('watermarkControls');
const formatPdfBtn = document.getElementById('formatPdfBtn');
const formatJpgBtn = document.getElementById('formatJpgBtn');
const qualityBtns = Array.from(document.querySelectorAll('.quality-btn'));
const maxSizeSelect = document.getElementById('maxSizeSelect');
const origSizeVal = document.getElementById('origSizeVal');
const resultSizeVal = document.getElementById('resultSizeVal');

// Función auxiliar para notificaciones sin alert()
let toastTimer = null;
function showToast(msg) {
    const toast = document.getElementById('toastMessage');
    const toastText = document.getElementById('toastText');
    toastText.textContent = msg;
    toast.classList.remove('translate-y-20', 'opacity-0');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
        toast.classList.add('translate-y-20', 'opacity-0');
    }, 3500);
}

// Eventos de Drag & Drop
['dragenter', 'dragover', 'dragleave', 'drop'].forEach(eventName => {
    dropZone.addEventListener(eventName, (e) => {
        e.preventDefault();
        e.stopPropagation();
    }, false);
});

['dragenter', 'dragover'].forEach(eventName => {
    dropZone.addEventListener(eventName, () => {
        dropZone.classList.add('border-emeraldNeon', 'bg-emeraldDim');
    }, false);
});

['dragleave', 'drop'].forEach(eventName => {
    dropZone.addEventListener(eventName, () => {
        dropZone.classList.remove('border-emeraldNeon', 'bg-emeraldDim');
    }, false);
});

dropZone.addEventListener('drop', (e) => {
    const files = e.dataTransfer.files;
    if (files && files.length > 0) {
        handleFiles(files);
    }
});

// Evita que un archivo soltado fuera de la zona se abra en una pestaña del navegador
['dragover', 'drop'].forEach(eventName => {
    window.addEventListener(eventName, (e) => {
        if (!dropZone.contains(e.target)) e.preventDefault();
    });
});

// La zona de carga se puede activar con el teclado
dropZone.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        fileInput.click();
    }
});

fileInput.addEventListener('change', (e) => {
    if (e.target.files && e.target.files.length > 0) {
        handleFiles(Array.from(e.target.files));
    }
    // Permite volver a elegir el mismo archivo
    e.target.value = '';
});

let loadToken = 0;

// Procesamiento inicial de archivos (PDF o Imágenes)
async function handleFiles(files) {
    files = Array.from(files);
    // Si llega una carga nueva mientras otra sigue en curso, la anterior se descarta
    const token = ++loadToken;
    try {
        statusIndicator.textContent = 'Cargando en memoria local...';
        statusIndicator.className = 'text-xs font-mono text-emeraldNeon animate-pulse';

        const tooBig = files.find(f => f.size > MAX_FILE_BYTES);
        if (tooBig) {
            throw new UserError(`"${tooBig.name}" supera el máximo de ${formatBytes(MAX_FILE_BYTES)}.`);
        }

        const pages = [];
        let originalBytes = 0;
        for (const file of files) {
            if (file.type === 'application/pdf' || /\.pdf$/i.test(file.name)) {
                await extractPdfPages(file, pages);
                originalBytes += file.size;
            } else if (file.type.startsWith('image/')) {
                await extractImagePage(file, pages);
                originalBytes += file.size;
            }
            if (token !== loadToken) return;
        }

        // Asegura que la fuente de la marca de agua está cargada antes de medir el texto
        await document.fonts.ready;
        if (token !== loadToken) return;

        if (pages.length === 0) {
            statusIndicator.textContent = 'Formato no compatible';
            statusIndicator.className = 'text-xs font-mono text-red-400';
            showToast('Formato no compatible. Usa PDF, JPG, PNG o WebP.');
            return;
        }

        state.rawPages = pages;
        state.originalBytes = originalBytes;
        state.fileName = files[0].name.replace(/\.[^/.]+$/, '') || 'documento';
        fileNameDisplay.textContent = files.length > 1
            ? `${files.length} archivos seleccionados`
            : `Archivo: ${files[0].name}`;
        loadedInfo.classList.remove('hidden');

        pageCountBadge.textContent = `${state.rawPages.length} ${state.rawPages.length === 1 ? 'pág' : 'págs'}`;
        pageCountBadge.classList.remove('hidden');
        enableDownloadButton();
        updateDownloadLabel();
        renderAllPages();
        showToast(`${state.rawPages.length} página(s) lista(s) en local`);
    } catch (error) {
        if (token !== loadToken) return;
        console.error('Error procesando archivo:', error);
        statusIndicator.textContent = 'Error al leer documento';
        statusIndicator.className = 'text-xs font-mono text-red-400';
        let msg = 'Error al procesar el archivo.';
        if (error instanceof UserError) msg = error.message;
        else if (error && error.name === 'PasswordException') msg = 'El PDF está protegido con contraseña. Quítasela antes de cargarlo.';
        else if (error && error.name === 'InvalidPDFException') msg = 'El PDF está dañado o no es válido.';
        showToast(msg);
    }
}

// Error con un mensaje pensado para mostrar al usuario
class UserError extends Error {}

// Renderiza páginas de PDF en alta resolución (escala 2.2) y guarda sus píxeles base
async function extractPdfPages(file, pages) {
    await ensurePdfWorker();
    const data = new Uint8Array(await file.arrayBuffer());
    const loadingTask = pdfjsLib.getDocument({
        data,
        // Endurecimiento: sin formularios XFA, sin scripts, sin WebAssembly ni descargas
        enableXfa: false,
        isEvalSupported: false,
        useWasm: false,
        useWorkerFetch: false,
        disableAutoFetch: true,
        disableStream: true,
        stopAtErrors: false
    });
    const pdf = await loadingTask.promise;

    try {
        if (pages.length + pdf.numPages > MAX_PAGES) {
            throw new UserError(`El documento tiene demasiadas páginas (máximo ${MAX_PAGES}).`);
        }
        for (let pageNum = 1; pageNum <= pdf.numPages; pageNum++) {
            await extractPdfPage(pdf, pageNum, pages);
        }
    } finally {
        // Libera la memoria del documento original
        await loadingTask.destroy();
    }
}

async function extractPdfPage(pdf, pageNum, pages) {
    const page = await pdf.getPage(pageNum);
    // Tamaño físico original de la página (en puntos) para exportar al mismo tamaño
    const baseViewport = page.getViewport({ scale: 1 });
    // Escala 2.2 para asegurar nitidez en textos pequeños del DNI al exportar
    const viewport = page.getViewport({ scale: 2.2 });

    const offscreenCanvas = document.createElement('canvas');
    offscreenCanvas.width = viewport.width;
    offscreenCanvas.height = viewport.height;
    const ctx = offscreenCanvas.getContext('2d', { willReadFrequently: true });

    await page.render({
        canvasContext: ctx,
        viewport: viewport
    }).promise;

    page.cleanup();
    const imageData = ctx.getImageData(0, 0, offscreenCanvas.width, offscreenCanvas.height);
    pages.push({
        imageData,
        width: offscreenCanvas.width,
        height: offscreenCanvas.height,
        pageWidthPt: baseViewport.width,
        pageHeightPt: baseViewport.height
    });
}

// Carga imágenes (JPG/PNG/WebP) como páginas
function extractImagePage(file, pages) {
    if (pages.length + 1 > MAX_PAGES) {
        return Promise.reject(new UserError(`Demasiadas páginas (máximo ${MAX_PAGES}).`));
    }
    return new Promise((resolve, reject) => {
        const url = URL.createObjectURL(file);
        const img = new Image();
        img.onload = () => {
            URL.revokeObjectURL(url);
            // Limitar ancho máximo excesivo manteniendo alta calidad (máx 2200px)
            let w = img.width;
            let h = img.height;
            const maxDim = 2200;
            if (w > maxDim || h > maxDim) {
                const ratio = Math.min(maxDim / w, maxDim / h);
                w = Math.round(w * ratio);
                h = Math.round(h * ratio);
            }

            const offscreenCanvas = document.createElement('canvas');
            offscreenCanvas.width = w;
            offscreenCanvas.height = h;
            const ctx = offscreenCanvas.getContext('2d', { willReadFrequently: true });
            ctx.drawImage(img, 0, 0, w, h);

            const imageData = ctx.getImageData(0, 0, w, h);
            pages.push({ imageData, width: w, height: h, ...fitToA4Pt(w, h) });
            resolve();
        };
        img.onerror = () => {
            URL.revokeObjectURL(url);
            reject(new UserError(`No se pudo leer la imagen "${file.name}".`));
        };
        img.src = url;
    });
}

// Aplica filtros a nivel de píxel y dibuja la marca de agua en cada canvas
function renderAllPages() {
    if (state.rawPages.length === 0) return;

    previewContainer.replaceChildren();

    state.rawPages.forEach((pageObj, index) => {
        const wrapper = document.createElement('div');
        wrapper.className = 'w-full flex flex-col items-center space-y-2';

        const label = document.createElement('div');
        label.className = 'w-full max-w-2xl flex justify-between items-center text-xs font-mono text-gray-500 px-1';
        const pageLabel = document.createElement('span');
        pageLabel.textContent = `Página ${index + 1} de ${state.rawPages.length}`;
        const dimLabel = document.createElement('span');
        dimLabel.textContent = `${pageObj.width} × ${pageObj.height} px`;
        label.append(pageLabel, dimLabel);

        const canvas = document.createElement('canvas');
        canvas.width = pageObj.width;
        canvas.height = pageObj.height;
        canvas.className = 'w-full max-w-2xl h-auto rounded-xl border border-borderDark shadow-2xl bg-white';
        canvas.dataset.pageIndex = index;

        const ctx = canvas.getContext('2d');

        // Clonar píxeles originales para manipulación no destructiva
        const outputData = new ImageData(
            new Uint8ClampedArray(pageObj.imageData.data),
            pageObj.width,
            pageObj.height
        );

        // Aplicar filtro Blanco y Negro + Contraste a nivel de píxel
        if (state.bwEnabled) {
            const data = outputData.data;
            const contrastFactor = state.contrast / 100;

            for (let i = 0; i < data.length; i += 4) {
                // Fórmula de luminancia perceptual Rec. 709
                let gray = 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];
                
                // Aplicar ajuste de contraste centrado en gris medio (128)
                gray = ((gray - 128) * contrastFactor) + 128;
                gray = Math.max(0, Math.min(255, gray));

                data[i] = gray;     // R
                data[i + 1] = gray; // G
                data[i + 2] = gray; // B
            }
        }

        ctx.putImageData(outputData, 0, 0);

        // Dibujar Marca de Agua Diagonal si hay texto
        if (state.watermarkEnabled && state.watermarkText.trim().length > 0) {
            drawDiagonalWatermark(ctx, pageObj.width, pageObj.height);
        }

        wrapper.appendChild(label);
        wrapper.appendChild(canvas);
        previewContainer.appendChild(wrapper);
    });

    statusIndicator.textContent = 'Vista previa actualizada';
    statusIndicator.className = 'text-xs font-mono text-emeraldNeon';

    renderVersion++;
    scheduleEstimate();
}

// Divide el texto en 2 líneas equilibradas si está activado el modo multilínea
function getWatermarkLines(text) {
    const trimmed = text.trim();
    if (!state.multiLine || trimmed.length < 12) {
        return [trimmed];
    }
    const mid = Math.floor(trimmed.length / 2);
    let splitIndex = trimmed.lastIndexOf(' ', mid);
    if (splitIndex === -1) {
        splitIndex = trimmed.indexOf(' ', mid);
    }
    if (splitIndex === -1) {
        return [trimmed];
    }
    return [
        trimmed.slice(0, splitIndex).trim(),
        trimmed.slice(splitIndex + 1).trim()
    ];
}

// Dibuja la marca de agua en diagonal (-35 grados) en modo único o mosaico
function drawDiagonalWatermark(ctx, width, height) {
    ctx.save();

    const lines = getWatermarkLines(state.watermarkText);
    const longestLine = lines.reduce((a, b) => a.length > b.length ? a : b, '');
    const angle = -Math.atan2(height, width); // Ángulo exacto de la diagonal del documento

    // Escalar tamaño de fuente proporcionalmente al ancho real del canvas (referencia 1000px)
    const scaleFactor = width / 1000;
    let effectiveFontSize = Math.max(14, Math.round(state.fontSize * scaleFactor));

    // Si está activo el auto-ajuste a diagonal, calculamos el tamaño exacto de esquina a esquina
    if (state.autoFit && state.pattern === 'single') {
        const diagonalLength = Math.sqrt(width * width + height * height) * 0.88;
        const testSize = 100;
        ctx.font = `700 ${testSize}px "Inter", Arial, sans-serif`;
        const measuredWidth = ctx.measureText(longestLine).width || 1;
        effectiveFontSize = Math.max(16, Math.round((diagonalLength / measuredWidth) * testSize));
        
        // Sincronizar el slider visualmente con el valor equivalente
        const equivalentSliderVal = Math.min(300, Math.max(16, Math.round(effectiveFontSize / scaleFactor)));
        sizeSlider.value = equivalentSliderVal;
        sizeVal.textContent = `${equivalentSliderVal} px (Auto)`;
    }

    ctx.font = `700 ${effectiveFontSize}px "Inter", Arial, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    const lineHeight = effectiveFontSize * 1.18;

    if (state.pattern === 'single') {
        ctx.translate(width / 2, height / 2);
        ctx.rotate(angle);

        // Halo blanco sutil detrás del texto para garantizar legibilidad sobre zonas oscuras y claras
        ctx.lineWidth = Math.max(2, effectiveFontSize * 0.06);
        ctx.strokeStyle = `rgba(255, 255, 255, ${Math.min(0.85, state.opacity * 1.2)})`;
        ctx.fillStyle = `rgba(15, 15, 15, ${state.opacity})`;

        const totalHeight = (lines.length - 1) * lineHeight;
        lines.forEach((line, idx) => {
            const yOffset = (idx * lineHeight) - (totalHeight / 2);
            ctx.strokeText(line, 0, yOffset);
            ctx.fillText(line, 0, yOffset);
        });
    } else {
        // Patrón mosaico repetido cubriendo toda la diagonal del documento
        const maxLineWidth = Math.max(...lines.map(l => ctx.measureText(l).width));
        const stepX = maxLineWidth + (effectiveFontSize * 1.6);
        const stepY = (lines.length * lineHeight) + (effectiveFontSize * 2.4);
        const diagonal = Math.sqrt(width * width + height * height);

        ctx.translate(width / 2, height / 2);
        ctx.rotate(-35 * (Math.PI / 180));

        ctx.lineWidth = Math.max(1.5, effectiveFontSize * 0.05);
        ctx.strokeStyle = `rgba(255, 255, 255, ${Math.min(0.8, state.opacity * 1.1)})`;
        ctx.fillStyle = `rgba(15, 15, 15, ${state.opacity})`;

        let rowIndex = 0;
        for (let y = -diagonal; y <= diagonal; y += stepY) {
            const offsetX = (rowIndex % 2 === 0) ? 0 : stepX / 2;
            for (let x = -diagonal; x <= diagonal; x += stepX) {
                lines.forEach((line, lIdx) => {
                    const yLineOffset = y + (lIdx * lineHeight);
                    ctx.strokeText(line, x + offsetX, yLineOffset);
                    ctx.fillText(line, x + offsetX, yLineOffset);
                });
            }
            rowIndex++;
        }
    }

    ctx.restore();
}

const DOWNLOAD_BTN_DISABLED = 'w-full py-3.5 px-5 rounded-2xl font-semibold text-sm flex items-center justify-center space-x-2 transition-all bg-borderDark text-gray-500 cursor-not-allowed';

// Quita el documento de la memoria de la página y vuelve al estado inicial
clearBtn.addEventListener('click', () => {
    loadToken++;
    state.rawPages = [];
    state.originalBytes = 0;
    encodeCache = { key: null, result: null };
    clearTimeout(estimateTimer);
    estimateToken++;
    // Vacía los píxeles de los canvas antes de quitarlos
    previewContainer.querySelectorAll('canvas').forEach(c => { c.width = 0; c.height = 0; });
    previewContainer.replaceChildren(emptyState);
    loadedInfo.classList.add('hidden');
    fileNameDisplay.textContent = '';
    pageCountBadge.classList.add('hidden');
    origSizeVal.textContent = '—';
    resultSizeVal.textContent = '—';
    resultSizeVal.className = 'text-emeraldNeon';
    downloadPdfBtn.disabled = true;
    downloadPdfBtn.className = DOWNLOAD_BTN_DISABLED;
    statusIndicator.textContent = 'Esperando archivo...';
    statusIndicator.className = 'text-xs font-mono text-gray-500';
    showToast('Documento borrado de la memoria');
});

// Habilitar botón de descarga
function enableDownloadButton() {
    downloadPdfBtn.disabled = false;
    downloadPdfBtn.className = 'w-full py-3.5 px-5 rounded-2xl font-semibold text-sm flex items-center justify-center space-x-2 transition-all bg-emeraldNeon hover:brightness-110 text-black cursor-pointer shadow-[0_0_20px_rgba(0,255,102,0.25)]';
}

// ---------- Compresión y exportación ----------

let renderVersion = 0;
let estimateTimer = null;
let estimateToken = 0;
let encodeCache = { key: null, result: null };

// Reescala un canvas (lado mayor <= maxDim) sobre fondo blanco y lo codifica como JPEG
function encodeCanvas(srcCanvas, maxDim, quality) {
    const ratio = Math.min(1, maxDim / Math.max(srcCanvas.width, srcCanvas.height));
    const w = Math.max(1, Math.round(srcCanvas.width * ratio));
    const h = Math.max(1, Math.round(srcCanvas.height * ratio));
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d');
    // Fondo blanco: en JPEG las zonas transparentes saldrían negras
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, w, h);
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(srcCanvas, 0, 0, w, h);
    return new Promise((resolve, reject) => {
        c.toBlob(blob => blob ? resolve({ blob, width: w, height: h }) : reject(new Error('No se pudo codificar la imagen')), 'image/jpeg', quality);
    });
}

// Codifica todas las páginas; si hay peso máximo, baja calidad y luego resolución hasta encajar
async function encodeAllPages(canvases) {
    const preset = QUALITY_PRESETS[state.quality];
    let maxDim = preset.maxDim;
    let quality = preset.quality;
    // Margen aproximado de la estructura del PDF
    const overhead = state.format === 'pdf' ? 4096 + canvases.length * 1024 : 0;

    while (true) {
        const pages = [];
        for (const cv of canvases) {
            pages.push(await encodeCanvas(cv, maxDim, quality));
        }
        const total = pages.reduce((sum, p) => sum + p.blob.size, 0) + overhead;
        if (!state.maxBytes || total <= state.maxBytes) {
            return { pages, total, fits: true };
        }
        if (quality > 0.45) {
            quality = Math.max(0.45, quality - 0.1);
        } else if (maxDim > 700) {
            maxDim = Math.round(maxDim * 0.8);
        } else {
            return { pages, total, fits: false };
        }
    }
}

function currentEncodeKey() {
    return [renderVersion, state.format, state.quality, state.maxBytes].join('|');
}

async function getEncodedPages() {
    const key = currentEncodeKey();
    if (encodeCache.key === key) return encodeCache.result;
    const canvases = Array.from(previewContainer.querySelectorAll('canvas'));
    const result = await encodeAllPages(canvases);
    encodeCache = { key, result };
    return result;
}

// Recalcula el peso estimado con un pequeño retardo para no bloquear al mover sliders
function scheduleEstimate() {
    if (state.rawPages.length === 0) return;
    origSizeVal.textContent = formatBytes(state.originalBytes);
    resultSizeVal.textContent = 'Calculando...';
    resultSizeVal.className = 'text-gray-400';
    clearTimeout(estimateTimer);
    estimateTimer = setTimeout(async () => {
        const token = ++estimateToken;
        try {
            const result = await getEncodedPages();
            if (token !== estimateToken) return;
            const pct = state.originalBytes > 0 ? Math.round((1 - result.total / state.originalBytes) * 100) : 0;
            let text = formatBytes(result.total);
            if (pct > 0) text += ` (−${pct}%)`;
            if (!result.fits) text += ' · no llega al límite';
            resultSizeVal.textContent = text;
            resultSizeVal.className = result.fits ? 'text-emeraldNeon' : 'text-amber-400';
        } catch (err) {
            console.error('Error estimando peso:', err);
            if (token === estimateToken) resultSizeVal.textContent = '—';
        }
    }, 500);
}

function buildOutputBaseName() {
    const parts = [];
    if (state.bwEnabled) parts.push('BN');
    if (state.watermarkEnabled && state.watermarkText.trim()) parts.push('marca');
    parts.push('reducido');
    return `${state.fileName}_${parts.join('_')}`;
}

function downloadBlob(blob, name) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
}

function updateDownloadLabel() {
    const n = state.rawPages.length;
    if (state.format === 'pdf') {
        downloadBtnLabel.textContent = 'Descargar PDF';
    } else {
        downloadBtnLabel.textContent = n > 1 ? `Descargar ${n} imágenes JPG` : 'Descargar imagen JPG';
    }
}

downloadPdfBtn.addEventListener('click', async () => {
    if (state.rawPages.length === 0 || downloadPdfBtn.dataset.busy) return;
    downloadPdfBtn.dataset.busy = '1';

    try {
        statusIndicator.textContent = 'Comprimiendo...';
        const { pages } = await getEncodedPages();
        const baseName = buildOutputBaseName();

        if (state.format === 'pdf') {
            const { jsPDF } = window.jspdf;
            let pdf = null;

            for (let idx = 0; idx < pages.length; idx++) {
                const raw = state.rawPages[idx];
                const wPt = raw.pageWidthPt;
                const hPt = raw.pageHeightPt;
                const orientation = wPt > hPt ? 'l' : 'p';

                if (idx === 0) {
                    pdf = new jsPDF({ orientation, unit: 'pt', format: [wPt, hPt], compress: true });
                } else {
                    pdf.addPage([wPt, hPt], orientation);
                }
                const bytes = new Uint8Array(await pages[idx].blob.arrayBuffer());
                pdf.addImage(bytes, 'JPEG', 0, 0, wPt, hPt);
            }

            const pdfBlob = pdf.output('blob');
            const finalName = `${baseName}.pdf`;
            downloadBlob(pdfBlob, finalName);
            statusIndicator.textContent = 'PDF descargado';
            showToast(`Descargado: ${finalName} (${formatBytes(pdfBlob.size)})`);
        } else {
            for (let idx = 0; idx < pages.length; idx++) {
                const name = pages.length > 1 ? `${baseName}_p${idx + 1}.jpg` : `${baseName}.jpg`;
                downloadBlob(pages[idx].blob, name);
                // Pausa entre descargas para que el navegador no las bloquee
                if (idx < pages.length - 1) await new Promise(r => setTimeout(r, 400));
            }
            const total = pages.reduce((s, p) => s + p.blob.size, 0);
            statusIndicator.textContent = 'Imágenes descargadas';
            showToast(`${pages.length} imagen(es) descargada(s) (${formatBytes(total)})`);
        }
    } catch (err) {
        console.error('Error al exportar:', err);
        showToast('Error al exportar el documento.');
    } finally {
        delete downloadPdfBtn.dataset.busy;
    }
});

// Listeners de formato y peso
const formatBtns = [formatPdfBtn, formatJpgBtn];
formatPdfBtn.addEventListener('click', () => {
    state.format = 'pdf';
    setActiveOption(formatPdfBtn, formatBtns);
    updateDownloadLabel();
    scheduleEstimate();
});
formatJpgBtn.addEventListener('click', () => {
    state.format = 'jpg';
    setActiveOption(formatJpgBtn, formatBtns);
    updateDownloadLabel();
    scheduleEstimate();
});
qualityBtns.forEach(btn => {
    btn.addEventListener('click', () => {
        state.quality = btn.dataset.quality;
        setActiveOption(btn, qualityBtns);
        scheduleEstimate();
    });
});
maxSizeSelect.addEventListener('change', (e) => {
    state.maxBytes = parseInt(e.target.value, 10);
    scheduleEstimate();
});

setActiveOption(formatPdfBtn, formatBtns);
setActiveOption(qualityBtns.find(b => b.dataset.quality === state.quality), qualityBtns);

// Atenúa los controles de una capa desactivada
function setControlsEnabled(el, enabled) {
    el.classList.toggle('opacity-40', !enabled);
    el.classList.toggle('pointer-events-none', !enabled);
}

watermarkToggle.addEventListener('change', (e) => {
    state.watermarkEnabled = e.target.checked;
    setControlsEnabled(watermarkControls, state.watermarkEnabled);
    renderAllPages();
});

// Listeners de Controles en Tiempo Real
bwToggle.addEventListener('change', (e) => {
    state.bwEnabled = e.target.checked;
    setControlsEnabled(bwControls, state.bwEnabled);
    renderAllPages();
});

contrastSlider.addEventListener('input', (e) => {
    state.contrast = parseInt(e.target.value, 10);
    contrastVal.textContent = `${state.contrast}%`;
    renderAllPages();
});

watermarkText.addEventListener('input', (e) => {
    state.watermarkText = e.target.value;
    renderAllPages();
});

function updateAutoFitButtonUI() {
    if (state.autoFit) {
        fitDiagonalBtn.className = 'font-mono text-[10px] px-2 py-0.5 rounded bg-emeraldNeon text-black font-bold transition-all';
    } else {
        fitDiagonalBtn.className = 'font-mono text-[10px] px-2 py-0.5 rounded bg-emeraldDim border border-emeraldNeon/50 text-emeraldNeon hover:bg-emeraldNeon hover:text-black transition-all';
    }
}

fitDiagonalBtn.addEventListener('click', () => {
    state.autoFit = !state.autoFit;
    if (state.autoFit && state.pattern !== 'single') {
        state.pattern = 'single';
        patternSingleBtn.className = 'pattern-btn active px-3 py-2 rounded-xl text-xs font-medium border border-emeraldNeon bg-emeraldDim text-emeraldNeon transition-all';
        patternTiledBtn.className = 'pattern-btn px-3 py-2 rounded-xl text-xs font-medium border border-borderDark bg-surface text-gray-400 hover:text-white transition-all';
    }
    updateAutoFitButtonUI();
    if (!state.autoFit) {
        sizeVal.textContent = `${state.fontSize} px`;
    }
    renderAllPages();
});

multiLineToggle.addEventListener('change', (e) => {
    state.multiLine = e.target.checked;
    renderAllPages();
});

patternSingleBtn.addEventListener('click', () => {
    state.pattern = 'single';
    patternSingleBtn.className = 'pattern-btn active px-3 py-2 rounded-xl text-xs font-medium border border-emeraldNeon bg-emeraldDim text-emeraldNeon transition-all';
    patternTiledBtn.className = 'pattern-btn px-3 py-2 rounded-xl text-xs font-medium border border-borderDark bg-surface text-gray-400 hover:text-white transition-all';
    renderAllPages();
});

patternTiledBtn.addEventListener('click', () => {
    state.pattern = 'tiled';
    state.autoFit = false;
    updateAutoFitButtonUI();
    sizeVal.textContent = `${state.fontSize} px`;
    patternTiledBtn.className = 'pattern-btn active px-3 py-2 rounded-xl text-xs font-medium border border-emeraldNeon bg-emeraldDim text-emeraldNeon transition-all';
    patternSingleBtn.className = 'pattern-btn px-3 py-2 rounded-xl text-xs font-medium border border-borderDark bg-surface text-gray-400 hover:text-white transition-all';
    renderAllPages();
});

sizeSlider.addEventListener('input', (e) => {
    state.autoFit = false;
    updateAutoFitButtonUI();
    const val = parseInt(e.target.value, 10);
    state.fontSize = val;
    sizeVal.textContent = `${val} px`;
    renderAllPages();
});
