@echo off
title songlist dev
cd /d "%~dp0iss-hiki-izu-local-songlist\songlist_site template\dev"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js is not installed. Get it from https://nodejs.org/ja and open this file again.
  pause
  exit /b 1
)
node start.mjs %*
if errorlevel 1 pause
