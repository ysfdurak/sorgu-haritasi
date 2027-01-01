"""Proje taraması (1 Ocak 2027): yazılan sorgu klasör açılınca geri getirilebilir; kural ayarı değişince açık tarama yenilenir; boş dosya temiz sayılmaz.
Kullanım: python3 tests/ekran/proje_testi.py --adres http://localhost:8080/"""
import argparse, sys
from playwright.sync_api import sync_playwright

a = argparse.ArgumentParser(); a.add_argument('--adres', default='http://localhost:8080/'); A = a.parse_args().adres
sonuc = []
def ok(ad, kosul, ek=''): sonuc.append(bool(kosul)); print(('ok   ' if kosul else 'HATA ') + ad + ('' if kosul else f' -> {ek}'))
SQL = [{'name': f'p{i}.sql', 'mimeType': 'text/plain', 'buffer': f'SELECT a.id, a.x / a.y AS oran FROM dbo.t{i} a'.encode()} for i in range(5)]
BOS = [{'name': f'bos{i}.sql', 'mimeType': 'text/plain', 'buffer': b''} for i in range(3)]

with sync_playwright() as p:
    b = p.chromium.launch()
    def ac(dil='tr'):
        s = b.new_context(locale='tr-TR').new_page(); s.hata = []; s.on('pageerror', lambda e: s.hata.append(str(e))); s.on('dialog', lambda d: d.accept()); s.goto(f'{A}?lang={dil}')
        s.wait_for_function("() => document.getElementById('status').textContent.includes('ms')", timeout=60000); return s
    def tara(s, dosyalar): s.set_input_files('#fileInput', dosyalar); s.wait_for_selector('#prRisk .pill', timeout=60000)
    risk = lambda s: ' '.join(s.inner_text('#prRisk').split())

    s = ac(); s.fill('#sql', 'SELECT benim FROM uzun_emek'); tara(s, SQL)
    s.click('#projSingleBtn'); ok('yazılan sorgu varken klasör: tek sorguya dönünce Geri getir görünür', s.is_visible('#restoreBtn'))
    s.click('#restoreBtn'); ok('Geri getir yazıyı döndürür', s.input_value('#sql') == 'SELECT benim FROM uzun_emek', s.input_value('#sql')); ok('sayfa hatası yok', not s.hata, s.hata); s.context.close()

    s = ac(); tara(s, SQL); ok('örnek açıkken klasör: Geri getir çıkmaz', s.evaluate("() => document.getElementById('lostBar').hidden")); once = risk(s)
    s.evaluate("() => document.getElementById('prtab-findings').click()"); s.evaluate("() => { document.getElementById('ruleBox').open = true; }")
    s.select_option('[data-rule=divZero]', 'yuksek'); s.wait_for_function("() => /5 dosyada yüksek/.test(document.getElementById('prRisk').innerText)", timeout=60000); ok('kural yükseltilince açık tarama yenilenir', '5 dosyada yüksek' in risk(s), (once, risk(s)))
    ok('açık sekme durur', s.get_attribute('#prtab-findings', 'aria-selected') == 'true'); ok('önceki tarama kıyası uydurulmaz', 'önceki' not in s.inner_text('#prSchema').lower(), s.inner_text('#prSchema'))
    s.evaluate("() => document.getElementById('prtab-files').click()"); s.click('[data-propen]'); s.wait_for_selector('#result:not([hidden])'); s.select_option('[data-rule=divZero]', 'kapali'); s.wait_for_timeout(800)
    ok('dosya açıkken kural değişince dosyada kalınır', s.is_visible('#result') and not s.is_visible('#project')); s.click('#backBtn')
    s.wait_for_function("() => !/yüksek/.test(document.getElementById('prRisk').innerText)", timeout=60000); ok('projeye dönünce tarama yeni kuralla', 'yüksek' not in risk(s), risk(s))
    s.evaluate("() => document.getElementById('cfgReset').click()"); s.wait_for_timeout(1500); ok('sıfırlanınca ilk sonuç döner', risk(s) == once, (once, risk(s))); ok('sayfa hatası yok', not s.hata, s.hata); s.context.close()

    for dil, temiz, yok in (('tr', '0 dosya temiz', '3 dosyada sorgu yok'), ('en', '0 files clean', '3 files without a query')):
        s = ac(dil); tara(s, BOS); ok(f'{dil}: boş dosyalar temiz sayılmaz', temiz in risk(s) and yok in risk(s), risk(s)); s.context.close()
    b.close()
print(f'{sum(sonuc)}/{len(sonuc)} geçti'); sys.exit(0 if all(sonuc) else 1)
