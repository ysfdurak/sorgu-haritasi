"""Geniş ekranda kendi sorgusunu yapıştıran kişi ilk bulguyu kaydırmadan görür; dar ekranda ve örnekte düzen değişmez.
Kullanım: python3 tests/ekran/yan_yana_testi.py http://localhost:8080/"""
import sys
from playwright.sync_api import sync_playwright

ADRES = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8080/'
SQL = 'SELECT m.sehir, SUM(s.tutar) AS ciro\nFROM siparis s\nLEFT JOIN musteri m ON m.id = s.musteri_id\nWHERE m.aktif = 1 AND s.durum = s.durum\nGROUP BY m.sehir'
TEMIZ = 'SELECT s.id, s.tutar FROM siparis s WHERE s.id = 5'
hata = []


def dene(ad, kosul):
    print('  ok  ' if kosul else '  HATA', ad)
    if not kosul:
        hata.append(ad)


YAPISTIR = """m => { const t = document.getElementById('sql'); t.focus(); t.select(); t.setRangeText(m);
  t.dispatchEvent(new InputEvent('input', { bubbles: true })); t.dispatchEvent(new ClipboardEvent('paste', { bubbles: true })); }"""
UST = "() => { const e = document.querySelector('#panel .sev'); return e ? e.getBoundingClientRect().bottom : 1e6; }"
SECILI = "() => document.querySelector('#tabs [aria-selected=true]').dataset.tab"

with sync_playwright() as p:
    t = p.chromium.launch()
    for en, boy, yan in ((1440, 900, True), (1180, 800, True), (1000, 800, False), (390, 844, False)):
        s = t.new_page(viewport={'width': en, 'height': boy})
        sorun = []
        s.on('pageerror', lambda e: sorun.append(str(e)))
        s.goto(ADRES)
        s.wait_for_selector('#tabs [data-tab]')
        dene(f'{en}: örnek sorguda düzen değişmez', not s.evaluate("() => document.body.classList.contains('yan')"))
        s.evaluate(YAPISTIR, SQL)
        s.wait_for_function("() => document.body.classList.contains('yan') && document.querySelector('#panel .sev')", timeout=8000)
        dene(f'{en}: sorun varsa bulgular açılır', s.evaluate(SECILI) == 'risks')
        if yan:
            dene(f'{en}: ilk bulgu kaydırmadan görünür', s.evaluate(UST) <= boy)
            dene(f'{en}: sonuç sorgunun sağında', s.evaluate("() => document.getElementById('result').getBoundingClientRect().left >= document.getElementById('sql').getBoundingClientRect().right"))
        dene(f'{en}: yatay taşma yok', s.evaluate('() => document.documentElement.scrollWidth <= innerWidth'))
        s.click('#tab-sql')
        s.evaluate(YAPISTIR, TEMIZ)
        s.wait_for_function("() => !document.getElementById('runBtn').disabled && document.getElementById('status').textContent && !document.getElementById('result').classList.contains('stale')")
        dene(f'{en}: kendi seçtiği sekme yerinde kalır', s.evaluate(SECILI) == 'sql')
        dene(f'{en}: sayfa hatası yok', not sorun)
        s.close()
    t.close()
print('Yan yana testi ' + ('KIRMIZI' if hata else 'temiz'))
sys.exit(1 if hata else 0)
