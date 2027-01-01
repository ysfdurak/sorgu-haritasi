#!/usr/bin/env python3
"""SSMS paketinin iki sayfası gerçek tarayıcıda, file:// adresinden (önce: cd ssms && npm ci && node build.mjs):
SSM-01  Harita sayfası gömülü sorguyu çözer; örnek sorgu değil, dosyanın adı başlıkta.
SSM-02  Hiçbir ağ isteği çıkmaz, konsol hatası yoktur; büyük betikte sayfa işçiyle çalışır.
SSM-03  İngilizcede görünen metinde Türkçe kalmaz.
SSM-04  Kurulum sayfası klasörün yerini doğru yazar (boşluklu ve Türkçe harfli yolda da); betiği CSP özetiyle çalışır, Kopyala yanıt verir.
"""
import os
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

from playwright.sync_api import sync_playwright

KOK = Path(__file__).resolve().parents[2]
HATA = []


def kontrol(ad, kosul, ayrinti=''):
    print(('  ok  ' if kosul else 'HATA  ') + ad + ('' if kosul else f'  ({ayrinti})'))
    if not kosul:
        HATA.append(ad)


gecici = Path(tempfile.mkdtemp())
paket = gecici / 'Sorgu Haritası paketi'
shutil.copytree(KOK / 'ssms/dist', paket)
SQL = "SELECT s.id, COALESCE(m.ad, N'none') AS ad -- </script>\nFROM siparis s LEFT JOIN musteri m ON m.id = s.musteri_id\nWHERE m.ulke = N'TR';\n"
buyuk = SQL + ''.join(f"\nSELECT t{i}.a, COUNT(*) AS n FROM dbo.tablo{i} AS t{i} WHERE t{i}.b > {i} GROUP BY t{i}.a;" for i in range(1500))


def calistir(sql, dil):
    d = gecici / 'rapor 1.sql'
    d.write_text(sql, encoding='utf-16')
    ortam = dict(os.environ, LOCALAPPDATA=str(gecici / 'yerel'), PATH=os.environ['PATH'])
    c = subprocess.run(['node', str(paket / 'ssms.cjs'), str(d), '--dil', dil, '--harita', 'evet'], capture_output=True, env=ortam, timeout=60)
    assert c.returncode == 0, c
    return (gecici / 'yerel/QueryMap/harita/harita.html').as_uri(), c.stdout.decode()


with sync_playwright() as p:
    b = p.chromium.launch()
    for ad, sql, dil in [('küçük', SQL, 'tr'), ('büyük', buyuk, 'en')]:
        adres, cikti = calistir(sql, dil)
        s = b.new_page()
        istek, hata = [], []
        s.on('request', lambda r: istek.append(r.url) if not r.url.startswith(('file:', 'data:', 'blob:')) else None)
        s.on('pageerror', lambda e: hata.append(str(e)))
        s.on('console', lambda m: hata.append(m.text) if m.type == 'error' else None)
        s.goto(adres)
        s.locator('#panel svg').first.wait_for(timeout=40000)  # sayfa eval'e kapalı: wait_for_function kullanılamaz
        kontrol(f'SSM-01 {ad}: dosyanın sorgusu açıldı', s.title().startswith('rapor 1.sql') and s.input_value('#sql').startswith('SELECT s.id') and s.locator('#sampleBadge').is_hidden(), s.title())
        kontrol(f'SSM-01 {ad}: harita ve risk var', s.locator('#panel svg').count() > 0 and s.locator('#riskSum').inner_text() != '')
        kontrol(f'SSM-02 {ad}: ağ isteği ve hata yok', not istek and not hata, f'{istek[:3]} {hata[:3]}')
        kontrol(f'SSM-02 {ad}: işçi çalışıyor', len(s.workers) == 1, len(s.workers))
        if dil == 'en':
            metin = s.locator('body').inner_text()
            kontrol('SSM-03 İngilizcede Türkçe metin yok', not any(k in metin for k in ('Sorgu Haritası ·', 'sütun', 'tablo ', 'ifade', 'Diyalekt')), [k + ': ' + metin[max(0, metin.find(k) - 60):metin.find(k) + 40] for k in ('Sorgu Haritası ·', 'sütun', 'tablo ', 'ifade', 'Diyalekt') if k in metin])
        s.close()
    s = b.new_page(locale='tr-TR')
    kur_hata = []
    s.on('pageerror', lambda e: kur_hata.append(str(e)))
    s.on('console', lambda m: kur_hata.append(m.text) if m.type == 'error' else None)  # CSP engeli konsola hata yazar
    s.goto((paket / 'KURULUM.html').as_uri())
    beklenen = str(paket).replace('/', '\\')
    kontrol('SSM-04 komut yolu doğru', s.inner_text('#a2') == beklenen + '\\node.exe', s.inner_text('#a2'))
    kontrol('SSM-04 bağımsız değişken doğru', s.inner_text('#a3') == f'"{beklenen}\\ssms.cjs" "$(ItemPath)" --dil tr', s.inner_text('#a3'))
    kontrol('SSM-04 betik çalıştı (CSP özeti doğru)', s.inner_text('[data-k="a2"]') == 'Kopyala', s.inner_text('[data-k="a2"]'))
    s.click('[data-k="a2"]')
    s.locator('#mesaj').filter(has_text='Kopya').wait_for(timeout=5000)
    kontrol('SSM-04 Kopyala yanıt verir', s.inner_text('#mesaj').startswith(('Kopyalandı', 'Kopyalanamadı')), s.inner_text('#mesaj'))
    s.click('#dil')
    kontrol('SSM-04 İngilizceye geçer', '--lang en' in s.inner_text('#a3') and not any(h in s.inner_text('ol') for h in 'ığşİ'))
    kontrol('SSM-04 kurulum sayfasında hata yok (CSP engeli dahil)', not kur_hata, kur_hata[:3])
    s.set_viewport_size({'width': 900, 'height': 1000})
    s.screenshot(path='/tmp/kur.png')
    b.close()
print('Hata:', HATA) if HATA else print('SSMS paketi: temiz')
sys.exit(1 if HATA else 0)
