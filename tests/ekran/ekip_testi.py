"""Ekip kuralları: kapalı gelir, açılınca ayrı bölümde çıkar, puanı değiştirmez, düzeltir, yenilemede kalır. Bilgi notları ciddi bulgu varken katlıdır.
Kullanım: python3 tests/ekran/ekip_testi.py http://localhost:8080/"""
import sys
from playwright.sync_api import sync_playwright

ADRES = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8080/'
SQL = 'select top 10 m.sehir, sum(s.tutar) ciro\nfrom siparis s\njoin musteri m on m.id = s.musteri_id\nwhere s.durum != 3\ngroup by m.sehir'
CIDDI = "SELECT s.id, s.a / s.b AS o FROM siparis s WHERE s.ad = NULL AND s.kod LIKE '%x'"
hata = []


def dene(ad, kosul):
    print('  ok  ' if kosul else '  HATA', ad)
    if not kosul:
        hata.append(ad)


with sync_playwright() as p:
    t = p.chromium.launch()
    for en, dil in ((1440, 'tr'), (390, 'tr'), (1440, 'en')):
        b = t.new_context(viewport={'width': en, 'height': 900})
        s = b.new_page()
        sorun = []
        s.on('pageerror', lambda e: sorun.append(str(e)))
        s.goto(ADRES + ('?lang=en' if dil == 'en' else ''))
        s.wait_for_selector('#tabs [data-tab]')
        s.fill('#sql', SQL)
        s.click('#runBtn')
        s.wait_for_function("() => !document.getElementById('runBtn').disabled && !document.getElementById('result').classList.contains('stale')")
        s.click('#tab-risks')
        dene(f'{en} {dil}: kapalı gelir', s.locator('.ekler').count() == 0)
        puan = s.evaluate("() => (document.querySelector('#panel .sev') || {}).textContent || ''")
        s.click('#ruleBox summary')
        for g in ('ad', 'bicim'):
            s.click(f'[data-ekgrup={g}]')
        s.wait_for_selector('.ekler .ek')
        dene(f'{en} {dil}: açılınca ayrı bölümde', s.locator('.ekler .ek').count() >= 3)
        dene(f'{en} {dil}: asıl bulgu değişmez', s.evaluate("() => (document.querySelector('#panel .sev') || {}).textContent || ''") == puan)
        dene(f'{en} {dil}: yatay taşma yok', s.evaluate('() => document.documentElement.scrollWidth <= innerWidth'))
        once = s.input_value('#sql')
        s.click('[data-applyek]')
        s.wait_for_function('q => document.getElementById("sql").value !== q', arg=once)
        dene(f'{en} {dil}: düzeltme uygulanır', '<>' in s.input_value('#sql') or 'SELECT' in s.input_value('#sql'))
        s.reload()
        s.wait_for_selector('#tabs [data-tab]')
        dene(f'{en} {dil}: seçim yenilemede kalır', s.evaluate("() => [...document.querySelectorAll('[data-ekgrup]')].filter(x => x.checked).length") == 2)
        s.fill('#sql', CIDDI)
        s.click('#runBtn')
        s.wait_for_function("() => !document.getElementById('runBtn').disabled && !document.getElementById('result').classList.contains('stale')")
        s.click('#tab-risks')
        dene(f'{en} {dil}: ciddi bulgu varken bilgi notları katlı', s.evaluate("() => { const d = document.querySelector('details.bilgiler'); return !!d && !d.open; }"))
        dene(f'{en} {dil}: sayfa hatası yok', not sorun)
        b.close()
    t.close()
print('Ekip kuralları testi ' + ('KIRMIZI' if hata else 'temiz'))
sys.exit(1 if hata else 0)
