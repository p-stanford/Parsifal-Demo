param([string]$Command)

$root = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $root

function Invoke-PowerShellScript($Name) {
    # Open the action in its OWN window so output (URL, logs, prompts) is actually visible.
    # -NoExit keeps the window up after the script finishes (Update/Setup) so you can read it.
    # Single-string -ArgumentList + quoted path survives the spaces/parens in script names.
    Start-Process powershell -ArgumentList ('-NoProfile -ExecutionPolicy Bypass -NoExit -File "' + (Join-Path $root "$Name.ps1") + '"') | Out-Null
    return 0
}

function Invoke-BatchScript($Name) {
    # /k keeps the new window open after the .bat finishes so its output stays visible.
    Start-Process cmd -ArgumentList ('/k "' + (Join-Path $root "$Name.bat") + '"') | Out-Null
    return 0
}

function Invoke-DemoAction($Action) {
    switch ($Action.ToLowerInvariant()) {
        'start'  { return (Invoke-PowerShellScript 'Start Demo (Tunnel)') }
        'update' { return (Invoke-PowerShellScript 'Update Demo') }
        'stop'   { return (Invoke-BatchScript 'Stop Demo') }
        'setup'  { return (Invoke-PowerShellScript 'Setup Tunnel') }
        'dev'    { return (Invoke-BatchScript 'Start Dev Server') }
        'build'  { return (Invoke-BatchScript 'Build and Run') }
        default  { return -1 }
    }
}

function Show-Menu {
    Write-Host ''
    Write-Host '  Parsifal Demo -- what do you want to do?' -ForegroundColor Cyan
    Write-Host '   [1] Start demo + public tunnel   (share a link)' -ForegroundColor White
    Write-Host '   [2] Update -- push code changes into the running tunnel (rebuild + hot-swap, same URL)' -ForegroundColor White
    Write-Host '   [3] Stop everything' -ForegroundColor White
    Write-Host '   [4] Setup tunnel (one-time)' -ForegroundColor White
    Write-Host '   [5] Dev server (hot reload, local)' -ForegroundColor White
    Write-Host '   [6] Build & run locally (no tunnel)' -ForegroundColor White
    Write-Host '   [Q] Quit' -ForegroundColor White
    Write-Host ''
    Write-Host '  Tip: you can also run  Parsifal.bat <start|update|stop|setup|dev|build>' -ForegroundColor DarkGray
}

$recognized = @('start', 'update', 'stop', 'setup', 'dev', 'build')

# Direct subcommand dispatch
if ($Command) {
    if ($recognized -contains $Command.ToLowerInvariant()) {
        $code = Invoke-DemoAction $Command
        exit $code
    }
    Write-Host "Unrecognized command: $Command" -ForegroundColor Yellow
    Write-Host 'Falling back to the menu.' -ForegroundColor DarkGray
}

# Interactive menu loop
while ($true) {
    Show-Menu
    $choice = Read-Host '  Choice'
    $choice = $choice.Trim()

    if (-not $choice -or $choice -eq 'Q' -or $choice -eq 'q') {
        Write-Host 'Goodbye.' -ForegroundColor DarkGray
        exit 0
    }

    # Map number or word to action name
    $action = $null
    switch -Regex ($choice) {
        '^1$|^start$'  { $action = 'start' }
        '^2$|^update$' { $action = 'update' }
        '^3$|^stop$'   { $action = 'stop' }
        '^4$|^setup$'  { $action = 'setup' }
        '^5$|^dev$'    { $action = 'dev' }
        '^6$|^build$'  { $action = 'build' }
    }

    if (-not $action) {
        Write-Host 'Invalid choice. Please enter a number (1-6) or the command word.' -ForegroundColor Yellow
        continue
    }

    Invoke-DemoAction $action | Out-Null

    # Each action now opens its OWN window; this menu stays open so you can launch more
    # (e.g. Start, then later Update). Press Q to close this menu.
    Write-Host '  Launched in a new window -- this menu stays open. Pick another, or Q to quit.' -ForegroundColor DarkGray
}
