; Nothing tells the user about a failed silent update, so at least the app comes back.
!macro NSIS_HOOK_PREFINISHPAGE
  Function .onInstFailed
    ${If} ${Silent}
    ${AndIf} $UpdateMode = 1
      nsis_tauri_utils::RunAsUser "$INSTDIR\${MAINBINARYNAME}.exe" ""
    ${EndIf}
  FunctionEnd
!macroend

; Windows remembers the icons of files it has shown; after an update it would go on showing the old ones.
!macro NSIS_HOOK_POSTINSTALL
  System::Call 'shell32::SHChangeNotify(i 0x2000, i 0x1005, w "$INSTDIR\${MAINBINARYNAME}.exe", p 0)'
  System::Call 'shell32::SHChangeNotify(i 0x2000, i 0x1005, w "$SMPROGRAMS\${PRODUCTNAME}.lnk", p 0)'
  System::Call 'shell32::SHChangeNotify(i 0x2000, i 0x1005, w "$DESKTOP\${PRODUCTNAME}.lnk", p 0)'
  System::Call 'shell32::SHChangeNotify(i 0x8000000, i 0x1000, p 0, p 0)'
!macroend
