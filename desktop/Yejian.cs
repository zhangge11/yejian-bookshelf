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
[assembly: AssemblyVersion("2.3.1.0")]
[assembly: AssemblyFileVersion("2.3.1.0")]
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
        internal const string ActivationKey = "YejianBookshelf.Activate." + Edition;
        internal static readonly int ActivateId = RegisterWindowMessage(ActivationKey);
        [DllImport("user32.dll", CharSet=CharSet.Unicode)] private static extern int RegisterWindowMessage(string name);
        [DllImport("user32.dll")] private static extern bool PostMessage(IntPtr handle, int message, IntPtr w, IntPtr l);
        [DllImport("shell32.dll", CharSet=CharSet.Unicode)] private static extern int SetCurrentProcessExplicitAppUserModelID(string appId);

        [DllImport("user32.dll")] private static extern bool AllowSetForegroundWindow(int processId);

        private delegate bool WindowVisitor(IntPtr hwnd,IntPtr data);
        [DllImport("user32.dll")] private static extern bool EnumWindows(WindowVisitor callback,IntPtr data);
        [DllImport("user32.dll")] private static extern uint GetWindowThreadProcessId(IntPtr hwnd,out int processId);
        [DllImport("user32.dll",CharSet=CharSet.Unicode)] private static extern IntPtr GetProp(IntPtr hwnd,string key);
        [DllImport("user32.dll",CharSet=CharSet.Unicode)] internal static extern bool SetProp(IntPtr hwnd,string key,IntPtr value);
        [DllImport("user32.dll",CharSet=CharSet.Unicode)] internal static extern IntPtr RemoveProp(IntPtr hwnd,string key);

        private static void ActivateExisting()
        {
            // WebView2 and modal file pickers can also own top-level windows.
            // Only target the marked WinForms host, including when minimized.
            if(ActivateId==0) return;
            for(int attempt=0;attempt<15;attempt++)
            {
                bool sent=false;
                EnumWindows((hwnd,unused)=>{
                    if(GetProp(hwnd,ActivationKey)==IntPtr.Zero) return true;
                    int pid;
                    GetWindowThreadProcessId(hwnd,out pid);
                    try
                    {
                        using(var other=Process.GetProcessById(pid))
                        {
                            if(String.Equals(other.MainModule.FileName,Application.ExecutablePath,StringComparison.OrdinalIgnoreCase))
                                AllowSetForegroundWindow(pid);
                        }
                    }
                    catch(System.ComponentModel.Win32Exception) {}
                    catch(InvalidOperationException) {}
                    catch(ArgumentException) {}
                    sent=PostMessage(hwnd,ActivateId,IntPtr.Zero,IntPtr.Zero);
                    return !sent;
                },IntPtr.Zero);
                if(sent)return;
                Thread.Sleep(50);
            }
            // Older instances may predate the window marker.
            PostMessage((IntPtr)0xffff,ActivateId,IntPtr.Zero,IntPtr.Zero);
        }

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
                    ActivateExisting();
                    return;
                }
                try
                {
#if TEST
                    if(Environment.GetEnvironmentVariable("YEJIAN_WAKE_ONLY")=="1") { Environment.ExitCode=2; return; }
#endif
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
        private bool pageReady, checkingClose, approvedClose;
        [DllImport("user32.dll")] private static extern uint GetDpiForWindow(IntPtr window);
        internal BookshelfWindow()
        {
            var saved=WindowPreferences.Load(Program.Data);
            PrepareColors(saved);
            Text = IdleTitle;
            Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
            StartPosition = FormStartPosition.CenterScreen;
            Load += (s,e) => RestoreWindow(saved);
            IntPtr registered=IntPtr.Zero;
            HandleCreated += (s,e) => {
                registered=Handle;
                Program.SetProp(registered,Program.ActivationKey,new IntPtr(1));
                ApplyFrame();
            };
            HandleDestroyed += (s,e) => {
                if(registered!=IntPtr.Zero) Program.RemoveProp(registered,Program.ActivationKey);
                registered=IntPtr.Zero;
            };
#if TEST
            ShowInTaskbar = false;
            Opacity = 0;
#endif
            status = new Label { Text = "正在打开页间…", Font = new Font("Microsoft YaHei UI",13F),
                BackColor = BackColor, ForeColor = SystemInformation.HighContrast ? SystemColors.WindowText : captionText,
                TextAlign = ContentAlignment.MiddleCenter, Dock = DockStyle.Fill };
            view = new WebView2 { Dock=DockStyle.Fill, DefaultBackgroundColor=BackColor, AllowExternalDrop=false };
#if TEST
            CheckStartupColors(saved);
#endif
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
                    core.Settings.AreDefaultScriptDialogsEnabled = false;
                    core.Settings.AreDevToolsEnabled = false;
                    core.Settings.IsPasswordAutosaveEnabled = false;
                    core.Settings.IsGeneralAutofillEnabled = false;
                    core.Settings.AreBrowserAcceleratorKeysEnabled = false;
                    core.Settings.IsBuiltInErrorPageEnabled = false;
                    core.Settings.AreHostObjectsAllowed = true;
                    core.Settings.IsWebMessageEnabled = true;
                    core.WebMessageReceived += ThemeMessage;
                    // No second document may obtain the local COM bridge, including a dropped file.
                    bool initial=true;
                    core.NavigationStarting += (src,a) =>
                    {
                        if(!initial || a.Uri!=Origin) a.Cancel=true;
                        else initial=false;
                    };
                    core.FrameNavigationStarting += (src,a) => a.Cancel=true;
                    core.NewWindowRequested += (src,a) => a.Handled=true;
                    core.PermissionRequested += (src,a) => a.State=CoreWebView2PermissionState.Deny;
                    core.ContextMenuRequested += (src,a) =>
                    {
                        if(!a.ContextMenuTarget.IsEditable && !a.ContextMenuTarget.HasSelection) a.Handled=true;
                    };
                    core.AddHostObjectToScript("library",store);
                    await core.AddScriptToExecuteOnDocumentCreatedAsync(
                        "if(location.href==='https://yejian.local/' && self===top) Object.defineProperty(window,'yejianDesktop',{value:chrome.webview.hostObjects.sync.library});");
#if TEST
                    await InstallTestProbes(core);
#endif
                    ServePage(core,env);
                    core.DownloadStarting += (src,a) => a.Cancel = true;
                    core.NavigationCompleted += async (src,a) =>
                    {
                        if (IsDisposed || a.WebErrorStatus==CoreWebView2WebErrorStatus.OperationCanceled) return;
                        try
                        {
                            if (!a.IsSuccess) throw new InvalidOperationException("无法读取程序内置的书架页面。");
                            string ready = await core.ExecuteScriptAsync("Boolean(window.yejianDesktop && document.querySelector('#heading')?.textContent && document.documentElement.classList.contains('desktop'))");
                            if (ready!="true") throw new InvalidOperationException("本机保存组件未连接，未写入任何数据。");
                            pageReady=true;
                            CheckDisk();
                            view.AllowExternalDrop = true;
                            status.Hide();view.BringToFront();view.Focus();
#if TEST
                            await Exercise(core);
#endif
                        }
                        catch(Exception error) { if (!IsDisposed) { Program.Error(error); CloseInternal(); } }
                    };
                    core.Navigate(Origin);
                }
                catch(Exception error) { if (!IsDisposed) { Program.Error(error); CloseInternal(); } }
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
                if(!Disposing && !IsDisposed) BeginInvoke(new Action(Wake));
                return;
            }
            base.WndProc(ref msg);
            if (msg.Msg == WM_THEMECHANGED || msg.Msg == WM_DWMCOMPOSITIONCHANGED ||
                msg.Msg == WM_SETTINGCHANGE || msg.Msg == 0x02E0) ApplyFrame();
            if(msg.Msg==0x02E0 && IsHandleCreated && !IsDisposed)FitWindow(false); // WM_DPICHANGED
        }

        private void CloseInternal()
        {
            if (IsDisposed || Disposing) return;
            approvedClose = true;
            Close();
        }

        private async void CheckClose()
        {
            if (IsDisposed || Disposing) return;
            bool allow=false;
            try
            {
                var result=await view.CoreWebView2.ExecuteScriptAsync("window.yejianMayClose()");
                if (IsDisposed || Disposing) return;
                if(result!="true" && result!="false") throw new InvalidOperationException();
                allow=result=="true";
            }
            catch (Exception ex)
            {
                if (IsDisposed || Disposing) return;
                Diagnostics.Log(Program.Data,"close-check",ex);
                allow=MessageBox.Show(this,"暂时无法检查表单。放弃未保存的修改并退出？","页间",
                    MessageBoxButtons.YesNo,MessageBoxIcon.Warning,MessageBoxDefaultButton.Button2)==DialogResult.Yes;
            }
            finally { checkingClose=false; }
            if(allow) CloseInternal();
        }

        protected override void OnFormClosing(FormClosingEventArgs args)
        {
            // Only a user request can initiate an asynchronous confirmation.
            // System shutdown and disposal must not depend on a live renderer.
            bool user=args.CloseReason==CloseReason.UserClosing;
            if (user && pending > 0)
            {
                args.Cancel = true;
                closeAfterSaving = true;
                Text = "页间 · 正在完成导出";
            }
            else if (user && pageReady && !approvedClose)
            {
                args.Cancel=true;
                if(!checkingClose)
                {
                    checkingClose=true;
                    BeginInvoke(new Action(CheckClose));
                }
            }
            base.OnFormClosing(args);
            if(!args.Cancel)
            {
                if(store!=null) store.FinishWrites();
                SaveWindow();
            }
        }

        private string exportToken;
        private string exportFile;
