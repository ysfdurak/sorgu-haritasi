using System;
using System.IO;
using System.Runtime.InteropServices;
using System.Windows.Threading;
using Microsoft.VisualStudio;
using Microsoft.VisualStudio.ComponentModelHost;
using Microsoft.VisualStudio.Editor;
using Microsoft.VisualStudio.Shell;
using Microsoft.VisualStudio.Shell.Interop;
using Microsoft.VisualStudio.Text;
using Microsoft.VisualStudio.Text.Editor;
using Microsoft.VisualStudio.TextManager.Interop;

namespace QueryMap.Ssms
{
    /// <summary>Öndeki sorgu penceresi: metin, imleç ve düzeltme. Odak panelde olsa da son sorgu penceresini verir.</summary>
    sealed class Duzenleyici
    {
        public IVsWindowFrame Cerceve;
        public IWpfTextView Gorunum;
        public IVsTextView Pencere;
        public string Ad;

        public static Duzenleyici Etkin()
        {
            ThreadHelper.ThrowIfNotOnUIThread();
            if (!(Package.GetGlobalService(typeof(SVsShellMonitorSelection)) is IVsMonitorSelection secim)) return null;
            if (ErrorHandler.Failed(secim.GetCurrentElementValue((uint)VSConstants.VSSELELEMID.SEID_DocumentFrame, out object o)) || !(o is IVsWindowFrame cerceve)) return null;
            IVsTextView metin = null;
            if (ErrorHandler.Succeeded(cerceve.GetProperty((int)__VSFPROPID.VSFPROPID_DocView, out object gorunum)) && gorunum is IVsCodeWindow pencere)
                if (ErrorHandler.Failed(pencere.GetLastActiveView(out metin)) || metin == null) pencere.GetPrimaryView(out metin);
            if (metin == null) metin = VsShellUtilities.GetTextView(cerceve);
            if (metin == null) return null;
            var uyarlayici = (Package.GetGlobalService(typeof(SComponentModel)) as IComponentModel)?.GetService<IVsEditorAdaptersFactoryService>();
            IWpfTextView w = uyarlayici?.GetWpfTextView(metin);
            if (w == null || w.IsClosed) return null;
            cerceve.GetProperty((int)__VSFPROPID.VSFPROPID_pszMkDocument, out object yol);
            string ad = ""; try { ad = Path.GetFileName(yol as string ?? ""); } catch (ArgumentException) { }
            bool sorgu = ad.EndsWith(".sql", StringComparison.OrdinalIgnoreCase) || w.TextBuffer.ContentType.TypeName.IndexOf("sql", StringComparison.OrdinalIgnoreCase) >= 0;
            return sorgu ? new Duzenleyici { Cerceve = cerceve, Gorunum = w, Pencere = metin, Ad = ad } : null;
        }

        public ITextBuffer Metin => Gorunum.TextBuffer;
        public int ImlecSatiri => Gorunum.Caret.Position.BufferPosition.GetContainingLine().LineNumber + 1;

        public void Git(int satir)
        {
            ThreadHelper.ThrowIfNotOnUIThread();
            ITextSnapshot m = Metin.CurrentSnapshot;
            ITextSnapshotLine s = m.GetLineFromLineNumber(Math.Max(0, Math.Min(m.LineCount - 1, satir - 1)));
            int bosluk = 0; string y = s.GetText(); while (bosluk < y.Length && char.IsWhiteSpace(y[bosluk])) bosluk++;
            Goster(s.Start + bosluk);
        }

        void Goster(SnapshotPoint yer)
        {
            ThreadHelper.ThrowIfNotOnUIThread();
            Cerceve.Show();
            Gorunum.Selection.Clear();
            Gorunum.Caret.MoveTo(yer);
            Gorunum.ViewScroller.EnsureSpanVisible(new SnapshotSpan(yer, 0), EnsureSpanVisibleOptions.AlwaysCenter);
            Odakla();
            // Tıklama paneldeyken işlenir; tarayıcı fare bırakılınca odağı geri alabilir. Bittikten sonra bir kez daha verilir.
            var saat = new DispatcherTimer(DispatcherPriority.Input) { Interval = TimeSpan.FromMilliseconds(120) };
            saat.Tick += (s, e) => { saat.Stop(); try { ThreadHelper.ThrowIfNotOnUIThread(); if (!Gorunum.IsClosed) Odakla(); } catch (Exception hata) { Kayit.Yaz("Odak verilemedi", hata); } };
            saat.Start();
        }

        void Odakla()
        {
            ThreadHelper.ThrowIfNotOnUIThread();
            // SSMS 18'de düzenleyici bir WinForms denetiminin içinde: WPF odağı tek başına klavyeyi panelden (WebView2) almaz
            Pencere.SendExplicitFocus();
            Gorunum.VisualElement.Focus();
            IntPtr h = Pencere.GetWindowHandle();
            if (h != IntPtr.Zero && !Gorunum.HasAggregateFocus) SetFocus(h);
        }

        [DllImport("user32.dll")] static extern IntPtr SetFocus(IntPtr pencere);

        /// <summary>Yalnız değişen parçayı yazar; tek Ctrl+Z ile geri alınır.</summary>
        public bool Degistir(string yeni)
        {
            ThreadHelper.ThrowIfNotOnUIThread();
            Mesaj.Fark(Metin.CurrentSnapshot.GetText(), yeni, out int bas, out int cikan, out string gelen);
            if (cikan == 0 && gelen.Length == 0) return false;
            using (ITextEdit d = Metin.CreateEdit())
            {
                if (!d.Replace(bas, cikan, gelen)) return false;
                d.Apply();
                if (d.Canceled) return false;
            }
            Goster(new SnapshotPoint(Metin.CurrentSnapshot, Math.Min(bas, Metin.CurrentSnapshot.Length)));
            return true;
        }
    }
}
