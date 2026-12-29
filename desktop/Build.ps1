param(
  [string]$Cache=(Join-Path $env:USERPROFILE 'Downloads\yejian-build'),
  [string]$Destination=(Join-Path $PSScriptRoot '..\dist\windows-x64'),
  [string]$Page='',
  [switch]$TestRun
)
$ErrorActionPreference='Stop'
$root=Split-Path -Parent $PSScriptRoot
if ($TestRun -and !$PSBoundParameters.ContainsKey('Destination')) {
    $Destination=Join-Path $root 'dist\windows-tests'
}
$compiler=Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
if(!(Test-Path -LiteralPath $compiler)){throw 'Requires .NET Framework 4.8 on Windows x64.'}
$version='1.0.4402.50'
$hash='CE932A5FC2E49A050839434EEC3D31F8FF0B7CB8E2FFCC79CB541B256F4B1F2B'
$null=New-Item -ItemType Directory -Force -Path $Cache
$archive=Join-Path $Cache "webview2-$version.zip"
$package=Join-Path $Cache "webview2-$version"
if(!(Test-Path -LiteralPath $archive)){
    $url="https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/$version/microsoft.web.webview2.$version.nupkg"
    Invoke-WebRequest -Uri $url -UseBasicParsing -OutFile $archive
}
if((Get-FileHash -LiteralPath $archive -Algorithm SHA256).Hash -ne $hash){throw 'WebView2 SDK package checksum mismatch.'}
Expand-Archive -LiteralPath $archive -DestinationPath $package -Force
$managed=Join-Path $package 'lib\net462'
$native=Join-Path $package 'runtimes\win-x64\native'
$null=New-Item -ItemType Directory -Path $Destination -Force
$Destination=(Resolve-Path -LiteralPath $Destination).Path
$runtime=Join-Path $Destination 'runtime'
$null=New-Item -ItemType Directory -Path $runtime -Force
$icon=Join-Path $Cache 'Yejian.ico'
& (Join-Path $PSScriptRoot 'MakeIcon.ps1') -Target $icon
$defines=@()
$files=@((Join-Path $PSScriptRoot 'Yejian.cs'),
         (Join-Path $PSScriptRoot 'WindowTheme.cs'),
         (Join-Path $PSScriptRoot 'WindowState.cs'),
         (Join-Path $PSScriptRoot 'LibraryStore.cs'),
         (Join-Path $PSScriptRoot 'CardClipboard.cs'),
         (Join-Path $PSScriptRoot 'LibraryLocation.cs'),
         (Join-Path $PSScriptRoot 'LocationWindow.cs'),
         (Join-Path $PSScriptRoot 'StorageSupport.cs'),
         (Join-Path $PSScriptRoot 'EmbeddedPage.cs'))
if ($Page) {
    $defines+='PERSONAL'
    $Page=(Resolve-Path -LiteralPath $Page).Path
} else {
    node (Join-Path $root 'scripts\build.mjs')
    if($LASTEXITCODE -ne 0){throw 'Failed to build UI.'}
    $Page=Join-Path $root 'dist\desktop\yejian.html'
}
if ($TestRun){
    $defines+='TEST'
    $files+=(Join-Path $PSScriptRoot 'Smoke.cs')
}
# Store all .NET and native dependencies next to the app, without installing anything globally.
foreach ($dll in @((Join-Path $managed 'Microsoft.Web.WebView2.Core.dll'), (Join-Path $managed 'Microsoft.Web.WebView2.WinForms.dll'), (Join-Path $native 'WebView2Loader.dll'))) {
    $sig=Get-AuthenticodeSignature -LiteralPath $dll
    if ($sig.Status -ne 'Valid' -or $sig.SignerCertificate.Subject -notlike 'CN=Microsoft Corporation,*'){throw "WebView2 signature mismatch: $dll"}
    Copy-Item -LiteralPath $dll -Destination $runtime -Force
}
foreach ($name in @('LICENSE.txt','NOTICE.txt')){
    Copy-Item -LiteralPath (Join-Path $package $name) -Destination (Join-Path $runtime "WebView2-$name") -Force
}
Copy-Item -LiteralPath (Join-Path $root 'LICENSE') -Destination (Join-Path $runtime 'Yejian-LICENSE.txt') -Force
$exeName=([string][char]0x9875)+[char]0x95F4+'.exe'
$exe=Join-Path $Destination $exeName
$manifest=Join-Path $PSScriptRoot 'app.manifest'
$options=@('/nologo','/codepage:65001','/platform:x64','/target:winexe','/optimize+','/utf8output',
    "/out:$exe","/win32icon:$icon","/win32manifest:$manifest","/resource:$Page,Yejian.html",
    '/r:System.Windows.Forms.dll','/r:System.Drawing.dll','/r:System.Web.Extensions.dll',
    "/r:$runtime\Microsoft.Web.WebView2.Core.dll","/r:$runtime\Microsoft.Web.WebView2.WinForms.dll")
# Only package assets referenced by this specific desktop build.
$assetsRoot=Split-Path -Parent $Page
$images=@(Get-Content -LiteralPath (Join-Path $assetsRoot 'images.txt') -Encoding UTF8 | Where-Object {$_})
$expectedImages=if ($defines -contains 'PERSONAL'){20}else{19}
if($images.Count -ne $expectedImages -or ($images | Sort-Object -Unique).Count -ne $expectedImages){throw 'Unexpected image manifest'}
foreach($key in $images){
    if($key -cnotmatch '^(scenery/)?[a-z0-9-]+\.webp$'){throw 'Invalid resource name'}
    $file=Join-Path $assetsRoot "assets/$key"
    if(!(Test-Path -LiteralPath $file -PathType Leaf)){throw "Missing image $key"}
    $options+="/resource:$file,assets/$key"
}
if ($defines.Count){$options+=('/define:'+($defines -join ';'))}
& $compiler @options @files
if ($LASTEXITCODE -ne 0){throw 'Windows build failed.'}
$readme=[IO.File]::ReadAllText((Join-Path $PSScriptRoot 'Usage.txt'),[Text.Encoding]::UTF8)
$profile=if($defines -contains 'PERSONAL'){'Personal'}else{'Library'}
if ($TestRun){$profile='Test'}
[IO.File]::WriteAllText((Join-Path $Destination 'Readme.txt'),$readme.Replace('{profile}',$profile),[Text.UTF8Encoding]::new($true))
Write-Output "Built $exe"
