@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo == Création de l'installateur RepoLaunch (quelques minutes) ==
echo.
call npm run dist
if errorlevel 1 (
  echo.
  echo ÉCHEC : la création de l'installateur a échoué. Copie les messages ci-dessus pour Claude.
  pause
  exit /b 1
)
echo.
echo OK : l'installateur est dans le dossier release.
explorer "%~dp0release"
pause
