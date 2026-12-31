"""Zincir sekmesi (0.13.0): örnek projede görselden kaynağa inilir; iki dil, geniş ve dar ekran.
Kullanım: python3 tests/ekran/zincir_testi.py --adres http://localhost:8080/ [--klasor <gerçek klasör>] [--resim <önek>]"""
import argparse, re, sys, time
from playwright.sync_api import sync_playwright

a = argparse.ArgumentParser(); a.add_argument('--adres', required=True); a.add_argument('--klasor'); a.add_argument('--resim'); a = a.parse_args()
hata = []
def ok(k, m, *x):
    print(('  ok  ' if k else '  HATA') + ' ' + m, *([] if k else x))
    if not k: hata.append(m)

with sync_playwright() as p:
    b = p.chromium.launch()
    for dil, en in (('tr', 1280), ('en', 1280), ('tr', 390), ('en', 390)):
        s = b.new_page(viewport={'width': en, 'height': 900}); er = []
        s.on('pageerror', lambda e: er.append(str(e))); s.on('console', lambda m: er.append(m.text) if m.type == 'error' else None)
        s.goto(a.adres); s.wait_for_function("document.getElementById('chainSampleBtn')?.textContent.trim().length > 3")
        if dil == 'en': s.get_by_role('button', name=re.compile('English')).first.click(); s.wait_for_timeout(300)
        n = f'{dil} {en}px: '
        s.click('#chainSampleBtn'); s.wait_for_selector('.zc .zcs', timeout=20000)
        ok(s.locator('.zcs').count() == 6, n + 'altı durak', s.locator('.zcs').count())
        s.wait_for_function("[...document.querySelectorAll('.zcw2 summary')].every(x => !/dropErrors/.test(x.textContent))", timeout=8000)
        ok(-2 <= s.evaluate("document.getElementById('prTabs').getBoundingClientRect().top") < 300, n + 'örnek açılınca zincir ekranda', s.evaluate("document.getElementById('prTabs').getBoundingClientRect().top"))
        ok(s.locator('#chainSampleBtn').is_hidden(), n + 'örnek düğmesi açık projede görünmez')
        ok(s.locator('.zcw2 li').count() == 2, n + 'yolda iki uyarı', s.locator('.zcw2').all_inner_texts())
        t = s.locator('#project').inner_text(); ok(not re.search(r'\bzc\.|undefined|\{n\}|\{x\}|NaN', t), n + 'çevrilmemiş anahtar yok', re.findall(r'\bzc\.\S+', t))
        if dil == 'en': ok(not re.search('[çğışöüÇĞİŞÖÜ]', t), n + 'Türkçe harf yok', re.findall(r'\S*[çğışöüÇĞİŞÖÜ]\S*', t)[:5])
        g = s.evaluate('[document.documentElement.scrollWidth, innerWidth]'); ok(g[0] <= g[1], n + 'yatay taşma yok', g)
        s.locator('.zclist button').nth(1).click(); s.wait_for_timeout(200)
        ok(s.locator('.zclist .on').inner_text() in ('İade oranı', 'Return rate') and s.locator('.zcw2 li').count() == 5, n + 'ikinci görselin zinciri açılır')
        s.fill('#zcFilter', 'zzz'); ok(s.locator('.zclist button').count() == 0 and s.evaluate("document.activeElement.id") == 'zcFilter', n + 'arama eşleşmezse liste boş, odak kutuda'); s.fill('#zcFilter', '')
        s.locator('.zcs [data-propen]').first.click(); s.wait_for_selector('#result:not([hidden])', timeout=15000); ok(True, n + 'dosya adına basınca SQL açılır')
        ok(not er, n + 'sayfa hatası yok', er[:3]); s.close()
    if a.klasor:
        s = b.new_page(viewport={'width': 1280, 'height': 1000}); er = []; s.on('pageerror', lambda e: er.append(str(e))); s.goto(a.adres); s.wait_for_timeout(800)
        t0 = time.time(); s.set_input_files('#folderInput', a.klasor); s.wait_for_selector('.zclist, #err:not([hidden])', timeout=240000); print('  yükleme sn', round(time.time() - t0, 1), 'görsel', s.locator('.zclist button').count())
        for i in range(min(12, s.locator('.zclist button').count())):
            t1 = time.time(); s.locator('.zclist button').nth(i).click(); s.wait_for_selector('.zcs'); print('   ', s.locator('.zclist button').nth(i).inner_text(), '| durak', s.locator('.zcs').count(), '| ms', round((time.time() - t1) * 1000), '|', s.locator('.zcsum').inner_text().replace('\n', ' '))
        if a.resim: s.locator('#project').screenshot(path=a.resim + '.png')
        ok(not er, 'gerçek klasörde sayfa hatası yok', er[:3])
    b.close()
print('Zincir testi temiz.' if not hata else f'{len(hata)} hata'); sys.exit(1 if hata else 0)
