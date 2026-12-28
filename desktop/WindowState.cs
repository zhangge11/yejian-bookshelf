using System;
using System.Drawing;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;
using System.Text;
using System.Web.Script.Serialization;
using System.Windows.Forms;

namespace Yejian
{
    // Small, optional UI preferences. The library format and backup set never include these.
    internal sealed class WindowPreferences
    {
        public int X { get; set; }
        public int Y { get; set; }
        public int Width { get; set; }
        public int Height { get; set; }
        public string WindowState { get; set; }
        public string theme { get; set; }
        public string captionColor { get; set; }
        public string captionText { get; set; }

        internal static WindowPreferences Load(string folder)
        {
            try
            {
                var file = new FileInfo(Path.Combine(folder, "window.json"));
                if (!file.Exists || file.Length > 8192) return null;
                return new JavaScriptSerializer { MaxJsonLength=8192, RecursionLimit=5 }
                    .Deserialize<WindowPreferences>(File.ReadAllText(file.FullName,Encoding.UTF8));
            }
            catch (Exception ex) { Diagnostics.Log(folder, "window-read", ex); return null; }
        }

        internal Rectangle VisibleBounds(Rectangle[] areas, Size minimum)
        {
            if ((WindowState != "Normal" && WindowState != "Maximized") ||
                Width < 240 || Height < 180 || Width > 100000 || Height > 100000 ||
                Math.Abs((long)X)>1000000 || Math.Abs((long)Y)>1000000) return Rectangle.Empty;
            var saved = new Rectangle(X,Y,Width,Height);
            var area = areas.OrderByDescending(r => {
                var overlap = Rectangle.Intersect(saved,r);
                return (long)overlap.Width * overlap.Height;
            }).FirstOrDefault();
            var visible = Rectangle.Intersect(saved,area);
            if (visible.Width < Math.Min(250,Width/2) || visible.Height < Math.Min(160,Height/2) ||
                (long)visible.Width * visible.Height * 4 < (long)Math.Min(area.Width,Width) * Math.Min(area.Height,Height))
                return Rectangle.Empty;

            // Keep the title bar reachable after a change in resolution, DPI or work area.
            int w=Math.Min(area.Width,Math.Max(minimum.Width,Width));
            int h=Math.Min(area.Height,Math.Max(minimum.Height,Height));
            return new Rectangle(Math.Max(area.Left,Math.Min(X,area.Right-w)),
                Math.Max(area.Top,Math.Min(Y,area.Bottom-h)), w,h);
        }
    }

    internal sealed partial class BookshelfWindow
    {
        private Label status;
        private bool windowReady;
        private FormWindowState lastVisibleState = FormWindowState.Normal;
        private const string IdleTitle="页间 · 我的书架";

        private void PrepareColors(WindowPreferences saved)
        {
            int hour = DateTime.Now.Hour;
            darkFrame = hour >= 18 || hour < 5;
            if (saved != null && (saved.theme=="dark" || saved.theme=="light") &&
                ReadColor(saved.captionColor,out captionColor) && ReadColor(saved.captionText,out captionText))
                darkFrame = saved.theme=="dark";
            else
            {
                // Match the default night and daylight tokens until the page chooses a season.
                captionColor=ColorTranslator.FromHtml(darkFrame ? "#152532" : "#FBF8EF");
                captionText=ColorTranslator.FromHtml(darkFrame ? "#F1F0E6" : "#202D29");
            }
            BackColor=SystemInformation.HighContrast ? SystemColors.Window : captionColor;
            Environment.SetEnvironmentVariable("WEBVIEW2_DEFAULT_BACKGROUND_COLOR",
                BackColor.ToArgb().ToString("X8"),EnvironmentVariableTarget.Process);
        }

        private void RestoreWindow(WindowPreferences saved)
        {
            FitWindow(false);
            var bounds = saved == null ? Rectangle.Empty :
                saved.VisibleBounds(Screen.AllScreens.Select(s=>s.WorkingArea).ToArray(),MinimumSize);
            if (bounds.IsEmpty) FitWindow(true);
            else
            {
                Bounds = bounds;
                if (saved.WindowState=="Maximized") WindowState=FormWindowState.Maximized;
            }
            lastVisibleState=WindowState;
            windowReady=true;
        }

        protected override void OnResize(EventArgs e)
        {
            base.OnResize(e);
            if (windowReady && WindowState!=FormWindowState.Minimized) lastVisibleState=WindowState;
        }

        private static string Hex(Color color)
        {
            return "#" + (color.ToArgb() & 0xffffff).ToString("X6");
        }

        private void SaveWindow()
        {
            if(!windowReady || store==null) return;
            try
            {
                Rectangle rect=WindowState==FormWindowState.Normal ? Bounds : RestoreBounds;
                if(rect.Width<=0 || rect.Height<=0) return;
                var state=new WindowPreferences {
                    X=rect.X,Y=rect.Y,Width=rect.Width,Height=rect.Height,
                    WindowState=lastVisibleState==FormWindowState.Maximized ? "Maximized" : "Normal",
                    theme=darkFrame ? "dark" : "light",captionColor=Hex(captionColor),captionText=Hex(captionText)
                };
                var file=Path.Combine(Program.Data,"window.json");
                LibraryStore.SaveFile(file, Encoding.UTF8.GetBytes(new JavaScriptSerializer().Serialize(state)),File.Exists(file));
            }
            catch(Exception ex) { Diagnostics.Log(Program.Data,"window-write",ex); }
        }

        [DllImport("user32.dll")] private static extern bool SetForegroundWindow(IntPtr handle);
        [DllImport("user32.dll")] private static extern bool ShowWindow(IntPtr handle,int command);
        private void Wake()
        {
            if(IsDisposed || Disposing || !IsHandleCreated) return;
            if(WindowState==FormWindowState.Minimized)
            {
                var target=lastVisibleState;
                ShowWindow(Handle,9); // SW_RESTORE
                if(WindowState==FormWindowState.Minimized) WindowState=target;
            }
            if(!Visible) Show();
#if !TEST
            BringToFront();
            Activate();
            SetForegroundWindow(Handle);
            if(view.CanFocus) view.Focus();
#endif
        }
    }
}
