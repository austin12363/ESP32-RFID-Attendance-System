@echo off
setlocal
cd /d "%~dp0"

set CLI_PATH=C:\Program Files\Arduino IDE\resources\app\lib\backend\resources\arduino-cli.exe
set DEFAULT_PORT=COM7

if not exist "%CLI_PATH%" (
    echo [ERROR] arduino-cli executable not found at:
    echo "%CLI_PATH%"
    pause
    exit /b 1
)

set PORT=%~1
if "%PORT%"=="" (
    set /p PORT="Enter Target COM Port [Default: %DEFAULT_PORT%]: "
)
if "%PORT%"=="" set PORT=%DEFAULT_PORT%

echo =====================================================================
echo  Opening Serial Monitor on %PORT% at 115200 baud
echo  Press Ctrl+C to disconnect and exit.
echo =====================================================================
echo.

"%CLI_PATH%" monitor -p %PORT% -c baudrate=115200
