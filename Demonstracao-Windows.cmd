@echo off
setlocal
cd /d "%~dp0"
where.exe npm.cmd >nul 2>nul
if errorlevel 1 (
  echo Instale o Node.js 24 com npm e execute este arquivo novamente.
  echo https://nodejs.org/
  pause
  exit /b 1
)
node -e "process.exit(Number(process.versions.node.split('.')[0]) >= 24 ? 0 : 1)"
if errorlevel 1 (
  echo Esta demonstracao requer Node.js 24 ou superior.
  pause
  exit /b 1
)
if not exist "node_modules\next\package.json" (
  call npm.cmd ci
  if errorlevel 1 (
    pause
    exit /b 1
  )
)
echo Abra http://127.0.0.1:3000 quando o servidor estiver pronto.
echo Use Ctrl+C para encerrar a demonstracao.
call npm.cmd run demo
if errorlevel 1 pause

