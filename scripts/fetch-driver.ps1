# CI: puts the latest OmenWinDrv release into driver/, so the Windows installer
# carries a copy. Without a reachable release the app is still built, and its
# Install button downloads the driver instead. A bad checksum fails the build.
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot
$download = Join-Path ([IO.Path]::GetTempPath()) ('omen-driver-' + [guid]::NewGuid())

gh release download --repo OmenLinux/OmenWinDrv --pattern 'OmenWinDrv-*.zip*' --dir $download
if ($LASTEXITCODE -ne 0) {
    Write-Host '::warning::No OmenWinDrv release could be downloaded; building without the driver.'
    exit 0
}

$zip = Get-ChildItem $download -Filter '*.zip' | Select-Object -First 1
$expected = ((Get-Content -LiteralPath "$($zip.FullName).sha256" -Raw) -split '\s+')[0]
if ((Get-FileHash -LiteralPath $zip.FullName -Algorithm SHA256).Hash -ne $expected) {
    throw "$($zip.Name) does not match its checksum."
}
$target = Join-Path $root 'driver'
if (Test-Path $target) { Remove-Item $target -Recurse -Force }
Expand-Archive -LiteralPath $zip.FullName $target
Remove-Item $download -Recurse -Force
Write-Host "Bundling $($zip.Name)"
exit 0
