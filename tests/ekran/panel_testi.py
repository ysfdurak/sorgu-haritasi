#!/usr/bin/env python3
"""SSMS panelinin sayfası, eklentinin yerine geçen sahte bir köprüyle (önce: node ssms-eklenti/panel-derle.mjs):
PNL-01 yazılan sorgu çözülür, bulgular önem sırasında · PNL-02 bulguya ve kutuya basınca doğru satıra gider
PNL-03 "Sorguda düzelt" ve "Bunu yoksay" metni doğru değiştirir (satır sonları \\r\\n kalır) · PNL-04 sorgu bu arada değiştiyse uygulanmaz
PNL-05 imleç başka ifadeye geçince harita da geçer · PNL-06 İngilizcede Türkçe kalmaz · PNL-07 dar ve koyu panelde taşma yok
PNL-08 hızlı ve yarım yazımda, büyük betikte çökmez; hep son metin gösterilir
PNL-11 dev haritada donmaz · PNL-12 büyük dosyada yazarken eski işler birikmez · PNL-13 tekrarlanan bulgular toplanır, eski dosyanın bulgusu durmaz · PNL-09 ağ isteği ve konsol hatası yok
PNL-14 liste düzeni: ayrıntı ayrı yerde, liste kaymaz; sıralama, önem süzgeci, ok tuşu, düzeltince sıradaki · PNL-10 SSMS'in varsayılan dar panelinde sekmeler yer değiştirmez, harita okunur (31 Aralık 2026, gerçek SSMS 18'de görüldü)
"""
import functools, http.server, sys, threading, time
from pathlib import Path
from playwright.sync_api import sync_playwright

KOK = Path(__file__).resolve().parents[2]
HATA = []


def kontrol(ad, kosul, ayrinti=''):
    print(('  ok  ' if kosul else 'HATA  ') + ad + ('' if kosul else f'  ({str(ayrinti)[:300]})'))
    if not kosul:
        HATA.append(ad)


def bekle(s, kosul, timeout=10000):
    # wait_for_function sayfada eval ister; panelin güvenlik kuralı (CSP) buna izin vermez, gevşetilmez
    son = time.time() + timeout / 1000
    while not s.evaluate(kosul):
        if time.time() > son:
            raise TimeoutError(kosul)
        time.sleep(.05)


class Sunucu(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a):
        pass


KOPRU = """(() => { const d = []; const w = { giden: [], metin: '', surum: 0, yaz(m, ad = 'rapor.sql') { this.metin = m; this.surum++; this.yolla({ tip: 'sorgu', sql: m, ad, surum: this.surum, koyu: false }); },
  yolla(m) { for (const f of d) f({ data: m }); } };
  window.sahte = w; window.chrome = window.chrome || {}; window.chrome.webview = { addEventListener: (_, f) => d.push(f), postMessage(m) { w.giden.push(m);
    if (m.tip === 'degistir') { const ok = m.surum === w.surum; if (ok) w.yaz(m.sql); w.yolla({ tip: 'sonuc', ok }); } } }; })()"""
SQL = "SELECT d.depo_adi, COALESCE(h.hedef, 0) AS hedef, SUM(t.adet) AS toplam\r\nFROM dbo.toplama t\r\n  JOIN dbo.depo d ON d.id = t.depo_id\r\n  LEFT JOIN dbo.hedef h ON h.depo_id = d.id\r\nWHERE h.yil = 2026 AND d.kapanis = NULL\r\nGROUP BY d.depo_adi, h.hedef;\r\nGO\r\nUPDATE dbo.stok SET miktar = 0;\r\n"

