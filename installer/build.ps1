param([string]$Version = '0.1.0')
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
$Repo = Split-Path -Parent $PSScriptRoot
$Build = Join-Path $Repo 'release-build'
$Payload = Join-Path $Build 'payload'
$Output = Join-Path $Build 'output'
if (Test-Path -LiteralPath $Build) {
    Remove-Item -LiteralPath $Build -Recurse -Force
}
New-Item -ItemType Directory -Path $Build, $Payload, $Output -Force | Out-Null

# Package the current exact commit, not dirty workspace files or credentials.
$Commit = (git -C $Repo rev-parse HEAD).Trim()
if ($LASTEXITCODE -ne 0 -or $Commit -notmatch '^[a-f0-9]{40}$') { throw 'Cannot identify source commit.' }
$VersionFromPackage = (Get-Content -Raw -LiteralPath (Join-Path $Repo 'package.json') | ConvertFrom-Json).version
if ($VersionFromPackage -ne $Version) { throw "package.json version $VersionFromPackage does not match requested Setup version $Version." }
$SourceArchive = Join-Path $Build 'source.zip'
git -C $Repo archive --format=zip --output=$SourceArchive $Commit
if ($LASTEXITCODE -ne 0) { throw 'git archive failed.' }
Expand-Archive -LiteralPath $SourceArchive -DestinationPath $Payload
# CI and installer maintenance sources are not runtime inputs.
foreach ($Name in @('.github', 'installer')) {
    $Excluded = Join-Path $Payload $Name
    if (Test-Path -LiteralPath $Excluded) { Remove-Item -LiteralPath $Excluded -Recurse -Force }
}

# Official Windows x64 portable Node distribution and pinned integrity.
# Checksum source: https://nodejs.org/dist/v22.24.0/SHASUMS256.txt
$NodeVersion = '22.24.0'
$NodeSHA256 = '4263b6f719b291ceec663d4416100e745429f3981e76eb97d362409e635e3366'
$NodeZip = Join-Path $Build "node-v$NodeVersion-win-x64.zip"
Invoke-WebRequest -Uri "https://nodejs.org/dist/v$NodeVersion/node-v$NodeVersion-win-x64.zip" -OutFile $NodeZip
$Actual = (Get-FileHash -LiteralPath $NodeZip -Algorithm SHA256).Hash.ToLowerInvariant()
if ($Actual -ne $NodeSHA256) { throw "Unexpected Node.js archive checksum: $Actual" }
$RuntimeTemp = Join-Path $Build 'node-unpack'
Expand-Archive -LiteralPath $NodeZip -DestinationPath $RuntimeTemp
$RuntimeDir = Join-Path $Payload 'runtime'
New-Item -ItemType Directory -Path $RuntimeDir | Out-Null
Move-Item -LiteralPath (Join-Path $RuntimeTemp "node-v$NodeVersion-win-x64") -Destination (Join-Path $RuntimeDir 'node')
$BundledNode = Join-Path $RuntimeDir 'node\node.exe'
if (!(Test-Path -LiteralPath (Join-Path $RuntimeDir 'node\LICENSE'))) { throw 'Official Node.js archive license missing.' }
if (!(Test-Path -LiteralPath (Join-Path $RuntimeDir 'node\node_modules\npm\LICENSE'))) { throw 'Official npm license missing.' }
if ((& $BundledNode --version) -ne "v$NodeVersion" -or $LASTEXITCODE -ne 0) { throw 'Bundled Node failed the version check.' }
$Npm = Join-Path $RuntimeDir 'node\node_modules\npm\bin\npm-cli.js'
& $BundledNode $Npm --version
if ($LASTEXITCODE -ne 0) { throw 'Bundled npm failed.' }

# No extra system installers, AI models, or PATH modifications are included.
# Runtime licenses accompany the complete official Node distribution.
$Marker = Join-Path $Payload '.wallpaperdive-release'
@{ version = $Version; commit = $Commit; node = $NodeVersion } | ConvertTo-Json -Compress | Set-Content -LiteralPath $Marker -Encoding ascii

Push-Location (Join-Path $Repo 'launcher')
try {
    $env:CGO_ENABLED = '0'
    $env:GOOS = 'windows'
    $env:GOARCH = 'amd64'
    go build -trimpath -buildvcs=false -ldflags='-s -w -H windowsgui -buildid=' -o (Join-Path $Payload 'WallpaperdiveLauncher.exe') .
    if ($LASTEXITCODE -ne 0) { throw 'Launcher build failed.' }
} finally {
    Pop-Location
}

$ISCC = Join-Path ${env:ProgramFiles(x86)} 'Inno Setup 6\ISCC.exe'
if (!(Test-Path -LiteralPath $ISCC)) {
    choco install innosetup --version=6.7.1 --yes --no-progress
    if ($LASTEXITCODE -ne 0) { throw 'Inno Setup installation failed.' }
}
if (!(Test-Path -LiteralPath $ISCC)) { throw 'Cannot find Inno Setup compiler.' }
# Inno Setup 6.7.1 does not bundle Simplified Chinese. Use the matching upstream
# language file from the exact compiler source tag and verify its bytes.
# This is a build-only resource, not a runtime download or a system-wide change.
$ChineseMessages = Join-Path $Build 'ChineseSimplified.isl'
$ChineseSHA256 = '7d544b9bb1d142cfa11f2e5d3cc8abe2e55f8e066c5124e3772675aa236e1278'
Invoke-WebRequest -Uri 'https://raw.githubusercontent.com/jrsoftware/issrc/is-6_7_1/Files/Languages/Unofficial/ChineseSimplified.isl' -OutFile $ChineseMessages
$ActualChineseSHA256 = (Get-FileHash -LiteralPath $ChineseMessages -Algorithm SHA256).Hash.ToLowerInvariant()
if ($ActualChineseSHA256 -ne $ChineseSHA256) { throw "Unexpected Simplified Chinese language file checksum: $ActualChineseSHA256" }
& $ISCC "/DAppVersion=$Version" (Join-Path $PSScriptRoot 'Wallpaperdive.iss')
if ($LASTEXITCODE -ne 0) { throw 'Setup compile failed.' }
$Setup = Join-Path $Output 'Wallpaperdive-Setup.exe'
if (!(Test-Path -LiteralPath $Setup)) { throw 'Setup compiler produced no executable.' }
$Hash = (Get-FileHash -LiteralPath $Setup -Algorithm SHA256).Hash.ToLowerInvariant()
"$Hash  Wallpaperdive-Setup.exe" | Set-Content -LiteralPath (Join-Path $Output 'SHA256SUMS.txt') -Encoding ascii
Write-Host "Setup SHA256: $Hash"
Write-Host "Setup bytes: $((Get-Item -LiteralPath $Setup).Length)"
