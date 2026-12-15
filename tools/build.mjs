// Genera los archivos que la app sirve desde el propio repositorio (sin CDN):
//   vendor/pdfjs   PDF.js empaquetado como script clásico + su worker
//   vendor/jspdf   jsPDF (UMD)
//   assets/fonts   Inter y JetBrains Mono (OFL)
//   assets/app.css Tailwind compilado
// Uso: cd tools && npm ci && npm run build
import { build } from 'esbuild';
import { cpSync, mkdirSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const nm = path.join(here, 'node_modules');
const out = (...p) => path.join(root, ...p);

for (const dir of ['vendor', 'assets/fonts']) {
    rmSync(out(dir), { recursive: true, force: true });
}
mkdirSync(out('vendor/pdfjs'), { recursive: true });
mkdirSync(out('vendor/jspdf'), { recursive: true });
mkdirSync(out('assets/fonts'), { recursive: true });

// PDF.js (build "legacy" para navegadores móviles algo antiguos).
// Se empaqueta como IIFE para que funcione también al abrir index.html como archivo local,
// donde los navegadores bloquean los módulos ES.
const pdfjsDir = path.join(nm, 'pdfjs-dist/legacy/build');
await build({
    entryPoints: [path.join(pdfjsDir, 'pdf.mjs')],
    outfile: out('vendor/pdfjs/pdf.min.js'),
    bundle: true,
    format: 'iife',
    globalName: 'pdfjsLib',
    minify: true,
    legalComments: 'eof',
    logLevel: 'error',
});
// Worker para ejecutar en el hilo principal cuando no se puede crear un Web Worker (file://)
await build({
    entryPoints: [path.join(pdfjsDir, 'pdf.worker.mjs')],
    outfile: out('vendor/pdfjs/pdf.worker.iife.js'),
    bundle: true,
    format: 'iife',
    minify: true,
    legalComments: 'eof',
    logLevel: 'error',
});
// Worker real (módulo) para cuando la página se sirve por http(s)
cpSync(path.join(pdfjsDir, 'pdf.worker.min.mjs'), out('vendor/pdfjs/pdf.worker.min.mjs'));
cpSync(path.join(nm, 'pdfjs-dist/LICENSE'), out('vendor/pdfjs/LICENSE'));

// jsPDF
cpSync(path.join(nm, 'jspdf/dist/jspdf.umd.min.js'), out('vendor/jspdf/jspdf.umd.min.js'));
cpSync(path.join(nm, 'jspdf/LICENSE'), out('vendor/jspdf/LICENSE'));

// Fuentes
for (const [pkg, prefix] of [['inter', 'inter'], ['jetbrains-mono', 'jetbrains-mono']]) {
    const dir = path.join(nm, '@fontsource-variable', pkg);
    for (const subset of ['latin', 'latin-ext']) {
        const file = `${prefix}-${subset}-wght-normal.woff2`;
        cpSync(path.join(dir, 'files', file), out('assets/fonts', file));
    }
    cpSync(path.join(dir, 'LICENSE'), out('assets/fonts', `LICENSE-${pkg}.txt`));
}

// Tailwind
const require = createRequire(import.meta.url);
const tailwindCli = path.join(path.dirname(require.resolve('tailwindcss/package.json')), 'lib/cli.js');
execFileSync(process.execPath, [
    tailwindCli,
    '-c', path.join(here, 'tailwind.config.js'),
    '-i', path.join(here, 'input.css'),
    '-o', out('assets/app.css'),
    '--minify',
], { stdio: 'inherit', cwd: here });

console.log('Build completado.');
