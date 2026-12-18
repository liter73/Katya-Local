$ErrorActionPreference='Stop'
Set-Location $PSScriptRoot
$env:Path="$HOME\.lmstudio\bin;$env:Path"
. "$PSScriptRoot\install.ps1"
if(!(Test-Path settings.json)){& "$PSScriptRoot\setup.ps1"}
if ($env:DISCORD_TOKEN) { node bot.js; exit $LASTEXITCODE }
$path=Join-Path $env:LOCALAPPDATA 'KatyaDiscord.secret'
$legacy=Join-Path $env:LOCALAPPDATA 'IskraDiscord.secret'
if (!(Test-Path -LiteralPath $path) -and (Test-Path -LiteralPath $legacy)) {$path=$legacy}
if (!(Test-Path $path)) {
    Write-Host 'https://discord.com/developers/applications'
    Write-Host 'Создай приложение → Bot → Message Content Intent → Reset Token. Вставь токен ниже. Ввод скрыт.'
    $secret=Read-Host 'Bot token' -AsSecureString
    if (!$secret.Length) {exit 1}
    $secret | ConvertFrom-SecureString | Set-Content -LiteralPath $path
}
$secret=Get-Content -LiteralPath $path | ConvertTo-SecureString
([Net.NetworkCredential]::new('', $secret)).Password.Trim() | node bot.js
if ($LASTEXITCODE) {Write-Host "Чтобы заменить токен, удали файл $path"}
