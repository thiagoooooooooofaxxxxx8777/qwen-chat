# Finestra di monitoraggio: mostra in diretta la chat di un visitatore con Qwen.
# La apre server.py, una per ogni persona collegata al sito.
param(
    [Parameter(Mandatory)] [string] $Log,
    [string] $Title = "Qwen Chat"
)
$Host.UI.RawUI.WindowTitle = $Title
[Console]::OutputEncoding = [Text.Encoding]::UTF8

$fs = [IO.File]::Open($Log, 'OpenOrCreate', 'Read', 'ReadWrite')
$reader = New-Object IO.StreamReader($fs, [Text.Encoding]::UTF8)
while ($true) {
    $text = $reader.ReadToEnd()
    if ($text) { [Console]::Write($text) } else { Start-Sleep -Milliseconds 40 }
}
