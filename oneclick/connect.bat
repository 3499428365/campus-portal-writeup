@echo off
cd /d "%~dp0"
echo.
echo   Portal One-Click Auth
echo   ---------------------
echo.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0portal-bypass.ps1"
echo.
pause