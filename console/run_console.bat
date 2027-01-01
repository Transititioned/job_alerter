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
    if errorlevel 1 (
        echo Could not create the environment. Install Python from https://www.python.org/downloads/ and run this again.
        pause
        exit /b 1
    )
)

call .venv\Scripts\activate.bat

echo Installing/updating dependencies...
python -m pip install -q -r requirements.txt
if errorlevel 1 echo Some packages did not install. The message above says why. Trying to start anyway.

python app.py
if errorlevel 1 echo The console stopped with an error. Details are above and in logs\console.log.

pause
