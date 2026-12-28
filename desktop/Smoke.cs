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

            await CheckAppearance(core, "winter-night");
            Size originalSize = ClientSize;
            double ratio = Double.Parse(await core.ExecuteScriptAsync("devicePixelRatio"),
                System.Globalization.CultureInfo.InvariantCulture);
            foreach (var size in new[] {new Size(1366,768), new Size(1228,634), new Size(980,509)})
            {
                ClientSize = new Size((int)(size.Width * ratio), (int)(size.Height * ratio));
                await Task.Delay(300);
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
                File.AppendAllText(Path.Combine(Program.Data,"layout.txt"),result + Environment.NewLine);
                using (var capture=File.Create(Path.Combine(Program.Data,"shelf-"+size.Width+".png")))
                    await core.CapturePreviewAsync(CoreWebView2CapturePreviewImageFormat.Png,capture);
            }
            ClientSize = originalSize;
            await Task.Delay(400);
            await MeasureScroll(core);
            if (store.Read()!=original) throw new Exception("Layout test changed the sample library");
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

        private async Task Exercise(CoreWebView2 core)
        {
            bool existed=File.Exists(Path.Combine(Program.Data,"library.json"));
            await AssertScript(core,"return document.querySelectorAll('article.book').length>0 && document.getElementById('sky').naturalWidth>0;","library");
            await AssertScript(core,"return document.body.scrollWidth<=innerWidth+1 && document.getElementById('welcome').hidden==="+(existed?"true":"false")+";","desktop startup");
            if (Environment.GetEnvironmentVariable("YEJIAN_TEST_SHELF") == "1")
            {
                await CheckShelf(core);
                Close();
                return;
            }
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
                    if(document.documentElement.dataset.banner!=='compact' || document.documentElement.dataset.scene!=='winter-night') return false;
                    q('#settings').click();
                    if(!q('#compactSetting').checked || !q('#download') || !q('#restore') || !q('[data-leaf=snapshots]')) return false;
                    q('#compactSetting').click();q('#close').click();
                    return document.documentElement.dataset.banner==='full' && q('.jacketBadge').textContent==='37%';","reopen preferences");
                await CheckAppearance(core,"winter-day");
                await CheckAppearance(core,"winter-night");
                await AssertScript(core,"document.querySelector('#toggleBanner').click();return true;","restore compact mode");
            }
            if (store.Read()!=originalLibrary) throw new Exception("Appearance modified the library");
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
                  q('#entryLocation').value='p.37';q('#journalEditor').requestSubmit();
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
                await AssertScript(core,@"document.getElementById('saveCard').click();return true;","save card");
                while(DateTime.UtcNow<limit && Directory.GetFiles(Program.Data,"export-*.png").Length==pngCount) await Task.Delay(80);
                using(var img=Image.FromFile(Directory.GetFiles(Program.Data,"export-*.png").Last()))
                    if(img.Width!=1080||img.Height!=1440) throw new Exception("Invalid card");
            }
            int oldFiles = CompleteExports();
            await AssertScript(core,@"const q=s=>document.querySelector(s);
                q('dialog').close();q('[data-page=trail]').click();q('[data-part=shelf]').click();
                if(!q('#extracts').innerText.includes('Desktop session test')) return false;
                q('#manage').click();q('#download').click();return q('[data-leaf=snapshots]')!==null;","trail and backup");
            var until=DateTime.UtcNow.AddSeconds(12);
            while (DateTime.UtcNow<until && (pending>0 || CompleteExports()<=oldFiles)) await Task.Delay(150);
            if(pending>0 || CompleteExports()<=oldFiles)throw new Exception("Backup download not complete");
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
            var original=store.Read();
            if (store.Write("stale",original,false)=="ok")throw new Exception("Stale write accepted");
            if (store.Write(original,"{}",true)=="ok" || store.Read()!=original)throw new Exception("Invalid write accepted");
            if (store.Snapshots().Contains("unknown.json"))throw new Exception("Unexpected backup");
            if (!existed) CheckBackupRetention();
            if (store.Export("test.exe","eA==") || store.Export("页间/unknown.json","eA=="))throw new Exception("Unsupported export accepted");
            File.AppendAllText(Path.Combine(Program.Data,"verified.txt"),(existed?"Reopen":"Initial save")+" OK. Shelf, records, local backups and file export." + Environment.NewLine);
            Close();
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
            if(sample.Write("",json,false)!="ok" || sample.Write(json,json,true)!="ok")
                throw new Exception("Could not test automatic backups");
            if(Directory.GetFiles(directory,"*.json").Length!=31 || !File.Exists(Path.Combine(directory,"unknown.json"))
                || sample.Snapshots().Contains("2000-01-02-daily") || sample.Snapshots().Contains("unknown.json"))
                throw new Exception("Invalid automatic backup retention");
            File.WriteAllText(Path.Combine(folder,"library.json"),"damaged");
            if(sample.Write("damaged",json,true)!="ok" || sample.Read()!=json ||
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
