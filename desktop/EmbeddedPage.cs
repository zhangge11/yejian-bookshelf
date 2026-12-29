using System;
using System.Collections.Generic;
using System.IO;
using System.Reflection;
using System.Text.RegularExpressions;
using Microsoft.Web.WebView2.Core;

namespace Yejian
{
    internal sealed partial class BookshelfWindow
    {
        private static string PageHeaders(Assembly app)
        {
            // Use the same build-time script hashes in both the early HTTP policy and
            // the meta element. Never forward arbitrary content as a response header.
            var prefix=new char[8192];
            string text;
            using(var reader=new StreamReader(app.GetManifestResourceStream("Yejian.html")))
                text=new string(prefix,0,reader.ReadBlock(prefix,0,prefix.Length));
            var hashes=Regex.Match(text,@"default-src 'none'; script-src ((?:'sha256-[A-Za-z0-9+/]{43}=' ?)+);");
            if(!hashes.Success)throw new InvalidDataException("Missing bundled script allowlist");
            return "Content-Type: text/html; charset=utf-8\r\nCache-Control: no-store\r\n"
                + "X-Content-Type-Options: nosniff\r\nContent-Security-Policy: default-src 'none'; "
                + "script-src " + hashes.Groups[1].Value + "; style-src 'unsafe-inline'; img-src 'self' data: blob:; "
                + "font-src data:; connect-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'; "
                + "frame-src 'none'; frame-ancestors 'none'; worker-src 'none'\r\n";
        }
        private const string ImageHeaders = "Content-Type: image/webp\r\nCache-Control: private, max-age=604800\r\n"
            + "X-Content-Type-Options: nosniff\r\nCross-Origin-Resource-Policy: same-origin\r\n";
        private readonly HashSet<string> images = new HashSet<string>(StringComparer.Ordinal);
#if TEST
        private readonly HashSet<string> served = new HashSet<string>(StringComparer.Ordinal);
        private int blockedRequests;
#endif

        private void ServePage(CoreWebView2 core, CoreWebView2Environment env)
        {
            var app = Assembly.GetExecutingAssembly();
            string headers=PageHeaders(app);
            foreach (var name in app.GetManifestResourceNames())
                if (name.StartsWith("assets/",StringComparison.Ordinal) && name.EndsWith(".webp",StringComparison.Ordinal))
                    images.Add(name);

            core.AddWebResourceRequestedFilter("*", CoreWebView2WebResourceContext.All,
                CoreWebView2WebResourceRequestSourceKinds.All);
            core.WebResourceRequested += (sender,e) =>
            {
                var request = e.Request;
                string address = request.Uri;
                if (address.StartsWith("data:",StringComparison.Ordinal) || address.StartsWith("blob:",StringComparison.Ordinal))
                    return;
                if (request.Method == "GET" && address.StartsWith(Origin,StringComparison.Ordinal))
                {
                    if (address == Origin && e.ResourceContext == CoreWebView2WebResourceContext.Document)
                    {
                        e.Response = env.CreateWebResourceResponse(app.GetManifestResourceStream("Yejian.html"),200,"OK",headers);
                        return;
                    }
                    // Only manifest entries are readable. Never translate a URL into a disk path.
                    string key = address.Substring(Origin.Length).Split('?')[0];
                    if (e.ResourceContext == CoreWebView2WebResourceContext.Image && images.Contains(key))
                    {
#if TEST
                        served.Add(key);
#endif
                        e.Response = env.CreateWebResourceResponse(app.GetManifestResourceStream(key),200,"OK",ImageHeaders);
                        return;
                    }
                }
#if TEST
                blockedRequests++;
#endif
                e.Response = env.CreateWebResourceResponse(null,403,"Forbidden","Cache-Control: no-store\r\n");
            };
        }
    }
}
