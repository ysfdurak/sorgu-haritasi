// Sorgu Haritası · çevrimdışı çalışma. Yalnız bu uygulamanın kendi dosyalarını önbelleğe alır; başka hiçbir adrese istek göndermez.
// Sorgular, şema ve Power BI dosyaları önbelleğe girmez; onlar yalnız sayfanın belleğinde (taslak, tarayıcının yerel deposunda) durur.
// Strateji: önce ağ (her zaman en yeni sürüm), ağ yoksa önbellek. Yollar görelidir: uygulama bir alt klasöre kurulsa da çalışır.
// Yeni sürümde CACHE adını değiştir; eski önbellek "activate" adımında silinir. Liste: node tools/sw-liste.mjs --yaz
const CACHE = 'sorgu-haritasi-0.16.2-kurallar-a';
const FILES = ['./', 'app.css', 'fonts/LICENSE-bricolage-grotesque.txt', 'fonts/LICENSE-ibm-plex-mono.txt', 'fonts/LICENSE-ibm-plex-sans.txt', 'fonts/bricolage-grotesque-latin-500-normal.woff2', 'fonts/bricolage-grotesque-latin-700-normal.woff2', 'fonts/bricolage-grotesque-latin-ext-500-normal.woff2', 'fonts/bricolage-grotesque-latin-ext-700-normal.woff2', 'fonts/fonts.css', 'fonts/ibm-plex-mono-latin-400-normal.woff2', 'fonts/ibm-plex-mono-latin-500-normal.woff2', 'fonts/ibm-plex-mono-latin-ext-400-normal.woff2', 'fonts/ibm-plex-mono-latin-ext-500-normal.woff2', 'fonts/ibm-plex-sans-latin-400-normal.woff2', 'fonts/ibm-plex-sans-latin-500-normal.woff2', 'fonts/ibm-plex-sans-latin-600-normal.woff2', 'fonts/ibm-plex-sans-latin-ext-400-normal.woff2', 'fonts/ibm-plex-sans-latin-ext-500-normal.woff2', 'fonts/ibm-plex-sans-latin-ext-600-normal.woff2', 'geri-bildirim.js', 'ikon/192.png', 'ikon/512-maskable.png', 'ikon/512.png', 'index.html', 'js/analyze.js', 'js/app.js', 'js/config.js', 'js/core.js', 'js/dbtyml.js', 'js/describe.js', 'js/diff.js', 'js/dinamik.js', 'js/docgen.js', 'js/ek-kural.js', 'js/embedded.js', 'js/fanout.js', 'js/fixes.js', 'js/flowmap.js', 'js/fold.js', 'js/goc.js', 'js/kosul-null.js', 'js/i18n.js', 'js/is-hatasi.js', 'js/jinja.js', 'js/job.js', 'js/kurallar.js', 'js/lexer.js', 'js/logic.js', 'js/map.js', 'js/matris.js', 'js/mermaid.js', 'js/mquery.js', 'js/nulls.js', 'js/ornek-proje.js', 'js/ortak/KAYNAK.json', 'js/ortak/core.js', 'js/ortak/formul-riski.js', 'js/ortak/health-metin.js', 'js/ortak/health.js', 'js/ortak/is-hatasi.js', 'js/ortak/okunurluk.js', 'js/ortak/pbix.js', 'js/ortak/redact.js', 'js/ortak/xpress9.js', 'js/ortak-zaman.js', 'js/parser.js', 'js/pbiusage.js', 'js/pbix.js', 'js/powerbi.js', 'js/project.js', 'js/readers.js', 'js/rules.js', 'js/sample.js', 'js/schemaquery.js', 'js/score.js', 'js/sqlview.js', 'js/tekrar.js', 'js/worker.js', 'js/xlsx.js', 'js/zincir-ekran.js', 'js/zincir-metin.js', 'js/zincir.js', 'kurallar.css', 'kurallar.html', 'manifest.webmanifest', 'rules.html'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith('sorgu-haritasi-') && k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  const r = e.request, u = new URL(r.url);
  if (r.method !== 'GET' || u.origin !== self.location.origin) return;
  e.respondWith(
    fetch(r).then((res) => {
      if (res.ok && res.status === 200) { const kopya = res.clone(); caches.open(CACHE).then((c) => c.put(r, kopya)); }
      return res;
    }).catch(async () => {
      const c = await caches.match(r, { ignoreSearch: true });
      if (c) return c;
      if (r.mode === 'navigate') return caches.match('./');
      return Response.error();
    })
  );
});
