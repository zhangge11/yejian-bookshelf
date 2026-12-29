using System;
using System.IO;
using System.Linq;
using System.Text;
using System.Web.Script.Serialization;

namespace Yejian
{
    public sealed partial class LibraryStore
    {
        // Window state, WebView data, diagnostic logs and backups are machine-local.
        // A cloud folder contains only the library and transient atomic write files.
        private string active;
        private bool locationProblem;
        private string Pointer { get { return Path.Combine(root,"storage.json"); } }
        private bool IsDefault { get { return Same(active,root) && !locationProblem; } }
        private string Scope { get { return locationProblem ? "unavailable" : ScopeOf(active); } }
        private string ScopeOf(string folder)
        {
            return Same(folder,root) ? "" : Revision.Digest(Utf8.GetBytes(folder.ToUpperInvariant())).Substring(0,24);
        }
        private string BackupsOf(string folder)
        {
            var scope=ScopeOf(folder);
            return scope=="" ? Path.Combine(root,"Backups") : Path.Combine(root,"Backups","Library-"+scope);
        }
        private static bool Same(string a, string b)
        {
            return String.Equals(a,b,StringComparison.OrdinalIgnoreCase);
        }
        internal bool IsLibraryFile(string path)
        {
            // The Save As dialog is independent of the revision-checked library writer.
            lock(gate) return Same(Path.GetFullPath(path),current);
        }
        private static bool Within(string path,string folder)
        {
            return Same(path,folder) || path.StartsWith(folder.TrimEnd('\\')+"\\",StringComparison.OrdinalIgnoreCase);
        }
        private static string Normalize(string folder)
        {
            if(String.IsNullOrWhiteSpace(folder) || folder.Length<3 ||
                !Char.IsLetter(folder[0]) || folder[1]!=':' || (folder[2]!='\\' && folder[2]!='/'))
                throw new InvalidDataException();
            var full=Path.GetFullPath(folder);
            if(full.Length<=3) throw new InvalidDataException();
            return full.TrimEnd('\\');
        }
        private string Allowed(string path)
        {
            var folder=Normalize(path);
#if TEST
            // Even a hand-edited test pointer cannot open another profile.
            if(!Within(folder,Program.Data))throw new UnauthorizedAccessException();
            for(var item=new DirectoryInfo(folder);item!=null && Within(item.FullName,Program.Data);item=item.Parent)
                if(item.Exists && (item.Attributes & FileAttributes.ReparsePoint)!=0)throw new UnauthorizedAccessException();
            var file=new FileInfo(Path.Combine(folder,"library.json"));
            if(file.Exists && (file.Attributes & FileAttributes.ReparsePoint)!=0)throw new UnauthorizedAccessException();
            if(Within(folder,Path.Combine(root,"WebView")) || Within(folder,Path.Combine(root,"Backups")))
                throw new UnauthorizedAccessException();
#else
            var program=Path.GetFullPath(AppDomain.CurrentDomain.BaseDirectory);
            if((program.Length>3 && Within(folder,program.TrimEnd('\\'))) ||
               File.Exists(Path.Combine(folder,"页间.exe")) ||
               (!Same(folder,root) && Within(folder,Directory.GetParent(root).FullName)) ||
               new DriveInfo(Path.GetPathRoot(folder)).DriveType==DriveType.Network)
                throw new UnauthorizedAccessException();
#endif
            if(!Directory.Exists(folder))throw new DirectoryNotFoundException();
            return folder;
        }
        private void SetActive(string folder)
        {
            active=folder;
            current=Path.Combine(folder,"library.json");
            backups=BackupsOf(folder);
            locationProblem=false;
        }
        private void LoadLocation()
        {
            SetActive(root);
            try
            {
                string value;
                try { value=File.ReadAllText(Pointer,Utf8); }
                catch(FileNotFoundException) { value=null; }
                if(value!=null)
                {
                    var info=new JavaScriptSerializer { MaxJsonLength=32768 }.DeserializeObject(value)
                        as System.Collections.Generic.Dictionary<string,object>;
                    if(info==null || !info.ContainsKey("directory"))throw new InvalidDataException();
                    // The local backup key depends on the saved path, not connectivity.
                    // Keep it even if the external folder or its library is currently missing.
                    var folder=Normalize(info["directory"] as string);
                    backups=BackupsOf(folder);
                    folder=Allowed(folder);
                    if(!File.Exists(Path.Combine(folder,"library.json")))throw new FileNotFoundException();
                    SetActive(folder);
                }
            }
            catch(Exception ex)
            {
                // A disconnected drive must not implicitly create an unrelated library.
                locationProblem=true;
                Diagnostics.Log(root,"location-load",ex);
            }
            try { Directory.CreateDirectory(backups); }
            catch(Exception ex)
            {
                // The library can still be read. Writes needing a backup fail closed.
                Diagnostics.Log(root,"backup-folder",ex);
            }
        }
        public string StorageInfo()
        {
            lock(gate)
            {
                return new JavaScriptSerializer().Serialize(new {
                    current=locationProblem?"":active, isDefault=IsDefault, unavailable=locationProblem,
                    scope=Scope, backups=backups
                });
            }
        }
        private string SnapshotBytes(byte[] bytes)
        {
            int offset=bytes.Length>=3 && bytes[0]==0xef && bytes[1]==0xbb && bytes[2]==0xbf ? 3 : 0;
            string raw;
            try {raw=Utf8.GetString(bytes,offset,bytes.Length-offset);}
            catch(DecoderFallbackException ex)
            {
                // Keep the exact token available to an explicit backup-and-replace.
                Diagnostics.Log(root,"read-encoding",ex);
                raw=" ";
            }
            return Revision.Digest(bytes)+"\n"+(raw.Length==0 ? " " : raw);
        }
        private static string Fingerprint(string path)
        {
            try
            {
                using(var file=new FileStream(path,FileMode.Open,FileAccess.Read,FileShare.ReadWrite|FileShare.Delete,65536,FileOptions.SequentialScan))
                    return Revision.Digest(file);
            }
            catch(FileNotFoundException) {return Revision.Missing;}
        }
        internal object ProbeRevision()
        {
            string path, scope;
            lock(gate)
            {
                if(closing || locationProblem)return null;
                path=current;
                scope=Scope;
            }
            try
            {
                string hash=Fingerprint(path);
                return new {type="yejian-disk",scope=scope,revision=hash};
            }
            catch(Exception ex)
            {
                Diagnostics.Log(root,"location-check",ex);
                return new {type="yejian-disk",scope=scope,revision="unavailable"};
            }
        }

