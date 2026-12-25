@echo off
start "" msedge --app="file:///%~dp0index.html" 2>nul
if %errorlevel% neq 0 start "" "%~dp0index.html"
