// Eklenti paketi: çekirdek (web/js) ve eklenti tek CommonJS dosyasına toplanır; vscode modülü dışarıda kalır.
import { build } from 'esbuild';
const ortak = { bundle: true, platform: 'node', target: 'node18', legalComments: 'none', logLevel: 'info' };
await build({ ...ortak, entryPoints: ['src/extension.mjs'], format: 'cjs', outfile: 'dist/extension.cjs', external: ['vscode'] });
// Klasör taraması ayrı iş parçacığında koşar; vscode modülü orada yoktur, bu yüzden ayrı dosya
await build({ ...ortak, entryPoints: ['src/tara.mjs'], format: 'cjs', outfile: 'dist/tara.cjs' });
