@echo off
title Qwen Chat
cd /d "%~dp0"
start "" http://localhost:8080
python server.py
pause
