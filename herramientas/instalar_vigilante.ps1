# Installs the "Mi Cartera - vigilante" scheduled task: starts at logon, no window, restarts if it stops.
# Run: powershell -ExecutionPolicy Bypass -File instalar_vigilante.ps1        (remove: add -Quitar)
param([switch]$Quitar)
$ErrorActionPreference = 'Stop'
$n = 'Mi Cartera - vigilante'
if ($Quitar) { Stop-ScheduledTask -TaskName $n -ErrorAction SilentlyContinue; Unregister-ScheduledTask -TaskName $n -Confirm:$false; Write-Host 'Vigilante quitado.'; return }
# 'python' may be the Microsoft Store stub: try it first, then the real installs
$cands = @('python') + @(Get-ChildItem -Path "$env:LOCALAPPDATA\Python\pythoncore-*\python.exe", "$env:LOCALAPPDATA\Programs\Python\Python3*\python.exe" -ErrorAction SilentlyContinue | ForEach-Object { $_.FullName })
$py = $null
foreach ($k in $cands) {
  try { $r = & $k -c "import sys, pathlib; import requests; print(ascii(str(pathlib.Path(sys.executable).with_name('pythonw.exe'))))" } catch { continue }
  if ($LASTEXITCODE -ne 0 -or -not $r) { continue }
  $r = [regex]::Unescape($r.Trim("'"))      # ascii(): accents in the user folder survive the console code page
  if ((Test-Path -LiteralPath $r)) { $py = $r; break }
}
if (-not $py -or -not (Test-Path -LiteralPath $py)) { throw 'No encuentro pythonw.exe o falta el paquete requests (python -m pip install requests).' }
$s = Join-Path $PSScriptRoot 'vigilante.py'
$yo = [Security.Principal.WindowsIdentity]::GetCurrent().Name
$a = New-ScheduledTaskAction -Execute $py -Argument ('"' + $s + '"') -WorkingDirectory $PSScriptRoot
$t1 = New-ScheduledTaskTrigger -AtLogOn -User $yo
$t2 = New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(1) -RepetitionInterval (New-TimeSpan -Minutes 15)
$c = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable -MultipleInstances IgnoreNew -ExecutionTimeLimit ([TimeSpan]::Zero)
$p = New-ScheduledTaskPrincipal -UserId $yo -LogonType Interactive -RunLevel Limited
Register-ScheduledTask -TaskName $n -Action $a -Trigger $t1, $t2 -Settings $c -Principal $p -Force | Out-Null
Start-ScheduledTask -TaskName $n
Start-Sleep 3
Write-Host ('Vigilante instalado. Estado: ' + (Get-ScheduledTask -TaskName $n).State)
