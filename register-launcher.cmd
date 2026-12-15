@echo off
setlocal DisableDelayedExpansion
set "STUDIO_ROOT=%~dp0"
set "STUDIO_ACTION=%~1"
powershell.exe -NoProfile -NonInteractive -Command ^
  "$ErrorActionPreference='Stop'; $quote=[char]34; foreach($mode in 'natural','structured') {" ^
  "  $scheme='qlik-studio-'+$mode; $key='HKCU:\Software\Classes\'+$scheme;" ^
  "  $script=Join-Path $env:STUDIO_ROOT ($mode+'\start.cmd');" ^
  "  $command=$quote+$env:ComSpec+$quote+' /d /s /c '+$quote+$quote+$script+$quote+' --resume'+$quote;" ^
  "  if($env:STUDIO_ACTION -eq '--remove') {" ^
  "    if((Test-Path -LiteralPath $key) -and (Get-Item -LiteralPath ($key+'\shell\open\command')).GetValue('') -eq $command) {Remove-Item -LiteralPath $key -Recurse -Force; Write-Host Removed $scheme}; continue" ^
  "  };" ^
  "  if(!(Test-Path -LiteralPath $script -PathType Leaf)){throw $script};" ^
  "  $root=[Microsoft.Win32.Registry]::CurrentUser.CreateSubKey('Software\Classes\'+$scheme);" ^
  "  $root.SetValue('', 'URL:Qlik Studio '+$mode); $root.SetValue('URL Protocol','');" ^
  "  $open=$root.CreateSubKey('shell\open\command'); $open.SetValue('', $command); $open.Close(); $root.Close(); Write-Host Registered $scheme" ^
  "}"
if errorlevel 1 (
  echo Launcher setup failed.
  if /i not "%~1"=="--quiet" pause
  exit /b 1
)
echo Done.
if /i not "%~1"=="--quiet" pause
