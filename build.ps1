# Builds dist\PhoneRemote_<version>.zip, which unpacks into a folder for Jellyfin's plugins directory.
param([string]$Dotnet = 'dotnet')
$ErrorActionPreference = 'Stop'
$name = 'Jellyfin.Plugin.PhoneRemote'
$project = Join-Path $PSScriptRoot "$name\$name.csproj"
$version = ([xml](Get-Content $project)).Project.PropertyGroup.Version
$dist = Join-Path $PSScriptRoot 'dist'
$folder = Join-Path $dist "PhoneRemote_$version"
& $Dotnet build $project -c Release --nologo
if ($LASTEXITCODE) { exit $LASTEXITCODE }
if (Test-Path $dist) { Remove-Item $dist -Recurse -Force }
New-Item -ItemType Directory $folder | Out-Null
Copy-Item (Join-Path $PSScriptRoot "$name\bin\Release\net9.0\$name.dll") $folder
Compress-Archive $folder "$folder.zip"
Write-Host "Built $folder.zip"
