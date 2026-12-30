@echo off
setlocal
title PlanejaTech - Homologacao
set "NODE_OPTIONS="
set "NODE_PATH="
set "ELECTRON_RUN_AS_NODE="
"%~dp0runtime\node.exe" "%~dp0packaging\homologacao\launcher.mjs"
if errorlevel 1 pause
