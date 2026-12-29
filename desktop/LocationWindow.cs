using System;
using System.Runtime.InteropServices;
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
        // FileOpenDialog implements IModalWindow and IFileDialog before adding
        // IFileOpenDialog methods. Keep the native slot order through GetResult.
        [ComImport, Guid("DC1C5A9C-E88A-4DDE-A5A1-60F82A20AEF7")]
        private class FileOpenDialog { }

        [ComImport, Guid("D57C7288-D4AD-4768-BE02-9D969532D960"),
            InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
        private interface IFileOpenDialog
        {
            [PreserveSig] int Show(IntPtr owner);
            void SetFileTypes(uint count, IntPtr filters);
            void SetFileTypeIndex(uint index);
            void GetFileTypeIndex(out uint index);
            void Advise(IntPtr events, out uint cookie);
            void Unadvise(uint cookie);
            void SetOptions(uint options);
            void GetOptions(out uint options);
            void SetDefaultFolder(IShellItem folder);
            void SetFolder(IShellItem folder);
            void GetFolder(out IShellItem folder);
            void GetCurrentSelection(out IShellItem item);
            void SetFileName([MarshalAs(UnmanagedType.LPWStr)] string name);
            void GetFileName(out IntPtr name);
            void SetTitle([MarshalAs(UnmanagedType.LPWStr)] string title);
            void SetOkButtonLabel([MarshalAs(UnmanagedType.LPWStr)] string text);
            void SetFileNameLabel([MarshalAs(UnmanagedType.LPWStr)] string text);
            void GetResult(out IShellItem item);
        }

        [ComImport, Guid("43826D1E-E718-42EE-BC55-A1E261C37BFE"),
            InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
        private interface IShellItem
        {
            void BindToHandler(IntPtr context, ref Guid handler, ref Guid iid, out IntPtr result);
            void GetParent(out IShellItem parent);
            void GetDisplayName(uint format, out IntPtr value);
        }

        private const uint FOS_NOCHANGEDIR=0x8, FOS_PICKFOLDERS=0x20,
            FOS_FORCEFILESYSTEM=0x40, FOS_PATHMUSTEXIST=0x800, FOS_DONTADDTORECENT=0x02000000;
        private const uint FolderOptions=FOS_PICKFOLDERS | FOS_FORCEFILESYSTEM |
            FOS_PATHMUSTEXIST | FOS_NOCHANGEDIR | FOS_DONTADDTORECENT;
        private const int PickerCancelled=unchecked((int)0x800704C7);
        private const string FolderTitle="选择存放 library.json 的本地文件夹，可使用云盘同步目录";

        private static void PrepareFolderPicker(IFileOpenDialog picker)
        {
            uint options;
            picker.GetOptions(out options);
            picker.SetOptions(options | FolderOptions);
            picker.SetTitle(FolderTitle);
            picker.SetOkButtonLabel("选择书库目录");
        }
        private static string FolderPath(IShellItem item)
        {
            const uint SIGDN_FILESYSPATH=0x80058000;
            IntPtr value=IntPtr.Zero;
            try
            {
                item.GetDisplayName(SIGDN_FILESYSPATH,out value);
                string path=Marshal.PtrToStringUni(value);
                if(String.IsNullOrWhiteSpace(path))throw new COMException("No file system path");
                return path;
            }
            finally { Marshal.FreeCoTaskMem(value); }
        }
        private string ModernFolder()
        {
            var picker=(IFileOpenDialog)new FileOpenDialog();
            IShellItem item=null;
            try
            {
                PrepareFolderPicker(picker);
                int result=picker.Show(Handle);
                if(result==PickerCancelled)return null;
                Marshal.ThrowExceptionForHR(result);
                picker.GetResult(out item);
                return FolderPath(item);
            }
            finally
            {
                if(item!=null)Marshal.ReleaseComObject(item);
                Marshal.ReleaseComObject(picker);
            }
        }
        private string LegacyFolder()
        {
            using(var picker=new FolderBrowserDialog())
            {
                picker.Description=FolderTitle;
                picker.ShowNewFolderButton=true;
                return picker.ShowDialog(this)==DialogResult.OK ? picker.SelectedPath : null;
            }
        }
        private static string ChooseFolder(Func<string> modern, Func<string> legacy)
        {
            try { return modern(); }
            catch(Exception ex)
            {
                // Cancellation is a successful null result, not a second prompt.
                if(ex.HResult==PickerCancelled)return null;
                Diagnostics.Log(Program.Data,"folder-picker",ex);
                return legacy();
            }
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
#else
                    path=ChooseFolder(ModernFolder,LegacyFolder);
#endif
                    if(String.IsNullOrEmpty(path))return;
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
