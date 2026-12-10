@echo off
rem Nhap dup file nay de chay demo. Tham so them: %*  (vd: -AcceptEula -EnrollmentCode "ABC")
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0Start-Demo-All.ps1" %*
pause
