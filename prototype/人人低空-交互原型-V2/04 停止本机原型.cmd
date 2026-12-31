@echo off
chcp 65001 >nul
title 人人低空 - 本机交互原型 V2
"D:\Software\python311\python.exe" -X utf8 -B "D:\沉积岩\dikongjingji\.runtime\bg-v2\preview.py" --stop
if errorlevel 1 pause
