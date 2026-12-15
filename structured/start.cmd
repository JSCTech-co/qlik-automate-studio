@echo off
setlocal
cd /d "%~dp0"
set "STUDIO_PYTHON="
call :try "%~dp0.venv\Scripts\python.exe"
if not defined STUDIO_PYTHON call :try "%USERPROFILE%\.cache\codex-runtimes\codex-primary-runtime\dependencies\python\python.exe"
if not defined STUDIO_PYTHON for /d %%D in ("%LOCALAPPDATA%\Programs\Python\Python*") do call :try "%%D\python.exe"
if not defined STUDIO_PYTHON for /f "delims=" %%P in ('where python.exe 2^>nul') do call :try "%%P"
if not defined STUDIO_PYTHON for /f "delims=" %%P in ('py -3 -c "import sys; print(sys.executable)" 2^>nul') do call :try "%%P"
if not defined STUDIO_PYTHON goto missing
echo Python: %STUDIO_PYTHON%
if /i "%~1"=="--setup" goto setup
if /i "%~1"=="--check" (
  "%STUDIO_PYTHON%" --version
  exit /b
)
set "PYTHONPATH=%~dp0.packages"
"%STUDIO_PYTHON%" -c "import requests, requests_ntlm, websocket, openpyxl, xlrd, pymssql" >nul 2>&1
if errorlevel 1 (
  echo Installing required packages for first use...
  "%STUDIO_PYTHON%" -m pip install --target "%~dp0.packages" -r "%~dp0requirements.txt"
  if errorlevel 1 goto fail
)
set "QLIK_STUDIO_OPEN_BROWSER=1"
if /i "%~1"=="--resume" set "QLIK_STUDIO_OPEN_BROWSER=0"
"%STUDIO_PYTHON%" "%~dp0server.py"
if errorlevel 1 goto fail
exit /b 0
:missing
echo Python 3.10+ was not found. Install Python from python.org and run again.
:fail
echo.
echo Startup failed. Please review the message above.
pause
exit /b 1
:try
if defined STUDIO_PYTHON exit /b
if not exist "%~1" exit /b
echo "%~1" | findstr /i /c:"\WindowsApps\" >nul
if not errorlevel 1 exit /b
"%~1" -c "import sys; sys.exit(0 if sys.version_info >= (3,10) else 1)" >nul 2>&1
if not errorlevel 1 set "STUDIO_PYTHON=%~1"
exit /b

:setup
if not exist ".venv\Scripts\python.exe" "%STUDIO_PYTHON%" -m venv .venv
if errorlevel 1 exit /b 1
".venv\Scripts\python.exe" -c "import requests,requests_ntlm,websocket,openpyxl,xlrd,pymssql" >nul 2>&1
if not errorlevel 1 exit /b 0
".venv\Scripts\python.exe" -m pip install -r requirements.txt
exit /b %errorlevel%
