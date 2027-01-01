using System;
using System.Globalization;
using System.IO;
using System.Runtime.InteropServices;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Threading;
using Microsoft.VisualStudio.PlatformUI;
using Microsoft.VisualStudio.Shell;
using Microsoft.VisualStudio.Text;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.Wpf;
using Task = System.Threading.Tasks.Task;

namespace QueryMap.Ssms
{
    /// <summary>
    /// Panel: çözümleme, paketle gelen sayfanın içinde (WebView2) yapılır; ağ yok, ayrı program yok.
    /// Öndeki sorgu yarım saniyede bir yoklanır, yazma durunca metin sayfaya verilir. Panel görünmüyorken hiçbir şey yapılmaz.
    /// </summary>
    sealed class PanelDenetimi : Grid, IDisposable
    {
        const string Adres = "https://querymap.invalid/";
        readonly WebView2 web = new WebView2();
        readonly DispatcherTimer saat = new DispatcherTimer(DispatcherPriority.Background) { Interval = TimeSpan.FromMilliseconds(400) };
        bool basladi, hazir, bitti;
        // Sayfaya son verilen metin ve bir önceki yoklamada görülen metin
        ITextSnapshot verilen, gorulen; string verilenAd; int surum, imlec; bool bosDendi, hataDendi;

        public PanelDenetimi()
        {
            Loaded += (s, e) => Baslat();
            saat.Tick += (s, e) => { if (!Dene("Sorgu okunamadı", Yokla) && !hataDendi) { hataDendi = true; Ver(new Mesaj { tip = "hata" }); } };
            VSColorTheme.ThemeChanged += TemaDegisti;
        }

        static bool Dene(string ne, Action is_)
        {
            try { is_(); return true; }
            catch (Exception hata) { Kayit.Yaz(ne, hata); return false; }
        }

        void Baslat()
        {
            if (basladi || bitti) return;
            basladi = true;
            _ = BaslatAsync();
        }

        async Task BaslatAsync()
        {
            try
            {
                string klasor = Path.GetDirectoryName(typeof(PanelDenetimi).Assembly.Location);
                string mimari = RuntimeInformation.ProcessArchitecture == Architecture.Arm64 ? "arm64" : IntPtr.Size == 8 ? "x64" : "x86";
                try { CoreWebView2Environment.SetLoaderDllFolderPath(Path.Combine(klasor, "yukleyici", mimari)); }
                catch (InvalidOperationException) { /* yükleyici bu süreçte zaten yüklü */ }
                // Çökme dökümü sorgu metni içerebilir: Microsoft'a gönderilmesin. Tarayıcının arka plan ağ işleri de kapalı.
                var ayar = new CoreWebView2EnvironmentOptions("--disable-background-networking --disable-component-update") { IsCustomCrashReportingEnabled = true };
                string veri = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "QueryMap", "webview-" + mimari);
                CoreWebView2Environment ortam = await CoreWebView2Environment.CreateAsync(null, veri, ayar);
                if (bitti) return;
                Children.Add(web);
                await web.EnsureCoreWebView2Async(ortam);
                CoreWebView2 c = web.CoreWebView2;
                c.Settings.AreDevToolsEnabled = false;
                c.Settings.AreDefaultContextMenusEnabled = false;
                c.Settings.AreBrowserAcceleratorKeysEnabled = false;
                c.Settings.AreHostObjectsAllowed = false;
                c.Settings.IsStatusBarEnabled = false;
                c.Settings.IsReputationCheckingRequired = false; // sayfa paketin içinden; adres denetimi için internete çıkılmasın
                c.SetVirtualHostNameToFolderMapping("querymap.invalid", Path.Combine(klasor, "panel"), CoreWebView2HostResourceAccessKind.Deny);
                c.NavigationStarting += (s, e) => { if (!e.Uri.StartsWith(Adres, StringComparison.Ordinal)) e.Cancel = true; };
                c.NewWindowRequested += (s, e) => e.Handled = true;
                c.WebMessageReceived += (s, e) => Dene("İleti işlenemedi", () => { ThreadHelper.ThrowIfNotOnUIThread(); if (e.Source.StartsWith(Adres, StringComparison.Ordinal)) Al(Mesaj.Oku(e.WebMessageAsJson)); });
                c.ProcessFailed += (s, e) => { hazir = false; if (e.ProcessFailedKind == CoreWebView2ProcessFailedKind.RenderProcessExited) Dene("Panel yenilenemedi", c.Reload); };
                c.Navigate(Adres + "panel.html");
                saat.Start();
            }
            catch (Exception hata)
            {
                Kayit.Yaz("Panel başlatılamadı", hata);
                bool tr = CultureInfo.CurrentUICulture.TwoLetterISOLanguageName == "tr" || CultureInfo.CurrentCulture.TwoLetterISOLanguageName == "tr";
                Children.Clear();
                Children.Add(new TextBox
                {
                    IsReadOnly = true, TextWrapping = TextWrapping.Wrap, BorderThickness = new Thickness(0), Padding = new Thickness(10),
                    Text = (hata is WebView2RuntimeNotFoundException
                        ? tr ? "Panel için Microsoft Edge WebView2 Runtime gerekli. Kurup SSMS'i yeniden açın:\r\nhttps://developer.microsoft.com/microsoft-edge/webview2/" : "The panel needs the Microsoft Edge WebView2 Runtime. Install it and restart SSMS:\r\nhttps://developer.microsoft.com/microsoft-edge/webview2/"
                        : (tr ? "Panel açılamadı. Bu metni bize iletebilirsiniz:\r\n" : "The panel could not be opened. You can send us this text:\r\n") + hata.GetType().Name + ": " + hata.Message)
                });
            }
        }

