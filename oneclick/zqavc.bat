@echo off
chcp 65001 >nul
cd /d "%~dp0"
title ZQAVC Campus Net - One Click
echo.
echo   Guangdong Zhaoqing Aviation Vocational College
echo   Campus network one-click auth
echo   ---------------------------------------------
echo.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0portal-bypass.ps1" -FallbackPortal "http://172.18.1.2:8888/webauth.do?wlanacip=172.18.1.40&wlanacname=4Q_Bras&vlan=1008" %*
set RC=%ERRORLEVEL%
echo.
if %RC%==0 (echo [+] online) else (echo [-] failed, exit code %RC%)
pause