# __BRAND__ installer for Windows: the terminal agent (as `__CLI__`) and the wallet (one HTML file).
# Every download is checked against SHA256SUMS; nothing is installed if one doesn't match. No admin rights needed.
$ErrorActionPreference = 'Stop'
$Base = '__ORIGIN__/release'
$Root = Join-Path $env:LOCALAPPDATA '__BRAND__'; $Bin = Join-Path $Root 'bin'
$Tmp = Join-Path ([IO.Path]::GetTempPath()) ([Guid]::NewGuid().ToString()); New-Item -ItemType Directory -Force $Tmp | Out-Null
try {
  $ProgressPreference = 'SilentlyContinue'
  Invoke-WebRequest "$Base/SHA256SUMS" -OutFile "$Tmp\SHA256SUMS" -UseBasicParsing
  $sums = @{}; Get-Content "$Tmp\SHA256SUMS" | ForEach-Object { $p = $_ -split '\s+', 2; if ($p.Count -eq 2) { $sums[$p[1].Trim()] = $p[0] } }
  function Get-Checked($name) {
    Invoke-WebRequest "$Base/$name" -OutFile "$Tmp\$name" -UseBasicParsing
    $got = (Get-FileHash "$Tmp\$name" -Algorithm SHA256).Hash.ToLower()
    if (-not $sums.ContainsKey($name) -or $sums[$name] -ne $got) { throw "The download doesn't match its checksum. Nothing was installed." }
  }
  Get-Checked '__CLI__-windows.zip'
  Get-Checked '__CLI__-agent-windows-x64.exe'
  New-Item -ItemType Directory -Force $Bin | Out-Null
  Expand-Archive "$Tmp\__CLI__-windows.zip" -DestinationPath $Tmp -Force
  Copy-Item "$Tmp\__BRAND__.html" (Join-Path $Root '__BRAND__.html') -Force
  Copy-Item "$Tmp\__CLI__-agent-windows-x64.exe" (Join-Path $Bin '__CLI__.exe') -Force
  $userPath = [Environment]::GetEnvironmentVariable('Path', 'User')
  if ($env:KAEON_NO_PATH) { $userPath = $Bin } # test runs: leave the real PATH and Start menu alone
  if (($userPath -split ';') -notcontains $Bin) { [Environment]::SetEnvironmentVariable('Path', ($userPath.TrimEnd(';') + ';' + $Bin), 'User'); Write-Host "Added $Bin to your PATH. Open a new terminal." }
  $lnk = Join-Path ([Environment]::GetFolderPath('Programs')) '__BRAND__.lnk'
  if (-not $env:KAEON_NO_PATH) { try { $s = (New-Object -ComObject WScript.Shell).CreateShortcut($lnk); $s.TargetPath = (Join-Path $Root '__BRAND__.html'); $s.Save() } catch { } }
  Write-Host "Installed. Type __CLI__ in a project folder; __CLI__ wallet opens the wallet."
} finally { Remove-Item -Recurse -Force $Tmp -ErrorAction SilentlyContinue }
