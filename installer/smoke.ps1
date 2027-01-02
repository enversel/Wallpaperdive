$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
$Repo = Split-Path -Parent $PSScriptRoot
$Setup = Join-Path $Repo 'release-build\output\Wallpaperdive-Setup.exe'
$Smoke = Join-Path $env:RUNNER_TEMP "WD release smoke $PID"
$Target = Join-Path $Smoke 'Wallpaperdive'
$Data = Join-Path $Smoke 'private data'
$InstallLog = Join-Path $Smoke 'setup.log'
New-Item -ItemType Directory -Path $Smoke, $Data -Force | Out-Null
$Sentinel = Join-Path $Data 'preserve.txt'
Set-Content -LiteralPath $Sentinel -Value 'Do not remove this user data'
$env:WALLPAPERDIVE_HOME = $Data
$OriginalPath = $env:Path
$Server = $null
function Wait-Exit($Process, [int]$Seconds, [string]$Label) {
    if (!$Process.WaitForExit($Seconds * 1000)) {
        Start-Process -FilePath "$env:SystemRoot\System32\taskkill.exe" -ArgumentList '/F','/T','/PID',"$($Process.Id)" -Wait -WindowStyle Hidden
        throw "$Label timed out."
    }
    $Process.Refresh()
    if ($Process.ExitCode -ne 0) { throw "$Label exit code $($Process.ExitCode)." }
}
try {
    $Process = Start-Process -FilePath $Setup -ArgumentList @('/VERYSILENT','/SUPPRESSMSGBOXES','/NORESTART','/SP-','/LANG=chinese',"/DIR=`"$Target`"","/LOG=`"$InstallLog`"") -PassThru
    Wait-Exit $Process 180 'Setup'
    if (!(Select-String -LiteralPath $InstallLog -SimpleMatch 'Wallpaperdive Setup language: chinese' -Quiet)) { throw 'Simplified Chinese setup language was not selected.' }
    $Exe = Join-Path $Target 'WallpaperdiveLauncher.exe'
    $Node = Join-Path $Target 'runtime\node\node.exe'
    if (!(Test-Path -LiteralPath $Exe) -or !(Test-Path -LiteralPath $Node) -or !(Test-Path -LiteralPath (Join-Path $Target '.wallpaperdive-release'))) { throw 'Installer missing expected application files.' }
    if (Test-Path -LiteralPath (Join-Path $Target '.git')) { throw 'Release installer unexpectedly included a Git repository.' }

    # Emulate a new PC: no system Node, npm, or Git in PATH.
    $env:Path = "$env:SystemRoot\System32;$env:SystemRoot;$env:SystemRoot\System32\WindowsPowerShell\v1.0"
    $Process = Start-Process -FilePath $Exe -ArgumentList '--smoke-test' -WorkingDirectory $Target -PassThru
    Wait-Exit $Process 30 'Installed launcher GUI'
    $PrepareOut = Join-Path $Smoke 'prepare.log'
    $PrepareErr = Join-Path $Smoke 'prepare-errors.log'
    $Process = Start-Process -FilePath $Exe -ArgumentList '--release-smoke-test' -WorkingDirectory $Target -RedirectStandardOutput $PrepareOut -RedirectStandardError $PrepareErr -PassThru
    try { Wait-Exit $Process 720 'Installed launcher dependency installation and build' } finally {
        Get-Content -LiteralPath $PrepareOut -ErrorAction SilentlyContinue
        Get-Content -LiteralPath $PrepareErr -ErrorAction SilentlyContinue
    }
    $Stamp = Join-Path $Target 'node_modules\.wallpaperdive-launcher-lock'
    if (!(Test-Path -LiteralPath $Stamp) -or !(Test-Path -LiteralPath (Join-Path $Target 'dist\runtime.js'))) { throw 'First-run dependency/build outputs missing.' }

    # Run installed batch file with its real cwd, which resolves bundled npm.
    $Listener = [System.Net.Sockets.TcpListener]::new([System.Net.IPAddress]::Loopback, 0)
    $Listener.Start()
    $env:PORT = "$($Listener.LocalEndpoint.Port)"
    $Listener.Stop()
    $ServerStdout = Join-Path $Smoke 'server.log'
    $ServerErr = Join-Path $Smoke 'server-errors.log'
    $Server = Start-Process -FilePath "$env:SystemRoot\System32\cmd.exe" -ArgumentList '/d','/c','start.bat' -WorkingDirectory $Target -RedirectStandardOutput $ServerStdout -RedirectStandardError $ServerErr -PassThru
    $Ready = $false
    for ($i = 0; $i -lt 60; $i++) {
        try {
            $Response = Invoke-WebRequest -Uri "http://127.0.0.1:$env:PORT/" -TimeoutSec 2 -UseBasicParsing
            if ($Response.StatusCode -eq 200 -and $Response.Content.Contains('name="session"') -and $Response.Content.Contains('Wallpaperdive')) { $Ready = $true; break }
        } catch {}
        if ($Server.HasExited) { break }
        Start-Sleep -Seconds 1
    }
    if (!$Ready) { throw 'Installed server did not return the Wallpaperdive studio.' }
    Write-Host "Installed server returned HTTP 200 on isolated loopback; using bundled runtime and path with spaces."

    # A second setup must not overwrite the in-use bundled Node executable,
    # even when the GUI launcher itself has already exited.
    $Before = Get-FileHash -LiteralPath (Join-Path $Target '.wallpaperdive-release')
    $Reinstall = Start-Process -FilePath $Setup -ArgumentList @('/VERYSILENT','/SUPPRESSMSGBOXES','/NORESTART','/SP-',"/DIR=`"$Target`"") -PassThru
    if (!$Reinstall.WaitForExit(60000)) { $Reinstall.Kill(); throw 'Running server install rejection timed out.' }
    $Reinstall.Refresh()
    if ($Reinstall.ExitCode -eq 0 -or (Get-FileHash -LiteralPath (Join-Path $Target '.wallpaperdive-release')).Hash -ne $Before.Hash) { throw 'Installer did not protect the running server.' }
    $Response = Invoke-WebRequest -Uri "http://127.0.0.1:$env:PORT/" -TimeoutSec 5 -UseBasicParsing
    if ($Response.StatusCode -ne 200) { throw 'Running server was disrupted by an installer attempt.' }

    # Check model-manager entry point without installing/downloading any model.
    Push-Location $Target
    try {
        $env:WALLPAPERDIVE_ENGINES_DIR = Join-Path $Data 'Engines'
        $CatalogJson = & $Node (Join-Path $Target 'scripts\segmentation-engine.mjs') list
        if ($LASTEXITCODE -ne 0) { throw 'Engine catalog failed.' }
        $Catalog = $CatalogJson | ConvertFrom-Json
        if (!$Catalog.engines -or $Catalog.engines.Count -lt 1) { throw 'Engine catalog was empty.' }
    } finally { Pop-Location }
} finally {
    $env:Path = $OriginalPath
    if ($null -ne $Server) {
        if (!$Server.HasExited) { & "$env:SystemRoot\System32\taskkill.exe" /F /T /PID $Server.Id | Out-Host }
        Get-Content -LiteralPath $ServerStdout -ErrorAction SilentlyContinue
        Get-Content -LiteralPath $ServerErr -ErrorAction SilentlyContinue
    }
    Get-Content -LiteralPath $InstallLog -ErrorAction SilentlyContinue | Select-Object -Last 8
}
# A non-empty unmanaged dir must be refused without changing contents.
$Unmanaged = Join-Path $Smoke 'unmanaged'
New-Item -ItemType Directory -Path $Unmanaged | Out-Null
$UnmanagedFile = Join-Path $Unmanaged 'keep.txt'
Set-Content -LiteralPath $UnmanagedFile -Value 'keep'
$Process = Start-Process -FilePath $Setup -ArgumentList @('/VERYSILENT','/SUPPRESSMSGBOXES','/NORESTART','/SP-',"/DIR=`"$Unmanaged`"") -PassThru
if (!$Process.WaitForExit(60000)) { $Process.Kill(); throw 'Unsafe directory rejection timed out.' }
$Process.Refresh()
if ($Process.ExitCode -eq 0 -or (Get-Content -LiteralPath $UnmanagedFile) -ne 'keep' -or (Test-Path -LiteralPath (Join-Path $Unmanaged 'WallpaperdiveLauncher.exe'))) { throw 'Unsafe existing directory was modified.' }

$Custom = Join-Path $Smoke 'empty custom model location'
New-Item -ItemType Directory -Path $Custom | Out-Null
$env:WALLPAPERDIVE_ENGINES_DIR = $Custom
$Process = Start-Process -FilePath $Setup -ArgumentList @('/VERYSILENT','/SUPPRESSMSGBOXES','/NORESTART','/SP-',"/DIR=`"$Custom`"") -PassThru
if (!$Process.WaitForExit(60000)) { $Process.Kill(); throw 'Custom model directory rejection timed out.' }
$Process.Refresh()
if ($Process.ExitCode -eq 0 -or (Test-Path -LiteralPath (Join-Path $Custom 'WallpaperdiveLauncher.exe'))) { throw 'Custom model directory was modified.' }
$env:WALLPAPERDIVE_ENGINES_DIR = Join-Path $Data 'Engines'
$Uninstall = Join-Path $Target 'unins000.exe'
$Process = Start-Process -FilePath $Uninstall -ArgumentList @('/VERYSILENT','/SUPPRESSMSGBOXES','/NORESTART') -PassThru
Wait-Exit $Process 180 'Uninstall'
if (Test-Path -LiteralPath (Join-Path $Target 'WallpaperdiveLauncher.exe')) { throw 'Launcher remained after uninstallation.' }
if ((Get-Content -LiteralPath $Sentinel) -ne 'Do not remove this user data') { throw 'User data sentinel changed.' }
Write-Host 'Setup, launch, unmanaged directory protection, uninstall and user-data preservation verified.'
