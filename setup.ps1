$ErrorActionPreference='Stop'
Set-Location $PSScriptRoot
$env:Path="$HOME\.lmstudio\bin;$env:Path"
Write-Host "1. LM Studio (Enter)   2. Ollama   3. Другой локальный сервер OpenAI   4. Google Gemini API   5. LU (Local API)"
$choice=Read-Host 'Номер'
if($choice -eq '5'){
 $secret=Read-Host 'Токен LU Local API (Enter — использовать сохранённый)' -AsSecureString
 $value=([Net.NetworkCredential]::new('', $secret)).Password.Trim()
 $result=$value | node setup-lu.js
 if($LASTEXITCODE){throw 'Проверь токен и Local API в LU на порту 8129.'}
 $models=@($result | ConvertFrom-Json)
 if(!$models.Count){throw 'Сначала загрузи чат-модель в LU.'}
 for($i=0;$i -lt $models.Count;$i++){Write-Host "$($i+1). $($models[$i].model)"}
 $index=1
 if($models.Count -gt 1){$index=[int](Read-Host 'Выбери модель по номеру')}
 if($index -lt 1 -or $index -gt $models.Count){throw 'Неверный номер'}
 $models[$index-1] | ConvertTo-Json | Set-Content settings.json -Encoding UTF8
 Write-Host 'Выбор сохранён. Применён профиль «Баланс».'
 return
}
$native=$choice -notin '2','3','4'
if($choice -eq '4'){
 $secret=Read-Host 'Ключ Gemini (Enter — использовать сохранённый)' -AsSecureString
 $value=([Net.NetworkCredential]::new('', $secret)).Password.Trim()
 $result=$value | node -e "const g=require('./gemini');const v=require('fs').readFileSync(0,'utf8').trim();g.list(g.key(v)).then(m=>{g.save(v);console.log(JSON.stringify(m.map(x=>x.id)))}).catch(e=>{console.error(e.message);process.exitCode=1})"
 if($LASTEXITCODE){throw 'Не удалось подключиться к Gemini API.'}
 $ids=@($result | ConvertFrom-Json)
 $endpoint='https://generativelanguage.googleapis.com/v1beta'
 $server='gemini'
}else{
if($native){
 $endpoint='http://127.0.0.1:1234/api/v1'
 $server='lm'
 if(Get-Command lms -ErrorAction SilentlyContinue){lms server start --bind 127.0.0.1 --port 1234}
}elseif($choice -eq '2'){$endpoint='http://127.0.0.1:11434/v1';$server='ollama'}
else{$endpoint=(Read-Host 'Адрес с /v1, например http://127.0.0.1:8080/v1').TrimEnd('/');$server='other'}
if($endpoint -notmatch '^http://(localhost|127\.0\.0\.1):\d+/[a-zA-Z0-9/]+$'){throw 'Нужен локальный адрес'}
try{$list=Invoke-RestMethod "$endpoint/models" -MaximumRedirection 0 -TimeoutSec 10}catch{throw 'Запусти локальный сервер модели и повтори настройку.'}
if($native){$ids=@($list.models | Where-Object type -eq llm | ForEach-Object {$_.key})}
else{$ids=@($list.data | ForEach-Object {$_.id})}
}
if(!$ids.Count){throw 'Нет доступных чат-моделей.'}
for($i=0;$i -lt $ids.Count;$i++){Write-Host "$($i+1). $($ids[$i])"}
$index=1
if($ids.Count -gt 1){$index=[int](Read-Host 'Выбери модель по номеру')}
if($index -lt 1 -or $index -gt $ids.Count){throw 'Неверный номер'}
@{server=$server;endpoint=$endpoint;native=$native;model=$ids[$index-1]} | ConvertTo-Json | Set-Content settings.json -Encoding UTF8
Write-Host 'Выбор сохранён. Для смены модели открой SETTINGS.cmd.'
