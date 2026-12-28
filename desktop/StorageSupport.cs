using System;
using System.IO;
using System.Security.Cryptography;
using System.Text;

namespace Yejian
{
    internal static class Diagnostics
    {
        private static readonly object gate = new object();
        internal const int RotateAt = 64 * 1024;

        // System exception messages often contain filenames, paths or JSON fragments.
        // Use fixed messages and the native error number instead.
        private static string Explain(Exception error)
        {
            if (error is RevisionConflict) return "File revision changed before commit";
            if (error is InvalidDataException || error is FormatException) return "Invalid data format";
            if (error is DecoderFallbackException || error is EncoderFallbackException) return "Invalid text encoding";
            if (error is UnauthorizedAccessException) return "Permission denied";
            switch (error.HResult & 0xffff)
            {
                case 2: case 3: return "File or directory unavailable";
                case 32: case 33: return "File in use";
                case 39: case 112: return "Insufficient space";
                default: return error is IOException ? "File operation failed" : "Operation failed";
            }
        }

        internal static void Log(string folder, string operation, Exception error)
        {
            try
            {
                lock (gate)
                {
                    var file = new FileInfo(Path.Combine(folder,"error.log"));
                    if (file.Exists && file.Length >= RotateAt)
                    {
                        string previous = file.FullName + ".1";
                        if (File.Exists(previous)) File.Delete(previous);
                        File.Move(file.FullName,previous);
                    }
                    File.AppendAllText(file.FullName,DateTime.UtcNow.ToString("o") + " " + operation + " " +
                        error.GetType().Name + " 0x" + error.HResult.ToString("X8") + " " +
                        Explain(error) + Environment.NewLine, new UTF8Encoding(false));
                }
            }
            catch { /* Diagnostics must never change the outcome of a save. */ }
        }
    }

    internal sealed class RevisionConflict : IOException {}

    internal static class Revision
    {
        internal const string Missing = "missing";
        internal static string Digest(Stream source)
        {
            // Windows' built-in CNG provider can hash the previous file as a stream.
            using (var sha=new SHA256Cng())
                return BitConverter.ToString(sha.ComputeHash(source)).Replace("-","").ToLowerInvariant();
        }
        internal static string Digest(byte[] source)
        {
            using (var stream=new MemoryStream(source,false)) return Digest(stream);
        }
    }

    // The trusted UI validates record semantics and sends canonical JSON.stringify data.
    // Check syntax, nesting and v4 shape without materializing a second object tree,
    // allocating substrings for covers, or decoding user strings in the host.
    internal sealed class LibraryEnvelope
    {
        private readonly string json;
        private int at;
        private bool version, books;
        private LibraryEnvelope(string value) { json=value; }

        internal static bool Valid(string value)
        {
            if (String.IsNullOrEmpty(value) || value.Length>128*1024*1024) return false;
            var reader=new LibraryEnvelope(value);
            return reader.Object(0) && reader.version && reader.books && reader.Peek()=='\0' && reader.at==value.Length;
        }

        private char Peek()
        {
            while(at<json.Length)
            {
                char c=json[at];
                if(c!=' ' && c!='\n' && c!='\r' && c!='\t') return c;
                at++;
            }
            return '\0';
        }

        private bool Take(char value)
        {
            if(Peek()!=value) return false;
            at++;
            return true;
        }

        private bool Match(string value)
        {
            if(at+value.Length>json.Length || String.CompareOrdinal(json,at,value,0,value.Length)!=0) return false;
            at+=value.Length;
            return true;
        }

        private bool Quoted()
        {
            if(!Take('"')) return false;
            while(at<json.Length)
            {
                char c=json[at++];
                if(c=='"') return true;
                if(c<' ') return false;
                if(c!='\\') continue;
                if(at==json.Length) return false;
                char escape=json[at++];
                if(escape=='u')
                {
                    for(int i=0;i<4;i++) if(at==json.Length || !Uri.IsHexDigit(json[at++])) return false;
                }
                else if("\"\\/bfnrt".IndexOf(escape)<0) return false;
            }
            return false;
        }

        private bool Digits()
        {
            int start=at;
            while(at<json.Length && json[at]>='0' && json[at]<='9') at++;
            return at>start;
        }

        private bool Number()
        {
            if(at<json.Length && json[at]=='-') at++;
            if(at<json.Length && json[at]=='0') at++;
            else if(!Digits()) return false;
            if(at<json.Length && json[at]=='.') { at++; if(!Digits()) return false; }
            if(at<json.Length && (json[at]=='e'||json[at]=='E'))
            {
                at++;
                if(at<json.Length && (json[at]=='-'||json[at]=='+')) at++;
                if(!Digits()) return false;
            }
            return true;
        }

        private bool Object(int depth)
        {
            if(!Take('{')) return false;
            if(Take('}')) return true;
            do
            {
                if(Peek()!='"') return false;
                int start=at;
                if(!Quoted()) return false;
                // Only the small set of application-owned top-level keys is inspected.
                string key=depth==0 && at-start<=12 ? json.Substring(start,at-start) : null;
                if(depth==0 && json.IndexOf('\\',start,at-start)>=0) return false;
                if(!Take(':')) return false;
                if(key=="\"version\"")
                {
                    if(version || !Take('4')) return false;
                    version=true;
                }
                else
                {
                    if(key=="\"books\"")
                    {
                        if(books || Peek()!='[') return false;
                        books=true;
                    }
                    if(!Value(depth+1)) return false;
                }
            } while(Take(','));
            return Take('}');
        }

        private bool Value(int depth)
        {
            if(depth>64) return false;
            switch(Peek())
            {
                case '{': return Object(depth);
                case '[':
                    at++;
                    if(Take(']')) return true;
                    do { if(!Value(depth+1)) return false; } while(Take(','));
                    return Take(']');
                case '"': return Quoted();
                case 'n': return Match("null");
                case 't': return Match("true");
                case 'f': return Match("false");
                default: return Number();
            }
        }
    }
}
