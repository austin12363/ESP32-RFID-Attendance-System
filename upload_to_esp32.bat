@echo off
setlocal
cd /d "%~dp0"

set CLI_PATH=C:\Program Files\Arduino IDE\resources\app\lib\backend\resources\arduino-cli.exe
set DEFAULT_PORT=COM7

if not exist "%CLI_PATH%" (
    echo [ERROR] arduino-cli executable not found at:
    echo "%CLI_PATH%"
    echo Please make sure Arduino IDE 2.x is installed or update CLI_PATH.
    pause
    exit /b 1
)

set PORT=%~1
if "%PORT%"=="" (
    echo =====================================================================
    echo  Connected Serial Ports:
    echo =====================================================================
    "%CLI_PATH%" board list
    echo.
    set /p PORT="Enter Target COM Port [Default: %DEFAULT_PORT%]: "
)
if "%PORT%"=="" set PORT=%DEFAULT_PORT%

echo.
echo =====================================================================
echo  Flashing Firmware to %PORT%
echo  Board: ESP32 Dev Module (PartitionScheme: no_ota)
echo =====================================================================
echo  IMPORTANT: Ensure Serial Monitor / Putty is closed on %PORT%!
echo =====================================================================
echo.

"%CLI_PATH%" upload -p %PORT% --fqbn esp32:esp32:esp32:PartitionScheme=no_ota "ESP32_RFID_Attendance"

if %ERRORLEVEL% EQU 0 (
    echo.
    echo =====================================================================
    echo  [SUCCESS] Firmware uploaded successfully to %PORT%!
    echo =====================================================================
) else (
    echo.
    echo =====================================================================
    echo  [ERROR] Upload failed.
    echo  - Check if %PORT% is plugged in.
    echo  - Ensure no other application (Serial Monitor) is holding %PORT%.
    echo  - If needed, hold the BOOT button on the ESP32 while flashing.
    echo =====================================================================
)

echo.
if "%~2"=="" pause
