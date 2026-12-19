param([ValidatePattern('^[a-zA-Z0-9._-]+\.exe$')][string]$OutputName='Katya.exe')
$ErrorActionPreference='Stop'
Set-Location $PSScriptRoot
$dist=New-Item -ItemType Directory -Force dist
function Get-Package($url,$file,$hash){
 if(!(Test-Path $file)){curl.exe -q --proto "=https" --proto-redir "=https" -fsSL --retry 2 $url -o $file}
 if((Get-FileHash $file).Hash -ne $hash){throw "Checksum mismatch $file"}
}
Get-Package 'https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/1.0.3537.50/microsoft.web.webview2.1.0.3537.50.nupkg' dist/wv.zip '5EA526BBD728ADDA0DA4D31219267E96460494A427E4894C4E09D9F320F4B9AA'
Get-Package 'https://nodejs.org/dist/v24.24.0/node-v24.24.0-win-x64.zip' dist/node-24.24.zip '97CDE0E6F2BFC44422CDB37EA507CA06F257B8BD70852EE532D44684E46561FC'
$stage=New-Item -ItemType Directory -Path (Join-Path $dist ([guid]::NewGuid().ToString()))
tar -xf dist/wv.zip -C $stage lib/net462 runtimes/win-x64/native LICENSE.txt
tar -xf dist/node-24.24.zip -C $stage node-v24.24.0-win-x64/node.exe node-v24.24.0-win-x64/LICENSE
Copy-Item "$stage/node-v24.24.0-win-x64/node.exe","$stage/lib/net462/Microsoft.Web.WebView2.Core.dll","$stage/lib/net462/Microsoft.Web.WebView2.WinForms.dll","$stage/runtimes/win-x64/native/WebView2Loader.dll" $stage
Copy-Item "$stage/node-v24.24.0-win-x64/LICENSE" "$stage/NODE-LICENSE.txt"
Copy-Item vault.js,boundary.js,credentials.js,lu.js,gemini.js,facts.js,archive.js,people.js,tuning.js,guard.js,conversation.js,participation.js,admin.js,asr.js,bot.js,engine.js,live.js,search.js,voice.js,desktop.js,ui.html,personality.txt,speech.ps1,package*.json $stage
$hash=(Get-FileHash package-lock.json).Hash+(Get-FileHash dist/node-24.24.zip).Hash+(Get-FileHash dist/wv.zip).Hash
if(!(Test-Path dist/runtime.zip) -or !(Test-Path dist/runtime.hash) -or (Get-Content dist/runtime.hash) -ne ($hash+(Get-FileHash dist/runtime.zip).Hash)){
 Push-Location $stage
 try{
 npm.cmd ci --omit=dev --ignore-scripts --no-audit --no-fund
 if($LASTEXITCODE){throw 'npm failed'}
 tar.exe -a -cf ../runtime.zip node_modules node.exe *dll *LICENSE.txt
 if($LASTEXITCODE){throw 'Archive failed'}
 ($hash+(Get-FileHash ../runtime.zip).Hash)|Set-Content ../runtime.hash
 }finally{Pop-Location}
}
Push-Location $stage
try{
 tar.exe -a -cf ../app.zip *.js *.html personality.txt speech.ps1 package.json
 if($LASTEXITCODE){throw 'Archive failed'}
}finally{Pop-Location}
Add-Type -AssemblyName System.Drawing
$img=[Drawing.Bitmap]::new(64,64)
$g=[Drawing.Graphics]::FromImage($img)
$g.SmoothingMode='AntiAlias'
$g.FillEllipse([Drawing.SolidBrush]::new([Drawing.Color]::FromArgb(200,48,33)),1,1,62,62)
$points=@('32,5','39,23','59,24','43,37','49,56','32,45','15,56','21,37','5,24','25,23') | ForEach-Object {[Drawing.Point]$_}
$g.FillPolygon([Drawing.Brushes]::White,[Drawing.Point[]]$points)
$f=[IO.File]::Create("$dist/Katya.ico")
[Drawing.Icon]::FromHandle($img.GetHicon()).Save($f)
$f.Close()
if($env:BUILD_RUNTIME){return}
$compiler="$env:windir/Microsoft.NET/Framework64/v4.0.30319/csc.exe"
& $compiler /nologo /target:winexe /platform:x64 /optimize+ /codepage:65001 /out:dist/$OutputName /win32icon:dist/Katya.ico /r:System.IO.Compression.dll /r:System.IO.Compression.FileSystem.dll /r:System.Web.Extensions.dll /r:System.Security.dll "/r:$stage/Microsoft.Web.WebView2.Core.dll" "/r:$stage/Microsoft.Web.WebView2.WinForms.dll" /resource:dist/runtime.zip,runtime /resource:dist/app.zip,app Desktop.cs
if($LASTEXITCODE){throw 'C# compile failed'}
Get-FileHash dist/$OutputName
