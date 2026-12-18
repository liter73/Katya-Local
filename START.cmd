@echo off
cd /d "%~dp0"
title Katya - Discord
powershell.exe -NoProfile -ExecutionPolicy Bypass -File ".\start.ps1"
pause
