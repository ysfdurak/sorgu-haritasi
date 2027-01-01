// Sürüm numarası her yerde aynı olmalı. 0.13.1'de SSMS panelininki 0.13.0'da kaldı; PR yeşildi, yayın paketi durdu.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const oku = f => readFileSync(new URL('../' + f, import.meta.url), 'utf8');
test('Sürüm numarası DURUM, sürüm notu, MCP, VS Code, SSMS menüsü ve SSMS panelinde aynı', () => {
  const S = oku('DURUM.md').match(/\*\*Sürüm\*\*\D*(\d+\.\d+\.\d+)/)[1];
  const J = f => JSON.parse(oku(f)).version;
  const yerler = {
    'RELEASE_NOTES.md': oku('RELEASE_NOTES.md').match(/^#{1,3}\s.*?(\d+\.\d+\.\d+)/m)[1],
    'ssms-eklenti/source.extension.vsixmanifest': oku('ssms-eklenti/source.extension.vsixmanifest').match(/<Identity [^>]*\bVersion="([^"]+)"/)[1],
    'web/sw.js': oku('web/sw.js').match(/CACHE = '[a-z-]+?-(\d+\.\d+\.\d+)/)[1],
  };
  for (const k of ['mcp', 'vscode', 'ssms']) { yerler[k + '/package.json'] = J(k + '/package.json'); yerler[k + '/package-lock.json'] = J(k + '/package-lock.json'); }
  assert.deepEqual(yerler, Object.fromEntries(Object.keys(yerler).map(k => [k, S])));
});
