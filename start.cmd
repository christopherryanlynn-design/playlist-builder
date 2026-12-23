@echo off
title Playlist Builder
py -3 "%~dp0serve.py"
if errorlevel 1 pause
