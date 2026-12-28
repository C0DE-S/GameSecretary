# Installs, repairs and removes the app for real. Run on a machine without GameSecretary.
$ErrorActionPreference = 'Stop'
$setup = (Get-Item dist/*-setup.exe).FullName
$default = "$env:LOCALAPPDATA\Programs\GameSecretary"
$other = 'C:\GsTest\GameSecretary'
$locked = 'C:\GsLocked'
$data = "$env:APPDATA\GameSecretary\data"

function Install([string[]]$Arguments) {
  (Start-Process $setup -ArgumentList (@('/S') + $Arguments) -Wait -PassThru).ExitCode
}
function Entries {
  @(Get-ItemProperty 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*', 'HKLM:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*' -ErrorAction Ignore |
    Where-Object { $_.PSObject.Properties['DisplayName'] -and $_.DisplayName -like 'GameSecretary*' })
}
function Check([string]$Name, [bool]$Ok) {
  if (-not $Ok) { throw "FAILED: $Name" }
  Write-Host "ok  $Name"
}
function Uninstall([string]$Folder) {
  Start-Process "$Folder\Uninstall GameSecretary.exe" -ArgumentList '/S', '/currentuser' -Wait
  # The uninstaller continues in a copy of itself, so wait for the result.
  for ($i = 0; $i -lt 60 -and ((Entries).Count -or (Test-Path "$Folder\GameSecretary.exe")); $i++) { Start-Sleep -Milliseconds 500 }
}

New-Item $locked -ItemType Directory | Out-Null
icacls $locked /deny "${env:USERNAME}:(OI)(CI)(WD,AD)" | Out-Null
$code = Install "/D=$locked\GameSecretary"
Check "a folder without write access stops the installer (exit code $code)" ($code -eq 2)
Check 'and leaves no entry behind' ((Entries).Count -eq 0)

Check 'installs' ((Install) -eq 0)
Check 'into the default folder' (Test-Path "$default\GameSecretary.exe")

# What a lost installation looks like: the entry is there, the files are not.
Remove-Item $default -Recurse -Force
Check 'installs elsewhere although the old uninstaller is missing' ((Install "/D=$other") -eq 0 -and (Test-Path "$other\GameSecretary.exe"))
$entries = Entries
Check 'and replaces the broken entry' ($entries.Count -eq 1 -and $entries[0].UninstallString -like "*$other*")

New-Item $data -ItemType Directory -Force | Out-Null
Set-Content "$data\data.json" '{}'
Uninstall $other
Check 'uninstalls completely' ((Entries).Count -eq 0 -and -not (Test-Path "$other\GameSecretary.exe"))
Check 'but keeps the notes' (Test-Path "$data\data.json")

Check 'installs again' ((Install) -eq 0)
Check 'into the default folder, not the previous one' (Test-Path "$default\GameSecretary.exe")
Uninstall $default
