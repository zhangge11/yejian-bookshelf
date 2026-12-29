using System;
using System.Drawing;
using System.Globalization;
using System.Runtime.InteropServices;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;

namespace Yejian
{
    internal sealed partial class BookshelfWindow
    {
        // The non-client area remains entirely owned by Windows.
        private const int DWMWA_USE_IMMERSIVE_DARK_MODE = 20;
        private const int DWMWA_CAPTION_COLOR = 35;
        private const int DWMWA_TEXT_COLOR = 36;
        private const int DWMWA_COLOR_DEFAULT = -1;
        private const int WM_DWMCOMPOSITIONCHANGED = 0x031E;
        private const int WM_THEMECHANGED = 0x031A;
        private const int WM_SETTINGCHANGE = 0x001A;
        private Color captionColor = Color.Empty;
        private Color captionText = Color.Empty;
        private bool darkFrame;
        private bool applyingFrame;

        [DllImport("dwmapi.dll", ExactSpelling = true)]
        private static extern int DwmSetWindowAttribute(IntPtr hwnd, int attribute, ref int value, int size);

        private static bool ReadColor(string text, out Color color)
        {
            color = Color.Empty;
            int value;
            if (text == null || text.Length != 7 || text[0] != '#' || !Int32.TryParse(text.Substring(1),
                NumberStyles.AllowHexSpecifier, CultureInfo.InvariantCulture, out value)) return false;
            color = Color.FromArgb((value >> 16) & 255, (value >> 8) & 255, value & 255);
            return true;
        }

        private void ThemeMessage(object sender, CoreWebView2WebMessageReceivedEventArgs e)
        {
            if (IsDisposed || Disposing || e.Source != Origin) return;
            string message;
            try { message = e.TryGetWebMessageAsString(); }
            catch (ArgumentException) { return; }
            catch (COMException) { return; }
            if (String.IsNullOrEmpty(message) || message.Length > 240) return;
            if(message=="yejian-location|choose" || message=="yejian-location|default")
            {
                bool reset=message=="yejian-location|default";
                BeginInvoke(new Action(()=>PickLocation(reset)));
                return;
            }
            if(message=="yejian-disk|check")
            {
                BeginInvoke(new Action(CheckDisk));
                return;
            }
            if(message=="yejian-exit|discard" && pageReady)
            {
                BeginInvoke(new Action(CloseInternal));
                return;
            }
            if (message.StartsWith("yejian-timer|",StringComparison.Ordinal))
            {
                if (closeAfterSaving) return;
                if (message=="yejian-timer|idle") Text=IdleTitle;
                else {
                    var fields=message.Split('|');
                    if(fields.Length==3 && System.Text.RegularExpressions.Regex.IsMatch(fields[1],
                        @"\A(?:[0-9]{2,6}:)?[0-5][0-9]:[0-5][0-9]\z") && fields[2].Length>0 &&
                        !System.Text.RegularExpressions.Regex.IsMatch(fields[2],@"[\p{Cc}\p{Cf}]"))
                        Text="页间 · "+fields[1]+" · "+fields[2];
                }
                return;
            }
            if(message.StartsWith("yejian-reveal|",StringComparison.Ordinal))
            {
                RevealExport(message.Substring("yejian-reveal|".Length));
                return;
            }
            string[] data = message.Split('|');
            Color background, text;
            if (data.Length != 4 || data[0] != "yejian-theme" ||
                (data[1] != "light" && data[1] != "dark") ||
                !ReadColor(data[2], out background) || !ReadColor(data[3], out text)) return;
            darkFrame = data[1] == "dark";
            captionColor = background;
            captionText = text;
            ApplyFrame();
        }

        // The partial observer is omitted from release builds.
        partial void FrameColorSet(int attribute, int result);

        private void SetFrameColor(int attribute, int color)
        {
            int result = DwmSetWindowAttribute(Handle, attribute, ref color, sizeof(int));
            FrameColorSet(attribute, result);
        }

        private void ApplyFrame()
        {
            if (applyingFrame || captionColor.IsEmpty || !IsHandleCreated || IsDisposed || Disposing) return;
            applyingFrame = true;
            try
            {
                bool contrast = SystemInformation.HighContrast;
                Color canvas=contrast ? SystemColors.Window : captionColor;
                if(BackColor!=canvas) BackColor=canvas;
                if(status!=null) {
                    status.BackColor=canvas;
                    status.ForeColor=contrast ? SystemColors.WindowText : captionText;
                }
                if(view!=null && !view.IsDisposed && view.DefaultBackgroundColor!=canvas)
                    view.DefaultBackgroundColor=canvas;
                int dark = darkFrame && !contrast ? 1 : 0;
                int background = contrast ? DWMWA_COLOR_DEFAULT : ColorTranslator.ToWin32(captionColor);
                int foreground = contrast ? DWMWA_COLOR_DEFAULT : ColorTranslator.ToWin32(captionText);
                // Windows 10 can support dark frames without per-window COLORREFs.
                // Each attribute is optional. DWM returns an HRESULT for unsupported attributes.
                int result = DwmSetWindowAttribute(Handle, DWMWA_USE_IMMERSIVE_DARK_MODE, ref dark, sizeof(int));
                int build = Environment.OSVersion.Version.Build;
                if (result < 0 && build >= 17763 && build < 18985)
                    DwmSetWindowAttribute(Handle, 19, ref dark, sizeof(int));
                SetFrameColor(DWMWA_CAPTION_COLOR, background);
                SetFrameColor(DWMWA_TEXT_COLOR, foreground);
            }
            catch (DllNotFoundException) {}
            catch (EntryPointNotFoundException) {}
            finally { applyingFrame = false; }
        }
    }
}
