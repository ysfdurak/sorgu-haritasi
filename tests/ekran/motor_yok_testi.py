#!/usr/bin/env python3
"""19 Aralık 2026 kararı: Measure Sieve'in ortak motoru (web/js/ortak/core.js) yüklenemezse tarama yine yapılır,
Power BI "kullanılmayan" listesi gösterilmez, "hesaplanamadı" yazar. Motor yüklenince liste gelir.
Kullanım: python3 tests/ekran/motor_yok_testi.py http://localhost:8080/"""
import json, os, re, sys, tempfile
from playwright.sync_api import sync_playwright

adres, hata = sys.argv[1], 0
kok = tempfile.mkdtemp()
def yaz(yol, icerik):
    os.makedirs(os.path.dirname(os.path.join(kok, yol)), exist_ok=True)
    with open(os.path.join(kok, yol), 'w', encoding='utf-8') as f: f.write(icerik)
olcu = lambda n: {'Measure': {'Expression': {'SourceRef': {'Entity': 'Sales'}}, 'Property': n}}
yaz('P/R.SemanticModel/model.bim', json.dumps({'model': {'tables': [{'name': 'Sales', 'columns': [{'name': 'Amt', 'sourceColumn': 'Amt'}], 'measures': [{'name': 'A', 'expression': 'SUM(Sales[Amt])'}, {'name': 'C', 'expression': '[A]*3'}]}]}}))
yaz('P/R.Report/definition/pages/p1/page.json', '{"name":"p1","displayName":"Ana"}')
yaz('P/R.Report/definition/pages/p1/visuals/v1/visual.json', json.dumps({'name': 'v1', 'visual': {'visualType': 'card', 'query': {'queryState': {'Values': {'projections': [{'field': olcu('A')}]}}}}}))

with sync_playwright() as p:
    t = p.chromium.launch()
    for engel, en, dil in ((True, 1280, 'tr'), (True, 390, 'en'), (False, 1280, 'tr')):
        # Kural (ysfdurak.com hata defteri, 24 Aralık 2026): route() kullanan test service worker'ı engeller; worker'ın istekleri route()'a uğramaz
        s = t.new_page(viewport={'width': en, 'height': 900}, service_workers='block'); hatalar = []; s.on('pageerror', lambda e: hatalar.append(str(e)))
        if engel: s.route('**/ortak/core.js*', lambda r: r.abort())
        s.goto(adres + '?lang=' + dil); s.wait_for_timeout(1200)
        s.set_input_files('#folderInput', kok)
        s.wait_for_selector('#prTabs [role=tab]', timeout=20000)
        s.locator('#prTabs [role=tab]', has_text='Power BI').first.click(); s.wait_for_timeout(600)
        metin = s.inner_text('body')
        yok = 'hesaplanamadı' in metin or 'could not be computed' in metin
        liste = re.search(r'(kullanılmayan|unused): \d', metin)
        dogru = (yok and not liste) if engel else (liste and not yok)
        tasma = s.evaluate('document.documentElement.scrollWidth') > en
        ad = f"{'motor yok' if engel else 'motor var'} {en} px {dil}"
        if not dogru or tasma or hatalar or 'undefined' in metin:
            hata += 1; print('✗', ad, {'hesaplanamadı': yok, 'liste': bool(liste), 'taşma': tasma, 'hata': hatalar})
        else: print('✓', ad)
        s.close()
sys.exit(1 if hata else 0)
