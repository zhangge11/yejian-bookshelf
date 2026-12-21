using System;
using System.Collections.Generic;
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
        [DispId(2)] string Write(string expected, string json, bool replacing);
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

        private static JavaScriptSerializer Serializer()
        {
            return new JavaScriptSerializer { MaxJsonLength = 128 * 1024 * 1024, RecursionLimit = 64 };
        }

        public string Read()
        {
            lock (gate)
            {
                if (!File.Exists(current)) return "";
                string raw = File.ReadAllText(current, Utf8);
                return raw.Length == 0 ? " " : raw;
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
                return Serializer().Serialize(SavedFiles().Select(f => new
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
        internal static void SaveFile(string target, byte[] bytes, bool replace)
        {
            string temp = target + "." + Guid.NewGuid().ToString("N") + ".tmp";
            try
            {
                using (FileStream file = new FileStream(temp, FileMode.CreateNew, FileAccess.Write, FileShare.None))
                {
                    file.Write(bytes, 0, bytes.Length);
                    file.Flush(true);
                }
                if (replace) File.Replace(temp, target, null);
                else File.Move(temp, target);
            }
            finally
            {
                if (File.Exists(temp)) File.Delete(temp);
            }
        }

        public string Write(string expected, string json, bool replacing)
        {
            lock (gate)
            {
                try
                {
                    var data = Serializer().DeserializeObject(json) as Dictionary<string,object>;
                    if (data == null || !data.ContainsKey("books") || !(data["books"] is object[]) ||
                        !data.ContainsKey("version") || !Object.Equals(data["version"], 4))
                        return "数据格式异常，未写入书单。";
                    var before = Read();
                    if (expected != before) return "数据文件在另一处更新过。请重新打开页间，避免覆盖新记录。";
                    var now = DateTime.Now;
                    if (File.Exists(current))
                    {
                        Directory.CreateDirectory(backups);
                        string name = replacing ? now.ToString("yyyy-MM-dd-HHmmss-fff") + "-before-import.json" : now.ToString("yyyy-MM-dd") + "-daily.json";
                        string file = Path.Combine(backups, name);
                        if (replacing || !File.Exists(file)) SaveFile(file, Utf8.GetBytes(before), false);
                    }
                    SaveFile(current, Utf8.GetBytes(json), File.Exists(current));
                    try
                    {
                        foreach (var old in SavedFiles().Skip(30)) old.Delete();
                    }
                    catch (IOException) {}
                    catch (UnauthorizedAccessException) {}
                    return "ok";
                }
                catch (Exception)
                {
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
            catch (Exception) { return false; }
        }

        public void OpenFolder()
        {
            Process.Start(new ProcessStartInfo { FileName = root, UseShellExecute = true, Verb = "open" });
        }
    }
}