srv = http.server.ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(Sunucu, directory=str(KOK / 'ssms-eklenti/panel/dist')))
threading.Thread(target=srv.serve_forever, daemon=True).start()
with sync_playwright() as p:
    b = p.chromium.launch()
    c = b.new_context(locale='tr-TR', viewport={'width': 420, 'height': 800})
    s = c.new_page(); s.add_init_script(KOPRU)
    istek, hata = [], []
    s.on('request', lambda r: istek.append(r.url) if '127.0.0.1' not in r.url else None)
    s.on('pageerror', lambda e: hata.append(str(e))); s.on('console', lambda m: hata.append(m.text) if m.type == 'error' and 'favicon' not in m.text and '404' not in m.text else None)
    s.goto(f'http://127.0.0.1:{srv.server_port}/panel.html')
    kontrol('PNL-01 açılışta hazır der, boşken yol gösterir', s.evaluate('sahte.giden[0].tip') == 'hazir' and 'sorgu penceresi açın' in s.inner_text('#govde'))
    yaz = lambda m: s.evaluate('m => sahte.yaz(m)', m)
    yaz(SQL); s.locator('.bul').first.wait_for()
    et = s.locator('.bul .et').all_inner_texts()
    kontrol('PNL-01 bulgular önem sırasında', et == sorted(et, key=['Yüksek', 'Orta', 'Bilgi'].index) and 'Yüksek' in et, et)
    kontrol('PNL-01 özet sayısı listeyle aynı', s.inner_text('#ozet').startswith(f"{et.count('Yüksek')} yüksek"), s.inner_text('#ozet'))
    s.screenshot(path='/tmp/panel1.png')
    k = s.locator('.bul', has_text='LEFT JOIN fiilen').first; k.locator('.bas').click()
    kontrol('PNL-02 bulgu satıra gider', s.evaluate('sahte.giden.at(-1)') == {'tip': 'git', 'satir': 5}, s.evaluate('sahte.giden.at(-1)'))
    s.screenshot(path='/tmp/panel2.png')
    n = s.locator('.bul', has_text='NULL').filter(has=s.locator('[aria-label="satır 5"]')).filter(has_not_text='LEFT').first; n.locator('.bas').click()
    s.get_by_role('button', name='Sorguda düzelt').click(); bekle(s, "sahte.metin.includes('IS NULL')")
    m = s.evaluate('sahte.metin')
    kontrol('PNL-03 düzeltme yalnız o yeri değiştirir', m == SQL.replace('d.kapanis = NULL', 'd.kapanis IS NULL'), m)
    s.wait_for_timeout(300)
    g = s.locator('.bul', has_text="WHERE'siz UPDATE").first; g.locator('.bas').click(); once = s.locator('.bul').count()
    s.get_by_role('button', name='Bunu yoksay').click(); bekle(s, f"document.querySelectorAll('.bul').length < {once}")
    m = s.evaluate('sahte.metin')
    kontrol('PNL-03 yoksay yorumu satırın üstüne, \\r\\n ile', '-- sorgu-haritasi: yoksay dmlNoWhere\r\nUPDATE' in m and '\n' not in m.replace('\r\n', ''), repr(m[-120:]))
    s.locator('.bul', has_text='LEFT JOIN fiilen').first.locator('.bas').click()
    s.evaluate('sahte.surum++'); s.get_by_role('button', name='Bunu yoksay').click()
    kontrol('PNL-04 sorgu değiştiyse uygulanmaz ve söylenir', 'yeniden deneyin' in s.inner_text('#mesaj') and s.evaluate('sahte.metin') == m)
    # PNL-14: Power BI penceresindeki liste düzeninin aynısı (31 Aralık 2026)
    yaz(SQL + ''.join(f"\r\nGO\r\nSELECT TOP 5 a{i} FROM dbo.k{i} WHERE b = {i};" for i in range(30))); s.wait_for_timeout(500)
    boy = s.locator('.bul').first.bounding_box()['height']; s.locator('.bas').nth(3).click(); y0 = s.locator('.bas').nth(5).bounding_box()['y']; s.locator('.bas').nth(4).click()
    kontrol('PNL-14 satır seçilince liste kaymaz, ayrıntı listenin altında', abs(s.locator('.bas').nth(5).bounding_box()['y'] - y0) < 1 and s.locator('#ayrinti').bounding_box()['y'] >= s.locator('#govde').bounding_box()['y'] + 200 and boy < 32, [boy, y0])
    gor = s.evaluate("[...document.querySelectorAll('.bas')].filter(x => x.getBoundingClientRect().bottom <= document.querySelector('#ayrinti').getBoundingClientRect().top).length")
    kontrol('PNL-14 ayrıntı açıkken en az 10 bulgu görünür', gor >= 10, gor); s.screenshot(path='/tmp/panel5.png')
    s.keyboard.press('ArrowDown'); kontrol('PNL-14 ok tuşu sıradakine geçer ve sorguda gider', s.locator('.bas').nth(5).get_attribute('aria-current') == 'true' and s.evaluate('sahte.giden.at(-1).tip') == 'git')
    s.click('[data-sira=satir]'); st = [int(x) for x in s.locator('.bas .st').all_inner_texts()]; kontrol('PNL-14 satıra göre sıralanır', st == sorted(st) and len(st) > 30, st[:12]); s.click('[data-sira=onem]')
    s.click('[data-suz=mid]'); kontrol('PNL-14 önem gizlenir', 'Orta' not in s.locator('.bas .et').all_inner_texts() and s.locator('.bas').count() > 0); s.click('[data-suz=mid]')
    yaz(SQL); s.wait_for_timeout(300); once = s.locator('.bul').count(); s.locator('.bas').first.click(); s.get_by_role('button', name='Bunu yoksay').click(); bekle(s, f"document.querySelectorAll('.bul').length < {once}")
    kontrol('PNL-14 yoksayınca sıradaki seçili kalır', s.locator('.bas').first.get_attribute('aria-current') == 'true')
    s.set_viewport_size({'width': 1000, 'height': 260}); kontrol('PNL-14 geniş panelde ayrıntı sağda', s.locator('#ayrinti').bounding_box()['x'] > 400); s.screenshot(path='/tmp/panel6.png'); s.set_viewport_size({'width': 420, 'height': 800})
    yaz(SQL); s.click('[data-sekme=harita]'); s.locator('.qmap').wait_for()
    kontrol('PNL-02 kutu sorgudaki yerine gider', (s.locator('.node', has_text='hedef').first.click(), s.evaluate('sahte.giden.at(-1)'))[1] == {'tip': 'git', 'satir': 4}, s.evaluate('sahte.giden.at(-1)'))
    kontrol('PNL-02 kutunun bağları yazar', 'h.depo_id' in s.inner_text('.det'))
    s.screenshot(path='/tmp/panel3.png')
    s.evaluate("sahte.yolla({ tip: 'imlec', satir: 8 })")
    kontrol('PNL-05 imleçteki ifadenin haritası', s.locator('.node', has_text='stok').count() > 0)
    s.click('[data-sekme=sutun]'); s.evaluate("sahte.yolla({ tip: 'imlec', satir: 2 })")
    kontrol('PNL-05 sütunların kaynağı', 'dbo.hedef.hedef' in s.inner_text('#govde'), s.inner_text('#govde'))
    s.set_viewport_size({'width': 230, 'height': 700}); yer = []
    for x in ('bulgu', 'harita', 'sutun'):
        s.click(f'[data-sekme={x}]'); yer.append(s.locator('[data-sekme=sutun]').bounding_box()['y'])
    kontrol('PNL-10 sekmeler yer değiştirmez', len(set(yer)) == 1, yer)
    s.click('[data-sekme=harita]'); s.wait_for_timeout(100); ol = "(() => { const q = document.querySelector('.qmap'), k = document.querySelector('.kap'); return [q.getBoundingClientRect().width / q.viewBox.baseVal.width, k.scrollWidth - k.clientWidth]; })()"
    a = s.evaluate(ol); s.click('[data-olcek="0"]'); f = s.evaluate(ol)
    kontrol('PNL-10 harita okunur boyda açılır, Sığdır hepsini gösterir', a[0] >= .84 and a[1] > 0 and f[0] < a[0] and f[1] <= 1, [a, f])
    yaz("DECLARE @p int = 1; SELECT @p AS p, GETDATE() AS an, t.x FROM dbo.t t"); s.wait_for_timeout(400); s.evaluate("sahte.yolla({ tip: 'imlec', satir: 1 })"); s.click('[data-sekme=sutun]')
    kontrol('PNL-10 parametreye "sabit değer" denmez', 'parametre' in s.inner_text('#govde'), s.inner_text('#govde'))
    yaz(SQL); s.wait_for_timeout(400); s.set_viewport_size({'width': 420, 'height': 800})
    s.click('#dil'); tam = ''
    for x in ('bulgu', 'harita', 'sutun'):
        s.click(f'[data-sekme={x}]')
        if x == 'bulgu':
            for i in range(s.locator('.bas').count()):
                s.locator('.bas').nth(i).click(); tam += s.inner_text('body')
        tam += s.inner_text('body') + ' '.join(s.locator('[aria-label]').evaluate_all('e => e.map(x => x.getAttribute("aria-label"))'))
    kalan = [w for w in ('satır', 'sütun', 'Harita', 'Bulgu', 'Öneri', 'tablo ', 'sonuç', 'yüksek', 'yoksay') if w in tam]
    kontrol('PNL-06 İngilizcede Türkçe yok', not kalan, kalan)
    s.click('[data-sekme=bulgu]')
    for w in (260, 420):
        s.set_viewport_size({'width': w, 'height': 700})
        for koyu in (True, False):
            s.evaluate("k => sahte.yolla({ tip: 'imlec', satir: 1, koyu: k })", koyu)
            for x in ('bulgu', 'harita', 'sutun'):
                s.click(f'[data-sekme={x}]'); s.wait_for_timeout(60)
                t = s.evaluate('[document.documentElement.scrollWidth, innerWidth, document.querySelector("#govde").scrollWidth, document.querySelector("#govde").clientWidth]')
                if t[0] > t[1] or t[2] > t[3]:
                    kontrol(f'PNL-07 taşma yok {w}px {x}', False, t)
    kontrol('PNL-07 dar ve koyu panel denendi', True)
    s.evaluate("sahte.yolla({ tip: 'imlec', satir: 1, koyu: true })"); s.click('[data-sekme=bulgu]'); s.screenshot(path='/tmp/panel4.png')
    # yazarken: her harfte yarım sorgu
    s.evaluate("async m => { for (let i = 1; i <= m.length; i += 7) { sahte.yaz(m.slice(0, i)); if (i % 49 === 1) await new Promise(r => setTimeout(r, 5)); } sahte.yaz(m); }", SQL)
    s.wait_for_timeout(1500)  # ara sonuçlar da 'high' içerir; durulması beklenir
    kontrol('PNL-08 yazma bitince son metnin sonucu', s.locator('.bul').count() == len(et), s.locator('.bul').count())
    buyuk = SQL + ''.join(f"\r\nGO\r\nSELECT a{i}.x, b{i}.y FROM dbo.t{i} a{i} LEFT JOIN dbo.u{i} b{i} ON b{i}.id = a{i}.id WHERE b{i}.z = {i};" for i in range(1200))
    yaz(buyuk); s.locator('.cok').first.wait_for(timeout=30000)
    s.click('[data-sekme=harita]'); s.locator('.qmap').wait_for()
    kontrol('PNL-08 1.200 ifadelik betik', s.locator('#ifade option').count() > 1000)
    # PNL-11: tek ifadede binlerce kutu; ilk hâlinde harita sekmesi 12 saniye donuyordu
    dev = 'SELECT x.a FROM (' + ' UNION ALL '.join(f'SELECT t{i}.a FROM dbo.t{i} t{i}' for i in range(1400)) + ') x'
    yaz(dev); bekle(s, "document.querySelector('#ozet').textContent.length > 0 && !document.querySelector('#ozet').textContent.includes('Reading')", timeout=30000); s.wait_for_timeout(1500)
    kontrol('PNL-11 1.400 kollu UNION tarayıcıda okunur', 'could not' not in s.inner_text('#govde').lower(), s.inner_text('#govde')[:100])
    t0 = time.time(); s.click('[data-sekme=harita]'); s.locator('.liste li').first.wait_for(timeout=20000); sn = time.time() - t0
    kontrol('PNL-11 dev haritada panel donmaz, liste gösterir', sn < 2 and s.locator('.liste li').count() == 150, [sn, s.inner_text('#govde')[:200]])
    s.locator('.liste .bag').nth(1).click(); kontrol('PNL-11 listeden sorgudaki yerine gider', s.evaluate('sahte.giden.at(-1).tip') == 'git' and s.locator('.det').count() == 1)
    # PNL-13: aynı kuralın yüzlerce tekrarı ötekileri gömmez; yeni dosyada önceki dosyanın bulgusu durmaz
    s.click('[data-sekme=bulgu]'); cok = SQL + ''.join(f"\r\nGO\r\nSELECT a FROM dbo.t{i} WHERE a = NULL;" for i in range(300))
    s.evaluate('m => sahte.yaz(m, "yeni.sql")', cok); s.wait_for_timeout(0)
    kontrol('PNL-13 yeni dosyada eski bulgu durmaz', s.evaluate("(() => { sahte.yaz('SELECT 1', 'baska.sql'); return document.querySelectorAll('.bul').length + ' ' + document.querySelector('#ad').textContent; })()") == '0 baska.sql')
    s.evaluate('m => sahte.yaz(m, "yeni.sql")', cok); s.locator('.cok').first.wait_for(timeout=20000); az = s.locator('.bul').count()
    s.locator('.cok', has_text='+29').first.click(); kontrol('PNL-13 tekrarlar toplanır, düğmeyle açılır', az < 40 and s.locator('.bul').count() > 290, [az, s.locator('.bul').count()])
    # PNL-12: büyük dosyada art arda yazım; ara metinlerin işi kuyrukta beklemez
    s.click('[data-sekme=bulgu]'); agir = buyuk * 4
    s.evaluate("m => { for (let i = 0; i < 12; i++) sahte.yaz(m + '\\r\\n-- ' + i); sahte.yaz('SELECT 1 FROM dbo.t WHERE a = NULL'); }", agir)
    t0 = time.time(); bekle(s, "document.querySelectorAll('.bul').length === 1", timeout=60000); sn = time.time() - t0
    kontrol('PNL-12 son metnin sonucu, ara işler atlanır', sn < 12, sn)
    for kotu in ('', '   ', '/* kapanmayan', "SELECT '" + 'x' * 5000, ')))(((', 'SELECT * FROM [', '\u0000\u2028<script>'):
        yaz(kotu); s.wait_for_timeout(80)
    s.evaluate("sahte.yolla({ tip: 'bos', koyu: false })")
    kontrol('PNL-08 bozuk ve boş metinde ayakta', 'Open a query window' in s.inner_text('#govde'))
    kontrol('PNL-09 ağ isteği ve konsol hatası yok', not istek and not hata, f'{istek[:2]} {hata[:3]}')
    b.close()
print('Hata:', HATA) if HATA else print('SSMS paneli: temiz')
sys.exit(1 if HATA else 0)
