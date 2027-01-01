#!/usr/bin/env python3
"""Çevrimdışı çalışma gerçek tarayıcıda (26 Aralık 2026):
CVD-01  İlk açılıştan sonra internet kesilince sayfa yeniden açılır ve örnek sorgunun haritası çıkar.
CVD-02  İnternetsizken İngilizce adres (?lang=en) de açılır.
CVD-03  Uygulama bir alt klasöre kurulmuşken de (kurum paketi) aynı şekilde çalışır.
CVD-04  İnternetsizken klasör taraması ve Power BI kullanım listesi çalışır (sonradan yüklenen parçalar önbellekten gelir).

Kullanım: python3 tests/ekran/cevrimdisi_testi.py   (web/ klasörünü kendisi sunar ve service worker'ı kendisi kaydeder; uygulama yalnız HTTPS'te kaydeder)
"""
import functools
import http.server
import json
import os
import re
import sys
import tempfile
import threading
from pathlib import Path

from playwright.sync_api import sync_playwright

KOK = Path(__file__).resolve().parents[2]
HATA = []


def kontrol(ad, kosul, ayrinti=''):
    print(('  ok  ' if kosul else 'HATA  ') + ad + ('' if kosul else f'  ({ayrinti})'))
    if not kosul:
        HATA.append(ad)


def pbip_klasoru():
    kok = tempfile.mkdtemp()

    def yaz(yol, icerik):
        os.makedirs(os.path.dirname(os.path.join(kok, yol)), exist_ok=True)
        with open(os.path.join(kok, yol), 'w', encoding='utf-8') as f:
            f.write(icerik)
    olcu = lambda n: {'Measure': {'Expression': {'SourceRef': {'Entity': 'Sales'}}, 'Property': n}}
    yaz('P/R.SemanticModel/model.bim', json.dumps({'model': {'tables': [{'name': 'Sales', 'columns': [{'name': 'Amt', 'sourceColumn': 'Amt'}],
        'measures': [{'name': 'A', 'expression': 'SUM(Sales[Amt])'}, {'name': 'B', 'expression': '1+1'}],
        'partitions': [{'name': 'p', 'source': {'type': 'm', 'expression': 'let S = 1 in S'}}]}]}}))
    yaz('P/R.Report/definition/pages/p1/page.json', '{"name":"p1","displayName":"Ana"}')
    yaz('P/R.Report/definition/pages/p1/visuals/v1/visual.json', json.dumps({'name': 'v1', 'visual': {'visualType': 'card', 'query': {'queryState': {'Values': {'projections': [{'field': olcu('A'), 'queryRef': 'Sales.A'}]}}}}}))
    yaz('P/q.sql', 'SELECT s.Amt FROM Sales s LEFT JOIN Dim d ON d.Id = s.Id WHERE d.Ad = 1;')
    return kok


class Sunucu(http.server.SimpleHTTPRequestHandler):
    """web/ klasörünü hem kökten hem /alt/ ön ekiyle sunar (alt klasöre kurulum)."""
    extensions_map = {**http.server.SimpleHTTPRequestHandler.extensions_map, '.js': 'text/javascript', '.webmanifest': 'application/manifest+json'}

    def translate_path(self, path):
        if path.startswith('/alt/'):
            path = path[4:]
        return super().translate_path(path)

    def end_headers(self):
        # Tarayıcının kendi HTTP önbelleği devreye girmesin: test, dosyanın service worker önbelleğinden geldiğini
        # sınamalı. Bu satır yokken önbellek listesinden bir dosya silinse de test geçiyordu (ters deneyle görüldü).
        self.send_header('Cache-Control', 'no-store')
        super().end_headers()

    def log_message(self, *a):
        pass


def dene(br, adres, ad, klasor):
    ctx = br.new_context(locale='tr-TR', viewport={'width': 1280, 'height': 900})
    p = ctx.new_page()
    hatalar = []
    p.on('pageerror', lambda e: hatalar.append(str(e)))
    p.goto(adres)
    p.wait_for_selector('#sampleBtn')
    # Uygulama worker'ı yalnız HTTPS'te kaydeder; burada (localhost) test kendisi kaydeder. Sınanan sw.js ve önbellek listesidir.
    p.evaluate("() => navigator.serviceWorker.register('sw.js')")
    # Service worker kurulup sayfayı devralana kadar bekle; önbellek listesinin tamamı inmiş olur.
    p.wait_for_function('() => navigator.serviceWorker && navigator.serviceWorker.controller', timeout=30000)
    p.evaluate('() => navigator.serviceWorker.ready')
    ctx.set_offline(True)
    dis = []
    # Sayfadan ayrılırken tarayıcının iptal ettiği istek (worker dosyası) başarısız sayılmaz; Playwright 1.66 bunu bildirir (28 Aralık 2026)
    p.on('requestfailed', lambda r: None if 'ERR_ABORTED' in (r.failure or '') else dis.append(r.url))

    p.reload()
    p.wait_for_selector('#sampleBtn', timeout=30000)
    p.click('#sampleBtn')
    p.wait_for_function("() => { const r = document.getElementById('result'); return r && !r.hidden && document.getElementById('summary').innerText.trim().length > 0; }", timeout=30000)
    kontrol(f'{ad}: internetsiz yeniden açılır, örnek sorgunun haritası çıkar', p.locator('#panel svg, #panel .map, #panel *').count() > 0 and p.inner_text('#summary').strip() != '', p.inner_text('#summary')[:80])
    kontrol(f'{ad}: internetsizken başarısız istek yok', not dis, dis[:3])

    p.goto(adres + '?lang=en')
    p.wait_for_selector('#sampleBtn', timeout=30000)
    kontrol(f'{ad}: internetsiz İngilizce adres açılır', p.evaluate('() => document.documentElement.lang') == 'en', p.evaluate('() => document.documentElement.lang'))

    p.goto(adres)
    p.wait_for_selector('#folderInput', state='attached', timeout=30000)
    p.set_input_files('#folderInput', klasor)
    p.wait_for_selector('#prTabs [role=tab]', timeout=30000)
    p.locator('#prTabs [role=tab]', has_text='Power BI').first.click()
    p.wait_for_timeout(800)
    metin = p.inner_text('body')
    kontrol(f'{ad}: internetsizken klasör taranır, Power BI kullanım listesi gelir', bool(re.search(r'kullanılmayan: \d', metin)) and 'hesaplanamadı' not in metin, metin[:120].replace('\n', ' '))
    kontrol(f'{ad}: internetsizken başarısız istek yok (klasör)', not dis, dis[:3])
    kontrol(f'{ad}: sayfa hatası yok', not hatalar, hatalar[:2])
    ctx.close()


def main():
    s = http.server.ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(Sunucu, directory=str(KOK / 'web')))
    threading.Thread(target=s.serve_forever, daemon=True).start()
    kok = f'http://localhost:{s.server_port}/'
    klasor = pbip_klasoru()
    with sync_playwright() as pw:
        br = pw.chromium.launch()
        print('CVD kökte')
        dene(br, kok, 'kök', klasor)
        print('CVD alt klasörde')
        dene(br, kok + 'alt/', 'alt klasör', klasor)
        br.close()
    print('\n' + ('%d hata' % len(HATA) if HATA else 'Çevrimdışı testi geçti'))
    sys.exit(1 if HATA else 0)


if __name__ == '__main__':
    main()
