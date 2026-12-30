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
s = None


def pencereler():
    return [w for w in Desktop(backend='uia').windows() if w.process_id() == s.pid]


def yazilar(w, sinir=60):
    """Penceredeki yazılar günlüğe: görüntü dosyasına ulaşılamadığında ne olduğu buradan okunur."""
    try:
        return [f'{x.element_info.control_type}:{x.window_text()[:160]}' for x in w.descendants() if x.window_text().strip()][:sinir]
    except Exception as e:
        return [repr(e)]


def ac(ek):
    """SSMS'i verilen seçeneklerle açar; ana pencere gelince onu verir. Seçeneği tanımazsa yalnız uyarı kutusu çıkar: None."""
    global s
    print('açılıyor', ek, flush=True)
    s = subprocess.Popen([SSMS, str(BETIK), *ek])
    son, onceki = time.time() + 240, None
    while time.time() < son:
        time.sleep(4)
        ws = pencereler()
        durum = [(w.window_text(), w.element_info.class_name) for w in ws]
        if durum != onceki:
            onceki = durum; print(durum, flush=True)
            for w in ws:
                print('   ', yazilar(w), flush=True)
        ana = next((w for w in ws if w.element_info.class_name != '#32770' and 'Management Studio' in w.window_text()), None)
        kutu = [w for w in ws if w is not ana]
        ic = [c for c in ana.children(control_type='Window')] if ana else []
        if ana is None and any('nvalid' in t or 'Usage' in t or 'usage' in t for w in kutu for t in yazilar(w)):
            s.kill(); return None
        if ana and ana.is_enabled() and not ic and not kutu:
            return ana
        for alt in ic + (kutu if ana else [w for w in kutu if w.element_info.class_name != '#32770']):
            print('kapatılıyor:', alt.window_text(), yazilar(alt, 25), flush=True)
            try:
                alt.set_focus(); keyboard.send_keys('{ESC}')
            except Exception as e:
                print('kapatılamadı', repr(e))
    cek('acilmadi')
    return None


ana = None
for ek in (['-nosplash', '-log', str(gunluk)], ['-nosplash', '-log'], ['-nosplash'], []):
    ana = ac(ek)
    if ana:
        break
cek('acilis')
kontrol('SSMS betikle açıldı', bool(ana) and 'deneme.sql' in ' '.join([ana.window_text()] + yazilar(ana, 400)), ana and yazilar(ana, 400))
if not ana:
    sys.exit(1)


def menu():
    ana.set_focus()
    m = next(x for x in ana.descendants(control_type='MenuItem') if x.window_text() in ('Tools', 'Araçlar'))
    m.click_input(); time.sleep(2); cek('menu')
    o = next((x for w in pencereler() for x in w.descendants(control_type='MenuItem') if 'Query Map' in x.window_text()), None)
    if not o:
        keyboard.send_keys('{ESC}{ESC}'); return None
    o.click_input(); return True


kontrol('Araçlar menüsünde komut var', bekle(menu, 60, 5), getattr(bekle, 'son', ''))
time.sleep(12); cek('panel'); print('açık pencerede:', yazilar(ana, 120))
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
import re
for gunluk in [gunluk, *Path(os.environ['APPDATA'], 'Microsoft').glob('**/ActivityLog.xml')]:
    if not gunluk.exists():
        continue
    print('günlük:', gunluk)
    g = gunluk.read_bytes().decode('utf-16', 'replace')
    for e in re.findall(r'<entry>.*?</entry>', g, re.S):
        if 'QueryMap' in e or 'Query Map' in e or '7c1f0d52' in e.lower():
            print(re.sub(r'\s+', ' ', e)[:900])
s.kill()
print('Hata:', HATA) if HATA else print('SSMS dumanı: temiz')
sys.exit(1 if HATA else 0)
