$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.Speech
$s=New-Object System.Speech.Synthesis.SpeechSynthesizer
$s.SelectVoice('Microsoft Irina Desktop')
$format=New-Object System.Speech.AudioFormat.SpeechAudioFormatInfo(48000,16,2)
$stream=New-Object IO.MemoryStream
$s.SetOutputToAudioStream($stream,$format)
$s.Speak([Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($env:VOICE_DATA)))
$s.SetOutputToNull()
$bytes=$stream.ToArray()
[Console]::OpenStandardOutput().Write($bytes,0,$bytes.Length)
$s.Dispose()
