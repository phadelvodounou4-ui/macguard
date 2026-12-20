<#
    Installation du bouton "MacGuard - accès à distance".
    -----------------------------------------------------
    À lancer en administrateur (une seule fois). Il crée :

      * la tâche planifiée "MacGuard Acces Distance"
        (au démarrage de session + appel manuel, droits élevés, invisible) ;
      * le raccourci sur le Bureau.

    Relancer ce script met simplement tout à jour.
#>
$ErrorActionPreference = 'Stop'

$RemoteDir = $PSScriptRoot
$Engine    = Join-Path $RemoteDir 'MacGuard-Acces-Distance.ps1'
$Opener    = Join-Path $RemoteDir 'MacGuard-Ouvrir.ps1'
$TaskName  = 'MacGuard Acces Distance'

if (-not (Test-Path $Engine) -or -not (Test-Path $Opener)) {
    throw "Scripts introuvables dans $RemoteDir"
}

$psExe = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
$user  = "$env:USERDOMAIN\$env:USERNAME"

# --- 1. Tâche planifiée (droits élevés, démarrage de session) ---------------
$action = New-ScheduledTaskAction -Execute $psExe `
    -Argument ('-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "{0}" -Quiet' -f $Engine) `
    -WorkingDirectory $RemoteDir

$trigger = New-ScheduledTaskTrigger -AtLogOn -User $user

$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries `
    -DontStopIfGoingOnBatteries -StartWhenAvailable `
    -ExecutionTimeLimit ([TimeSpan]::Zero) -MultipleInstances IgnoreNew

$principal = New-ScheduledTaskPrincipal -UserId $user -LogonType Interactive -RunLevel Highest

Register-ScheduledTask -TaskName $TaskName -Action $action -Trigger $trigger `
    -Settings $settings -Principal $principal -Description 'Vérifie Tailscale et le serveur MacGuard pour l accès à distance.' -Force | Out-Null

Write-Host "Tâche planifiée : $TaskName (créée)" -ForegroundColor Green

# --- 2. Raccourci sur le Bureau ---------------------------------------------
$exe = $null
$docs = Join-Path $env:USERPROFILE 'Documents'
$candidates = @(Join-Path $docs 'macguard\dist\MacGuard\MacGuard.exe')
foreach ($d in (Get-ChildItem -LiteralPath $docs -Directory -ErrorAction SilentlyContinue)) {
    $candidates += Join-Path $d.FullName 'macguard\dist\MacGuard\MacGuard.exe'
}
foreach ($c in $candidates) { if (Test-Path $c) { $exe = $c; break } }

$desktop = [Environment]::GetFolderPath('Desktop')
$lnkPath = Join-Path $desktop 'MacGuard - Accès à distance.lnk'

$ws = New-Object -ComObject WScript.Shell
$lnk = $ws.CreateShortcut($lnkPath)
$lnk.TargetPath       = $psExe
$lnk.Arguments        = '-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "{0}"' -f $Opener
$lnk.WorkingDirectory = $RemoteDir
$lnk.WindowStyle      = 7
$lnk.Description      = 'Ouvre MacGuard depuis n''importe où (Tailscale).'
if ($exe) { $lnk.IconLocation = "$exe,0" }
$lnk.Save()

Write-Host "Raccourci : $lnkPath" -ForegroundColor Green

# --- 3. Premier lancement pour tout mettre en route -------------------------
Write-Host 'Premier démarrage de la vérification...' -ForegroundColor Gray
& $psExe -NoProfile -ExecutionPolicy Bypass -File $Engine
Write-Host 'Installation terminée.' -ForegroundColor Green