        private sealed class Selection
        {
            public string Id, Directory, Version;
        }
        private Selection candidate;
        private static void CheckWritable(string directory)
        {
            string name=Path.Combine(directory,".yejian-"+Guid.NewGuid().ToString("N")+".tmp");
            using(var test=new FileStream(name,FileMode.CreateNew,FileAccess.Write,FileShare.None,4096,FileOptions.DeleteOnClose))
            {
                test.WriteByte(1);
                test.Flush(true);
            }
        }
        // Only a native selection can create a short-lived ticket for a directory.
        internal string SelectLocation(string path)
        {
            lock(gate)
            {
                candidate=null;
                if(closing)throw new InvalidOperationException();
                var folder=Allowed(path ?? root);
                if(!locationProblem && Same(active,folder))throw new InvalidOperationException();
                CheckWritable(folder);
                var next=new Selection {Id=Guid.NewGuid().ToString("N"),Directory=folder};
                candidate=next;
                return next.Id;
            }
        }
        internal object SelectionNotice(string ticket)
        {
            lock(gate)
            {
                if(candidate==null || candidate.Id!=ticket)throw new InvalidOperationException();
                return new {type="yejian-location",id=ticket,path=candidate.Directory,isDefault=Same(candidate.Directory,root)};
            }
        }
        public string InspectLocation(string ticket)
        {
            lock(gate)
            {
                if(closing || candidate==null || candidate.Id!=ticket)throw new InvalidOperationException();
                var path=Path.Combine(Allowed(candidate.Directory),"library.json");
                string result;
                try
                {
                    var info=new FileInfo(path);
                    if(info.Length>128L*1024*1024)throw new InvalidDataException();
                    result=SnapshotBytes(File.ReadAllBytes(path));
                }
                catch(FileNotFoundException){result=Revision.Missing+"\n";}
                candidate.Version=result.Substring(0,result.IndexOf('\n'));
                return result;
            }
        }
        private void SetPointer(string folder)
        {
            if(Same(folder,root)) File.Delete(Pointer);
            else
            {
                var json=new JavaScriptSerializer().Serialize(new {directory=folder});
                SaveFile(Pointer,Utf8.GetBytes(json),File.Exists(Pointer));
            }
            SetActive(folder);
        }
        private static void Verify(string path,string expected)
        {
            if(Fingerprint(path)!=expected)throw new RevisionConflict();
        }

