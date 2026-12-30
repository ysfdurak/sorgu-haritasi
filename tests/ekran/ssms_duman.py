"""Gerçek SSMS'te uçtan uca (yalnız Windows, .github/workflows/ssms-eklenti.yml): python ssms_duman.py <Ssms.exe> <görüntü klasörü>
SSMS betikle açılır, Araçlar menüsünden panel açılır; paneldeki sayfaya hata ayıklama kapısından bağlanılıp şunlar denenir:
bulgular görünür · bulguya basınca imleç o satıra gider · düzeltme sorguya yazılır · Ctrl+Z geri alır · elle yazınca panel yenilenir."""
import os, subprocess, sys, time
from pathlib import Path
from PIL import ImageGrab
from playwright.sync_api import sync_playwright
from pywinauto import Desktop, keyboard

SSMS, CIKTI = sys.argv[1], Path(sys.argv[2])
CIKTI.mkdir(parents=True, exist_ok=True)
sira = [0]
HATA = []


def cek(ad):
    sira[0] += 1
    ImageGrab.grab().save(CIKTI / f'{sira[0]:02d}-{ad}.png')


def kontrol(ad, kosul, ek=''):
    print(('  ok  ' if kosul else 'HATA  ') + ad + ('' if kosul else f'  ({str(ek)[:400]})'), flush=True)
    if not kosul:
        HATA.append(ad)


def bekle(islev, sn=30, ara=.5):
    son = time.time() + sn
    while time.time() < son:
        try:
            r = islev()
            if r:
                return r
        except Exception as e:  # pencere o an kurulmamış olabilir
            bekle.son = e
        time.sleep(ara)
    return None


BETIK = Path(os.environ['TEMP']) / 'deneme.sql'
SQL = "SELECT d.depo_adi, SUM(t.adet) AS toplam\r\nFROM dbo.toplama t\r\n  JOIN dbo.depo d ON d.id = t.depo_id\r\n  LEFT JOIN dbo.hedef h ON h.depo_id = d.id\r\nWHERE h.yil = 2026 AND d.kapanis = NULL\r\nGROUP BY d.depo_adi;\r\nGO\r\nUPDATE dbo.stok SET miktar = 0;\r\n"
BETIK.write_bytes(b'\xef\xbb\xbf' + SQL.encode())
os.environ['WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS'] = '--remote-debugging-port=9333'
gunluk = CIKTI / 'ActivityLog.xml'
s = subprocess.Popen([SSMS, str(BETIK), '-nosplash', '-log', str(gunluk)])


def pencereler():
    return [w for w in Desktop(backend='uia').windows() if w.process_id() == s.pid]


ana = None
son = time.time() + 240
while time.time() < son:
    ws = pencereler()
    print([(w.window_text(), w.element_info.class_name) for w in ws], flush=True)
    ana = next((w for w in ws if 'Management Studio' in w.window_text() and w.is_enabled()), None)
    if ana and 'deneme.sql' in ana.window_text():
        break
    for w in ws:  # bağlantı ve ilk açılış pencereleri: Esc
        for alt in [w] + [c for c in w.children(control_type='Window')]:
            if 'Management Studio' not in alt.window_text() or alt is not w:
                try:
                    alt.set_focus(); keyboard.send_keys('{ESC}')
                except Exception as e:
                    print('kapatılamadı', e)
    time.sleep(5)
cek('acilis')
kontrol('SSMS betikle açıldı', bool(ana), [w.window_text() for w in pencereler()])


def menu():
    ana.set_focus()
    m = next(x for x in ana.descendants(control_type='MenuItem') if x.window_text() in ('Tools', 'Araçlar'))
    m.click_input(); time.sleep(2); cek('menu')
    o = next((x for w in pencereler() for x in w.descendants(control_type='MenuItem') if 'Query Map' in x.window_text()), None)
    if not o:
        keyboard.send_keys('{ESC}{ESC}'); return None
    o.click_input(); return True


kontrol('Araçlar menüsünde komut var', bekle(menu, 60, 5), getattr(bekle, 'son', ''))
time.sleep(12); cek('panel')
with sync_playwright() as p:
    b = bekle(lambda: p.chromium.connect_over_cdp('http://127.0.0.1:9333'), 60, 3)
    kontrol('panel sayfası açıldı', bool(b), getattr(bekle, 'son', ''))
    if b:
        s1 = next(x for c in b.contexts for x in c.pages if 'querymap.invalid' in x.url)
        kontrol('bulgular geldi', bekle(lambda: s1.locator('.bul').count() >= 3, 30), s1.inner_text('body'))
        print(s1.inner_text('body'))
        ilk = s1.locator('.bul').count()
        s1.locator('.bas').nth(0).click(); time.sleep(1.5); cek('satira-git')
        nl = s1.locator('.bul', has_text='NULL').filter(has_not_text='LEFT JOIN').first
        nl.locator('.bas').click()
        dz = s1.locator('.dg.ana').first; dz.click()
        kontrol('düzeltme sorguya yazıldı', bekle(lambda: s1.locator('.bul').count() == ilk - 1, 15), s1.inner_text('body'))
        cek('duzeltme')
        ana.set_focus(); time.sleep(1); keyboard.send_keys('^z')
        kontrol('Ctrl+Z geri aldı', bekle(lambda: s1.locator('.bul').count() == ilk, 15), s1.inner_text('body'))
        keyboard.send_keys('^{END}'); keyboard.send_keys('DELETE FROM dbo.y;', with_spaces=True)
        kontrol('yazınca panel yenilendi (kaydetmeden)', bekle(lambda: s1.locator('.bul').count() == ilk + 1, 15), s1.inner_text('body'))
        s1.click('[data-sekme=harita]'); time.sleep(1); cek('harita')
        s1.screenshot(path=str(CIKTI / 'panel-harita.png'))
if gunluk.exists():
    import re
    g = gunluk.read_bytes().decode('utf-16', 'replace')
    for e in re.findall(r'<entry>.*?</entry>', g, re.S):
        if 'QueryMap' in e or 'Query Map' in e or '7c1f0d52' in e.lower():
            print(re.sub(r'\s+', ' ', e)[:900])
s.kill()
print('Hata:', HATA) if HATA else print('SSMS dumanı: temiz')
sys.exit(1 if HATA else 0)
