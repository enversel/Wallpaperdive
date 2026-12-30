@echo off
setlocal
cd /d "%~dp0"
if exist ".wallpaperdive-release" (
  if not exist "runtime\node\node.exe" goto runtime_missing
  set "PATH=%~dp0runtime\node;%PATH%"
)
if not exist node_modules\tsx goto setup
if not exist dist\runtime.js goto setup
call npm start -- --open
pause
exit /b
:setup
echo First run: open WallpaperdiveLauncher.exe and select Run, or install Node.js 22.17+ and run "npm ci" and "npm run build" in a development checkout.
pause
exit /b 1
:runtime_missing
echo Bundled runtime is missing. Please reinstall from the official Wallpaperdive Setup.
pause
exit /b 1
