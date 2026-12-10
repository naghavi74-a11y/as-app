@echo off
chcp 65001 >nul
title A^&S - Test
cd /d "%~dp0app"

where node >nul 2>nul
if errorlevel 1 (
  echo.
  echo  Node.js is not installed yet.
  echo  Install the LTS version from https://nodejs.org and run this file again.
  echo.
  pause
  exit /b
)

echo.
echo  ===============================================
echo   A^&S test version
echo  -----------------------------------------------
echo   Preparing the app. The first run downloads
echo   the parts it needs and can take a few minutes.
echo  ===============================================
echo.
call npm install --no-audit --no-fund
if errorlevel 1 (
  echo.
  echo  The download failed. Check your internet, then
  echo  send Claude a photo of the red lines above.
  echo.
  pause
  exit /b
)

echo.
echo  ===============================================
echo   The app opens in your browser in a moment.
echo.
echo   PHONE: on the same Wi-Fi, open the address on
echo   the line that starts with "Network" below.
echo.
echo   If Windows asks about the firewall, click Allow.
echo   Keep this window open while you test.
echo   To stop: close this window.
echo  ===============================================
echo.
call npm run test-run
pause