        void Ver(Mesaj m)
        {
            if (hazir && !bitti && web.CoreWebView2 != null) web.CoreWebView2.PostWebMessageAsJson(m.Yaz());
        }

        static bool Koyu()
        {
            System.Drawing.Color r = VSColorTheme.GetThemedColor(EnvironmentColors.ToolWindowBackgroundColorKey);
            return r.GetBrightness() < 0.5f;
        }

        void TemaDegisti(ThemeChangedEventArgs e) => Dene("Tema okunamadı", () => { verilen = null; bosDendi = false; });

        void Yokla()
        {
            ThreadHelper.ThrowIfNotOnUIThread();
            if (!hazir || !IsVisible) return;
            Duzenleyici d = Duzenleyici.Etkin();
            if (d == null)
            {
                if (!bosDendi) { bosDendi = true; verilen = gorulen = null; Ver(new Mesaj { tip = "bos", koyu = Koyu() }); }
                return;
            }
            ITextSnapshot simdi = d.Metin.CurrentSnapshot;
            if (simdi != verilen || d.Ad != verilenAd)
            {
                // Aynı pencerede yazılıyorsa bir yoklama boyunca durulması beklenir; başka pencereye geçiş hemen gösterilir
                bool yaziyor = verilen != null && verilen.TextBuffer == simdi.TextBuffer && gorulen != simdi;
                gorulen = simdi;
                if (yaziyor) return;
                verilen = simdi; verilenAd = d.Ad; bosDendi = hataDendi = false; imlec = 0;
                Ver(new Mesaj { tip = "sorgu", sql = simdi.GetText(), ad = d.Ad, surum = ++surum, koyu = Koyu() });
            }
            int satir = d.ImlecSatiri;
            if (satir != imlec) { imlec = satir; Ver(new Mesaj { tip = "imlec", satir = satir }); }
        }

        void Al(Mesaj m)
        {
            ThreadHelper.ThrowIfNotOnUIThread();
            switch (m.tip)
            {
                case "hazir": hazir = true; verilen = null; bosDendi = false; Yokla(); break;
                case "git": { Duzenleyici d = Duzenleyici.Etkin(); if (d != null && verilen != null && d.Metin == verilen.TextBuffer) d.Git(m.satir ?? 1); break; }
                case "degistir":
                {
                    Duzenleyici d = Duzenleyici.Etkin();
                    bool ok = d != null && m.sql != null && m.surum == surum && d.Metin.CurrentSnapshot == verilen && d.Degistir(m.sql);
                    if (ok) gorulen = d.Metin.CurrentSnapshot; // düzeltmenin sonucu beklemeden gösterilir
                    Ver(new Mesaj { tip = "sonuc", ok = ok });
                    break;
                }
                case "kopyala": if (!string.IsNullOrEmpty(m.metin)) Clipboard.SetDataObject(m.metin, true); break;
            }
        }

        public void Dispose()
        {
            if (bitti) return;
            bitti = true; saat.Stop(); VSColorTheme.ThemeChanged -= TemaDegisti;
            Dene("Panel kapatılamadı", web.Dispose);
        }
    }
}
