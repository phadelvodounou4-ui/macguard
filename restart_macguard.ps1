# Redemarre MacGuard en mode administrateur.
# Le chemin du projet est derive de $PSScriptRoot afin de rester independant
# de l'encodage du fichier de script.

# Elevation : la capture locale (SIO_RCVALL) exige les droits administrateur.
$principal = New-Object Security.Principal.WindowsPrincipal(
    [Security.Principal.WindowsIdentity]::GetCurrent())
if (-not $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
    $ps = Join-Path $env:WINDIR 'System32\WindowsPowerShell\v1.0\powershell.exe'
    $script = $PSCommandPath
    Start-Process -FilePath $ps `
        -ArgumentList ('-NoProfile -ExecutionPolicy Bypass -File "' + $script + '"') `
        -Verb RunAs
    exit
}

$ErrorActionPreference = 'SilentlyContinue'
$root = $PSScriptRoot
$pythonw = "C:\Users\ORIGINAL\AppData\Local\Python\pythoncore-3.15-64\pythonw.exe"

Get-CimInstance Win32_Process -Filter "Name='pythonw.exe' or Name='python.exe'" |
    Where-Object { $_.CommandLine -like "*run.py*" } |
    ForEach-Object { Stop-Process -Id $_.ProcessId -Force }

Start-Sleep -Seconds 3

$log = Join-Path $root "data\macguard.log"
if (Test-Path $log) { Remove-Item $log -Force }

Start-Process -FilePath $pythonw `
    -ArgumentList ('"' + (Join-Path $root "run.py") + '" web') `
    -WorkingDirectory $root

Start-Sleep -Seconds 8
if (Test-Path $log) {
    Get-Content $log | Out-File -FilePath (Join-Path $root "data\restart_status.txt") -Encoding utf8
} else {
    "aucun journal produit" | Out-File -FilePath (Join-Path $root "data\restart_status.txt") -Encoding utf8
}
