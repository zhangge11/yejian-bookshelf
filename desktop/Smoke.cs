// Compiled only when Build.ps1 -TestRun is used. Never accesses a reader's real profile.
#if TEST
using System;
using System.IO;
using System.Linq;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using System.Drawing;
namespace Yejian
{
    internal sealed partial class BookshelfWindow
    {
        private async Task AssertScript(CoreWebView2 core, string script, string step)
        {
            string result=await core.ExecuteScriptAsync("(()=>{try{"+script+"}catch(err){return String(err)+' '+err.stack}})()");
            if(result!="true") throw new InvalidOperationException(step+" returned "+result);
        }
        private async Task Exercise(CoreWebView2 core)
        {
            bool existed=File.Exists(Path.Combine(Program.Data,"library.json"));
            await AssertScript(core,"return document.querySelectorAll('article.book').length>0 && document.getElementById('sky').naturalWidth>0;","library");
            await AssertScript(core,"return document.body.scrollWidth<=innerWidth+1 && document.getElementById('welcome').hidden==="+(existed?"true":"false")+";","desktop startup");
            using(var capture=File.Create(Path.Combine(Program.Data,existed?"return.png":"welcome.png")))
                await core.CapturePreviewAsync(CoreWebView2CapturePreviewImageFormat.Png,capture);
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
