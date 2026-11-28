@echo off
chcp 65001 >nul
cd /d "%~dp0"
title Portal One-Click Auth
echo.
echo   Portal One-Click Auth  (PowerShell 5.1)
echo   --------------------------------------
echo.
where powershell >nul 2>nul
if errorlevel 1 (
  echo [-] powershell not found
  pause
  exit /b 1
)
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0portal-bypass.ps1" %*
set RC=%ERRORLEVEL%
echo.
if %RC%==0 (echo [+] done) else (echo [-] exit code %RC%)
pause