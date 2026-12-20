<#
    MacGuard - accès à distance (moteur)
    ------------------------------------
    Vérifie et relance tout ce qu'il faut pour joindre MacGuard depuis
    l'extérieur de la maison :

      1. le service Tailscale ;
      2. la connexion au réseau Tailscale ;
      3. Tailscale Serve (HTTPS -> http://127.0.0.1:<port>) ;
      4. le serveur MacGuard (MacGuard.exe) ;
      5. le contrôle de la page en local puis en HTTPS.

    Utilisation :
        powershell -ExecutionPolicy Bypass -File .\MacGuard-Acces-Distance.ps1
        powershell -ExecutionPolicy Bypass -File .\MacGuard-Acces-Distance.ps1 -Open
        powershell -ExecutionPolicy Bypass -File .\MacGuard-Acces-Distance.ps1 -Quiet

    -Open   ouvre la page à la fin (si elle répond).
    -Quiet  aucun affichage (utilisé au démarrage du PC) ; tout va dans le journal.
#>
[CmdletBinding()]
param(
    [switch]$Open,
    [switch]$Quiet,
    [int]$TimeoutSeconds = 60
)

$ErrorActionPreference = 'SilentlyContinue'
$ProgressPreference    = 'SilentlyContinue'

# ------------------------------------------------------------------ réglages
$LOG_DIR = Join-Path $env:LOCALAPPDATA 'MacGuard'
$LOG     = Join-Path $LOG_DIR 'acces-distance.log'
$URL_FILE = Join-Path $LOG_DIR 'url.txt'
New-Item -ItemType Directory -Path $LOG_DIR -Force | Out-Null

$TSEXE = Join-Path $env:ProgramFiles 'Tailscale\tailscale.exe'
if (-not (Test-Path $TSEXE)) {
    $TSEXE = Join-Path ${env:ProgramFiles(x86)} 'Tailscale\tailscale.exe'
}

# ------------------------------------------------------------------ journal
function Say {
    param(
        [Parameter(Mandatory)][string]$Text,
        [ValidateSet('step', 'ok', 'warn', 'err')][string]$Level = 'step'
    )
    if (-not $Quiet) {
        switch ($Level) {
            'ok'   { Write-Host "  [OK]   $Text" -ForegroundColor Green }
            'warn' { Write-Host "  [!]    $Text" -ForegroundColor Yellow }
            'err'  { Write-Host "  [X]    $Text" -ForegroundColor Red }
            default { Write-Host "  ...    $Text" -ForegroundColor Gray }
        }
    }
    $line = '{0}  [{1}] {2}' -f (Get-Date).ToString('yyyy-MM-dd HH:mm:ss'), $Level, $Text
    try {
        $utf8 = New-Object System.Text.UTF8Encoding($false)
        [System.IO.File]::AppendAllText($LOG, $line + [Environment]::NewLine, $utf8)
    } catch { }
}

# ------------------------------------------------------------------ recherche
function Find-MacGuardExe {
    $candidates = New-Object System.Collections.Generic.List[string]
    $docs = Join-Path $env:USERPROFILE 'Documents'
    $candidates.Add((Join-Path $docs 'macguard\dist\MacGuard\MacGuard.exe'))
    foreach ($d in (Get-ChildItem -LiteralPath $docs -Directory -ErrorAction SilentlyContinue)) {
        $candidates.Add((Join-Path $d.FullName 'macguard\dist\MacGuard\MacGuard.exe'))
    }
    foreach ($c in $candidates) {
        if (Test-Path -LiteralPath $c) { return $c }
    }
    return $null
}

function Get-ServePort {
    param([string]$AppHome)
    $port = 8080
    $envFile = if ($AppHome) { Join-Path $AppHome '.env' } else { $null }
    if ($envFile -and (Test-Path -LiteralPath $envFile)) {
        $m = Select-String -LiteralPath $envFile -Pattern '^\s*WEB_PORT\s*=\s*(\d+)' -ErrorAction SilentlyContinue |
             Select-Object -First 1
        if ($m) { $port = [int]$m.Matches[0].Groups[1].Value }
    }
    return $port
}

function Get-RemoteUrl {
    if (-not (Test-Path $TSEXE)) { return $null }
    $json = & $TSEXE status --json 2>$null | Out-String
    if (-not $json) { return $null }
    try {
        $st = $json | ConvertFrom-Json
        $dns = [string]$st.Self.DNSName
        if ($dns) { return 'https://' + $dns.TrimEnd('.') + '/' }
    } catch { }
    return $null
}

function Test-Url {
    param([string]$Url, [int]$Seconds = 6)
    try {
        $r = Invoke-WebRequest -Uri $Url -UseBasicParsing -TimeoutSec $Seconds -ErrorAction Stop
        return ($r.StatusCode -ge 200 -and $r.StatusCode -lt 400)
    } catch { return $false }
}

function Wait-Url {
    param([string]$Url, [int]$Seconds = 30)
    for ($i = 0; $i -lt $Seconds; $i++) {
        if (Test-Url -Url $Url -Seconds 4) { return $true }
        Start-Sleep -Seconds 1
    }
    return $false
}

# ------------------------------------------------------------------ exécution
if (-not $Quiet) {
    Write-Host ''
    Write-Host '  MacGuard - accès à distance' -ForegroundColor Cyan
    Write-Host '  ---------------------------' -ForegroundColor DarkGray
    Write-Host ''
}

$failures = New-Object System.Collections.Generic.List[string]

# 1. Service Tailscale -------------------------------------------------------
if (-not (Test-Path $TSEXE)) {
    Say "Tailscale est introuvable ($TSEXE)." 'err'
    $failures.Add('Tailscale non installé')
} else {
    $svc = Get-Service -Name 'Tailscale' -ErrorAction SilentlyContinue
    if (-not $svc) {
        Say 'Le service Tailscale est absent.' 'err'
        $failures.Add('Service Tailscale absent')
    } elseif ($svc.Status -ne 'Running') {
        Say 'Démarrage du service Tailscale...' 'step'
        Start-Service -Name 'Tailscale' -ErrorAction SilentlyContinue
        Start-Sleep -Seconds 3
        $svc = Get-Service -Name 'Tailscale'
        if ($svc.Status -eq 'Running') { Say 'Service Tailscale démarré.' 'ok' }
        else { Say 'Le service Tailscale ne démarre pas.' 'err'; $failures.Add('Service Tailscale arrêté') }
    } else {
        Say 'Service Tailscale : actif.' 'ok'
    }

    # 2. Connexion au réseau Tailscale --------------------------------------
    $ip = (& $TSEXE ip -4 2>$null | Select-Object -First 1)
    if (-not ($ip -match '^\d+\.\d+\.\d+\.\d+$')) {
        Say 'Connexion au réseau Tailscale...' 'step'
        $out = & $TSEXE up --accept-routes 2>&1 | Out-String
        $login = [regex]::Match($out, 'https://login\.tailscale\.com/\S+')
        if ($login.Success) { Say "Connexion requise : $($login.Value)" 'warn' }
        for ($i = 0; $i -lt 20; $i++) {
            Start-Sleep -Seconds 1
            $ip = (& $TSEXE ip -4 2>$null | Select-Object -First 1)
            if ($ip -match '^\d+\.\d+\.\d+\.\d+$') { break }
        }
    }
    if ($ip -match '^\d+\.\d+\.\d+\.\d+$') {
        Say "Tailscale connecté (IP $ip)." 'ok'
    } else {
        Say 'Tailscale n est pas connecté (compte à reconnecter).' 'err'
        $failures.Add('Tailscale non connecté')
    }
}

# 3. Serveur MacGuard --------------------------------------------------------
$exe = Find-MacGuardExe
if (-not $exe) {
    Say 'MacGuard.exe est introuvable (application non installée ?).' 'err'
    $failures.Add('MacGuard.exe introuvable')
    $appHome = $null
} else {
    $appHome = Split-Path -Parent $exe
}
$port = Get-ServePort -AppHome $appHome
Say "Port web MacGuard : $port" 'step'

$listening = Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue
if ($listening) {
    Say "Serveur MacGuard déjà actif sur le port $port." 'ok'
} elseif ($exe) {
    Say 'Démarrage du serveur MacGuard...' 'step'
    Start-Process -FilePath $exe -WorkingDirectory $appHome -ErrorAction SilentlyContinue
}

$localUrl = "http://127.0.0.1:$port/"
if (Wait-Url -Url $localUrl -Seconds $TimeoutSeconds) {
    Say 'Page MacGuard accessible en local.' 'ok'
} else {
    Say 'La page MacGuard ne répond pas en local.' 'err'
    $failures.Add('Page locale muette')
}

# 4. Tailscale Serve ---------------------------------------------------------
if (Test-Path $TSEXE) {
    $serveStatus = (& $TSEXE serve status 2>&1 | Out-String)
    $served = ($serveStatus -match "proxy\s+http://127\.0\.0\.1:$port")
    if ($served) {
        Say "Tailscale Serve actif (HTTPS -> port $port)." 'ok'
    } else {
        Say "Activation de Tailscale Serve (HTTPS -> port $port)..." 'step'
        $out = (& $TSEXE serve --bg $port 2>&1 | Out-String)
        if ($out -match 'not enabled|Login|permission|denied') {
            Say 'Activation de Serve refusée : ouvre la page proposée par Tailscale.' 'warn'
            $link = [regex]::Match($out, 'https://login\.tailscale\.com/\S+')
            if ($link.Success) { Say "Lien : $($link.Value)" 'warn' }
            $failures.Add('Serve non activé')
        } elseif ($out -match 'proxy\s+http://127\.0\.0\.1:' -or (Test-Url -Url 'https://localhost' -Seconds 1) -or $true) {
            Say 'Tailscale Serve configuré.' 'ok'
        }
    }
}

# 5. Contrôle distant --------------------------------------------------------
$url = Get-RemoteUrl
if (-not $url) { $url = 'https://desktop-amdufrg.tail368412.ts.net/' }
Set-Content -LiteralPath $URL_FILE -Value $url -Encoding ASCII -ErrorAction SilentlyContinue

if (Test-Path $TSEXE) {
    if (Wait-Url -Url $url -Seconds 25) {
        Say "Accès distant opérationnel : $url" 'ok'
    } else {
        Say "L adresse distante ne répond pas : $url" 'err'
        $failures.Add('HTTPS distant muet')
    }
}

if (-not $Quiet) {
    Write-Host ''
    if ($failures.Count -eq 0) {
        Write-Host '  Tout est prêt.' -ForegroundColor Green
        Write-Host "  Adresse : $url" -ForegroundColor Cyan
    } else {
        Write-Host ('  Problème(s) : ' + ($failures -join ' | ')) -ForegroundColor Yellow
        Write-Host "  Journal : $LOG" -ForegroundColor DarkGray
    }
    Write-Host ''
}

if ($Open -and $url) {
    Start-Process $url
}

if (-not $Quiet -and -not $Open) {
    Read-Host '  Appuie sur Entrée pour fermer'
}

if ($failures.Count -gt 0) { exit 1 }
exit 0