#if TEST
        private string simulatedExport;
        private string lastReceipt;
        private string revealedExport;
#endif
        private void Receipt(string state,string file)
        {
            if (state=="saved")
            {
                exportToken=Guid.NewGuid().ToString("N");
                exportFile=file;
            }
#if TEST
            lastReceipt=state;
#endif
            if(IsDisposed || Disposing || view.IsDisposed || view.CoreWebView2==null) return;
            try
            {
                // The page receives a capability for the last successful export, never a path.
                var payload = new {type="yejian-export",state=state,token=state=="saved" ? exportToken : ""};
                view.CoreWebView2.PostWebMessageAsJson(new System.Web.Script.Serialization.JavaScriptSerializer().Serialize(payload));
            }
            catch(InvalidOperationException ex) { Diagnostics.Log(Program.Data,"export-receipt",ex); }
            catch(COMException ex) { Diagnostics.Log(Program.Data,"export-receipt",ex); }
        }

        private void RevealExport(string token)
        {
            if(String.IsNullOrEmpty(exportToken) || token!=exportToken) return;
            if(!File.Exists(exportFile)){ Receipt("missing",null);return; }
#if TEST
            revealedExport=exportFile;
#else
            try
            {
                var explorer=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Windows),"explorer.exe");
                Process.Start(new ProcessStartInfo(explorer,"/select,\""+exportFile+"\"") { UseShellExecute=false });
            }
            catch(Exception ex)
            {
                Diagnostics.Log(Program.Data,"export-reveal",ex);
                Receipt("unavailable",null);
            }
