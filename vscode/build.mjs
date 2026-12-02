// Eklenti paketi: çekirdek (web/js) ve eklenti tek CommonJS dosyasına toplanır; vscode modülü dışarıda kalır.
import { build } from 'esbuild';
await build({ entryPoints: ['src/extension.mjs'], bundle: true, platform: 'node', format: 'cjs', target: 'node18', outfile: 'dist/extension.cjs', external: ['vscode'], legalComments: 'none', logLevel: 'info' });
