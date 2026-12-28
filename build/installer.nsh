!macro customHeader
  !ifndef BUILD_UNINSTALLER
    LangString targetNotWritable ${LANG_ENGLISH} "This folder can't be written to:$\r$\n$INSTDIR$\r$\n$\r$\nNothing was installed. Run the installer again and keep the suggested folder."
    LangString targetNotWritable ${LANG_JAPANESE} "次のフォルダに書き込めません。$\r$\n$INSTDIR$\r$\n$\r$\n何もインストールされていません。もう一度実行し、最初に表示されるフォルダのまま進めてください。"

    # Runs before the main section. Without this check electron-builder's installer ignores
    # failed copies and still registers the app, which leaves an entry that cannot be removed.
    Section "-checkTarget"
      # A silent per-machine upgrade asks for administrator rights later, in the main section.
      ${If} ${Silent}
      ${AndIf} $hasPerMachineInstallation == "1"
        Return
      ${EndIf}
      ClearErrors
      CreateDirectory "$INSTDIR"
      GetTempFileName $0 "$INSTDIR"
      ${If} ${Errors}
      ${OrIf} $0 == ""
        RMDir "$INSTDIR"
        MessageBox MB_OK|MB_ICONSTOP "$(targetNotWritable)" /SD IDOK
        SetErrorLevel 2
        Quit
      ${EndIf}
      Delete "$0"
    SectionEnd
  !endif
!macroend
