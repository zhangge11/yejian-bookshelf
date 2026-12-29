// Compiled only when Build.ps1 -TestRun is used. Never accesses a reader's real profile.
#if TEST
using System;
using System.IO;
using System.Linq;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using System.Drawing;
using System.Runtime.InteropServices;
namespace Yejian
{
    internal sealed partial class BookshelfWindow
    {
        private async Task AssertScript(CoreWebView2 core, string script, string step)
        {
            string result=await core.ExecuteScriptAsync("(()=>{try{"+script+"}catch(err){return String(err)+' '+err.stack}})()");
            if(result!="true") throw new InvalidOperationException(step+" returned "+result);
        }
        private int captionResult = -1;
        private int textResult = -1;
        partial void FrameColorSet(int attribute, int result)
        {
            if (attribute == DWMWA_CAPTION_COLOR) captionResult = result;
            if (attribute == DWMWA_TEXT_COLOR) textResult = result;
        }
        [DllImport("user32.dll")]
        private static extern bool PrintWindow(IntPtr hwnd, IntPtr deviceContext, uint flags);

        private void CaptureFrame(string scene)
        {
            // Only the title bar of this isolated test window is retained.
            int strip = PointToScreen(Point.Empty).Y - Top;
            if (strip <= 0 || strip >= Height) return;
            using (var image = new Bitmap(Width,Height,System.Drawing.Imaging.PixelFormat.Format24bppRgb))
            {
                using (var g = Graphics.FromImage(image))
                {
                    IntPtr dc = g.GetHdc();
                    try { if (!PrintWindow(Handle,dc,2)) return; }
                    finally { g.ReleaseHdc(dc); }
                }
                using (var title = image.Clone(new Rectangle(0,0,Width,strip),image.PixelFormat))
                    title.Save(Path.Combine(Program.Data,scene+"-title.png"), System.Drawing.Imaging.ImageFormat.Png);
            }
        }

        [DllImport("dwmapi.dll", ExactSpelling = true)]
        private static extern int DwmGetWindowAttribute(IntPtr hwnd, int attribute, out int value, int size);

        private async Task CheckAppearance(CoreWebView2 core, string scene)
        {
            string css = await core.ExecuteScriptAsync(@"(()=>{
                document.querySelector('#changeScene').click();
                document.querySelector('[data-pick=" + scene + @"]').click();
                const root = document.documentElement, style = getComputedStyle(root);
                return [style.getPropertyValue('--caption-color').trim(),style.getPropertyValue('--caption-text').trim(),
                    root.dataset.period === 'night' ? 'dark' : 'light'].join('|');
            })()");
            string[] values = css.Trim('"').Split('|');
            Color bg, fg;
            if (values.Length != 3 || !ReadColor(values[0],out bg) || !ReadColor(values[1],out fg))
                throw new Exception("Invalid caption colors in CSS " + css);
            var deadline = DateTime.UtcNow.AddSeconds(3);
            while (DateTime.UtcNow < deadline && (captionColor != bg || captionText != fg ||
                    darkFrame != (values[2] == "dark"))) await Task.Delay(25);
            if (captionColor != bg || captionText != fg || darkFrame != (values[2] == "dark"))
                throw new Exception("Native theme did not follow " + scene);
            string check = "host only";
            if (Environment.OSVersion.Version.Build >= 22000 && !SystemInformation.HighContrast)
            {
                int dark;
                int result = DwmGetWindowAttribute(Handle, DWMWA_USE_IMMERSIVE_DARK_MODE, out dark, sizeof(int));
                if (result == 0 && (dark != 0) != darkFrame)
                    throw new Exception("DWM mode mismatch in " + scene);
                if (captionResult != 0 || textResult != 0)
                    throw new Exception("DWM rejected frame colors in " + scene);
                check = String.Format("Set caption={0:X8} text={1:X8}, read dark={2:X8}/{3}",
                    captionResult,textResult,result,dark);
                if (Environment.GetEnvironmentVariable("YEJIAN_TEST_FRAMES") == "1")
                {
                    await Task.Delay(210);
                    CaptureFrame(scene);
                }
            }
            File.AppendAllText(Path.Combine(Program.Data, "themes.txt"), scene + " " + css + " " + check + Environment.NewLine);
        }

        // Optional read-only pass against a populated TestData library. Never called
        // by the normal two-launch save and recovery test or by a release build.
        private async Task CheckShelf(CoreWebView2 core)
        {
            string original = store.Read();
            await AssertScript(core, @"const q=s=>document.querySelector(s);
                if(!q('.resume') || !q('.bookSwitch') || !q('.jacket')) return false;
                if(document.documentElement.dataset.banner==='compact') q('#toggleBanner').click();
                return q('nav [data-page=all]').classList.contains('active');", "sample library");

            Size originalSize = ClientSize;
            double ratio = Double.Parse(await core.ExecuteScriptAsync("devicePixelRatio"),
                System.Globalization.CultureInfo.InvariantCulture);
            double zoom=view.ZoomFactor;
            var area=Screen.FromHandle(Handle).WorkingArea;
            foreach(string scene in new[]{"spring-day","winter-night"})
            {
              await CheckAppearance(core,scene);
              foreach (var size in new[] {new Size(1920,1080),new Size(1366,768),new Size(1228,634),new Size(980,509)})
              {
                // Use a 1x WebView if the physical screen cannot fit this client at its normal DPI.
                double dpr=size.Width*ratio>area.Width || size.Height*ratio>area.Height ? 1.0 : ratio;
                view.ZoomFactor=zoom*dpr/ratio;
                ClientSize = new Size((int)(size.Width * dpr), (int)(size.Height * dpr));
                await Task.Delay(500);
                string result = await core.ExecuteScriptAsync(@"(()=>{
                    const selector = s=>document.querySelector(s), box = e=>e.getBoundingClientRect();
                    const top = box(selector('.jacket')).top;
                    const first = [...document.querySelectorAll('#books .book')].filter(b=>box(b).top<top+2);
                    const bottom = Math.ceil(Math.max(...first.map(b=>box(b.querySelector('.sides')).bottom)));
                    if (!first.length || bottom>innerHeight || document.body.scrollWidth>innerWidth ||
                        first.some(b=>!b.querySelector('.author') || !b.querySelector('.name')) ||
                        getComputedStyle(selector('.jacket')).backdropFilter!=='none') return false;
                    return [innerWidth+'x'+innerHeight, 'dpr='+devicePixelRatio, 'columns='+first.length,
                        'firstTop='+Math.floor(top), 'statusBottom='+bottom, 'gap='+(innerHeight-bottom)].join(' ');
                })()");
                if (!result.StartsWith("\"")) throw new Exception("Shelf layout failed at " + size + ": " + result);
                File.AppendAllText(Path.Combine(Program.Data,"layout.txt"),scene+" "+result + Environment.NewLine);
                using (var capture=File.Create(Path.Combine(Program.Data,"shelf-"+scene+"-"+size.Width+".png")))
                    await core.CapturePreviewAsync(CoreWebView2CapturePreviewImageFormat.Png,capture);
              }
            }
            view.ZoomFactor=zoom;
            ClientSize = originalSize;
            await Task.Delay(400);
            await MeasureScroll(core);
            await CheckSearch(core);
            if (store.Read()!=original) throw new Exception("Layout test changed the sample library");
        }

        private async Task CheckSearch(CoreWebView2 core)
        {
            await AssertScript(core,@"const q=document.querySelector('#query'),g=document.querySelector('#books');
                const probe=probes.search={renders:0,count:g.children.length,title:g.querySelector('.name').title};
                probe.observer=new MutationObserver(()=>{probe.renders++;probe.ms=Math.round(performance.now()-probe.start)});
                probe.observer.observe(g,{childList:true});
                q.dispatchEvent(new CompositionEvent('compositionstart'));
                for (const value of ['shi','shi jian']){
                    q.value=value;q.dispatchEvent(new InputEvent('input',{isComposing:true}));
                }
                return !!probe.title;","start IME probe");
            await Task.Delay(230);
            await AssertScript(core,@"const s=probes.search,q=document.querySelector('#query');
                if (s.renders!==0)return false;
                s.start=performance.now();q.value=s.title;q.dispatchEvent(new CompositionEvent('compositionend'));
                for(let i=0;i<8;i++)q.dispatchEvent(new Event('input'));
                return true;","commit IME probe");
            await Until(core,"probes.search.renders>0","debounced search");
            await Task.Delay(200);
            await AssertScript(core,@"const s=probes.search,q=document.querySelector('#query'),g=document.querySelector('#books');
                s.observer.disconnect();
                s.matches=g.children.length;
                if(s.renders!==1 || s.matches>=s.count || !g.querySelector('.name') || s.ms<115)return false;
                q.focus();q.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}));
                return !q.value && g.children.length===s.count && document.activeElement!==q;","single render and Escape");
            File.WriteAllText(Path.Combine(Program.Data,"search.txt"),await core.ExecuteScriptAsync(
                "(({renders,ms,count,matches})=>({renders,ms,count,matches}))(probes.search)"));
        }

