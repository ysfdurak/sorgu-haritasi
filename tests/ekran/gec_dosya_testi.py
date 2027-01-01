"""Büyük dosya okunurken başka dosya, örnek ya da "Temizle" seçilirse geç biten eski okuma ekranı ezmez (1 Ocak 2027).
Kullanım: python3 tests/ekran/gec_dosya_testi.py --adres http://localhost:8080/"""
import argparse, sys
from playwright.sync_api import sync_playwright

a = argparse.ArgumentParser(); a.add_argument('--adres', required=True); a = a.parse_args()
hata = []
def ok(k, m, *x):
    print(('  ok  ' if k else '  HATA') + ' ' + m, *([] if k else x))
    if not k: hata.append(m)
# Adı "buyuk" ile başlayan dosyanın okunması 900 ms sürer: gerçek büyük dosyanın yaptığı, her makinede aynı
GECIK = "const o = Blob.prototype.arrayBuffer; Blob.prototype.arrayBuffer = async function () { const b = await o.call(this); if (/^buyuk/.test(this.name || '')) await new Promise(r => setTimeout(r, 900)); return b; }"
d = lambda ad, sql: {'name': ad, 'mimeType': 'text/plain', 'buffer': sql.encode()}
BUYUK, KUCUK = d('buyuk.sql', 'SELECT eski_sutun FROM eski_tablo'), d('kucuk.sql', 'SELECT yeni_sutun FROM yeni_tablo')
with sync_playwright() as p:
    b = p.chromium.launch()
    for ad in ('dosya sonra dosya', 'klasör sonra dosya', 'dosya sonra klasör', 'dosya sonra temizle', 'dosya sonra çalıştır'):
        s = b.new_page(); er = []; s.on('pageerror', lambda e: er.append(str(e))); s.add_init_script(GECIK); s.goto(a.adres)
        s.wait_for_function("() => !!document.getElementById('status').textContent.trim() && !document.getElementById('runBtn').disabled")
        ver = lambda fs: s.evaluate("""fs => { const t = new DataTransfer(); for (const f of fs) t.items.add(new File([f.t], f.n)); document.getElementById('drop').dispatchEvent(new DragEvent('drop', { dataTransfer: t, bubbles: true, cancelable: true })); }""", [{'n': f['name'], 't': f['buffer'].decode()} for f in fs])
        ver([BUYUK, d('buyuk2.sql', 'SELECT 1 AS x FROM eski_tablo')] if ad.startswith('klasör') else [BUYUK])
        s.wait_for_timeout(100)
        if ad.endswith('sonra dosya'): ver([KUCUK])
        elif ad.endswith('klasör'): ver([KUCUK, d('b.sql', 'SELECT z FROM yeni_tablo2')])
        elif ad.endswith('temizle'): s.click('#clearBtn')
        else: s.fill('#sql', KUCUK['buffer'].decode()); s.click('#runBtn')
        s.wait_for_timeout(2600)
        kutu, metin = s.input_value('#sql'), s.locator('body').inner_text()
        ok('eski_' not in kutu and 'eski_' not in metin, ad + ': eski dosya ekrana gelmez', kutu[:60])
        if not ad.endswith('temizle'): ok('yeni_' in kutu + metin or 'kucuk.sql' in metin, ad + ': son seçilen ekranda', kutu[:60])
        ok(not er, ad + ': sayfa hatası yok', er); s.close()
    b.close()
print('HATA: ' + '; '.join(hata) if hata else 'hepsi geçti'); sys.exit(1 if hata else 0)
