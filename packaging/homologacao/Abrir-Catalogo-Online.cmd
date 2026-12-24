@echo off
setlocal
title PlanejaTech - Catalogo Online Isolado
set "NODE_OPTIONS="
set "NODE_PATH="
set "ELECTRON_RUN_AS_NODE="
"%~dp0runtime\node.exe" "%~dp0packaging\homologacao\catalog-online-launcher.mjs" --online
if errorlevel 1 pause
