$ErrorActionPreference='Stop'
$ProgressPreference='SilentlyContinue'
Set-Location $PSScriptRoot
function Install-Archive($folder,$url,$hash,$check){
 if(Test-Path "$folder/$check"){return}
 Write-Host "Загружаю $folder ..."
 $file=Join-Path $PWD ($url.Split('/')[-1])
 curl.exe --fail --location --silent --show-error --retry 2 $url -o $file
 if($LASTEXITCODE -or (Get-FileHash $file).Hash -ne $hash){throw "Ошибка загрузки $url"}
 tar.exe -xf $file
 if($LASTEXITCODE -or !(Test-Path "$folder/$check")){throw "Не удалось распаковать $folder"}
 Remove-Item -LiteralPath $file
}
$node='node-v24.14.0-win-x64'
$env:Path="$PWD\$node;$HOME\.lmstudio\bin;$env:Path"
if(!(Get-Command node.exe -ErrorAction SilentlyContinue) -or [int](node -p "process.versions.node.split('.')[0]") -lt 24 -or !(Get-Command npm.cmd -ErrorAction SilentlyContinue)){
 Install-Archive $node "https://nodejs.org/dist/v24.14.0/$node.zip" '313fa40c0d7b18575821de8cb17483031fe07d95de5994f6f435f3b345f85c66' 'node.exe'
}
if(!(Test-Path node_modules/.iskra) -or (Get-Content node_modules/.iskra) -ne (Get-FileHash package-lock.json).Hash){
 Write-Host 'Устанавливаю библиотеки...'
 npm.cmd ci --no-audit --no-fund
 if($LASTEXITCODE){throw 'Ошибка npm'}
 (Get-FileHash package-lock.json).Hash | Set-Content node_modules/.iskra
}
$root='https://github.com/k2-fsa/sherpa-onnx/releases/download'
$asr='sherpa-onnx-zipformer-ru-int8-2025-04-20'
$tts='vits-piper-ru_RU-irina-medium'
Install-Archive $asr "$root/asr-models/$asr.tar.bz2" 'D6A651569AACC9A177259FA54705DD76ACAE23F6A4D62EA6797BD220D4B57163' tokens.txt
Install-Archive $tts "$root/tts-models/$tts.tar.bz2" '1FC0F54E5E084FE287C07909F2F6E0BA6D857864CF800E3AB80286A4E8233008' tokens.txt
