# SSMS eklentisi (deneme)

SSMS'in içinde, sorgunun yanında duran panel: bulgular, harita, sütunların kaynağı. Yazma durunca kendiliğinden yenilenir; kaydetmek gerekmez.

- `panel/`: sayfa; çözümleme web sürümüyle aynı çekirdekte (`web/js`), WebView2 içinde. Ağ isteği ve ayrı program yok.
- `src/`: C# kabuk. Yalnız Visual Studio SDK'sının açık API'si kullanılır; SSMS'in iç derlemelerine başvurulmaz.
- `derle.ps1`: iki paket: SSMS 21/22 için `.vsix`, SSMS 18/19/20 için klasör ve `kur.ps1` (`-Kaldir` ile kaldırır).
- Denetim: `tests/ekran/panel_testi.py` (sahte köprü) ve `tests/ekran/ssms_duman.py` (gerçek SSMS 18 ve 22, `ssms-eklenti.yml`). SSMS 19, 20 ve 21 denenmedi.

Microsoft üçüncü taraf SSMS eklentilerini desteklemez ama engellemez. WebView2 Runtime gerekir (Windows 11'de hazır gelir).
