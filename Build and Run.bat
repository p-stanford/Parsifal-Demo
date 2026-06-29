@echo off
setlocal
cd /d "%~dp0"

echo Building Parsifal Demo (production)...
call npm run build
if errorlevel 1 (
  echo.
  echo Build failed. Aborting.
  exit /b 1
)

rem --- Restart: stop any server already listening on :8647 ---
for /f "tokens=5" %%p in ('netstat -aon ^| findstr ":8647 " ^| findstr "LISTENING" 2^>nul') do (
    taskkill /F /PID %%p >nul 2>&1
)

set "PORT=8647"
echo.
echo Starting Parsifal server on :8647...
node --env-file-if-exists=.env.local dist\server\index.js
