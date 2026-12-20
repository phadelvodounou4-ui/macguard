<#
    MacGuard - bouton "un clic" d'accès à distance.
    ------------------------------------------------
    Lancé par le raccourci du Bureau. Il :

      1. demande à la tâche planifiée de vérifier/relancer Tailscale + MacGuard
         (la tâche tourne avec les droits nécessaires, sans invite UAC) ;
      2. attend que la page réponde ;
      3. ouvre la page MacGuard dans le navigateur par défaut.

    En cas d'échec, une boîte de dialogue explique quoi faire.
#>
$ErrorActionPreference = 'SilentlyContinue'
$ProgressPreference    = 'SilentlyContinue'

$TaskName = 'MacGuard Acces Distance'
$LOG_DIR  = Join-Path $env:LOCALAPPDATA 'MacGuard'
$URL_FILE = Join-Path $LOG_DIR 'url.txt'
$LOG      = Join-Path $LOG_DIR 'acces-distance.log'
$ENGINE   = Join-Path $PSScriptRoot 'MacGuard-Acces-Distance.ps1'
$TSEXE    = Join-Path $env:ProgramFiles 'Tailscale\tailscale.exe'
if (-not (Test-Path $TSEXE)) { $TSEXE = Join-Path ${env:ProgramFiles(x86)} 'Tailscale\tailscale.exe' }

function Note {
    param([string]$Text)
    $line = '{0}  [clic] {1}' -f (Get-Date).ToString('yyyy-MM-dd HH:mm:ss'), $Text
    try {
        $utf8 = New-Object System.Text.UTF8Encoding($false)
        [System.IO.File]::AppendAllText($LOG, $line + [Environment]::NewLine, $utf8)
    } catch { }
}

function Get-Url {
    $u = ''
    if (Test-Path -LiteralPath $URL_FILE) { $u = (Get-Content -LiteralPath $URL_FILE -Raw).Trim() }
    if (-not $u -and (Test-Path $TSEXE)) {
        try {
            $st = (& $TSEXE status --json 2>$null | Out-String) | ConvertFrom-Json
            $dns = [string]$st.Self.DNSName
            if ($dns) { $u = 'https://' + $dns.TrimEnd('.') + '/' }
        } catch { }
    }
    if (-not $u) { $u = 'https://desktop-amdufrg.tail368412.ts.net/' }
    return $u
}

function Test-Page {
    param([string]$Url)
    try {
        $r = Invoke-WebRequest -Uri $Url -UseBasicParsing -TimeoutSec 4 -ErrorAction Stop
        return ($r.StatusCode -ge 200 -and $r.StatusCode -lt 400)
    } catch { return $false }
}

function Show-Error {
    param([string]$Message)
    $sh = New-Object -ComObject WScript.Shell
    [void]$sh.Popup($Message, 20, 'MacGuard - accès à distance', 48)
}

$url = Get-Url
Note "Clic : ouverture demandée ($url)"

# 1. Réveil de la tâche (mise à jour silencieuse, droits élevés)
$runOut = & schtasks.exe /run /tn $TaskName 2>&1 | Out-String
if ($LASTEXITCODE -ne 0) {
    Note "schtasks a échoué : $runOut"
    # Repli : lancer le moteur avec élévation (une invite UAC)
    Start-Process -FilePath 'powershell.exe' -Verb RunAs -ArgumentList @(
        '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', "`"$ENGINE`"", '-Open'
    ) -ErrorAction SilentlyContinue
    return
}

# 2. Attente de la page
$reached = $false
for ($i = 0; $i -lt 60; $i++) {
    if (Test-Page -Url $url) { $reached = $true; break }
    Start-Sleep -Seconds 1
}

# 3. Ouverture
if ($reached) {
    Note 'Page accessible, ouverture du navigateur.'
    Start-Process $url
} else {
    Note 'Page distante muette après 60 s.'
    Show-Error @'
La page MacGuard ne répond pas.

Vérifie :
  1. le PC est allumé et n'est pas en veille ;
  2. Tailscale est connecté sur le téléphone (VPN activé) ;
  3. le serveur MacGuard tourne (fenêtre MacGuard ou icône près de l'horloge).

Détail technique dans :
%LOCALAPPDATA%\MacGuard\acces-distance.log
'@
}
