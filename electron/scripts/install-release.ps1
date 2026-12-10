#Requires -RunAsAdministrator
# Installs a downloaded OmenWinDrv release. The zip sits where any program of the
# user can change it, so it is copied to an administrators-only folder first and
# checked there.
param(
    [Parameter(Mandatory)][string]$Zip,
    [Parameter(Mandatory)][ValidatePattern('^[0-9a-fA-F]{64}$')][string]$Sha256
)

$ErrorActionPreference = 'Stop'
$work = Join-Path $env:ProgramFiles ('OmenWinDrv-setup-' + [guid]::NewGuid())
$code = 1
try {
    New-Item -ItemType Directory $work | Out-Null
    $copy = Join-Path $work 'driver.zip'
    Copy-Item -LiteralPath $Zip $copy
    if ((Get-FileHash -LiteralPath $copy -Algorithm SHA256).Hash -ne $Sha256) {
        throw 'The download does not match its checksum.'
    }
    $files = Join-Path $work 'files'
    Expand-Archive -LiteralPath $copy $files
    $global:LASTEXITCODE = 0
    & (Join-Path $files 'install.ps1') -PauseOnError
    $code = $global:LASTEXITCODE
} catch {
    Write-Host "Installation failed: $_" -ForegroundColor Red
    Read-Host 'Press Enter to close' | Out-Null
} finally {
    Remove-Item -LiteralPath $work -Recurse -Force -ErrorAction SilentlyContinue
}
exit $code
