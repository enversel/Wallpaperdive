@echo off
setlocal
cd /d "%~dp0"
if not exist node_modules\tsx goto setup
if not exist dist\runtime.js goto setup
call npm start -- --open
pause
exit /b
:setup
echo First run: install Node.js 22.17+ and run "npm ci" and "npm run build" in this folder.
pause
