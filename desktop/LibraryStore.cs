using System;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.RegularExpressions;
using System.Web.Script.Serialization;

namespace Yejian
{
    // Expose only these operations to the embedded, first-party page.
    [ComVisible(true), InterfaceType(ComInterfaceType.InterfaceIsIDispatch)]
    public interface ILibraryStore
    {
        [DispId(1)] string Read();
        [DispId(2)] string Write(string expectedRevision, string json, bool replacing);
        [DispId(3)] string Snapshots();
        [DispId(4)] string Snapshot(string id);
        [DispId(5)] void OpenFolder();
        [DispId(6)] bool Export(string name, string base64);
    }

    [ComVisible(true), ClassInterface(ClassInterfaceType.None), ComDefaultInterface(typeof(ILibraryStore))]
    public sealed class LibraryStore : ILibraryStore
    {
        private readonly string root;
        private readonly string current;
        private readonly string backups;
        private readonly object gate = new object();
        private bool closing;

        // Wait for any in-flight COM save before the WebView and its host exit.
        internal void FinishWrites()
        {
            lock(gate) closing=true;
        }
        private static readonly UTF8Encoding Utf8 = new UTF8Encoding(false, true);
        private static readonly Regex BackupName = new Regex(@"^\d{4}-\d\d-\d\d-(daily|\d{6}-\d{3}-before-import)\.json$", RegexOptions.CultureInvariant);

        private readonly Action<string, byte[]> export;
        internal LibraryStore(string folder, Action<string, byte[]> save = null)
        {
            export = save;
            root = Path.GetFullPath(folder);
            current = Path.Combine(root, "library.json");
            backups = Path.Combine(root, "Backups");
            Directory.CreateDirectory(root);
            Directory.CreateDirectory(backups);
        }

        // One read returns both the exact-byte revision and the payload. No copy of
        // the old JSON has to cross the COM bridge on subsequent writes.
        public string Read()
        {
            lock (gate)
            {
                try
                {
                    byte[] bytes=File.ReadAllBytes(current);
                    int offset=bytes.Length>=3 && bytes[0]==0xef && bytes[1]==0xbb && bytes[2]==0xbf ? 3 : 0;
                    string raw;
                    try { raw=Utf8.GetString(bytes,offset,bytes.Length-offset); }
                    catch(DecoderFallbackException ex)
                    {
                        // Lock normal editing but keep the exact revision available for
                        // an explicit restore. The original bytes are backed up verbatim.
                        Diagnostics.Log(root,"read-encoding",ex);
                        raw=" ";
                    }
                    return Revision.Digest(bytes)+"\n"+(raw.Length==0 ? " " : raw);
                }
                catch(FileNotFoundException) { return Revision.Missing+"\n"; }
                catch(Exception ex) { Diagnostics.Log(root,"read",ex); throw; }
            }
        }

        private FileInfo[] SavedFiles()
        {
            return new DirectoryInfo(backups).GetFiles("*.json")
                .Where(f => BackupName.IsMatch(f.Name) && !f.Attributes.HasFlag(FileAttributes.ReparsePoint))
                .OrderByDescending(f => f.LastWriteTimeUtc).ThenByDescending(f => f.Name).ToArray();
        }

        public string Snapshots()
        {
            lock (gate)
            {
                return new JavaScriptSerializer().Serialize(SavedFiles().Select(f => new
                {
                    id = f.Name,
                    label = f.LastWriteTime.ToString("yyyy.MM.dd HH:mm:ss") +
                      (f.Name.EndsWith("daily.json", StringComparison.Ordinal) ? " · 每日备份" : " · 导入前")
                }).ToArray());
            }
        }

        public string Snapshot(string id)
        {
            lock (gate)
            {
                FileInfo info = SavedFiles().FirstOrDefault(f => f.Name == id);
                if (info == null) throw new FileNotFoundException();
                return File.ReadAllText(info.FullName, Utf8);
            }
        }

