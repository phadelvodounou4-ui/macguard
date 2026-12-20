@echo off
REM Lance MacGuard avec les droits administrateur (capture reseau pour l'alerte de partage de connexion).
powershell -NoProfile -ExecutionPolicy Bypass -Command "Start-Process -FilePath 'powershell.exe' -ArgumentList '-NoProfile -ExecutionPolicy Bypass -File \"%~dp0restart_macguard.ps1\"' -Verb RunAs"
