; Nothing tells the user about a failed silent update, so at least the app comes back.
!macro NSIS_HOOK_PREFINISHPAGE
  Function .onInstFailed
    ${If} ${Silent}
    ${AndIf} $UpdateMode = 1
      nsis_tauri_utils::RunAsUser "$INSTDIR\${MAINBINARYNAME}.exe" ""
    ${EndIf}
  FunctionEnd
!macroend