        // Writes go to a private temporary file on the same volume. Keep the old copy
        // until the new data has been flushed and the backup operation has succeeded.
        internal static void SaveFile(string target, byte[] bytes, bool replace, Action beforeCommit=null)
        {
            string temp = target + "." + Guid.NewGuid().ToString("N") + ".tmp";
            bool created=false;
            try
            {
                using (var file = new FileStream(temp, FileMode.CreateNew, FileAccess.Write, FileShare.None))
                {
                    created=true;
                    file.Write(bytes, 0, bytes.Length);
                    file.Flush(true);
                }
                for(int attempt=0;;attempt++)
                {
                    try
                    {
                        if(beforeCommit!=null) beforeCommit();
                        if(replace) File.Replace(temp,target,null);
                        else File.Move(temp,target);
                        created=false;
                        return;
                    }
                    catch(RevisionConflict) { throw; }
                    catch(IOException) { if(attempt>=2) throw; }
                    catch(UnauthorizedAccessException) { if(attempt>=2) throw; }
                    System.Threading.Thread.Sleep(35 << attempt);
                }
            }
            finally
            {
                if(created && File.Exists(temp)) File.Delete(temp);
            }
        }

        private void CheckAndBackup(string expectedRevision, string backup)
        {
            if(expectedRevision==Revision.Missing)
            {
                if(File.Exists(current)) throw new RevisionConflict();
                return;
            }
            // Re-check on each retry, immediately before publishing the replacement.
            try
            {
                using(var input=new FileStream(current,FileMode.Open,FileAccess.Read,FileShare.Read,65536,FileOptions.SequentialScan))
                {
                    if(Revision.Digest(input)!=expectedRevision) throw new RevisionConflict();
                    if(backup==null) return;
                    input.Position=0;
                    using(var reader=new BinaryReader(input))
                    {
                        var bytes=reader.ReadBytes(checked((int)input.Length));
                        if(bytes.LongLength!=input.Length) throw new EndOfStreamException();
                        Directory.CreateDirectory(backups);
                        SaveFile(backup,bytes,false);
                    }
                }
            }
            catch(FileNotFoundException) { throw new RevisionConflict(); }
        }

        // Synchronous and serialized. Success means the new bytes have been flushed
        // and the atomic move/replace has finished, even if retention later fails.
        public string Write(string expectedRevision, string json, bool replacing)
        {
            lock (gate)
            {
                if(closing) return "窗口正在关闭，未写入书单。";
                string operation=replacing ? "restore" : "save";
                try
                {
                    if (!LibraryEnvelope.Valid(json))
                    {
                        Diagnostics.Log(root,operation,new InvalidDataException());
                        return "数据格式异常，未写入书单。";
                    }
                    var bytes=Utf8.GetBytes(json);
                    var result="ok:"+Revision.Digest(bytes);
                    var now=DateTime.Now;
                    string backup=null;
                    if(expectedRevision!=Revision.Missing)
                    {
                        if(replacing)
                        {
                            do
                            {
                                backup=Path.Combine(backups,now.ToString("yyyy-MM-dd-HHmmss-fff")+"-before-import.json");
                                now=now.AddMilliseconds(1);
                            } while(File.Exists(backup));
                        }
                        else
                        {
                            string daily=Path.Combine(backups,now.ToString("yyyy-MM-dd")+"-daily.json");
                            if(!File.Exists(daily)) backup=daily;
                        }
                    }
                    SaveFile(current,bytes,expectedRevision!=Revision.Missing,()=>{
                        CheckAndBackup(expectedRevision,backup);
                        backup=null;
                    });
                    try { foreach (var old in SavedFiles().Skip(30)) old.Delete(); }
                    catch(Exception ex) { Diagnostics.Log(root,"retention",ex); }
                    return result;
                }
                catch (RevisionConflict ex)
                {
                    Diagnostics.Log(root,operation,ex);
                    return "数据文件在另一处更新过。请重新打开页间，避免覆盖新记录。";
                }
                catch (Exception ex)
                {
                    Diagnostics.Log(root,operation,ex);
                    return "本次更改未保存。请检查磁盘空间、数据文件权限和自动备份目录。";
                }
            }
        }

        public bool Export(string name, string base64)
        {
            if (export==null || String.IsNullOrEmpty(name) || String.IsNullOrEmpty(base64) ||
                name.Length>160 || base64.Length>180000000 || name.IndexOfAny(Path.GetInvalidFileNameChars())>=0 ||
                !Regex.IsMatch(name, @"^页间.*\.(json|csv|md|ics|png)$",RegexOptions.CultureInvariant)) return false;
            try { export(name,Convert.FromBase64String(base64)); return true; }
            catch (Exception ex) { Diagnostics.Log(root,"export-queue",ex); return false; }
        }

        public void OpenFolder()
        {
            Process.Start(new ProcessStartInfo { FileName = root, UseShellExecute = true, Verb = "open" });
        }
    }
}
