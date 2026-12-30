"""Gerçek SSMS'te uçtan uca (yalnız Windows, .github/workflows/ssms-eklenti.yml): python ssms_duman.py <Ssms.exe> <görüntü klasörü>
SSMS betikle açılır, Araçlar menüsünden panel açılır; panel ekran okuyucunun gördüğü yoldan (UI Automation) okunur ve gerçek fareyle denenir:
bulgular görünür · bulguya basınca imleç o satıra gider · düzeltme sorguya yazılır · Ctrl+Z geri alır · elle yazınca panel yenilenir."""
import os, re, subprocess, sys, time
from pathlib import Path
from PIL import ImageGrab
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
        # İlk açılış ekranı da aynı adı taşır; ana pencere menüsünden tanınır
        ana = next((w for w in ws if 'Management Studio' in w.window_text() and any(x.window_text() in ('File', 'Dosya') for x in w.descendants(control_type='MenuItem'))), None)
        atla = next((x for w in ws for x in w.descendants(control_type='Button') if x.window_text().startswith(('Skip', 'Start SQL', 'Start SSMS', 'Continue', 'Not now'))), None)
        if atla:
            print('geçiliyor:', atla.window_text(), flush=True); atla.click_input(); continue
        kutu = [w for w in ws if w is not ana]
        ic = [c for c in ana.children(control_type='Window')] if ana else []
        if ana is None and any(w.element_info.class_name == '#32770' for w in kutu):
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
for ek in (['-nosplash', '-log'], ['-nosplash'], []):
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


def bulgular():
    """Paneldeki bulgu başlıkları: adı 'line N' ile biten düğmeler."""
    return [x for x in ana.descendants(control_type='Button') if re.search(r'(line|satır) \d+$', x.window_text().strip()) and re.match(r'(High|Medium|Info|Yüksek|Orta|Bilgi)', x.window_text().strip())]


def odak(ne):
    """Klavyenin gittiği pencere (sınıf adları, içten dışa) ve sorgu metninin sonu."""
    import ctypes
    from ctypes import wintypes as w
    class G(ctypes.Structure):
        _fields_ = [('cb', w.DWORD), ('flags', w.DWORD), ('a', w.HWND), ('f', w.HWND), ('c', w.HWND), ('m', w.HWND), ('s', w.HWND), ('k', w.HWND), ('r', w.RECT)]
    u = ctypes.windll.user32; u.GetParent.restype = w.HWND; u.GetParent.argtypes = [w.HWND]; u.GetClassNameW.argtypes = [w.HWND, w.LPWSTR, ctypes.c_int]
    g = G(cb=ctypes.sizeof(G)); u.GetGUIThreadInfo(0, ctypes.byref(g)); h, ad = g.f, []
    while h and len(ad) < 8:
        b = ctypes.create_unicode_buffer(120); u.GetClassNameW(h, b, 120); ad.append(b.value); h = u.GetParent(h)
    print('odak', ne, ad, flush=True)
    for x in ana.descendants(control_type='Edit') + ana.descendants(control_type='Document'):
        try:
            m = x.iface_text.DocumentRange.GetText(-1)
            if 'dbo.toplama' in m:
                print('  sorgu metni sonu:', repr(m[-90:]), flush=True)
        except Exception:
            pass


def sayi():
    return len(bulgular())


def bas(ad):
    x = next(x for x in ana.descendants(control_type='Button') + ana.descendants(control_type='TabItem') if re.search(ad, x.window_text()))
    x.click_input(); time.sleep(1.5)


kontrol('panel sorguyu okudu, bulgular geldi', bekle(lambda: sayi() >= 3, 60, 2), yazilar(ana, 400)[-60:])
ilk = sayi()
print([x.window_text() for x in bulgular()], flush=True)
if ilk:
    next(x for x in bulgular() if 'never true' in x.window_text() or 'hiçbir zaman' in x.window_text()).click_input(); time.sleep(1.5); cek('satira-git')
    kontrol('bulgu açıldı', any('Suggestion' in t or 'Öneri' in t for t in yazilar(ana, 900)))
    bas('Fix in query|Sorguda düzelt')
    kontrol('düzeltme sorguya yazıldı', bekle(lambda: sayi() == ilk - 1, 15), [x.window_text() for x in bulgular()])
    cek('duzeltme')
    keyboard.send_keys('^z')   # odak düzeltmeden sonra sorguda olmalı
    kontrol('Ctrl+Z geri aldı', bekle(lambda: sayi() == ilk, 15), [x.window_text() for x in bulgular()])
    time.sleep(2)   # geri almadan sonra liste yeniden çizilir; o sırada alınan konum bayat olur ve tıklama boşluğa düşer
    sayilar = lambda: sum('INNER JOIN yaz' in t or 'write INNER JOIN' in t for t in yazilar(ana, 900))
    for _ in range(3):
        bulgular()[-1].click_input(); time.sleep(1.5)
        if sayilar():
            break
    kontrol('ikinci bulgu açıldı', sayilar(), yazilar(ana, 900)[-30:])
    odak('bulgudan sonra')
    keyboard.send_keys('^{END}{ENTER}'); time.sleep(1); keyboard.send_keys('DELETE FROM dbo.y;', with_spaces=True); time.sleep(2); odak('yazınca'); cek('yazinca')
    kontrol('yazınca panel yenilendi (kaydetmeden)', bekle(lambda: sayi() == ilk + 1, 25, 1), [t for t in yazilar(ana, 900) if 'DELETE' in t or 'dbo.y' in t] + [x.window_text() for x in bulgular()])
    bas('^(Map|Harita)$'); cek('harita')
    kontrol('harita çizildi', any('dbo.y' in t or 'dbo.toplama' in t for t in yazilar(ana, 900)), yazilar(ana, 900)[-40:])
for gunluk in [gunluk, *Path(os.environ['APPDATA'], 'Microsoft').glob('**/ActivityLog.xml')]:
    if not gunluk.exists():
        continue
    print('günlük:', gunluk)
    g = gunluk.read_bytes().decode('utf-16', 'replace')
    for e in [e for e in re.findall(r'<entry>.*?</entry>', g, re.S) if re.search('QueryMap|Query Map|7c1f0d52', e, re.I)][:25]:
        print(re.sub(r'\s+', ' ', e)[:900])
s.kill()
print('Hata:', HATA) if HATA else print('SSMS dumanı: temiz')
sys.exit(1 if HATA else 0)
