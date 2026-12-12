@echo off
cd /d "%~dp0"
chcp 65001 >nul
if not exist ".venv\Scripts\python.exe" py -3 -m venv .venv
if errorlevel 1 goto end
.venv\Scripts\python.exe -m pip install "async-rithmic==2.0.0" "aiohttp>=3.13.5,<4"
if errorlevel 1 goto end
.venv\Scripts\python.exe -X utf8 connect.py
:end
pause
