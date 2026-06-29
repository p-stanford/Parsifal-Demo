$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $root

$exe     = Join-Path $root 'cloudflared.exe'
$envFile = Join-Path $root '.env.local'
$cfgDir  = Join-Path $env:USERPROFILE '.cloudflared'
$tunnelName = 'parsifal-demo'
$defaultHostname = 'demo.parsifalcorp.com'
$localService = 'http://localhost:8647'

function Stop-Fail {
    param([string]$Message)
    Write-Host "ERROR: $Message" -ForegroundColor Red
    exit 1
}

# 1. Verify cloudflared.exe
if (-not (Test-Path $exe)) { Stop-Fail "cloudflared.exe not found at $exe" }
Write-Host "Found cloudflared.exe at $exe" -ForegroundColor Green

# 2. Ensure cloudflared config directory exists
if (-not (Test-Path $cfgDir)) {
    New-Item -ItemType Directory -Force -Path $cfgDir | Out-Null
    Write-Host "Created cloudflared config directory: $cfgDir" -ForegroundColor Cyan
}

# 3. Cloudflare login certificate
$cert = Join-Path $cfgDir 'cert.pem'
if (-not (Test-Path $cert)) {
    Write-Host ""
    Write-Host "Cloudflare authorization required." -ForegroundColor Cyan
    Write-Host "A browser window will open. Please log in and select the zone that contains your domain." -ForegroundColor Yellow
    Write-Host "(The chosen domain must already be a DNS zone in your Cloudflare account.)" -ForegroundColor DarkGray
    Write-Host ""
    & $exe tunnel login 2>&1
    if (-not (Test-Path $cert)) {
        Stop-Fail @"
Cloudflare login did not complete or cert.pem was not written.
The domain you intend to use ($defaultHostname by default) must be a DNS zone
on your Cloudflare account (the Free plan is sufficient). Re-run this script.
"@
    }
    Write-Host "Cloudflare login certificate saved." -ForegroundColor Green
}
else {
    Write-Host "Cloudflare login certificate already present." -ForegroundColor Green
}

# 4. Prompt for public hostname
$inputHostname = Read-Host "Public hostname for the demo [default: $defaultHostname]"
$hostname = if ([string]::IsNullOrWhiteSpace($inputHostname)) { $defaultHostname } else { $inputHostname.Trim() }
Write-Host "Using public hostname: $hostname" -ForegroundColor Cyan

# 5. Resolve or create the named tunnel
Write-Host "Resolving Cloudflare tunnel '$tunnelName'..." -ForegroundColor Cyan
$uuid = $null
$listOut = (& $exe tunnel list 2>&1 | Out-String)
$m = [regex]::Match($listOut, "([0-9a-fA-F]{8}-(?:[0-9a-fA-F]{4}-){3}[0-9a-fA-F]{12})\s+$([regex]::Escape($tunnelName))")
if ($m.Success) {
    $uuid = $m.Groups[1].Value
    Write-Host "Found existing tunnel '$tunnelName' with id $uuid" -ForegroundColor Green
}
else {
    Write-Host "Creating new tunnel '$tunnelName'..." -ForegroundColor Cyan
    $createOut = (& $exe tunnel create $tunnelName 2>&1 | Out-String)
    Write-Host $createOut -ForegroundColor DarkGray

    $m = [regex]::Match($createOut, 'Created tunnel\s+' + [regex]::Escape($tunnelName) + '\s+with id\s+([0-9a-fA-F]{8}-(?:[0-9a-fA-F]{4}-){3}[0-9a-fA-F]{12})')
    if ($m.Success) {
        $uuid = $m.Groups[1].Value
    }
    else {
        # Fallback: newest JSON credential file created in the config directory
        $newest = Get-ChildItem -Path $cfgDir -Filter '*.json' -File -ErrorAction SilentlyContinue |
                  Sort-Object LastWriteTime -Descending |
                  Select-Object -First 1
        if ($newest) { $uuid = [System.IO.Path]::GetFileNameWithoutExtension($newest.Name) }
    }

    if (-not $uuid) { Stop-Fail "Could not determine tunnel UUID after running 'cloudflared tunnel create'." }
    Write-Host "Created tunnel '$tunnelName' with id $uuid" -ForegroundColor Green
}

