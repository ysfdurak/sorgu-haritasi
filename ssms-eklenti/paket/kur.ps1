# Query Map for SSMS 18 / 19 / 20 - install:  powershell -ExecutionPolicy Bypass -File kur.ps1
#                                   remove:   powershell -ExecutionPolicy Bypass -File kur.ps1 -Kaldir
# Copies the QueryMap folder into the SSMS Extensions folder (needs administrator rights, SSMS closed). Nothing else is changed.
param([switch]$Kaldir, [string]$Ide)
$ErrorActionPreference = 'Stop'
$y = [Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()
if (-not $y.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
  $a = "-NoProfile -ExecutionPolicy Bypass -NoExit -File `"$PSCommandPath`""; if ($Kaldir) { $a += ' -Kaldir' }; if ($Ide) { $a += " -Ide `"$Ide`"" }
  Start-Process powershell -Verb RunAs -ArgumentList $a; return
}
if (Get-Process Ssms -ErrorAction SilentlyContinue) { Write-Host 'SSMS acik: kapatip yeniden calistirin. / SSMS is running: close it and run this again.' -ForegroundColor Yellow; return }
$ideler = if ($Ide) { @($Ide) } else { 20, 19, 18 | ForEach-Object { "${env:ProgramFiles(x86)}\Microsoft SQL Server Management Studio $_\Common7\IDE" } | Where-Object { Test-Path "$_\Ssms.exe" } }
if (-not $ideler) { Write-Host 'SSMS 18, 19 ya da 20 bulunamadi. / SSMS 18, 19 or 20 was not found.' -ForegroundColor Yellow; return }
foreach ($i in $ideler) {
  $h = "$i\Extensions\QueryMap"
  if (Test-Path $h) { Remove-Item -Recurse -Force $h }
  if (-not $Kaldir) { Copy-Item -Recurse "$PSScriptRoot\QueryMap" $h; Get-ChildItem -Recurse -File $h | Unblock-File }
  # SSMS bu dosyanin tarihi degisince eklenti listesini yeniden okur
  [IO.File]::WriteAllText("$i\Extensions\extensions.configurationchanged", '')
  Write-Host ("{0}: {1}" -f $(if ($Kaldir) { 'Kaldirildi / Removed' } else { 'Kuruldu / Installed' }), $h) -ForegroundColor Green
}
if (-not $Kaldir) { Write-Host 'SSMS''i acin: Araclar > Query Map (Sorgu Haritasi). / Open SSMS: Tools > Query Map.' }
