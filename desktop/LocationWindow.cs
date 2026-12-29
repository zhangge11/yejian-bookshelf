using System;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows.Forms;

namespace Yejian
{
    internal sealed partial class BookshelfWindow
    {
        private bool picking;
        private int probeSequence;
#if TEST
        private string simulatedLocation;
#endif
        private void SendLibraryEvent(object payload)
        {
            if(payload==null || IsDisposed || Disposing || !pageReady || view.IsDisposed)return;
            try
            {
                var core=view.CoreWebView2;
                if(core!=null && core.Source==Origin)
                    core.PostWebMessageAsJson(new JavaScriptSerializer().Serialize(payload));
            }
            catch(Exception ex){Diagnostics.Log(Program.Data,"storage-notice",ex);}
        }
        protected override void OnActivated(EventArgs args)
        {
            base.OnActivated(args);
            CheckDisk();
        }
        private async void CheckDisk()
        {
            if(!pageReady || picking || IsDisposed || Disposing || store==null)return;
            var sequence=++probeSequence;
            try
            {
                var result=await Task.Run(()=>store.ProbeRevision());
                if(sequence==probeSequence)SendLibraryEvent(result);
            }
            catch(Exception ex){Diagnostics.Log(Program.Data,"check-disk",ex);}
        }
        private void PickLocation(bool reset)
        {
            if(IsDisposed || Disposing || picking || !pageReady)return;
            picking=true;
            try
            {
                string path=null;
                if(!reset)
                {
#if TEST
                    path=simulatedLocation;
                    if(String.IsNullOrEmpty(path))return;
#else
                    using(var picker=new FolderBrowserDialog())
                    {
                        picker.Description="选择存放 library.json 的本地文件夹，可使用云盘同步目录。";
                        picker.ShowNewFolderButton=true;
                        if(picker.ShowDialog(this)!=DialogResult.OK)return;
                        path=picker.SelectedPath;
                    }
#endif
                }
                var id=store.SelectLocation(path);
                SendLibraryEvent(store.SelectionNotice(id));
            }
            catch(InvalidOperationException)
            {
                SendLibraryEvent(new {type="yejian-location",error="已经在使用这个书库位置。"});
            }
            catch(Exception ex)
            {
                Diagnostics.Log(Program.Data,"location-choose",ex);
                SendLibraryEvent(new {type="yejian-location",error="请选择可读写的本地文件夹，并避开程序目录、缓存和备份目录。"});
            }
            finally
            {
                picking=false;
                CheckDisk();
            }
        }
    }
}
