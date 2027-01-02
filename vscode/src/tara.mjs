// Klasör taramasının işçisi: çekirdeği ayrı iş parçacığında koşar, ilerlemeyi ve raporu geri yollar. vscode modülünü kullanmaz.
import { parentPort, workerData } from 'node:worker_threads';
import { runProject, projectMarkdown, DESKTOP_MAX_FILES, DESKTOP_MAX_CHARS } from '../../web/js/project.js';
import { ortakYukle } from '../../web/js/pbiusage.js';
import { ruleLabel } from '../../web/js/i18n.js';

async function tara({ files, dialect, config, lang }) {
  await ortakYukle();
  let son = 0;
  const p = runProject(files, { dialect, config, maxFiles: DESKTOP_MAX_FILES, maxChars: DESKTOP_MAX_CHARS, onProgress: (i, n) => { const s = Date.now(); if (i === n - 1 || s - son > 400) { son = s; parentPort.postMessage({ i: i === n - 1 ? n : i, n }); } } });
  parentPort.postMessage({ md: projectMarkdown(p, lang, r => ruleLabel(r, lang)) });
}
tara(workerData).catch(e => { setImmediate(() => { throw e; }); });
