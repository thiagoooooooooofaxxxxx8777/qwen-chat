# Finestra di monitoraggio di un visitatore del sito Qwen Chat.
# La apre server.py, una per ogni persona collegata.
#  - Intestazione in diretta (si aggiorna ogni secondo): chat aperte, online/offline, username.
#  - Le chat sono numerate da 1 a 10: digita il numero per vedere quella chat.
param(
    [Parameter(Mandatory)] [string] $Dir,
    [string] $Title = "Qwen Chat",
    [int] $Port = 8080
)

[Console]::OutputEncoding = [Text.Encoding]::UTF8

# Abilita i colori ANSI nella finestra (Windows 11)
try {
    Add-Type -Namespace VT -Name K -MemberDefinition @'
[System.Runtime.InteropServices.DllImport("kernel32.dll")] public static extern System.IntPtr GetStdHandle(int h);
[System.Runtime.InteropServices.DllImport("kernel32.dll")] public static extern bool GetConsoleMode(System.IntPtr h, out int m);
[System.Runtime.InteropServices.DllImport("kernel32.dll")] public static extern bool SetConsoleMode(System.IntPtr h, int m);
'@
    $h = [VT.K]::GetStdHandle(-11)
    $m = 0
    [void][VT.K]::GetConsoleMode($h, [ref]$m)
    [void][VT.K]::SetConsoleMode($h, $m -bor 0x0004)
} catch {}

$E = [char]27
$state_path = Join-Path $Dir "state.json"
$current = 1
$online = $false
$lastHealth = (Get-Date).AddSeconds(-10)
$lastSig = ""

function Read-State {
    try { return Get-Content $state_path -Raw -Encoding UTF8 | ConvertFrom-Json } catch { return $null }
}

function Read-Transcript($num) {
    $p = Join-Path $Dir ("chat-{0}.log" -f $num)
    if (-not (Test-Path $p)) { return $null }
    try {
        $t = Get-Content $p -Raw -Encoding UTF8
        if ($t.Length -gt 6000) { $t = "$E[90m...(parte iniziale non mostrata)...$E[0m`n" + $t.Substring($t.Length - 6000) }
        return $t
    } catch { return "" }
}

function Draw {
    param($st, $online, $current)
    Clear-Host
    $user = "—"
    $chats = @()
    if ($st) {
        if ($st.username) { $user = $st.username }
        if ($st.chats) { $chats = @($st.chats) }
    }
    $onTxt = if ($online) { "$E[92m● ONLINE$E[0m" } else { "$E[91m● OFFLINE$E[0m" }
    $num = $env:COMPUTERNAME
    if ($st -and $st.number) { $num = "Visitatore $($st.number)" }

    Write-Host ("$E[93m╔══════════════════════════════════════════════════════╗$E[0m")
    Write-Host ("$E[93m║$E[0m  Qwen Chat · $num")
    Write-Host ("$E[93m║$E[0m  Username: $E[96m$user$E[0m    Chat aperte: $E[96m$($chats.Count)$E[0m    $onTxt")
    Write-Host ("$E[93m╚══════════════════════════════════════════════════════╝$E[0m")
    Write-Host ""

    Write-Host "$E[90mChat aperte (digita il numero per aprirla):$E[0m"
    if ($chats.Count -eq 0) {
        Write-Host "$E[90m  (nessuna chat aperta)$E[0m"
    } else {
        foreach ($c in $chats) {
            $mark = "  "
            if ([int]$c.num -eq $current) { $mark = "$E[96m▶ $E[0m" }
            $t = $c.title
            if (-not $t) { $t = "(senza titolo)" }
            Write-Host ("{0}[{1}] {2}" -f $mark, $c.num, $t)
        }
    }
    Write-Host "$E[90m────────────────────────────────────────────────────────$E[0m"
    Write-Host "$E[93mChat $current$E[0m"
    $tx = Read-Transcript $current
    if ($null -eq $tx) {
        Write-Host "$E[90m(ancora nessun messaggio in questa chat)$E[0m"
    } else {
        [Console]::Write($tx)
        [Console]::Write("`n")
    }
}

while ($true) {
    # Tasti: un numero sceglie la chat (0 = chat 10)
    while ([Console]::KeyAvailable) {
        $k = [Console]::ReadKey($true)
        $ch = $k.KeyChar
        if ($ch -match '^[0-9]$') {
            $n = [int]::Parse($ch)
            if ($n -eq 0) { $n = 10 }
            $current = $n
            $lastSig = ""  # forza il ridisegno
        }
    }

    # Online: controllato una volta al secondo
    if (((Get-Date) - $lastHealth).TotalMilliseconds -ge 1000) {
        try {
            $r = Invoke-RestMethod -Uri ("http://localhost:{0}/api/health" -f $Port) -TimeoutSec 2
            $online = [bool]$r.online
        } catch { $online = $false }
        $lastHealth = Get-Date
    }

    $st = Read-State
    # Firma: ridisegna solo se qualcosa è cambiato (meno sfarfallio)
    $logp = Join-Path $Dir ("chat-{0}.log" -f $current)
    $logsig = ""
    if (Test-Path $logp) { $fi = Get-Item $logp; $logsig = "$($fi.Length)-$($fi.LastWriteTimeTicks)" }
    $stsig = ""
    if ($st) { $stsig = "$($st.updated)-$($st.username)-$($st.chats.Count)" }
    $sig = "$current|$online|$stsig|$logsig"
    if ($sig -ne $lastSig) {
        $Host.UI.RawUI.WindowTitle = $Title
        Draw $st $online $current
        Write-Host ""
        Write-Host "$E[90mDigita 1-9 (0 = chat 10) per cambiare chat. Questa finestra e' solo per guardare.$E[0m"
        $lastSig = $sig
    }
    Start-Sleep -Milliseconds 250
}
