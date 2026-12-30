# Windows'ta: pwsh ssms-eklenti/derle.ps1 [-Cikti klasör]. Önce panel (node ssms-eklenti/panel-derle.mjs).
#   SSMS 21/22 → query-map-<sürüm>-ssms22.vsix · SSMS 18/19/20 → query-map-<sürüm>-ssms18-20.zip (QueryMap klasörü + kurulum)
param([string]$Cikti = "$PSScriptRoot\bin\paket")
$ErrorActionPreference = 'Stop'
$k = $PSScriptRoot; $s = ([xml](Get-Content -Raw -Encoding UTF8 "$k\source.extension.vsixmanifest")).PackageManifest.Metadata.Identity.Version
if (Test-Path $Cikti) { Remove-Item -Recurse -Force $Cikti }; New-Item -ItemType Directory -Force $Cikti | Out-Null
foreach ($v in '22', '18') { dotnet build "$k\QueryMap.Ssms.csproj" -c Release -p:Ssms=$v -v:minimal -nologo; if ($LASTEXITCODE) { throw "Derleme başarısız: SSMS $v" } }
dotnet list "$k\QueryMap.Ssms.csproj" package --include-transitive -p:Ssms=18 2>$null | Select-String 'CoreUtility|VisualStudio.Text|VisualStudio.Editor|Shell.15|ComponentModelHost'
# SSMS 18'in kabuğu 15.x: daha yeni Visual Studio derlemesine başvuran eklenti açılır ama çalışmaz
Add-Type -AssemblyName System.Reflection.Metadata
$a = [IO.File]::OpenRead("$k\bin\18\QueryMap.Ssms.dll"); $pe = [Reflection.PortableExecutable.PEReader]::new($a); $md = [Reflection.Metadata.PEReaderExtensions]::GetMetadataReader($pe)
$yeni = foreach ($h in $md.AssemblyReferences) { $r = $md.GetAssemblyReference($h); $n = $md.GetString($r.Name); "  $n $($r.Version)" | Out-Host; if ($n -like 'Microsoft.VisualStudio.*' -and $r.Version.Major -gt 15) { "$n $($r.Version)" } }
$a.Dispose(); if ($yeni) { throw "SSMS 18'de olmayan başvuru: $($yeni -join ', ')" }
$vsix = @(Get-ChildItem "$k\bin\22" -Recurse -Filter *.vsix); if ($vsix.Count -ne 1) { throw "vsix sayısı: $($vsix.Count)" }
Copy-Item $vsix[0].FullName "$Cikti\query-map-$s-ssms22.vsix"
$p = "$Cikti\query-map-ssms18-20"; $q = "$p\QueryMap"; New-Item -ItemType Directory -Force $q | Out-Null
Copy-Item -Recurse "$k\bin\18\*" $q -Exclude *.pdb, *.xml, *.config
# 32 bit VS 2017 kabuğu için bildirim: derlenmiş .pkgdef'i gösterir
$x = Get-Content -Raw -Encoding UTF8 "$k\source.extension.vsixmanifest"
$x = [regex]::Replace($x, '(?s)<Installation>.*?</Installation>', '<Installation AllUsers="true"><InstallationTarget Id="Microsoft.VisualStudio.Ssms" Version="[15.0,21.0)" /><InstallationTarget Id="ssms" Version="[15.0,21.0)" /></Installation>')
$x = $x.Replace('Version="[17.0,)" DisplayName="Visual Studio core editor"', 'Version="[15.0,21.0)" DisplayName="Visual Studio core editor"')
$x = [regex]::Replace($x, '(?s)<Assets>.*?</Assets>', '<Assets><Asset Type="Microsoft.VisualStudio.VsPackage" Path="QueryMap.Ssms.pkgdef" /></Assets>')
[IO.File]::WriteAllText("$q\extension.vsixmanifest", $x, (New-Object Text.UTF8Encoding($false)))
Copy-Item "$k\paket\*" $p
foreach ($d in 'QueryMap.Ssms.dll', 'QueryMap.Ssms.pkgdef', 'Microsoft.Web.WebView2.Core.dll', 'Microsoft.Web.WebView2.Wpf.dll', 'panel\panel.html', 'panel\panel.js', 'panel\isci.js', 'yukleyici\x86\WebView2Loader.dll') { if (-not (Test-Path "$q\$d")) { Get-ChildItem -Recurse $q | ForEach-Object FullName; throw "Pakette yok: $d" } }
Compress-Archive -Path $p -DestinationPath "$Cikti\query-map-$s-ssms18-20.zip"
Get-ChildItem -Recurse $q | Where-Object { -not $_.PSIsContainer } | ForEach-Object { '{0,9} {1}' -f $_.Length, $_.FullName.Substring($q.Length + 1) }
Get-ChildItem $Cikti -File | ForEach-Object { '{0,9} {1}' -f $_.Length, $_.Name }
