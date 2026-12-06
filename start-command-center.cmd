@echo off
setlocal
cd /d "%~dp0"
start "Money app server" /min node "%~dp0serve-local.mjs"
timeout /t 2 /nobreak >nul
start "" "http://127.0.0.1:8765/coder-command-center.html"
