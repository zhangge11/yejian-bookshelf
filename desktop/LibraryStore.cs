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
        [DispId(5)] bool OpenFolder();
        [DispId(6)] bool Export(string name, string base64);
        [DispId(7)] bool CopyPng(string base64);
        [DispId(8)] string StorageInfo();
        [DispId(9)] string InspectLocation(string ticket);
        [DispId(10)] string SwitchLocation(string ticket, string mode, string expectedRevision, string seed);
        [DispId(11)] bool OpenBackupFolder();
    }

    [ComVisible(true), ClassInterface(ClassInterfaceType.None), ComDefaultInterface(typeof(ILibraryStore))]
    public sealed partial class LibraryStore : ILibraryStore
    {
        private readonly string root;
        private string current;
        private string backups;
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
            Directory.CreateDirectory(root);
            LoadLocation();
        }

        // One read returns both the exact-byte revision and the payload. No copy of
        // the old JSON has to cross the COM bridge on subsequent writes.
        public string Read()
        {
            lock (gate)
            {
                try
                {
                    if(locationProblem)throw new IOException();
                    return SnapshotBytes(File.ReadAllBytes(current));
                }
                catch(FileNotFoundException)
                {
                    if(!IsDefault) throw new IOException();
                    return Revision.Missing+"\n";
                }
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
                FileInfo[] files;
                try { files=SavedFiles(); }
                catch (DirectoryNotFoundException) { return "[]"; }
                return new JavaScriptSerializer().Serialize(files.Select(f => new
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
                if(locationProblem) return "书库位置不可用，请在设置中检查。";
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
                    return "RevisionConflict";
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

        public bool OpenFolder() { return RevealDirectory(false); }
        public bool OpenBackupFolder() { return RevealDirectory(true); }

#if TEST
        internal string LastOpenedFolder;
#endif
        private bool RevealDirectory(bool localBackup)
        {
            string folder;
            lock (gate)
            {
                if (closing || (!localBackup && locationProblem)) return false;
                folder = localBackup ? backups : active;
            }
            try
            {
                if (localBackup) Directory.CreateDirectory(folder);
                if (!Directory.Exists(folder)) return false;
#if TEST
                // Assert the shell target without opening Explorer on the user's desktop.
                LastOpenedFolder = folder;
#else
                using (Process.Start(new ProcessStartInfo { FileName = folder, UseShellExecute = true, Verb = "open" })) { }
#endif
                return true;
            }
            catch (Exception ex)
            {
                Diagnostics.Log(root,localBackup ? "open-backups" : "open-folder",ex);
                return false;
            }
        }
    }
}
