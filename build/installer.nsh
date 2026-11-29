!macro customInit
  ReadRegStr $R0 HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\${UNINSTALL_APP_KEY}" "UninstallString"
  ${If} $R0 != ""
    SendMessage $HWNDPARENT 0x000C 0 "STR:MIKA Mods - Updating"
  ${EndIf}
!macroend
