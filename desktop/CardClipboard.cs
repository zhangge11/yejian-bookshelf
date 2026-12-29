using System;
using System.IO;
using System.Drawing;
using System.Drawing.Imaging;
using System.Threading;
using System.Windows.Forms;

namespace Yejian
{
    public sealed partial class LibraryStore
    {
#if TEST
        internal byte[] LastClipboardPng;
#endif
        public bool CopyPng(string base64)
        {
            if(String.IsNullOrEmpty(base64) || base64.Length>12*1024*1024) return false;
            try
            {
                var bytes=Convert.FromBase64String(base64);
                // Only the app's 1080 x 1440 PNG canvas may reach the decoder.
                byte[] header={137,80,78,71,13,10,26,10,0,0,0,13,73,72,68,82,0,0,4,56,0,0,5,160};
                if(bytes.Length<33)return false;
                for(int i=0;i<header.Length;i++)if(header[i]!=bytes[i])return false;
                bool copied=false;
                // Dedicated STA, independent of the WebView's synchronous COM call.
                var worker=new Thread(new ThreadStart(delegate {
                    try
                    {
                        using(var stream=new MemoryStream(bytes,false))
                        using(var image=Image.FromStream(stream,false,true))
                        using(var bitmap=new Bitmap(image))
                        using(var png=new MemoryStream(bytes,false))
                        {
                            if(image.RawFormat.Guid!=ImageFormat.Png.Guid || bitmap.Width!=1080 || bitmap.Height!=1440)return;
                            var data=new DataObject();
                            data.SetData("PNG",false,png);
                            data.SetImage(bitmap);
#if TEST
                            // Exercise the same DataObject without touching the user's clipboard.
                            var check=data.GetData("PNG",false) as MemoryStream;
                            if(check==null || !data.ContainsImage() || check.Length!=bytes.Length)return;
                            LastClipboardPng=check.ToArray();
#else
                            Clipboard.SetDataObject(data,true,4,60);
#endif
                            copied=true;
                        }
                    }
                    catch(Exception ex){Diagnostics.Log(Program.Data,"clipboard",ex);}
                }));
                worker.SetApartmentState(ApartmentState.STA);
                worker.IsBackground=true;
                worker.Start();
                return worker.Join(4000) && copied;
            }
            catch(Exception ex){ Diagnostics.Log(Program.Data,"clipboard-decode",ex);return false; }
        }
    }
}
