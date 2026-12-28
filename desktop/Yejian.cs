using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Reflection;
using System.Runtime.CompilerServices;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

[assembly: AssemblyTitle("页间")]
[assembly: AssemblyDescription("个人书架与阅读手记")]
[assembly: AssemblyProduct("页间 · Yejian")]
[assembly: AssemblyVersion("2.1.0.0")]
[assembly: AssemblyFileVersion("2.1.0.0")]
[assembly: ComVisible(false)]

namespace Yejian
{
    internal static class Program
    {
        internal static readonly string Runtime = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "runtime");
#if TEST
        internal const string Edition = "Test";
        internal static readonly string Data = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "TestData");
#elif PERSONAL
        internal const string Edition = "Personal";
        internal static readonly string Data = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Yejian", Edition);
#else
        internal const string Edition = "Library";
        internal static readonly string Data = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Yejian", Edition);
#endif
        internal static readonly int ActivateId = RegisterWindowMessage("YejianBookshelf.Activate." + Edition);
        [DllImport("user32.dll", CharSet=CharSet.Unicode)] private static extern int RegisterWindowMessage(string name);
        [DllImport("user32.dll")] private static extern bool PostMessage(IntPtr handle, int message, IntPtr w, IntPtr l);
        [DllImport("shell32.dll", CharSet=CharSet.Unicode)] private static extern int SetCurrentProcessExplicitAppUserModelID(string appId);

        private static Assembly LoadWebView(object sender, ResolveEventArgs args)
        {
            string name = new AssemblyName(args.Name).Name;
            if (name != "Microsoft.Web.WebView2.Core" && name != "Microsoft.Web.WebView2.WinForms") return null;
            return Assembly.LoadFrom(Path.Combine(Runtime, name + ".dll"));
        }

        [STAThread]
        private static void Main()
        {
            bool first;
            using (var guard = new Mutex(true, @"Local\YejianBookshelf." + Edition, out first))
            {
                if (!first)
                {
                    PostMessage((IntPtr)0xffff, ActivateId, IntPtr.Zero, IntPtr.Zero);
                    return;
                }
                try
                {
                    AppDomain.CurrentDomain.AssemblyResolve += LoadWebView;
                    SetCurrentProcessExplicitAppUserModelID("Yejian.Bookshelf." + Edition);
                    Application.EnableVisualStyles();
                    Application.SetCompatibleTextRenderingDefault(false);
                    Application.ThreadException += (s,e) => Error(e.Exception);
                    Start();
                }
                catch (Exception ex) { Error(ex); }
                finally { guard.ReleaseMutex(); }
            }
        }

        [MethodImpl(MethodImplOptions.NoInlining)]
        private static void Start()
        {
            CoreWebView2Environment.SetLoaderDllFolderPath(Runtime);
            Application.Run(new BookshelfWindow());
        }

        internal static void Error(Exception ex)
        {
#if TEST
            File.WriteAllText(Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "test-error.txt"), ex.ToString());
            Environment.ExitCode = 1;
            Application.Exit();
#else
            MessageBox.Show("页间暂时无法正常运行。请确认程序和 runtime 文件夹放在一起，并检查系统的 WebView2 运行时以及本地数据目录。"
                + Environment.NewLine + Environment.NewLine + ex.Message, "页间", MessageBoxButtons.OK, MessageBoxIcon.Warning);
