@echo off
cd /d "%~dp0"

echo Stopping Parsifal Demo...

rem --- Node server (port 8647) ---
for /f "tokens=5" %%p in ('netstat -aon ^| findstr ":8647 " ^| findstr "LISTENING" 2^>nul') do (
    taskkill /F /PID %%p >nul 2>&1
)
taskkill /F /IM node.exe /FI "WINDOWTITLE eq Parsifal*" >nul 2>&1

rem --- Cloudflare tunnel ---
taskkill /F /IM cloudflared.exe >nul 2>&1

rem --- Parsifal gateway (port 8642) ---
for /f "tokens=5" %%p in ('netstat -aon ^| findstr ":8642 " ^| findstr "LISTENING" 2^>nul') do (
    taskkill /F /PID %%p >nul 2>&1
)

echo Done. All services stopped.
