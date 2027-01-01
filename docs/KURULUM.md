# Kurum içi kurulum

Sorgu Haritası'nın sunucu tarafı yok: bütün hesap kullanıcının tarayıcısında ya da kendi bilgisayarında yapılır. Sorgular, şema ve Power BI dosyaları hiçbir yere gönderilmez. Bu yüzden kurum içi kurulum, statik dosyaları bir iç web sunucusuna koymaktan ibarettir. **VPS, veritabanı ya da hesap gerekmez.**

Paketler her sürümde GitHub'da: https://github.com/ysfdurak/sorgu-haritasi/releases

| Dosya | Ne için |
|---|---|
| `sorgu-haritasi-<sürüm>-web.zip` | Tarayıcı sürümü (iç ağdaki web sunucusuna) |
| `sorgu-haritasi-<sürüm>.vsix` | VS Code eklentisi |
| `sorgu-haritasi-<sürüm>-ssms-panel.zip` | SSMS paneli: sorgunun yanında (Windows; önerilen) |
| `sorgu-haritasi-<sürüm>-ssms.zip` | SSMS menü komutu: eklenti kurmadan (Windows, 64 bit) |
| `sorgu-haritasi-<sürüm>-kaynak.zip` | MCP sunucusu (Claude Desktop) ve komut satırı (CI) |
| `SHA256SUMS.txt` | İndirilen dosyaların bozulmadığını doğrulamak için |

İndirdikten sonra doğrulama: `sha256sum -c SHA256SUMS.txt` (Windows PowerShell: `Get-FileHash .\dosya.zip -Algorithm SHA256`).

## 1. Tarayıcı sürümü (iç ağ)

Zip'i açın ve `web` klasörünün içeriğini sunucunun kök klasörüne koyun.

**Uygulama olarak yükleme ve internetsiz çalışma:** Sayfa HTTPS ile sunulursa kullanıcılar Chrome ya da Edge'de "Yükle" ile kendi penceresinde açabilir; ilk açılıştan sonra internet (ya da iç ağ) olmadan da çalışır. Kurumun iç sertifikası yeterlidir; alt klasöre kurulum da desteklenir. IIS'te `.webmanifest` için MIME türü `application/manifest+json` ekleyin. Düz http'de uygulama aynen çalışır, yalnız yükleme ve çevrimdışı açılış olmaz.

**IIS:** Yeni bir site açın, fiziksel yol olarak açtığınız klasörü verin. `.mjs` kullanılmaz; `.js` için MIME türü `text/javascript` olmalı (IIS'te varsayılan). Güvenlik başlıklarını `web.config` ile ekleyin:

```xml
<configuration>
  <system.webServer>
    <httpProtocol>
      <customHeaders>
        <add name="Content-Security-Policy" value="default-src 'self'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self' data: blob:; connect-src 'self'; worker-src 'self' blob:; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'" />
        <add name="X-Content-Type-Options" value="nosniff" />
        <add name="Referrer-Policy" value="strict-origin-when-cross-origin" />
      </customHeaders>
    </httpProtocol>
  </system.webServer>
</configuration>
```

**nginx:**

```nginx
server {
  listen 80;
  server_name sorgu-haritasi.sirket.local;
  root /srv/sorgu-haritasi;
  add_header Content-Security-Policy "default-src 'self'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self' data: blob:; connect-src 'self'; worker-src 'self' blob:; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'" always;
  add_header X-Content-Type-Options nosniff always;
}
```

Aynı başlıklar paketteki `_headers` dosyasında da yazılı (Cloudflare ve Netlify bu dosyayı doğrudan okur).

**Denetim:** Sayfayı açın, örnek sorgu haritası görünmeli. Tarayıcının geliştirici araçlarında (F12 → Ağ) analizden sonra dışarıya istek olmamalı.

## 2. VS Code eklentisi

```bash
code --install-extension sorgu-haritasi-<sürüm>.vsix
```

Kurumda toplu dağıtım için `.vsix` dosyası paylaşılan bir klasöre konabilir. Eklenti internete çıkmaz.

### SQL Server Management Studio (SSMS)

**Panel (önerilen).** `ssms-panel.zip` dosyasını çıkarın, SSMS'i kapatın.

- SSMS 21 ve 22: `.vsix` dosyasına çift tıklayın.
- SSMS 18, 19, 20: `query-map-ssms18-20` klasöründe `powershell -ExecutionPolicy Bypass -File kur.ps1` (Windows yönetici onayı ister; kaldırmak için sonuna `-Kaldir`).

SSMS'i açınca Tools → Query Map paneli açar. SSMS 18 ve 22'de denendi. Microsoft üçüncü taraf eklentileri desteklemez ama engellemez; WebView2 gerekir (Windows 11'de hazırdır).

**Menü komutu (eklenti kurmadan).** Kurum eklentiye izin vermiyorsa: SSMS paketini kalıcı bir klasöre açın ve içindeki `KURULUM.html` sayfasını izleyin: Tools → External Tools penceresine tek bir komut eklenir. Yönetici yetkisi gerekmez, SSMS'e eklenti kurulmaz. Paketteki `node.exe`, Node.js'in OpenJS imzalı resmi dosyasıdır. Kurumda tek kopya ortak bir klasörde durabilir; her kullanıcı menü komutunu kendisi ekler. SSMS 18'de denendi.

Program veritabanına bağlanmaz ve internete çıkmaz. İsteğe bağlı harita komutu kullanılırsa son sorgunun ve şemanın bir kopyası kullanıcının bilgisayarında (`%LOCALAPPDATA%\QueryMap`) kalır, her çalıştırmada üstüne yazılır.

## 3. MCP sunucusu (Claude Desktop) ve komut satırı

Gerekenler: Node.js 20 veya üstü. Kaynak zip'ini açın:

```bash
cd sorgu-haritasi-<sürüm>/mcp
npm ci
```

- Claude Desktop ayarı: [MCP.md](MCP.md).
- CI'da kalite kapısı ve PR etkisi yorumu: [MCP.md → Komut satırı](MCP.md).

## 4. Ekip ayarı

Kural ayarlarını web arayüzünde yapıp "Ayar dosyasını indir" ile `.sorgu-haritasi.json` olarak deponuzun köküne koyun. CI komutu, MCP ve VS Code aynı ayarı kullanır.

## Kullanıyorsanız haber verin

Lisans: [Apache-2.0](../LICENSE), açık kaynak. Şirket içi kullanım ücretsizdir ve izin gerekmez. Kurumunuzda kullanıyorsanız iletisim@ysfdurak.com adresine yazarsanız sevinirim: kurulumda yardımcı olabilir, ihtiyaçlarınızı birlikte değerlendirebiliriz.