#endif
        }
    }

    internal sealed partial class BookshelfWindow : Form
    {
        private const string Origin = "https://yejian.local/";
        private readonly WebView2 view;
        private LibraryStore store;
        private int pending;
        private bool closeAfterSaving;
        [DllImport("user32.dll")] private static extern uint GetDpiForWindow(IntPtr window);
        private const string Security = "Content-Type: text/html; charset=utf-8\r\nCache-Control: no-store\r\n"
            + "X-Content-Type-Options: nosniff\r\nContent-Security-Policy: default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; connect-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-src 'none'\r\n";

        internal BookshelfWindow()
        {
            Text = "页间 · 我的书架";
            Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
            StartPosition = FormStartPosition.CenterScreen;
            Load += (s,e) => FitWindow(true);
            HandleCreated += (s,e) => ApplyFrame();
            BackColor = SystemColors.Window;
#if TEST
            ShowInTaskbar = false;
            Opacity = 0;
#endif
            var status = new Label { Text = "正在打开页间…", Font = new Font("Microsoft YaHei UI",13F),
                ForeColor = SystemColors.WindowText, TextAlign = ContentAlignment.MiddleCenter, Dock = DockStyle.Fill };
            view = new WebView2 { Dock=DockStyle.Fill, DefaultBackgroundColor=BackColor, AllowExternalDrop=false };
            Controls.Add(status);
            Controls.Add(view);
            Shown += async (s,e) =>
            {
                try
                {
                    store = new LibraryStore(Program.Data, QueueExport);
                    var env = await CoreWebView2Environment.CreateAsync(null, Path.Combine(Program.Data,"WebView"), null);
                    if (IsDisposed) return;
                    await view.EnsureCoreWebView2Async(env);
                    if (IsDisposed) return;
                    var core = view.CoreWebView2;
                    core.Settings.IsStatusBarEnabled = false;
                    core.Settings.AreDevToolsEnabled = false;
                    core.Settings.IsPasswordAutosaveEnabled = false;
                    core.Settings.IsGeneralAutofillEnabled = false;
                    core.Settings.AreBrowserAcceleratorKeysEnabled = false;
                    core.Settings.IsBuiltInErrorPageEnabled = false;
                    core.Settings.AreHostObjectsAllowed = true;
                    core.Settings.IsWebMessageEnabled = true;
                    core.WebMessageReceived += ThemeMessage;
                    core.NavigationStarting += (src,a) => { if(a.Uri != Origin) a.Cancel=true; };
                    core.NewWindowRequested += (src,a) => a.Handled=true;
                    core.PermissionRequested += (src,a) => a.State=CoreWebView2PermissionState.Deny;
                    core.ContextMenuRequested += (src,a) =>
                    {
                        if(!a.ContextMenuTarget.IsEditable && !a.ContextMenuTarget.HasSelection) a.Handled=true;
                    };
                    core.AddHostObjectToScript("library",store);
                    await core.AddScriptToExecuteOnDocumentCreatedAsync(
                        "if(location.href==='https://yejian.local/' && self===top) Object.defineProperty(window,'yejianDesktop',{value:chrome.webview.hostObjects.sync.library});");
                    core.AddWebResourceRequestedFilter("*",CoreWebView2WebResourceContext.All, CoreWebView2WebResourceRequestSourceKinds.All);
                    core.WebResourceRequested += (src,a) =>
                    {
                        if(a.Request.Uri == Origin && a.ResourceContext == CoreWebView2WebResourceContext.Document)
                        {
                            var html = Assembly.GetExecutingAssembly().GetManifestResourceStream("Yejian.html");
                            a.Response = env.CreateWebResourceResponse(html,200,"OK",Security);
                        }
                        else if (a.Request.Uri.StartsWith("https:",StringComparison.OrdinalIgnoreCase) || a.Request.Uri.StartsWith("http:",StringComparison.OrdinalIgnoreCase))
                            a.Response = env.CreateWebResourceResponse(null,403,"Forbidden","Cache-Control: no-store\r\n");
                    };
                    core.DownloadStarting += (src,a) => a.Cancel = true;
                    core.NavigationCompleted += async (src,a) =>
                    {
                        if (IsDisposed || a.WebErrorStatus==CoreWebView2WebErrorStatus.OperationCanceled) return;
                        try
                        {
                            if (!a.IsSuccess) throw new InvalidOperationException("无法读取程序内置的书架页面。");
                            string ready = await core.ExecuteScriptAsync("Boolean(window.yejianDesktop && document.querySelector('#heading')?.textContent && document.documentElement.classList.contains('desktop'))");
                            if (ready!="true") throw new InvalidOperationException("本机保存组件未连接，未写入任何数据。");
                            status.Hide();view.BringToFront();view.Focus();
#if TEST
                            await Exercise(core);
#endif
                        }
                        catch(Exception error) { if (!IsDisposed) { Program.Error(error); Close(); } }
                    };
                    core.Navigate(Origin);
                }
                catch(Exception error) { if (!IsDisposed) { Program.Error(error); Close(); } }
            };
        }

        // WebView lays out the bookshelf in logical pixels. WinForms uses physical pixels.
        private void FitWindow(bool initial)
        {
            Rectangle area=Screen.FromHandle(Handle).WorkingArea;
            double scale;
            try { scale=Math.Max(1.0,GetDpiForWindow(Handle)/96.0); }
            catch(EntryPointNotFoundException) { using(var g=CreateGraphics()) scale=g.DpiX/96.0; }
            MinimumSize=new Size(Math.Min((int)(414*scale),area.Width),Math.Min((int)(440*scale),area.Height));
            if(!initial)return;
            Size=new Size(Math.Min((int)(1312*scale),(int)(area.Width*.91)),Math.Min((int)(942*scale),(int)(area.Height*.94)));
            Location=new Point(area.Left+(area.Width-Width)/2,area.Top+(area.Height-Height)/2);
        }

        protected override void WndProc(ref Message msg)
        {
            if(msg.Msg==Program.ActivateId && Program.ActivateId!=0)
            {
                if(WindowState==FormWindowState.Minimized) WindowState=FormWindowState.Normal;
                Activate();
            }
            base.WndProc(ref msg);
            if (msg.Msg == WM_THEMECHANGED || msg.Msg == WM_DWMCOMPOSITIONCHANGED ||
                msg.Msg == WM_SETTINGCHANGE || msg.Msg == 0x02E0) ApplyFrame();
            if(msg.Msg==0x02E0 && IsHandleCreated && !IsDisposed)FitWindow(false); // WM_DPICHANGED
        }

        protected override void OnFormClosing(FormClosingEventArgs args)
        {
            if (args.CloseReason == CloseReason.UserClosing && pending > 0)
            {
                args.Cancel = true;
                closeAfterSaving = true;
                Text = "页间 · 正在完成导出";
            }
            base.OnFormClosing(args);
        }

        private void QueueExport(string name, byte[] bytes)
        {
            pending++;
            // Leave the synchronous host call before displaying a nested Windows dialog.
            BeginInvoke(new Action(() =>
            {
                try
                {
#if TEST
                    LibraryStore.SaveFile(Path.Combine(Program.Data,"export-"+Guid.NewGuid().ToString("N")+"-"+name),bytes,false);
#else
                    string ext=Path.GetExtension(name);
                    using(var picker=new SaveFileDialog())
                    {
                        picker.FileName=name;
                        picker.DefaultExt=ext.TrimStart('.');
                        picker.Filter=picker.DefaultExt.ToUpperInvariant()+" 文件|*"+ext;
                        picker.OverwritePrompt=true;
                        picker.RestoreDirectory=true;
                        if(picker.ShowDialog(this)!=DialogResult.OK)return;
                        var chosen=Path.GetFullPath(picker.FileName);
                        if(!Path.GetExtension(chosen).Equals(ext,StringComparison.OrdinalIgnoreCase) ||
                           chosen.StartsWith(Program.Data+Path.DirectorySeparatorChar,StringComparison.OrdinalIgnoreCase))
                        {
                            MessageBox.Show(this,"请在程序数据目录以外的位置保存，并保留原有文件扩展名。","页间");
                            return;
                        }
                        LibraryStore.SaveFile(chosen,bytes,File.Exists(chosen));
                    }
#endif
                }
                catch(Exception error)
                {
#if TEST
                    Program.Error(error);
#else
                    MessageBox.Show(this,"无法导出文件。请检查文件是否已在其他程序打开，以及目标文件夹是否可写。"+Environment.NewLine+error.Message,"页间");
#endif
                }
                finally
                {
                    pending--;
                    if(pending==0 && closeAfterSaving)Close();
                }
            }));
        }
    }
}