#endif
        }

        private void QueueExport(string name, byte[] bytes)
        {
            // Return from the synchronous COM call before the file picker opens.
            pending++;
            try
            {
                BeginInvoke(new Action(()=>SaveExport(name,bytes)));
            }
            catch { pending--;throw; }
        }

        private void SaveExport(string name,byte[] bytes)
        {
            string state="cancelled";
            string chosen=null;
            try
            {
#if TEST
                if(simulatedExport=="cancelled") return;
                if(simulatedExport=="failed") throw new IOException("test export");
                chosen=Path.Combine(Program.Data,"export-"+Guid.NewGuid().ToString("N")+"-"+name);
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
                    chosen=Path.GetFullPath(picker.FileName);
                    if(store.IsLibraryFile(chosen) ||
                       !Path.GetExtension(chosen).Equals(ext,StringComparison.OrdinalIgnoreCase) ||
                       chosen.StartsWith(Program.Data+Path.DirectorySeparatorChar,StringComparison.OrdinalIgnoreCase))
                    {
                        state="blocked";
                        return;
                    }
                }
#endif
                LibraryStore.SaveFile(chosen,bytes,File.Exists(chosen));
                state="saved";
            }
            catch(Exception ex)
            {
                Diagnostics.Log(Program.Data,"export",ex);
                state="failed";
            }
            finally
            {
                pending--;
                Receipt(state,chosen);
                if(pending==0 && closeAfterSaving && !IsDisposed && !Disposing)
                {
                    closeAfterSaving=false;
                    Text=IdleTitle;
                    Close();
                }
            }
        }
    }
}
