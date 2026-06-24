@echo off
chcp 65001 >nul
cd /d "%~dp0"

rem Первый запуск собирает приложение, дальше просто открывает готовый файл.
if not exist "dist\index.html" (
  where node >nul 2>nul
  if errorlevel 1 (
    echo Не найден Node.js. Установите его с https://nodejs.org и запустите снова.
    pause
    exit /b 1
  )
  if not exist "node_modules" (
    echo Установка зависимостей, это нужно один раз...
    call npm install
  )
  echo Сборка приложения, подождите...
  call npm run build
)

echo Открываю планировщик...
start "" "%~dp0dist\index.html"
