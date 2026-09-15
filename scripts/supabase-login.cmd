@echo off
cd /d C:\Users\Pavanesh\Desktop\ISSM
set CI=
set CURSOR_AGENT=
set CURSOR_TRACE_ID=
npx --yes supabase login --agent no --output-format text
echo.
echo If login succeeded, you can close this window.
pause
