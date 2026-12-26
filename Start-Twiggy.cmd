@echo off
setlocal
cd /d "%~dp0"
where node >nul 2>nul || goto :prereq
node -e "if(Number(process.versions.node.split('.')[0])<24)process.exit(1)" || goto :prereq
call npx --yes pnpm@11.25.0 install --frozen-lockfile || goto :failed
call npx --yes pnpm@11.25.0 build || goto :failed
echo Open http://127.0.0.1:3100 after the server is ready.
call npx --yes pnpm@11.25.0 start
if errorlevel 1 goto :failed
exit /b 0
:prereq
echo Please install Node.js 24 with npm first.
:failed
pause
exit /b 1
