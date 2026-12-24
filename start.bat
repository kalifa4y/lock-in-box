@echo off
setlocal
cd /d "%~dp0"
title Lock-in Box

echo === Lock-in Box ===
echo.

py -3.14 -c "import fastapi, uvicorn, httpx, yt_dlp, faster_whisper, pypdf" >nul 2>&1
if errorlevel 1 (
  echo Installation des dependances Python...
  py -3.14 -m pip install -r requirements.txt
  if errorlevel 1 goto :fail
)

if not exist "frontend\dist\index.html" (
  echo Compilation du frontend ^(premier lancement^)...
  pushd frontend
  call npm install
  if errorlevel 1 goto :failpop
  call npm run build
  if errorlevel 1 goto :failpop
  popd
)

echo Demarrage sur http://127.0.0.1:8765
echo ^(Laisse cette fenetre ouverte pendant que tu utilises Lock-in Box.^)
py -3.14 -m uvicorn app.main:app --app-dir backend --host 127.0.0.1 --port 8765
goto :eof

:failpop
popd
:fail
echo.
echo Echec du demarrage. Verifie que Python 3.14, Node.js et ffmpeg sont installes.
pause