$credFile = Join-Path $cfgDir "$uuid.json"
if (-not (Test-Path $credFile)) { Stop-Fail "Tunnel credentials file not found: $credFile" }
Write-Host "Tunnel credentials file: $credFile" -ForegroundColor Green

# 6. Route DNS for the tunnel
Write-Host "Adding DNS route $hostname -> $tunnelName..." -ForegroundColor Cyan
$routeOut = (& $exe tunnel route dns $tunnelName $hostname 2>&1 | Out-String)
$routeExit = $LASTEXITCODE
Write-Host $routeOut -ForegroundColor DarkGray

if ($routeExit -ne 0) {
    if ($routeOut -match '(?i)already exists') {
        Write-Host "DNS record already exists; continuing." -ForegroundColor Yellow
    }
    else {
        Stop-Fail @"
Could not create DNS route for $hostname.
The domain '$hostname' must be a DNS zone on this Cloudflare account (Free plan is OK).
Run 'cloudflared tunnel login' again or check that the domain's zone is active.
"@
    }
}

# 7. Write cloudflared config.yml
Write-Host "Writing cloudflared config: $cfgDir\config.yml" -ForegroundColor Cyan
$configLines = @(
    '# Parsifal Demo named tunnel (parsifal-demo)'
    "tunnel: $uuid"
    "credentials-file: $credFile"
    'ingress:'
    "    - hostname: $hostname"
    "      service: $localService"
    '    - service: http_status:404'
)
[System.IO.File]::WriteAllLines((Join-Path $cfgDir 'config.yml'), $configLines, (New-Object System.Text.UTF8Encoding($false)))

# 8. Wire .env.local
if (-not (Test-Path $envFile)) { Stop-Fail ".env.local not found at $envFile" }
Write-Host "Updating $envFile" -ForegroundColor Cyan

$frontendUrl = "https://$hostname"
$callbackUri = "https://$hostname/api/auth/microsoft/callback"

$lines = Get-Content $envFile
$hasFront = $false
$hasRedir = $false
$out = foreach ($line in $lines) {
    if     ($line -match '^\s*FRONTEND_URL\s*=')          { $hasFront = $true; "FRONTEND_URL=$frontendUrl" }
    elseif ($line -match '^\s*MICROSOFT_REDIRECT_URI\s*=') { $hasRedir = $true; "MICROSOFT_REDIRECT_URI=$callbackUri" }
    else { $line }
}
if (-not $hasFront) { $out += "FRONTEND_URL=$frontendUrl" }
if (-not $hasRedir) { $out += "MICROSOFT_REDIRECT_URI=$callbackUri" }

[System.IO.File]::WriteAllLines($envFile, $out, (New-Object System.Text.UTF8Encoding($false)))

# 9. Final summary
Write-Host ""
Write-Host "============================================================" -ForegroundColor Green
Write-Host "  NAMED TUNNEL CONFIGURED: $frontendUrl" -ForegroundColor Green
Write-Host "============================================================" -ForegroundColor Green
Write-Host ""
Write-Host "  .env.local updated:" -ForegroundColor Cyan
Write-Host "    FRONTEND_URL=$frontendUrl"
Write-Host "    MICROSOFT_REDIRECT_URI=$callbackUri"
Write-Host ""
Write-Host "  ONE-TIME AZURE ACTION (never repeat on restarts):" -ForegroundColor Yellow
Write-Host "  In Entra admin center > App registrations > your app >" -ForegroundColor Yellow
Write-Host "  Authentication > Web > Redirect URIs, add this EXACT URI:" -ForegroundColor Yellow
Write-Host ""
Write-Host "    $callbackUri" -ForegroundColor Yellow
Write-Host ""
Write-Host "  NEXT STEPS:" -ForegroundColor Cyan
Write-Host "    1. Run 'Start Demo (Tunnel).bat' - it auto-detects this named tunnel,"
Write-Host "       starts it, and (re)starts the server with the new config."
Write-Host ""
Write-Host "  The tunnel hostname is now permanent. No further Azure changes"
Write-Host "  are needed when you restart the tunnel or the server."
Write-Host "============================================================" -ForegroundColor Green
Write-Host ""