        public string SwitchLocation(string ticket,string mode,string expectedRevision,string seed)
        {
            lock(gate)
            {
                var selected=candidate;
                if(closing || selected==null || selected.Id!=ticket || selected.Version==null)
                    return "位置预览已失效，请重新选择。";
                candidate=null;
                try
                {
                    var folder=Allowed(selected.Directory);
                    var path=Path.Combine(folder,"library.json");
                    var exists=selected.Version!=Revision.Missing;
                    if(mode!="use" && mode!="replace" && mode!="copy" && mode!="new")throw new InvalidDataException();
                    if(exists==(mode=="copy" || mode=="new"))throw new InvalidDataException();
                    // An unavailable pointer must never be treated as an empty source.
                    // Starting over is an explicit choice for an absent local default only.
                    if(mode=="new" && (!locationProblem || !Same(folder,root) || expectedRevision!=Revision.Missing))
                        throw new InvalidOperationException();
                    if(locationProblem && mode!="use" && mode!="new")throw new InvalidOperationException();
                    CheckWritable(folder);
                    Directory.CreateDirectory(BackupsOf(folder));
                    Verify(path,selected.Version);
                    if(mode=="use")
                    {
                        // The front end has decoded the exact preview with the full v1-v4 validator.
                        SetPointer(folder);
                        return "ok:"+selected.Version;
                    }
                    if(!LibraryEnvelope.Valid(seed))throw new InvalidDataException();
                    byte[] bytes;
                    if(expectedRevision==Revision.Missing)
                    {
                        if(!locationProblem)Verify(current,expectedRevision);
                        bytes=Utf8.GetBytes(seed);
                    }
                    else
                    {
                        if(locationProblem)throw new InvalidOperationException();
                        bytes=File.ReadAllBytes(current);
                        if(Revision.Digest(bytes)!=expectedRevision)return "RevisionConflict";
                    }
                    string oldBackup=null;
                    if(exists)
                    {
                        var original=File.ReadAllBytes(path);
                        if(Revision.Digest(original)!=selected.Version)throw new RevisionConflict();
                        var now=DateTime.Now;
                        do
                        {
                            oldBackup=Path.Combine(BackupsOf(folder),now.ToString("yyyy-MM-dd-HHmmss-fff")+"-before-import.json");
                            now=now.AddMilliseconds(1);
                        }while(File.Exists(oldBackup));
                        SaveFile(oldBackup,original,false);
                    }
                    string written=Revision.Digest(bytes);
                    SaveFile(path,bytes,exists,()=>{
                        if(!locationProblem)Verify(current,expectedRevision);
                        Verify(path,selected.Version);
                    });
                    try
                    {
                        Verify(path,written);
                        SetPointer(folder);
                    }
                    catch
                    {
                        // Roll back only our own bytes, never a newer sync result.
                        if(oldBackup!=null)
                            SaveFile(path,File.ReadAllBytes(oldBackup),true,()=>Verify(path,written));
                        throw;
                    }
                    try {foreach(var old in SavedFiles().Skip(30))old.Delete();}
                    catch(Exception ex){Diagnostics.Log(root,"retention",ex);}
                    return "ok:"+written;
                }
                catch(RevisionConflict ex)
                {
                    Diagnostics.Log(root,"location-conflict",ex);
                    return "书库在预览后发生变化，请重新选择并核对。";
                }
                catch(Exception ex)
                {
                    Diagnostics.Log(root,"location-switch",ex);
                    return "位置未切换。请检查目录权限、磁盘空间与文件是否可用。";
                }
            }
        }
    }
}
