@echo off
setlocal
cd /d "%~dp0" || exit /b 1
where.exe node.exe >nul 2>&1 || goto missing
where.exe npm.cmd >nul 2>&1 || goto missing
set "GOV_DISCOVERY_OPEN=1"
call npm.cmd start
if errorlevel 1 pause
exit /b

:missing
echo Install Node.js LTS with npm from https://nodejs.org/en/download and try again.
pause
exit /b 1
