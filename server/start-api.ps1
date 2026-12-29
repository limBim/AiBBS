# API 服务启动脚本：由 WMI 托管启动，node 的 stdout/stderr 字节级直通写入日志文件（不转码，UTF-8 原样保留）
Set-Location -Path $PSScriptRoot
$p = Start-Process -FilePath 'C:\Program Files\nodejs\node.exe' `
  -ArgumentList '--env-file=.env', 'dist\index.js' `
  -RedirectStandardOutput 'logs\api.log' `
  -RedirectStandardError 'logs\api.err' `
  -WindowStyle Hidden -PassThru
$p.Id
