using System;
using System.ComponentModel.Design;
using System.Runtime.InteropServices;
using System.Threading;
using Microsoft.VisualStudio.Shell;
using Microsoft.VisualStudio.Shell.Interop;
using Task = System.Threading.Tasks.Task;

namespace QueryMap.Ssms
{
    /// <summary>Eklentinin girişi. SSMS bunu komut ilk kullanıldığında ya da panel açık bırakılmışsa açılışta yükler.</summary>
    [PackageRegistration(UseManagedResourcesOnly = true, AllowsBackgroundLoading = true)]
    [ProvideMenuResource("Menus.ctmenu", 1)] // .vsct değişince artırılır; yoksa SSMS eski menüyü gösterir
    [ProvideBindingPath]
    [ProvideToolWindow(typeof(PanelPenceresi), Style = VsDockStyle.Tabbed, Window = "{EEFA5220-E298-11D0-8F78-00A0C9110057}")] // Özellikler penceresinin yeri (sağ)
    [Guid("7c1f0d52-3b0e-4a57-9f0b-2f7a5c0e6d11")]
    public sealed class Paket : AsyncPackage
    {
        static readonly Guid Komut = new Guid("a2d8c1f4-58b7-4c1e-8f36-0b9e6d4c7a32");

        protected override async Task InitializeAsync(CancellationToken iptal, IProgress<ServiceProgressData> ilerleme)
        {
            await JoinableTaskFactory.SwitchToMainThreadAsync(iptal);
            if (await GetServiceAsync(typeof(IMenuCommandService)) is OleMenuCommandService menu)
                menu.AddCommand(new MenuCommand(Ac, new CommandID(Komut, 0x0100)));
        }

        void Ac(object gonderen, EventArgs e)
        {
            ThreadHelper.ThrowIfNotOnUIThread();
            try
            {
                if (FindToolWindow(typeof(PanelPenceresi), 0, true)?.Frame is IVsWindowFrame cerceve) cerceve.Show();
            }
            catch (Exception hata) { Kayit.Yaz("Panel açılamadı", hata); }
        }
    }

    [Guid("5d9b3a76-0c42-4f8d-a5e1-7b2c8f1d4e90")]
    public sealed class PanelPenceresi : ToolWindowPane
    {
        public PanelPenceresi() : base(null)
        {
            Caption = "Query Map";
            Content = new PanelDenetimi();
        }

        protected override void Dispose(bool elden)
        {
            if (elden) (Content as IDisposable)?.Dispose();
            base.Dispose(elden);
        }
    }

    static class Kayit
    {
        /// <summary>SSMS'in kendi günlüğüne (ActivityLog.xml, /log ile). Sorgu metni hiçbir zaman yazılmaz.</summary>
        static string son;
        public static void Yaz(string ne, Exception hata)
        {
            string kisa = ne + hata.GetType().Name + hata.Message;
            if (kisa == son) return; // yoklama yarım saniyede bir: aynı hata günlüğü doldurmasın
            son = kisa;
            ActivityLog.TryLogError("QueryMap", ne + ": " + hata.GetType().Name + " " + hata.Message + Environment.NewLine + hata.StackTrace);
        }
    }
}
