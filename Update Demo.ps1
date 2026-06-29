$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $root
$port = 8647

Write-Host 'Rebuilding Parsifal Demo (production)...' -ForegroundColor Cyan
& npm run build
if ($LASTEXITCODE -ne 0) {
    Write-Host ''
    Write-Host 'BUILD FAILED -- live demo left running on the OLD code. Nothing was restarted.' -ForegroundColor Red
    exit 1
}

# Restart ONLY the :8647 BFF. Never touch cloudflared (would change a quick-tunnel URL) or the :8642 gateway.
Write-Host 'Swapping in the new server on :8647 (tunnel + gateway untouched)...' -ForegroundColor Cyan
Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue |
    ForEach-Object { Stop-Process -Id $_.OwningProcess -Force -ErrorAction SilentlyContinue }
Start-Sleep -Seconds 1

$log = Join-Path $env:TEMP 'parsifal-server.log'
$env:PORT = "$port"
Start-Process -FilePath 'node' `
    -ArgumentList '--env-file-if-exists=.env.local','dist\server\index.js' `
    -WorkingDirectory $root -WindowStyle Hidden `
    -RedirectStandardOutput $log -RedirectStandardError "$log.err" | Out-Null
Start-Sleep -Seconds 2

$listening = Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue
if (-not $listening) {
    Write-Host "ERROR: server did not come up on :$port. Check $log.err" -ForegroundColor Red
    exit 1
}

# Resolve the public URL WITHOUT restarting the tunnel.
$cfg = Join-Path $env:USERPROFILE '.cloudflared\config.yml'
$url = $null
if ((Test-Path $cfg) -and ((Get-Content $cfg -Raw) -match 'parsifal-demo')) {
    $m = [regex]::Match((Get-Content $cfg -Raw), 'hostname:\s*(\S+)')
    if ($m.Success) { $url = 'https://' + $m.Groups[1].Value }
} else {
    $files = @((Join-Path $env:TEMP 'parsifal-cloudflared.out.log'), (Join-Path $env:TEMP 'parsifal-cloudflared.err.log')) | Where-Object { Test-Path $_ }
    if ($files) {
        $qlog = ($files | ForEach-Object { Get-Content $_ -Raw -ErrorAction SilentlyContinue }) -join ''
        $m = [regex]::Match($qlog, 'https://[a-z0-9-]+\.trycloudflare\.com')
        if ($m.Success) { $url = $m.Value }
    }
}

$tunnel = Get-Process cloudflared -ErrorAction SilentlyContinue
Write-Host ''
Write-Host '=================================================' -ForegroundColor Green
Write-Host '  UPDATED -- new code is live on the same tunnel' -ForegroundColor Green
Write-Host '=================================================' -ForegroundColor Green
if ($url) { Write-Host "Open / share:  $url" -ForegroundColor Cyan }
if (-not $tunnel) {
    Write-Host 'NOTE: no cloudflared tunnel is running -- run "Start Demo (Tunnel)" to expose it publicly.' -ForegroundColor Yellow
}
Write-Host 'Viewers: hard-refresh (Ctrl+Shift+R) to drop the cached page.' -ForegroundColor DarkGray
Write-Host "Server log: $log" -ForegroundColor DarkGray
