$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $root

$exe     = Join-Path $root 'cloudflared.exe'
$envFile = Join-Path $root '.env.local'
$port    = 8647
$logOut  = Join-Path $env:TEMP 'parsifal-cloudflared.out.log'
$logErr  = Join-Path $env:TEMP 'parsifal-cloudflared.err.log'

if (-not (Test-Path $exe))     { Write-Host "ERROR: cloudflared.exe not found at $exe" -ForegroundColor Red; exit 1 }
if (-not (Test-Path $envFile)) { Write-Host "ERROR: .env.local not found at $envFile" -ForegroundColor Red; exit 1 }

$proc = $null
$server = $null
$wireEnv = $true

Write-Host 'Stopping any existing cloudflared tunnel and :8647 server...' -ForegroundColor DarkGray
Get-Process cloudflared -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue | ForEach-Object { Stop-Process -Id $_.OwningProcess -Force -ErrorAction SilentlyContinue }
Start-Sleep -Seconds 1

try {
    $cfg = Join-Path $env:USERPROFILE '.cloudflared\config.yml'
    $named = (Test-Path $cfg) -and ((Get-Content $cfg -Raw) -match 'parsifal-demo')
    if ($named) {
        $cfgText = Get-Content $cfg -Raw
        $m = [regex]::Match($cfgText, 'hostname:\s*(\S+)')
        if (-not $m.Success) { Write-Host 'ERROR: named tunnel config has no hostname.' -ForegroundColor Red; exit 1 }
        $url = 'https://' + $m.Groups[1].Value
        $wireEnv = $false
        $proc = Start-Process -FilePath $exe -ArgumentList @('tunnel','run','parsifal-demo') -PassThru -WindowStyle Hidden
    }
    else {
        # quick tunnel
        foreach ($f in @($logOut, $logErr)) { if (Test-Path $f) { Remove-Item $f -Force } }
        Write-Host "Starting Cloudflare quick tunnel for http://localhost:$port ..." -ForegroundColor Cyan
        $proc = Start-Process -FilePath $exe -ArgumentList @('tunnel','--url',"http://localhost:$port") -RedirectStandardOutput $logOut -RedirectStandardError $logErr -PassThru -WindowStyle Hidden
        $url = $null
        for ($i = 0; $i -lt 40; $i++) {
            Start-Sleep -Seconds 1
            $content = ''
            if (Test-Path $logOut) { $content += (Get-Content $logOut -Raw -ErrorAction SilentlyContinue) }
            if (Test-Path $logErr) { $content += (Get-Content $logErr -Raw -ErrorAction SilentlyContinue) }
            $m = [regex]::Match($content, 'https://[a-z0-9-]+\.trycloudflare\.com')
            if ($m.Success) { $url = $m.Value; break }
            if ($proc.HasExited) { Write-Host "ERROR: cloudflared exited early. See $logErr" -ForegroundColor Red; exit 1 }
        }
        if (-not $url) { Write-Host "ERROR: timed out waiting for tunnel URL. See $logErr" -ForegroundColor Red; exit 1 }
    }
    $callback = "$url/api/auth/microsoft/callback"

    if ($wireEnv) {
        $lines = Get-Content $envFile
        $hasFront = $false; $hasRedir = $false
        $outLines = foreach ($line in $lines) {
            if     ($line -match '^\s*FRONTEND_URL\s*=')          { $hasFront = $true; "FRONTEND_URL=$url" }
            elseif ($line -match '^\s*MICROSOFT_REDIRECT_URI\s*=') { $hasRedir = $true; "MICROSOFT_REDIRECT_URI=$callback" }
            else { $line }
        }
        if (-not $hasFront) { $outLines += "FRONTEND_URL=$url" }
        if (-not $hasRedir) { $outLines += "MICROSOFT_REDIRECT_URI=$callback" }
        [System.IO.File]::WriteAllLines($envFile, $outLines, (New-Object System.Text.UTF8Encoding($false)))
    }

    if (-not (Test-Path (Join-Path $root 'dist\server\index.js'))) {
        Write-Host 'Building (dist missing, first run)...' -ForegroundColor Cyan
        & node scripts/build-server.mjs
        if ($LASTEXITCODE -ne 0) { Write-Host 'Server build failed.' -ForegroundColor Red; exit 1 }
        & npx vite build
        if ($LASTEXITCODE -ne 0) { Write-Host 'Client build failed.' -ForegroundColor Red; exit 1 }
    }
    $env:PORT = "$port"   # bind the server to the same port the tunnel forwards to (8647), not the 8648 default
    $srvLog = Join-Path $env:TEMP 'parsifal-server.out.log'
    foreach ($f in @($srvLog, "$srvLog.err")) { if (Test-Path $f) { Remove-Item $f -Force -ErrorAction SilentlyContinue } }
    Write-Host 'Starting Parsifal server on :8647...' -ForegroundColor Cyan
    # Run the server HIDDEN (no popup window) with output to a log, so the ONLY window the
    # user sees is THIS one -- otherwise the server window buries the tunnel URL printed below.
    $server = Start-Process -FilePath 'node' -ArgumentList '--env-file-if-exists=.env.local','dist\server\index.js' -WorkingDirectory $root -WindowStyle Hidden -RedirectStandardOutput $srvLog -RedirectStandardError "$srvLog.err" -PassThru
    Start-Sleep -Seconds 2

    Write-Host ''
    if ($wireEnv) {
        Write-Host '=================================================' -ForegroundColor Green
        Write-Host '  AZURE REDIRECT URI (quick tunnel - temporary)' -ForegroundColor Yellow
        Write-Host '=================================================' -ForegroundColor Green
        Write-Host ''
        Write-Host 'PASTE THIS INTO AZURE (App registrations > your app > Authentication > Web > Redirect URIs > Add URI, then Save):' -ForegroundColor Yellow
        Write-Host ''
        Write-Host "    $callback" -ForegroundColor Yellow
        Write-Host ''
        Write-Host 'This window must stay open for the tunnel to work.' -ForegroundColor Green
        Write-Host 'Open the app at:' -ForegroundColor Cyan
        Write-Host "    $url" -ForegroundColor Cyan
        Write-Host '.env.local was updated with FRONTEND_URL and MICROSOFT_REDIRECT_URI.' -ForegroundColor DarkGray
        Write-Host 'KEEP THIS WINDOW OPEN -- closing it stops the tunnel AND the server.' -ForegroundColor Green
        Write-Host '=================================================' -ForegroundColor Green
    }
    else {
        Write-Host '=================================================' -ForegroundColor Green
        Write-Host '  STABLE NAMED TUNNEL ACTIVE' -ForegroundColor Cyan
        Write-Host '=================================================' -ForegroundColor Green
        Write-Host ''
        Write-Host "Open the app at:  $url" -ForegroundColor Cyan
        Write-Host 'Azure redirect URI is already wired in .env.local.' -ForegroundColor DarkGray
        Write-Host 'KEEP THIS WINDOW OPEN -- closing it stops the tunnel AND the server.' -ForegroundColor Green
        Write-Host '=================================================' -ForegroundColor Green
    }

    Write-Host ''
    Write-Host "Server log: $srvLog (server runs hidden -- this window is the tunnel)" -ForegroundColor DarkGray
    Write-Host 'Running. Press Ctrl+C or close this window to stop the demo.' -ForegroundColor DarkGray
    Wait-Process -Id $proc.Id
}
finally {
    if ($server -and -not $server.HasExited) { Stop-Process -Id $server.Id -Force -ErrorAction SilentlyContinue }
    if ($proc -and -not $proc.HasExited)     { Stop-Process -Id $proc.Id -Force -ErrorAction SilentlyContinue }
    Write-Host 'Demo stopped (tunnel + server).' -ForegroundColor DarkGray
}
