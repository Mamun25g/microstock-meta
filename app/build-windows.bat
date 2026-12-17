@echo off
REM Build Microstock Meta for Windows from source (needs Node.js 20+ : https://nodejs.org)
setlocal
cd /d %~dp0
echo Installing dependencies...
call npm install --no-audit --no-fund
if errorlevel 1 goto :err
echo Running tests...
call npm test
if errorlevel 1 goto :err
echo Building Windows zip...
call npx electron-builder --win zip --x64
if errorlevel 1 goto :err
echo.
echo Done. Find the zip in the dist folder.
pause
exit /b 0
:err
echo.
echo BUILD FAILED. Check the messages above.
pause
exit /b 1
