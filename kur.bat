@echo off
rem Okur'u baslatir (Windows): once kontrol, sonra sunucu, sonra tarayici. Pencereyi kapatinca Okur kapanir.
chcp 65001 >nul
cd /d "%~dp0"
rem Once py (python.org kurulumu), sonra python. Kurulu Python yoksa Windows'un "python" kisayolu Store'u acar; o yuzden py once.
set "PY="
where py >nul 2>nul && set "PY=py -3"
if not defined PY (
  where python >nul 2>nul && set "PY=python"
)
if not defined PY (
  echo Python bulunamadi. python.org/downloads adresinden Python 3.9 ya da yenisini kur.
  echo Kurarken "Add Python to PATH" kutusunu isaretle, sonra bunu yeniden ac.
  pause
  exit /b 1
)
%PY% kontrol.py
if errorlevel 1 (
  pause
  exit /b 1
)
start "" cmd /c "timeout /t 2 >nul & start http://127.0.0.1:8770"
echo Okur aciliyor: http://127.0.0.1:8770 (kapatmak icin bu pencereyi kapat)
%PY% ui\sunucu.py
