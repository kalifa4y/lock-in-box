@echo off
setlocal
cd /d "%~dp0"
title Lock-in Box

echo === Lock-in Box ===
echo.

set "PY=py -3.14"
%PY% --version >nul 2>&1
if errorlevel 1 (
  set "PY=python"
  python --version >nul 2>&1
  if errorlevel 1 goto :fail_py
)

where ffmpeg >nul 2>&1
if errorlevel 1 (
  echo Avertissement : ffmpeg est absent du PATH ^(requis pour les videos et l'audio^).
)

%PY% -c "import fastapi, uvicorn, httpx, pydantic, yt_dlp, yt_dlp_ejs, curl_cffi, faster_whisper, numpy, pypdf, PIL" >nul 2>&1
if errorlevel 1 (
  echo Installation des dependances Python...
  %PY% -m pip install -r requirements.txt
  if errorlevel 1 goto :fail
)

if not exist "frontend\dist\index.html" (
  where npm >nul 2>&1
  if errorlevel 1 goto :fail_node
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
%PY% -m uvicorn app.main:app --app-dir backend --host 127.0.0.1 --port 8765
goto :eof

:fail_py
echo.
echo Python introuvable. Installe Python 3.12+ ^(recommande : 3.14^) puis relance.
pause
exit /b 1

:fail_node
echo.
echo Node.js / npm introuvable. Installe Node.js pour compiler l'interface.
pause
exit /b 1

:failpop
popd
:fail
echo.
echo Echec du demarrage. Verifie que Python, Node.js et ffmpeg sont installes.
pause
exit /b 1