        // Record animation frame intervals during two round trips through the
        // rendered library. The results are diagnostic, not a hardware speed gate.
        private async Task MeasureScroll(CoreWebView2 core)
        {
            await AssertScript(core,@"const grid=document.querySelector('#books');
                window.shelfScroll=null;
                const max=document.documentElement.scrollHeight-innerHeight;
                const frames=[];let previous=0, step=-12;
                const frame=now=>{
                    if(step>=0)frames.push(now-previous);
                    if(step>=179){
                        const sorted=[...frames].sort((a,b)=>a-b);
                        window.shelfScroll=['books='+grid.children.length,'viewport='+innerWidth+'x'+innerHeight,
                          'dpr='+devicePixelRatio,'range='+max,'frames='+frames.length,
                          'medianMs='+sorted[90].toFixed(1),'p95Ms='+sorted[170].toFixed(1),
                          'maxMs='+sorted[179].toFixed(1),'over50Ms='+frames.filter(n=>n>50).length].join(' ');
                        window.scrollTo(0,0);
                        return;
                    }
                    window.scrollTo(0,max*(1-Math.abs(((step+12)%90)-45)/45));
                    previous=now;step++;requestAnimationFrame(frame);
                };
                requestAnimationFrame(frame);return max>2000;","prepare scroll probe");
            var until=DateTime.UtcNow.AddSeconds(17);
            while(DateTime.UtcNow<until)
            {
                string value=await core.ExecuteScriptAsync("window.shelfScroll");
                if(value!="null")
                {
                    File.WriteAllText(Path.Combine(Program.Data,"scroll.txt"), value);
                    return;
                }
                await Task.Delay(125);
            }
            throw new TimeoutException("WebView2 did not produce scroll frames.");
        }

        private WindowPreferences initialPreferences;
        private Color initialCanvas;
        private void CheckStartupColors(WindowPreferences saved)
        {
            if(Program.Data!=Path.Combine(AppDomain.CurrentDomain.BaseDirectory,"TestData"))
                throw new Exception("Tests require an isolated TestData directory");
            initialPreferences=saved;
            initialCanvas=BackColor;
            if(BackColor!=status.BackColor || BackColor!=view.DefaultBackgroundColor ||
                Environment.GetEnvironmentVariable("WEBVIEW2_DEFAULT_BACKGROUND_COLOR")!=BackColor.ToArgb().ToString("X8") ||
                status.ForeColor!=(SystemInformation.HighContrast?SystemColors.WindowText:captionText))
                throw new Exception("Inconsistent startup surface");
        }

        private async Task InstallTestProbes(CoreWebView2 core)
        {
            await core.AddScriptToExecuteOnDocumentCreatedAsync(@"
                window.probes={issues:[],receipts:[]};
                addEventListener('error',e=>probes.issues.push(e.message||'resource error'),true);
                addEventListener('unhandledrejection',e=>probes.issues.push(String(e.reason)));
                addEventListener('securitypolicyviolation',e=>probes.issues.push(e.violatedDirective));
                chrome.webview.addEventListener('message',e=>{
                  if(e.data?.type==='yejian-export')probes.receipts.push(e.data);
                  if(e.data?.type==='yejian-disk')probes.disk=e.data.revision;
                });");
        }

        private async Task Until(CoreWebView2 core,string condition,string step)
        {
            var deadline=DateTime.UtcNow.AddSeconds(7);
            while(DateTime.UtcNow<deadline)
            {
                if(await core.ExecuteScriptAsync("Boolean("+condition+")")=="true") return;
                await Task.Delay(50);
            }
            throw new Exception(step+" timed out: "+await core.ExecuteScriptAsync("JSON.stringify(probes)"));
        }

        private async Task CheckImages(CoreWebView2 core)
        {
#if PERSONAL
            const int count=20, books=59;
#else
            const int count=19, books=48;
#endif
            if(images.Count!=count || !view.AllowExternalDrop || core.Settings.AreDefaultScriptDialogsEnabled)
                throw new Exception("Manifest or WebView settings mismatch");
            var app=System.Reflection.Assembly.GetExecutingAssembly();
            string html;
            using(var reader=new StreamReader(app.GetManifestResourceStream("Yejian.html"))) html=reader.ReadToEnd();
            if(html.Length>500000 || html.Contains("data:image/webp;base64,") ||
                images.Any(key=>!html.Contains(key+"?v="))) throw new Exception("Desktop HTML contains an invalid resource set");
            var manifest=new System.Web.Script.Serialization.JavaScriptSerializer().Serialize(images.ToArray());
            await AssertScript(core,@"const keys="+manifest+@";
                probes.startupImages=performance.getEntriesByType('resource').filter(r=>r.name.includes('.webp')).length;
                probes.images=0;
                for(const key of keys) {
                    const img=new Image();
                    img.src=key+'?probe='+Date.now();
                    img.decode().then(()=>{if(img.naturalWidth)probes.images++});
                }
                return probes.startupImages<keys.length && !document.querySelector('script[src]');","lazy desktop HTML");
            await Until(core,"probes.images==="+count,"decode packaged WebP");
            if(images.Except(served).Any()) throw new Exception("A WebP was not served by the host");
            if(!File.Exists(Path.Combine(Program.Data,"library.json")))
                await AssertScript(core,"return document.querySelectorAll('article.book').length==="+books+";","edition catalog");
            File.AppendAllText(Path.Combine(Program.Data,"resources.txt"),
                "initial="+await core.ExecuteScriptAsync("probes.startupImages")+" decoded="+images.Count+
                " htmlBytes="+System.Text.Encoding.UTF8.GetByteCount(html)+Environment.NewLine);
        }

        private async Task CheckWindow(bool existed)
        {
            var screens=Screen.AllScreens.Select(s=>s.WorkingArea).ToArray();
            if(existed)
            {
                var p=initialPreferences;
                if(p==null || p.theme!="dark" || p.captionColor!=Hex(captionColor) ||
                   p.captionText!=Hex(captionText) || (!SystemInformation.HighContrast && initialCanvas!=captionColor))
                    throw new Exception("Window theme cache not applied at startup");
                var expected=p.VisibleBounds(screens,MinimumSize);
                var actual=WindowState==FormWindowState.Maximized?RestoreBounds:Bounds;
                if(!expected.IsEmpty && (expected!=actual || WindowState.ToString()!=p.WindowState))
                    throw new Exception("Restored bounds mismatch "+expected+" / "+actual+" "+WindowState);
            }
            var prefs=new WindowPreferences { X=2550,Y=400,Width=1000,Height=820,WindowState="Maximized" };
            var primary=new Rectangle(0,0,1920,1000);
            var secondary=new Rectangle(1920,0,1600,900);
            if(!prefs.VisibleBounds(new[]{primary},Size.Empty).IsEmpty ||
               prefs.VisibleBounds(new[]{primary,secondary},Size.Empty)!=new Rectangle(2520,80,1000,820))
                throw new Exception("Monitor removal or work-area clamp failed");
            prefs.X=Int32.MinValue;
            if(!prefs.VisibleBounds(new[]{primary},Size.Empty).IsEmpty) throw new Exception("Invalid saved coordinate");
            WindowState=FormWindowState.Normal;
            var before=Bounds;
            WindowState=FormWindowState.Maximized;
            SaveWindow();
            var saved=WindowPreferences.Load(Program.Data);
            if(saved==null || saved.WindowState!="Maximized" || new Rectangle(saved.X,saved.Y,saved.Width,saved.Height)!=before)
                throw new Exception("Maximized normal bounds not saved");
            WindowState=FormWindowState.Minimized;
            var info=new System.Diagnostics.ProcessStartInfo(Application.ExecutablePath) {
                UseShellExecute=false, CreateNoWindow=true, WindowStyle=System.Diagnostics.ProcessWindowStyle.Hidden
            };
            info.EnvironmentVariables["YEJIAN_WAKE_ONLY"]="1";
            using(var child=System.Diagnostics.Process.Start(info))
            {
                var limit=DateTime.UtcNow.AddSeconds(6);
                while((!child.HasExited || WindowState==FormWindowState.Minimized) && DateTime.UtcNow<limit)
                    await Task.Delay(40);
                if(!child.HasExited || child.ExitCode!=0 || WindowState==FormWindowState.Minimized)
                    throw new Exception("Single-instance wake: exited="+child.HasExited+" code="+(child.HasExited?child.ExitCode:-1)+" state="+WindowState+" msg="+Program.ActivateId);
            }
            WindowState=FormWindowState.Normal;
            Bounds=before;
            File.AppendAllText(Path.Combine(Program.Data,"window-check.txt"),
                "startup="+Hex(initialCanvas)+" cached="+(initialPreferences!=null)+" bounds="+Bounds+
                " maximize/restore, wake, screen removal OK"+Environment.NewLine);
        }

        private async Task CheckTimer(CoreWebView2 core)
        {
            await AssertScript(core,@"const q=s=>document.querySelector(s);
                q('dialog').close();q('[data-page=all]').click();
                q('.resume [data-leaf=watch]').click();q('[data-leaf=minimize]').click();
                return !q('dialog').open && !q('#timerPill').hidden;","timer start");
            var title=(await core.ExecuteScriptAsync("document.querySelector('#timerPanel span').textContent")).Trim('"');
            await Task.Delay(450);
            if(!Text.StartsWith("页间 · 00:") || !Text.EndsWith(" · "+title)) throw new Exception("Clock title missing: "+Text);
            if(Environment.GetEnvironmentVariable("YEJIAN_TEST_FRAMES")=="1") CaptureFrame("timer");
            await AssertScript(core,@"document.querySelector('#timerToggle').click();
                return !document.querySelector('dialog').open && document.querySelector('#timerToggle').textContent==='继续';","timer pause");
            await Task.Delay(120);
            if(Text!=IdleTitle) throw new Exception("Paused title not reset");
            await AssertScript(core,@"document.querySelector('#timerToggle').click();return true;","timer resume");
            await Task.Delay(120);
            if(Text==IdleTitle) throw new Exception("Resumed title not restored");
            await AssertScript(core,@"const q=s=>document.querySelector(s);
                q('#timerPanel').click();
                q('.clockModes [data-value=""25""]').click();q('.clockPresets [data-value=""45""]').click();
                q('#customMinutes').value=1;q('[data-leaf=timerSetup]').click();
                return q('#timerPanel').innerText.includes('倒计时') && q('#liveClock time').textContent.startsWith('00:0');","countdown modes");
            await Task.Delay(250);
            if(!Text.Contains("倒计时"))throw new Exception("Countdown title missing: "+Text);
            if(Environment.GetEnvironmentVariable("YEJIAN_TEST_FRAMES")=="1") CaptureFrame("countdown");
            await AssertScript(core,@"probes.now=Date.now;Date.now=()=>probes.now()+65000;return true;","advance isolated clock");
            await Until(core,"!document.querySelector('#timerFinish').hidden && document.querySelector('#liveClock').innerText.includes('倒计时结束')","countdown completion");
            await Task.Delay(120);
            if(!Text.Contains("倒计时结束"))throw new Exception("Missing completion title");
            await AssertScript(core,@"const q=s=>document.querySelector(s);
                Date.now=probes.now;
                q('#liveClock [data-value=""0""]').click();q('[data-leaf=minimize]').click();
                return q('#timerFinish').hidden && q('#timerPill time').textContent.startsWith('00:01');","preserve elapsed time");
            await AssertScript(core,@"const q=s=>document.querySelector(s);
                q('#timerPanel').click();q('[data-leaf=discardTimer]').click();q('#ok').click();
                chrome.webview.postMessage('yejian-timer|87:99|Bad');
                chrome.webview.postMessage('yejian-theme|dark|#x23456|#123456');
                return q('#timerPill').hidden;","timer end");
            await Task.Delay(120);
            if(Text!=IdleTitle) throw new Exception("Timer end title");
        }

        private async Task CheckReceipts(CoreWebView2 core)
        {
            await Until(core,@"probes.receipts.at(-1)?.state==='saved' && document.querySelector('#toast button')?.textContent==='打开所在文件夹'","export success receipt");
            if(lastReceipt!="saved" || !File.Exists(exportFile)) throw new Exception("Export path missing");
            await AssertScript(core,@"const reply=probes.receipts.at(-1);
                chrome.webview.postMessage('yejian-reveal|wrong');
                return reply.type==='yejian-export' && /^[a-f0-9]{32}$/.test(reply.token) && Object.keys(reply).length===3;","opaque export receipt");
            await Task.Delay(80);
            if(revealedExport!=null) throw new Exception("Invalid reveal token accepted");
            await AssertScript(core,"document.querySelector('#toast button').click();return true;","open folder action");
            await Task.Delay(120);
            if(revealedExport!=exportFile) throw new Exception("Reveal token not linked to export");
            int exported=CompleteExports();
            foreach(string next in new[]{"cancelled","failed"})
            {
                simulatedExport=next;
                await AssertScript(core,"document.querySelector('#download').click();return true;","export "+next);
                var label=next=="failed"?"导出失败":"已取消导出";
                await Until(core,"probes.receipts.at(-1)?.state==='"+next+"' && document.querySelector('#toast').innerText.includes('"+label+"') && !document.querySelector('#toast button')","receipt "+next);
                if(lastReceipt!=next || pending!=0 || CompleteExports()!=exported) throw new Exception("Unexpected exported file");
            }
            simulatedExport=null;
        }

        private async Task CheckSafety(CoreWebView2 core)
        {
            if(blockedRequests!=0) throw new Exception("Unexpected web requests: "+blockedRequests);
            await AssertScript(core,@"if(probes.issues.length) throw Error(JSON.stringify(probes.issues));
                return location.href==='https://yejian.local/' && !performance.getEntriesByType('resource')
                    .some(r=>/^https?:/.test(r.name) && !r.name.startsWith(location.origin+'/'));","offline and error checks");
        }

        private static string Token(string message) { return message.Substring(0,message.IndexOf('\n')); }
        private static string Body(string message) { return message.Substring(message.IndexOf('\n')+1); }

        private static void CheckStorage()
        {
            var folder=Path.Combine(Program.Data,"Storage-"+Guid.NewGuid().ToString("N"));
            var data=new LibraryStore(folder);
            string path=Path.Combine(folder,"library.json");
            string log=Path.Combine(folder,"error.log");
            string json="{\"version\":4,\"books\":[{\"title\":\"PrivateTestName\", \"notes\":\"\\u1234\\n\\\"\"}],\"other\":[-1.2e+2,true,null,false]}";
            if(data.Read()!="missing\n") throw new Exception("Missing file token");
            string response=data.Write("missing",json,false);
            string current=data.Read(), token=Token(current);
            if(response!="ok:"+token || token.Length!=64 || Body(current)!=json) throw new Exception("Invalid store protocol");
            foreach(string invalid in new[]{"","{}","[]","{\"books\":{},\"version\":4}","{\"books\":[1,],\"version\":4}",
                "{\"version\":4,\"version\":3,\"books\":[]}","{\"version\":4,\"books\":[\"\\x23\"]}",json+"null",json+" \0",
                json.Replace("4,","3,"),json.Substring(0,json.Length-1)})
            {
                if(data.Write(token,invalid,false).StartsWith("ok:") || data.Read()!=current)
                    throw new Exception("Malformed envelope accepted");
            }
            // Same byte count, same timestamp, different contents.
            var stamp=File.GetLastWriteTimeUtc(path);
            var changed=json.Replace("PrivateTestName","PrivateTestMark");
            File.WriteAllText(path,changed,new System.Text.UTF8Encoding(false));
            File.SetLastWriteTimeUtc(path,stamp);
            if(data.Write(token,json,false).StartsWith("ok:") || Body(data.Read())!=changed)
                throw new Exception("Lost update not detected");
            using(var denyReplace=new FileStream(path,FileMode.Open,FileAccess.Read,FileShare.ReadWrite))
                if(data.Write(Token(data.Read()),json,false).StartsWith("ok:") || Body(data.Read())!=changed)
                    throw new Exception("Failed save affected original");
            if(Directory.GetFiles(folder,"*.tmp").Any()) throw new Exception("Abandoned temporary file");
            int count=0;
            using(var transient=new FileStream(path,FileMode.Open,FileAccess.Read,FileShare.ReadWrite))
            {
                LibraryStore.SaveFile(path,System.Text.Encoding.UTF8.GetBytes(json),true,()=>{
                    if(++count==2) transient.Dispose();
                });
            }
            if(count!=2 || data.Read()!=current) throw new Exception("Retry did not recover");
            var message=File.ReadAllText(log);
            if(message.Contains("PrivateTest") || message.Contains(folder) || !message.Contains("RevisionConflict") ||
               !message.Contains("save IOException")) throw new Exception("Diagnostic output incorrect");
            File.AppendAllText(log,new string('x',Diagnostics.RotateAt));
            Diagnostics.Log(folder,"probe",new IOException("PrivateTestName "+path));
            if(!File.Exists(log+".1") || File.ReadAllText(log).Contains("PrivateTest") ||
                new FileInfo(log).Length>512) throw new Exception("Rotation or redaction failed");
            File.WriteAllText(path,"");
            if(Body(data.Read())!=" " || Token(data.Read())==Revision.Missing) throw new Exception("Empty file not distinguished");
            var damaged=new byte[]{0xff,0xfc,0xfa,0x01};
            File.WriteAllBytes(path,damaged);
            if(Body(data.Read())!=" " || !data.Write(Token(data.Read()),json,true).StartsWith("ok:") ||
                !Directory.GetFiles(Path.Combine(folder,"Backups"),"*-before-import.json").Any(f=>File.ReadAllBytes(f).SequenceEqual(damaged)))
                throw new Exception("Damaged UTF-8 must remain recoverable byte for byte");
            var large="{\"version\":4,\"books\":[{\"cover\":\""+new string('a',4*1024*1024)+"\"}]}";
            if(!LibraryEnvelope.Valid(large)) throw new Exception("Large strings should not require deserialization");
            var first=data.Write(Token(data.Read()),large,false);
            var sw=System.Diagnostics.Stopwatch.StartNew();
            var again=data.Write(first.Substring(3),large,false);
            sw.Stop();
            if(!first.StartsWith("ok:") || first!=again || first.Length!=67 || Body(data.Read())!=large)
                throw new Exception("Unexpected revision or large snapshot content");
            File.WriteAllText(Path.Combine(Program.Data,"storage.txt"),"4 MiB replace: "+sw.ElapsedMilliseconds+
                " ms; 64-character revision. Retry, lock, redaction, rotation, damaged UTF-8 backup and retention verified.");
            data.FinishWrites();
            if(data.Write(first.Substring(3),json,false).StartsWith("ok:") || Body(data.Read())!=large)
                throw new Exception("Accepted a write during shutdown");
        }

        // Drive the actual keyboard handler but intercept submit at the form, so
        // this test never inserts an extra book or goal into the restart fixture.
        private async Task CheckShortcuts(CoreWebView2 core)
        {
            await AssertScript(core,@"const q=s=>document.querySelector(s);
                function check(selector){
                    const f=q(selector);
                    let submits=0;
                    f.addEventListener('submit', e=>{e.preventDefault();e.stopImmediatePropagation();submits++;},true);
                    for(const key of ['s','Enter']){
                        const event=new KeyboardEvent('keydown',{key,ctrlKey:true,cancelable:true,bubbles:true});
                        f.dispatchEvent(event);
                        if(!event.defaultPrevented) throw Error('shortcut missed '+selector);
                    }
                    if(submits!==2) throw Error(selector+' submitted '+submits+' times');
                    q('dialog').close();
                }
                q('[data-page=trail]').click();q('[data-part=year]').click();q('[data-leaf=goal]').click();
                q('#goalCount').value=10;check('#goalForm');
                q('[data-page=all]').click();q('#manage').click();q('[data-leaf=batch]').click();
                const field=q('#batchText');
                field.value='Shortcut probe';field.dispatchEvent(new Event('input'));check('#batchEntry');
                q('[data-page=plan]').click();q('[data-do=template]').click();check('#template');
                if(q('[data-do=weeks]')){q('[data-do=weeks]').click();check('#weekPlanner');}
                q('[data-page=all]').click();
                const sort=q('#sort');
                sort.value='progress';sort.dispatchEvent(new Event('change'));
                q('[data-filter=""1""]').click();
                const select=q('[data-state]'), id=select.dataset.state;
                select.value='2';select.dispatchEvent(new Event('change',{bubbles:true}));
                if(document.activeElement===document.body || q('[data-state]') ||
                   !q('#toast').textContent.includes('记为今天读完'))return false;
                q('#toast button').click();
                if(q('[data-state]').value!=='1' || document.activeElement.dataset.state!==id)return false;
                q('[data-filter=""-1""]').click();
                return q('#sort').value==='progress';","Ctrl+S / Ctrl+Enter, filter undo and focus");
        }

        private async Task DropLocal(CoreWebView2 core, string file, string target)
        {
            string json=await core.ExecuteScriptAsync("(()=>{const r=document.querySelector('"+target+
                "').getBoundingClientRect();return [Math.round(r.left+r.width/2),Math.round(r.top+r.height/2)]})()");
            var serializer=new System.Web.Script.Serialization.JavaScriptSerializer();
            var point=serializer.Deserialize<int[]>(json);
            foreach(var kind in new[]{"dragEnter","dragOver","drop"})
            {
                var request=new {type=kind,x=point[0],y=point[1],
                    data=new {items=new string[0],files=new[]{file},dragOperationsMask=1}};
                await core.CallDevToolsProtocolMethodAsync("Input.dispatchDragEvent",serializer.Serialize(request));
            }
        }

        private async Task CheckDesktopDrops(CoreWebView2 core)
        {
            var current=store.Read();
            var json=Directory.GetFiles(Program.Data,"export-*.json").First();
            var image=Path.Combine(Program.Data,"probe.png");
            using(var bitmap=new Bitmap(32,48)) bitmap.Save(image,System.Drawing.Imaging.ImageFormat.Png);
            await AssertScript(core,@"const q=s=>document.querySelector(s);
                q('dialog').close();
                q('[data-page=all]').click();
                q('article .art').click();q('dialog [data-do=edit]').click();
                return !!q('#upload');","cover target");
            await Task.Delay(340);
            await DropLocal(core,image,"#upload");
            await Until(core,"document.querySelector('#editor').dataset.coverChanged==='true'","dropped cover");
            await AssertScript(core,@"const q=s=>document.querySelector(s);
                q('#close').click();if(!q('#question'))return false;
                q('#stay').click();
                return q('#editor').dataset.coverChanged==='true';","guard dropped image");
            await AssertScript(core,"document.querySelector('#close').click();document.querySelector('#proceed').click();return true;","discard dropped cover");
            await DropLocal(core,json,"#heading");
            await Until(core,"document.querySelector('dialog').open && document.querySelector('#modalTitle').textContent==='恢复备份'","dropped backup preview");
            await AssertScript(core,"document.querySelector('#cancel').click();return !document.querySelector('dialog').open;","cancel preview");
            var other=Path.Combine(Program.Data,"ignored.html");
            File.WriteAllText(other,"<title>ignored</title>");
            await DropLocal(core,other,"#heading");
            await Until(core,"document.querySelector('#toast').textContent.includes('封面区域')","reject unknown drop");
            if(core.Source!=Origin || current!=store.Read()) throw new Exception("Dropped file triggered navigation or a write");
            File.AppendAllText(Path.Combine(Program.Data,"drop.txt"),"WebView2 file drop: PNG, dirty guard, JSON preview, HTML rejected, no write."+Environment.NewLine);
        }

        private async Task CaptureDialog(CoreWebView2 core,string name)
        {
            if(Environment.GetEnvironmentVariable("YEJIAN_TEST_FRAMES")!="1")return;
            await Task.Delay(300);
            using(var capture=File.Create(Path.Combine(Program.Data,"dialog-"+name+".png")))
                await core.CapturePreviewAsync(CoreWebView2CapturePreviewImageFormat.Png,capture);
        }

        private async Task CheckEditProtection(CoreWebView2 core)
        {
            var original=store.Read();
            await AssertScript(core,@"const q=s=>document.querySelector(s);
                q('[data-page=all]').click();q('article .art').click();q('dialog [data-do=edit]').click();
                const title=q('#title'), plain=new DataTransfer();
                plain.setData('text/plain','untouched');
                if(!title.dispatchEvent(new ClipboardEvent('paste',{bubbles:true,clipboardData:plain,cancelable:true})))return false;
                const canvas=document.createElement('canvas');canvas.width=160;canvas.height=240;
                const paint=canvas.getContext('2d');paint.fillStyle='teal';paint.fillRect(0,0,160,240);
                const bytes=Uint8Array.from(atob(canvas.toDataURL('image/png').split(',')[1]),c=>c.charCodeAt(0));
                const image=new DataTransfer();image.items.add(new File([bytes],'Screenshot',{type:'image/png'}));
                return !title.dispatchEvent(new ClipboardEvent('paste',{bubbles:true,clipboardData:image,cancelable:true}));","plain and image clipboard paste");
            await Until(core,@"document.querySelector('#editor').dataset.coverChanged==='true' &&
                document.querySelector('#toast').textContent.includes('已粘贴封面')","pasted image compressed");
            await AssertScript(core,@"const url=document.querySelector('#upload .cover').style.backgroundImage.slice(5,-2);
                const art=new Image();art.onload=()=>probes.cover=[art.naturalWidth,art.naturalHeight];art.src=url;
                return url.startsWith('data:image/webp');","pasted WebP");
            await Until(core,"probes.cover?.join('x')==='420x630'","cover dimensions");
            await AssertScript(core,@"const canvas=document.createElement('canvas');
                canvas.width=28;canvas.height=42;
                const paint=canvas.getContext('2d');paint.fillStyle='navy';paint.fillRect(0,0,28,42);
                const bytes=Uint8Array.from(atob(canvas.toDataURL('image/png').split(',')[1]),c=>c.charCodeAt(0));
                probes.pasteItem=file=>{
                  const event=new ClipboardEvent('paste',{bubbles:true,cancelable:true});
                  Object.defineProperty(event,'clipboardData',{value:{files:[],items:[
                    {kind:'string',type:'text/html'},
                    {kind:'file',type:'image/png',getAsFile:()=>file}
                  ]}});
                  return !document.querySelector('#title').dispatchEvent(event);
                };
                probes.beforePaste=document.querySelector('#upload .cover').style.backgroundImage;
                return probes.pasteItem(new File([bytes],'web-picture.webp',{type:'image/png'}));",
                "items-only PNG with WebP name");
            await Until(core,@"!document.querySelector('#editor').dataset.loadingCover &&
                document.querySelector('#upload .cover').style.backgroundImage!==probes.beforePaste &&
                document.querySelector('#toast').textContent.includes('已粘贴封面')","transcoded clipboard");
            await CaptureDialog(core,"cover");
            await AssertScript(core,@"probes.goodCover=document.querySelector('#upload .cover').style.backgroundImage;
                return probes.pasteItem(new File(['<html>'],'cover.png',{type:'image/png'}));","spoof paste");
            await Until(core,@"document.querySelector('#toast').textContent.includes('图片读取失败') &&
                !document.querySelector('#editor').dataset.loadingCover &&
                document.querySelector('#upload .cover').style.backgroundImage===probes.goodCover","reject fake, keep cover");
            // A queued export drains first. Its Close() re-enters the guard only once.
            QueueExport("页间-关闭校验.md",System.Text.Encoding.UTF8.GetBytes("pending export"));
            Close();
            if(!closeAfterSaving || pending!=1 || checkingClose)throw new Exception("Queued export did not defer close");
            await Until(core,"document.getElementById('questionTitle')?.textContent==='放弃未保存的修改并退出？'","dirty form user close");
            if(closeAfterSaving || pending!=0 || lastReceipt!="saved" || File.ReadAllText(exportFile)!="pending export")
                throw new Exception("Closing lost queued export");
            await CaptureDialog(core,"dirty");
            Close();
            await Task.Delay(140);
            await AssertScript(core,@"const q=s=>document.querySelector(s);
                if(document.querySelectorAll('#question').length!==1 || q('#stay').textContent!=='继续编辑')return false;
                q('#stay').click();
                if(!q('dialog').open || q('#editor').dataset.coverChanged!=='true')return false;
                q('#close').click();q('#proceed').click();return !q('dialog').open;","cancel exit keeps pasted cover");
            if(store.Read()!=original)throw new Exception("Discarded editor wrote data");
        }

        private async Task CheckClippingChoices(CoreWebView2 core)
        {
            await AssertScript(core,@"const q=s=>document.querySelector(s);
                q('article .art').click();
                probes.clipTitle=q('.info h3').textContent;
                q('#quoteSection [data-leaf=clippings]').click();
                const entry=(book,text)=>book+'\n- Your Highlight at location 111 | Added on Tuesday\n\n'+text+'\n==========\n';
                q('#clipText').value=entry(probes.clipTitle,'Desktop selected 231')+entry('Trial 231','Skip trial');
                q('#clipText').dispatchEvent(new Event('input',{bubbles:true}));return q('#clipSave').disabled;",
                "clippings from detail");
            await Until(core,"document.querySelectorAll('[data-clip-group]').length===2","two Kindle books");
            await AssertScript(core,@"const q=s=>document.querySelector(s);
                q('#clipClear').click();if(!q('#clipSave').disabled)return false;
                q('#clipSelectAll').click();q('#clipMatched').click();
                const rows=document.querySelectorAll('[data-clip-group]');
                if(!rows[0].checked || rows[1].checked || q('#clipSave').disabled)return false;
                rows[0].click();if(!q('#clipSave').disabled)return false;
                rows[0].click();return q('#clipSummary').textContent.includes('匹配 1 本，新建 0 本');",
                "skip trial and toggle books");
            await CaptureDialog(core,"clipping-choice");
            await AssertScript(core,@"const q=s=>document.querySelector(s);
                q('#clipSave').click();
                const raw=window.yejianDesktop.Read();
                return raw.includes('Desktop selected 231') && !raw.includes('Trial 231') &&
                  q('dialog').open && q('.info h3').textContent===probes.clipTitle &&
                  q('#quoteSection').textContent.includes('Desktop selected 231') &&
                  q('#toast button').textContent==='撤销';","updated detail with undo");
            await CaptureDialog(core,"clipping-return");
            await AssertScript(core,@"const q=s=>document.querySelector(s);
                q('#toast button').click();
                if(!q('dialog').open || q('#quoteSection').textContent.includes('Desktop selected 231') ||
                   q('blockquote').textContent!=='Desktop quote test')return false;
                q('#close').click();return true;","undo refreshes returned book");
        }

        [DllImport("shell32.dll",CharSet=CharSet.Unicode,ExactSpelling=true)]
        private static extern int SHCreateItemFromParsingName(string path,IntPtr context,ref Guid iid,out IShellItem item);
        private static void CheckFolderPicker()
        {
            var picker=(IFileOpenDialog)new FileOpenDialog();
            IShellItem item=null;
            try
            {
                PrepareFolderPicker(picker);
                uint options;
                picker.GetOptions(out options);
                if((options & FolderOptions)!=FolderOptions)throw new Exception("Missing native folder options");
                var iid=typeof(IShellItem).GUID;
                Marshal.ThrowExceptionForHR(SHCreateItemFromParsingName(Program.Data,IntPtr.Zero,ref iid,out item));
                if(!String.Equals(FolderPath(item),Program.Data,StringComparison.OrdinalIgnoreCase))
                    throw new Exception("Native folder path");
            }
            finally
            {
                if(item!=null)Marshal.ReleaseComObject(item);
                Marshal.ReleaseComObject(picker);
            }
            int fallbacks=0;
            Func<string> legacy=()=>{fallbacks++;return Program.Data;};
            if(ChooseFolder(()=>null,legacy)!=null ||
               ChooseFolder(()=>{throw new COMException("Cancel",PickerCancelled);},legacy)!=null ||
               fallbacks!=0 || ChooseFolder(()=>{throw new COMException("Test");},legacy)!=Program.Data ||
               fallbacks!=1)throw new Exception("Picker fallback and cancellation");
        }
        private async Task ChooseTestLocation(CoreWebView2 core,string directory,string action)
        {
            simulatedLocation=directory;
            string command=directory==null?"resetLocation":"pickLocation";
            await AssertScript(core,@"const q=s=>document.querySelector(s);
                q('#settings').click();q('[data-leaf="+command+@"]').click();return true;","open location preview");
            await Until(core,"document.querySelector('[data-switch="+action+"]')","location action "+action);
            if(action=="replace")await CaptureDialog(core,"location");
            await AssertScript(core,@"const q=s=>document.querySelector(s);
                const b=q('[data-switch="+action+@"]');b.click();
                if(b.dataset.switch==='replace'){
                    if(q('#stay')?.textContent!=='取消')return false;
                    q('#stay').click();
                    if(!b.isConnected || q('#question'))return false;
                    b.click();q('#proceed').click();
                }
                if(q('dialog').open) throw Error(q('#toast').textContent||q('#modalTitle').textContent);
                return true;","select "+action);
        }
        private static string ScopedBackups(string root,string folder)
        {
            var path=Path.GetFullPath(folder).TrimEnd('\\').ToUpperInvariant();
            var hash=Revision.Digest(System.Text.Encoding.UTF8.GetBytes(path)).Substring(0,24);
            return Path.Combine(root,"Backups","Library-"+hash);
        }
        private async Task CheckFolderButtons(CoreWebView2 core,string active,string backups)
        {
            store.LastOpenedFolder=null;
            await AssertScript(core,@"const q=s=>document.querySelector(s);
                q('#manage').click();q('[data-leaf=folder]').click();
                return !q('[data-leaf=folder]').disabled;","open current location");
            if(store.LastOpenedFolder!=active)throw new Exception("Unexpected data directory");
            await AssertScript(core,@"const q=s=>document.querySelector(s);
                q('[data-leaf=snapshots]').click();
                const b=q('[data-leaf=backupFolder]');
                if(!b || b.disabled || b.textContent!=='打开备份目录' || q('[data-leaf=folder]'))return false;
                b.click();q('#close').click();return true;","open local snapshots");
            if(store.LastOpenedFolder!=backups || !Directory.Exists(backups))
                throw new Exception("Unexpected local backup directory");
        }
        private static void CheckUnavailableLocation(string seed)
        {
            var root=Path.Combine(Program.Data,"Offline-"+Guid.NewGuid().ToString("N"));
            Directory.CreateDirectory(root);
            var pointer=Path.Combine(root,"storage.json");
            var offline=Path.Combine(root,"Unavailable");
            var serializer=new System.Web.Script.Serialization.JavaScriptSerializer();
            File.WriteAllText(pointer,serializer.Serialize(new {directory=offline}));
            var data=new LibraryStore(root);
            var backups=ScopedBackups(root,offline);
            if(data.OpenFolder() || data.LastOpenedFolder!=null ||
               !Directory.Exists(backups) || !data.OpenBackupFolder() || data.LastOpenedFolder!=backups)
                throw new Exception("Disconnected library must retain its local snapshot scope");
            Directory.Move(backups,backups+"-empty");
            if(data.Snapshots()!="[]" || !data.OpenBackupFolder() || !Directory.Exists(backups))
                throw new Exception("Missing local backup folder was not created");
            const string name="2024-01-01-daily.json";
            File.WriteAllText(Path.Combine(backups,name),seed);
            if(!data.Snapshots().Contains(name) || data.Snapshot(name)!=seed)
                throw new Exception("Disconnected local backup is inaccessible");
            bool failed=false;
            try {data.Read();}catch(IOException){failed=true;}
            if(!failed || data.Write("missing",seed,false).StartsWith("ok:") ||
                Directory.Exists(offline) || File.Exists(Path.Combine(root,"library.json")))
                throw new Exception("Disconnected directory silently wrote a library");
            var ticket=data.SelectLocation(null);
            if(data.InspectLocation(ticket)!="missing\n" ||
               data.SwitchLocation(ticket,"copy","missing",seed).StartsWith("ok:") || !File.Exists(pointer))
                throw new Exception("Disconnected directory treated as empty");
            ticket=data.SelectLocation(null);
            data.InspectLocation(ticket);
            if(!data.SwitchLocation(ticket,"new","missing",seed).StartsWith("ok:") ||
               Body(data.Read())!=seed || File.Exists(pointer) || Directory.Exists(offline) ||
               !data.OpenBackupFolder() || data.LastOpenedFolder!=Path.Combine(root,"Backups"))
                throw new Exception("Explicit local recovery failed");
            data.FinishWrites();
        }
        private async Task CheckLocationFlow(CoreWebView2 core)
        {
            var original=store.Read();
            var pointer=Path.Combine(Program.Data,"storage.json");
            await CheckFolderButtons(core,Program.Data,Path.Combine(Program.Data,"Backups"));
            var folder=Path.Combine(Program.Data,"Sync-"+Guid.NewGuid().ToString("N"));
            Directory.CreateDirectory(folder);
            var file=Path.Combine(folder,"library.json");
            var utf=new System.Text.UTF8Encoding(false);
            bool denied=false;
            try{store.SelectLocation(AppDomain.CurrentDomain.BaseDirectory);}catch(UnauthorizedAccessException){denied=true;}
            if(!denied || store.SwitchLocation("stale","use","missing","").StartsWith("ok:"))throw new Exception("Invalid location ticket");
            await ChooseTestLocation(core,folder,"copy");
            await CheckFolderButtons(core,folder,ScopedBackups(Program.Data,folder));
            if(!store.IsLibraryFile(file) || store.IsLibraryFile(Path.Combine(folder,"backup.json")))
                throw new Exception("Active library must not be an export destination");
            if(!File.Exists(pointer) || !File.Exists(file) || store.Read()!=original ||
                Directory.GetFileSystemEntries(folder).Length!=1)throw new Exception("Copy or storage pointer");
            var reopened=new LibraryStore(Program.Data);
            if(reopened.Read()!=original || reopened.StorageInfo()!=store.StorageInfo() ||
               !reopened.OpenBackupFolder() || reopened.LastOpenedFolder!=ScopedBackups(Program.Data,folder))
                throw new Exception("Reopen pointer");
            reopened.FinishWrites();

            await AssertScript(core,@"const q=s=>document.querySelector(s);
                q('article .art').click();q('dialog [data-do=review]').click();
                return !!q('#entryText');","open editor during sync");
            await AssertScript(core,@"const t=document.querySelector('#entryText');
                t.value='Unsaved form during sync';t.dispatchEvent(new Event('input',{bubbles:true}));return true;","edit after initial form snapshot");
            var external=Body(original).Replace("Desktop quote test","Sync change 23");
            File.WriteAllText(file,external,utf);
            OnActivated(EventArgs.Empty);
            await Until(core,@"!document.querySelector('#diskNotice')?.hidden &&
                !!document.querySelector('dialog #reloadLibrary')","external revision notification");
            await CaptureDialog(core,"reload");
            await AssertScript(core,@"const q=s=>document.querySelector(s);
                q('#reloadLibrary').click();q('#stay').click();
                if(q('#entryText').value!=='Unsaved form during sync')return false;
                q('#reloadLibrary').click();q('#proceed').click();
                if(q('dialog').open)return false;
                q('article .art').click();const updated=q('blockquote').textContent;
                q('#close').click();return updated==='Sync change 23';","confirm guarded hot reload");

            var newer=external.Replace("Sync change 23","Newer content 23");
            File.WriteAllText(file,newer,utf);
            await AssertScript(core,@"const q=s=>document.querySelector(s),s=q('[data-state]');
                s.value='2';s.dispatchEvent(new Event('change',{bubbles:true}));
                return s.value==='1' && !q('#diskNotice').hidden;","conflicting save refused");
            if(File.ReadAllText(file)!=newer)throw new Exception("External changes lost");
            await Until(core,"probes.disk==='"+Token(store.Read())+"'","conflict revision event");
            await AssertScript(core,@"const q=s=>document.querySelector(s);
                q('#reloadLibrary').click();q('article .art').click();
                if(q('blockquote').textContent!=='Newer content 23')return false;
                q('[data-leaf=favorite]').click();q('#close').click();return q('#diskNotice').hidden;","write against refreshed revision");
            if(store.Snapshots()=="[]" || Directory.GetFileSystemEntries(folder).Length!=1)
                throw new Exception("Backups should be local and scoped");
            await ChooseTestLocation(core,null,"use");
            if(File.Exists(pointer) || store.Read()!=original)throw new Exception("Default pointer restore");
            var ticket=store.SelectLocation(folder);
            store.InspectLocation(ticket);
            File.WriteAllText(file,external,utf);
            if(store.SwitchLocation(ticket,"replace",Token(original),Body(original)).StartsWith("ok:") ||
                File.ReadAllText(file)!=external || File.Exists(pointer))throw new Exception("Preview race");
            await ChooseTestLocation(core,folder,"replace");
            if(store.Read()!=original || !Directory.EnumerateFiles(Path.Combine(Program.Data,"Backups"),"*-before-import.json",SearchOption.AllDirectories)
                .Any(f=>File.ReadAllText(f)==external))throw new Exception("Missing pre-migration backup");
            await ChooseTestLocation(core,null,"use");
            if(File.Exists(pointer) || store.Read()!=original)throw new Exception("Pointer left active");
            CheckUnavailableLocation(Body(original));
            File.AppendAllText(Path.Combine(Program.Data,"location.txt"),
                "OK: selection ticket, empty copy, pointer reopen, external and dirty reload, conflict refusal, refreshed revision, local backup, direct use, preview race, backup before overwrite, default restore, protected export path, unavailable location and explicit recovery."+Environment.NewLine);
        }
        // Optional startup test: a fresh TestData with storage.json pointing to
        // its missing "Disconnected" subfolder, and no default library.
        private async Task CheckOfflineWindow(CoreWebView2 core)
        {
            var folder=Path.Combine(Program.Data,"Disconnected");
            var pointer=Path.Combine(Program.Data,"storage.json");
            var previous=File.ReadAllText(pointer);
            await AssertScript(core,@"const q=s=>document.querySelector(s);
                if(!q('#welcome').textContent.includes('无法读取当前书单'))return false;
                q('#manage').click();q('[data-leaf=folder]').click();
                return q('#toast').textContent.includes('书库目录不可用');","unavailable folder notice");
            if(store.LastOpenedFolder!=null)throw new Exception("Unavailable location opened the wrong folder");
            await AssertScript(core,@"const q=s=>document.querySelector(s);
                q('[data-leaf=snapshots]').click();const b=q('[data-leaf=backupFolder]');
                if(!b || b.disabled)return false;
                b.click();return b.textContent==='打开备份目录';","locked backup button");
            if(store.LastOpenedFolder!=ScopedBackups(Program.Data,folder) || !Directory.Exists(store.LastOpenedFolder))
                throw new Exception("Locked window did not use its own local backups");
            await CaptureDialog(core,"offline-backups");
            await AssertScript(core,@"const q=s=>document.querySelector(s);
                q('#close').click();q('#settings').click();q('[data-leaf=resetLocation]').click();return true;",
                "preview new default");
            await Until(core,"document.querySelector('[data-switch=new]')","new default action");
            await AssertScript(core,@"const q=s=>document.querySelector(s);
                q('[data-switch=new]').click();
                return q('#stay').textContent==='取消' && q('#questionTitle').textContent==='在默认位置新建书库？';",
                "new library cancel label");
            await CaptureDialog(core,"offline-cancel");
            await AssertScript(core,@"const q=s=>document.querySelector(s);
                q('#stay').click();return !!q('[data-switch=new]') && !q('#question');","cancel new default");
            if(File.Exists(Path.Combine(Program.Data,"library.json")) || Directory.Exists(folder) ||
                File.ReadAllText(pointer)!=previous)throw new Exception("Cancel changed a locked library");
            await CheckSafety(core);
            File.AppendAllText(Path.Combine(Program.Data,"verified.txt"),
                "Offline startup OK. Locked UI, unavailable folder notice, local backup scope, new library cancel, no writes."+Environment.NewLine);
        }
        private async Task Exercise(CoreWebView2 core)
        {
            if(Environment.GetEnvironmentVariable("YEJIAN_TEST_OFFLINE")=="1")
            {
                await CheckOfflineWindow(core);
                CloseInternal();
                return;
            }
            bool existed=File.Exists(Path.Combine(Program.Data,"library.json"));
            await AssertScript(core,"return document.querySelectorAll('article.book').length>0 && document.getElementById('sky').naturalWidth>0;","library");
            await AssertScript(core,"return document.body.scrollWidth<=innerWidth+1 && document.getElementById('welcome').hidden==="+(existed?"true":"false")+";","desktop startup");
            if (Environment.GetEnvironmentVariable("YEJIAN_TEST_SHELF") == "1")
            {
                await CheckShelf(core);
                await CheckSafety(core);
                CloseInternal();
                return;
            }
            await CheckWindow(existed);
            await CheckImages(core);
            using(var capture=File.Create(Path.Combine(Program.Data,existed?"return.png":"welcome.png")))
                await core.CapturePreviewAsync(CoreWebView2CapturePreviewImageFormat.Png,capture);
            var originalLibrary=store.Read();
            if (!existed)
            {
                await AssertScript(core,@"document.querySelector('#toggleBanner').click();
                    return document.documentElement.dataset.banner==='compact';","compact mode");
                foreach (string scene in new[] {"original","spring-morning","spring-day","spring-night",
                    "summer-morning","summer-day","summer-night","autumn-morning","autumn-day","autumn-night",
                    "winter-morning","winter-day","winter-night"})
                    await CheckAppearance(core,scene);
            }
            else
            {
                await AssertScript(core,@"const q = s=>document.querySelector(s);
                    if(document.documentElement.dataset.banner!=='compact' || document.documentElement.dataset.scene!=='winter-night' || q('#sort').value!=='progress') return false;
                    q('#settings').click();
                    if(!q('#compactSetting').checked || q('#download') || q('#restore') || !q('[data-leaf=snapshots]')) return false;
                    q('[data-leaf=snapshots]').click();q('[data-snapshot]').click();q('#cancel').click();
                    q('[data-leaf=settings]').click();if(!q('#compactSetting')) return false;
                    q('#compactSetting').click();q('#close').click();
                    return document.documentElement.dataset.banner==='full' && q('.jacketBadge').textContent==='37%';","reopen preferences");
                await CheckAppearance(core,"winter-day");
                await CheckAppearance(core,"winter-night");
                await AssertScript(core,"document.querySelector('#toggleBanner').click();return true;","restore compact mode");
            }
            if (store.Read()!=originalLibrary) throw new Exception("Appearance modified the library");
            if(existed)
            {
                await AssertScript(core,@"const q=s=>document.querySelector(s);
                    if(!q('article .pauseChip') || q('.resume'))return false;
                    const snapshot=window.yejianDesktop.Read();
                    const b=JSON.parse(snapshot.slice(snapshot.indexOf('\n')+1)).books.find(b=>b.shelf);
                    if(!b.paused || b.quotes[0].note!=='Annotation 23' || b.collections[0]!=='Desktop 23')return false;
                    q('article .pauseChip').click();
                    return !!q('.resume');","reopen annotation, collection and paused state");
            }
            int originalWidth=Width;
            Width=MinimumSize.Width;
            await Task.Delay(250);
            await AssertScript(core,"return document.body.scrollWidth<=innerWidth+1;","narrow window");
            Width=originalWidth;
            if (!existed)
            {
                await AssertScript(core,@"const q=s=>document.querySelector(s);
                  q('article .art').click();q('dialog [data-leaf=log]').click();
                  q('#logPosition').value='37';q('#logTotal').value='100';q('#logMinutes').value='18';
                  q('#logNote').value='Desktop session test';q('#readLog').requestSubmit();
                  return q('dialog').innerText.includes('37%');","record progress");
                await AssertScript(core,@"const q=s=>document.querySelector(s);
                  q('dialog [data-do=quote]').click();q('#entryText').value='Desktop quote test';
                  q('#entryLocation').value='p.37';q('#entryNote').value='Annotation 23';q('#journalEditor').requestSubmit();
                  return q('blockquote').textContent==='Desktop quote test';","quote");
            }
            else
            {
                await AssertScript(core,@"const q=s=>document.querySelector(s);
                  q('article .art').click();return q('dialog').innerText.includes('37%') && q('blockquote').textContent==='Desktop quote test';","reload");
            }
            if(!store.Read().Contains("Desktop quote test")||!store.Read().Contains("Desktop session test"))throw new Exception("Data not persisted");
            if(store.Snapshots()=="[]")throw new Exception("No automatic backup");
            if (!existed)
            {
                int pngCount=Directory.GetFiles(Program.Data,"export-*.png").Length;
                await AssertScript(core,@"document.querySelector('dialog [data-leaf=quoteCard]').click();
                    return !!document.querySelector('.poster canvas');","open card");
                var limit=DateTime.UtcNow.AddSeconds(10);
                while(DateTime.UtcNow<limit && await core.ExecuteScriptAsync("document.getElementById('saveCard').disabled")=="true") await Task.Delay(80);
                await AssertScript(core,@"const q=s=>document.querySelector(s);
                    q('[data-palette=season]').click();return true;","use active season on card");
                await Until(core,"!document.querySelector('#copyCard').disabled","PNG encode");
                await AssertScript(core,@"document.getElementById('copyCard').click();
                    return document.querySelector('#toast').textContent.includes('已复制图片');","copy PNG protocol");
                if(store.LastClipboardPng==null || store.CopyPng("eA=="))throw new Exception("Clipboard validation");
                using(var stream=new MemoryStream(store.LastClipboardPng))
                using(var img=Image.FromStream(stream))if(img.Width!=1080 || img.Height!=1440)throw new Exception("Clipboard size");
                await AssertScript(core,@"const b=document.getElementById('saveCard');
                    if(b.disabled)throw Error('PNG invalidated by clipboard receipt');b.click();return true;","save card");
                limit=DateTime.UtcNow.AddSeconds(10);
                while(DateTime.UtcNow<limit && Directory.GetFiles(Program.Data,"export-*.png").Length==pngCount) await Task.Delay(80);
                if(Directory.GetFiles(Program.Data,"export-*.png").Length==pngCount)throw new Exception("Missing card export: "+lastReceipt);
                using(var img=Image.FromFile(Directory.GetFiles(Program.Data,"export-*.png").Last()))
                    if(img.Width!=1080||img.Height!=1440) throw new Exception("Invalid card");
            }
            await CheckTimer(core);
            int oldFiles = CompleteExports();
            await AssertScript(core,@"const q=s=>document.querySelector(s);
                q('dialog').close();q('[data-page=trail]').click();q('[data-part=shelf]').click();
                if(!q('#extracts').innerText.includes('Desktop session test')) return false;
                q('#manage').click();q('#download').click();return q('[data-leaf=snapshots]')!==null;","trail and backup");
            var until=DateTime.UtcNow.AddSeconds(12);
            while (DateTime.UtcNow<until && (pending>0 || CompleteExports()<=oldFiles)) await Task.Delay(150);
            if(pending>0 || CompleteExports()<=oldFiles)throw new Exception("Backup download not complete");
            await CheckReceipts(core);
            if (!existed)
            {
                await AssertScript(core,@"const q=s=>document.querySelector(s);
                    q('[data-leaf=snapshots]').click();q('[data-snapshot]').click();
                    if(!q('#modalTitle').innerText.includes('恢复备份')) return false;
                    q('dialog #ok').click();
                    if(window.yejianDesktop.Read().includes('Desktop quote test'))return false;
                    q('#toast button').click();
                    return window.yejianDesktop.Read().includes('Desktop quote test');","restore / undo");
                if (!Directory.EnumerateFiles(Path.Combine(Program.Data,"Backups"),"*-before-import.json").Any())
                    throw new Exception("No backup before restore");
            }
            if(Environment.GetEnvironmentVariable("YEJIAN_TEST_DROP")=="1") await CheckDesktopDrops(core);
            // Reload validation may reorder object keys. Compare every field and
            // list position, not the order of object members in JSON.stringify.
            const string canonical=@"(()=>{
                const raw=window.yejianDesktop.Read();
                const data=JSON.parse(raw.slice(raw.indexOf('\n')+1));
                return JSON.stringify(data,(_,v)=>v && typeof v==='object' && !Array.isArray(v)
                    ? Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])) : v);
            })()";
            var beforeUndo=await core.ExecuteScriptAsync(canonical);
            await CheckShortcuts(core);
            if(beforeUndo=="null" || await core.ExecuteScriptAsync(canonical)!=beforeUndo)
                throw new Exception("Undo did not restore the original data");
            await CheckEditProtection(core);
            await CheckClippingChoices(core);
            if(await core.ExecuteScriptAsync(canonical)!=beforeUndo)
                throw new Exception("Clipping undo changed the library");
            CheckFolderPicker();
            await CheckLocationFlow(core);
            File.AppendAllText(Path.Combine(Program.Data,"patch-231.txt"),
                "OK: clipboard text, extensionless PNG, items-only transcoded PNG, fake rejected, 420x630 WebP; "+
                "Kindle selection, return to detail and undo; IFileOpenDialog options, shell path, cancellation and fallback; "+
                "default, custom and disconnected backup targets, recreate folder, local snapshots, active folder and overwrite cancel."+Environment.NewLine);
            await AssertScript(core,@"const q=s=>document.querySelector(s);
                q('[data-page=all]').click();q('article .art').click();
                q('dialog [data-leaf=collectionEdit]').click();q('#newCollection').value='Desktop 23';
                q('#tasteForm').requestSubmit();q('dialog [data-leaf=holdBook]').click();
                q('#close').click();return !q('.resume') && !!q('.pauseChip');","collection and pause commit");
            var original=store.Read();
            if (store.Write("stale",Body(original),false).StartsWith("ok:"))throw new Exception("Stale write accepted");
            if (store.Write(Token(original),"{}",true).StartsWith("ok:") || store.Read()!=original)throw new Exception("Invalid write accepted");
            if (store.Snapshots().Contains("unknown.json"))throw new Exception("Unexpected backup");
            if (!existed) { CheckStorage(); CheckBackupRetention(); }
            if (store.Export("test.exe","eA==") || store.Export("页间/unknown.json","eA=="))throw new Exception("Unsupported export accepted");
            await CheckSafety(core);
            if(!existed) WindowState=FormWindowState.Maximized;
            File.AppendAllText(Path.Combine(Program.Data,"verified.txt"),(existed?"Reopen":"Initial save")+
                " OK. v4, revision, shelf, records, backups, export receipts, window, wake, shortcuts, undo, theme, timer, countdown, PNG, cover paste, pending export, dirty close, library switch, external reload, annotations, collections and pause, "+images.Count+" images, zero external requests." + Environment.NewLine);
            // Exercise the actual affirmative path last. The message closes the test window.
            await AssertScript(core,@"const q=s=>document.querySelector(s);
                q('#add').click();return !!q('#title');","final exit guard");
            await AssertScript(core,@"document.querySelector('#title').value='Discard this uncommitted book';return true;","unsaved exit edit");
            Close();
            await Until(core,"document.querySelector('#questionTitle')?.textContent.includes('并退出')","exit modal");
            await core.ExecuteScriptAsync("document.querySelector('#proceed').click()");
        }

        private static void CheckBackupRetention()
        {
            // Test files are kept separate even from the integration test's profile.
            var folder=Path.Combine(Program.Data,"Retention-"+Guid.NewGuid().ToString("N"));
            var sample=new LibraryStore(folder);
            var directory=Path.Combine(folder,"Backups");
            File.WriteAllText(Path.Combine(directory,"unknown.json"),"unrelated");
            for(int i=1;i<=31;i++)
            {
                string old=Path.Combine(directory,"2000-01-"+i.ToString("D2")+"-daily.json");
                File.WriteAllText(old,"{}");
                File.SetLastWriteTimeUtc(old,new DateTime(2000,1,i,0,0,0,DateTimeKind.Utc));
            }
            const string json="{\"version\":4,\"books\":[]}";
            if(!sample.Write("missing",json,false).StartsWith("ok:") || !sample.Write(Token(sample.Read()),json,true).StartsWith("ok:"))
                throw new Exception("Could not test automatic backups");
            if(Directory.GetFiles(directory,"*.json").Length!=31 || !File.Exists(Path.Combine(directory,"unknown.json"))
                || sample.Snapshots().Contains("2000-01-02-daily") || sample.Snapshots().Contains("unknown.json"))
                throw new Exception("Invalid automatic backup retention");
            File.WriteAllText(Path.Combine(folder,"library.json"),"damaged");
            if(!sample.Write(Token(sample.Read()),json,true).StartsWith("ok:") || Body(sample.Read())!=json ||
                !Directory.GetFiles(directory,"*-before-import.json").Any(f=>File.ReadAllText(f)=="damaged"))
                throw new Exception("Recovery of an unreadable library failed");
        }

        private int CompleteExports()
        {
            int count=0;
            foreach (var name in Directory.GetFiles(Program.Data,"*.json").Where(f=>Path.GetFileName(f).StartsWith("export-")))
            {
                try
                {
                    string str=File.ReadAllText(name);
                    if(str.Contains("Desktop quote test") && str.TrimEnd().EndsWith("}")) count++;
                }
                catch(IOException) {}
            }
            return count;
        }
    }
}
#endif
