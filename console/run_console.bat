@echo off
setlocal
cd /d "%~dp0"

if not exist "config.local.json" (
    echo.
    echo ============================================================
    echo  First run: creating config.local.json from the template.
    echo  Edit it and set a real apify_token for EACH feed, then run this again.
    echo  Feeds on different Apify accounts need different tokens.
    echo ============================================================
    copy config.example.json config.local.json >nul
    notepad config.local.json
    pause
    exit /b 1
)

if not exist ".venv" (
    echo Creating virtual environment...
    py -3 -m venv .venv
)

call .venv\Scripts\activate.bat

echo Installing/updating dependencies...
pip install -q -r requirements.txt

python app.py

pause
