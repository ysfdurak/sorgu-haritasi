"""Tablo matrisi: bağ ifade düzeyinde, geçici tablo aradan çıkar, kutudan dosyaya gidilir, süzgeç ve klasör çalışır. Geniş ve dar ekran, iki dil.
Kullanım: python3 tests/ekran/matris_testi.py http://localhost:8080/ [klasor] [ekran_goruntusu_oneki]"""
import os, sys, tempfile
from playwright.sync_api import sync_playwright

ADRES = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8080/'
KLASOR = sys.argv[2] if len(sys.argv) > 2 else ''
GORUNTU = sys.argv[3] if len(sys.argv) > 3 else ''
DOSYA = {
    'yukle/siparis.sql': 'SELECT h.id, h.tutar INTO #ara FROM ham.siparis h;\nINSERT INTO dwh.siparis (id, tutar) SELECT a.id, a.tutar FROM #ara a JOIN dwh.musteri m ON m.id = a.id;\nINSERT INTO dwh.gun (gun) SELECT t.gun FROM ham.takvim t;',
    'rapor/ciro.sql': 'CREATE VIEW rapor.ciro AS SELECT SUM(s.tutar) AS ciro FROM dwh.siparis s;',
}
hata = []


def dene(ad, kosul):
    print('  ok  ' if kosul else '  HATA', ad)
    if not kosul:
        hata.append(ad)


kok = KLASOR
if not kok:
    kok = os.path.join(tempfile.mkdtemp(), 'proje')
    for ad, sql in DOSYA.items():
        os.makedirs(os.path.dirname(os.path.join(kok, ad)), exist_ok=True)
        open(os.path.join(kok, ad), 'w', encoding='utf-8').write(sql)
with sync_playwright() as p:
    t = p.chromium.launch()
    for en, dil in ((1440, 'tr'), (390, 'tr'), (1440, 'en')):
        b = t.new_context(viewport={'width': en, 'height': 900})
        s = b.new_page()
        sorun = []
        s.on('pageerror', lambda e: sorun.append(str(e)))
        s.goto(ADRES + ('?lang=en' if dil == 'en' else ''))
        s.wait_for_selector('#tabs [data-tab]')
        s.set_input_files('#folderInput', kok)
        s.wait_for_selector('#prtab-tables', timeout=120000)
        s.click('#prtab-tables')
        s.click('[data-prmx="1"]')
        s.wait_for_selector('.mx')
        if GORUNTU:
            s.screenshot(path=f'{GORUNTU}-{en}-{dil}.png')
        dene(f'{en} {dil}: sayfa yana taşmaz', s.evaluate('() => document.documentElement.scrollWidth <= innerWidth'))
        if not KLASOR:
            bag = s.evaluate("() => [...document.querySelectorAll('.mxb')].map(x => x.dataset.prmxc + '>' + x.dataset.prmxt).sort()")
            dene(f'{en} {dil}: bağlar ifade düzeyinde, geçici tablo yok {bag}', bag == ['dwh.musteri>dwh.siparis', 'dwh.siparis>rapor.ciro', 'ham.siparis>dwh.siparis', 'ham.takvim>dwh.gun'])
            s.click('.mxb[data-prmxc="ham.siparis"]')
            dene(f'{en} {dil}: kutu dosyayı açar', 'siparis.sql' in s.inner_text('#mxDetay'))
            dene(f'{en} {dil}: odak kutuda kalır', s.evaluate("() => document.activeElement.dataset.prmxc") == 'ham.siparis')
            s.fill('#prTblFilter', 'ciro')
            dene(f'{en} {dil}: süzgeç komşuyu bırakır', s.locator('.mxb').count() == 1)
            s.fill('#prTblFilter', 'yokboyle')
            dene(f'{en} {dil}: eşleşme yoksa söyler', s.locator('.mx').count() == 0 and s.locator('#prTblFilter').is_visible())
            s.fill('#prTblFilter', '')
            s.select_option('#prMxDir', index=1)
            dene(f'{en} {dil}: klasör süzgeci', s.locator('.mxb').count() in (1, 3))
            s.select_option('#prMxDir', index=0)
            s.click('.mx thead [data-prtable="dwh.siparis"]')
            dene(f'{en} {dil}: tablo adı akış haritasını açar', s.locator('.flowmap').count() == 1)
        dene(f'{en} {dil}: sayfa hatası yok {sorun[:1]}', not sorun)
        b.close()
    t.close()
print('Matris testi ' + ('KIRMIZI' if hata else 'temiz'))
sys.exit(1 if hata else 0)
