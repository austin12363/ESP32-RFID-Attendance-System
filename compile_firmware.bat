@echo off
setlocal
cd /d "%~dp0"

set CLI_PATH=C:\Program Files\Arduino IDE\resources\app\lib\backend\resources\arduino-cli.exe

if not exist "%CLI_PATH%" (
    echo [ERROR] arduino-cli executable not found at:
    echo "%CLI_PATH%"
    echo Please make sure Arduino IDE 2.x is installed or update CLI_PATH.
    pause
    exit /b 1
)

echo =====================================================================
echo  ESP32 RFID Attendance System - Firmware Compilation Utility
echo  FQBN: esp32:esp32:esp32:PartitionScheme=no_ota
echo =====================================================================
echo.

"%CLI_PATH%" compile --fqbn esp32:esp32:esp32:PartitionScheme=no_ota "ESP32_RFID_Attendance"

if %ERRORLEVEL% EQU 0 (
    echo.
    echo =====================================================================
    echo  [SUCCESS] Firmware compiled cleanly with 0 errors!
    echo =====================================================================
) else (
    echo.
    echo =====================================================================
    echo  [ERROR] Compilation failed. Review the compiler output above.
    echo =====================================================================
)

echo.
if "%~1"=="" pause
