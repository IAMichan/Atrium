# The page of electron-builder that asks which installation to remove, shown only when there is one
# for you and one for everyone. The same page as in its multiUserUi.nsh, with one line more at the
# end: that is the only place to give the progress page after it our look.
!macroundef PAGE_INSTALL_MODE
!macro PAGE_INSTALL_MODE
  !insertmacro MUI_PAGE_INIT
  !insertmacro MUI_SET MULTIUSER_${MUI_PAGE_UNINSTALLER_PREFIX}INSTALLMODEPAGE ""
  Var MultiUser.InstallModePage
  Var MultiUser.InstallModePage.Text
  Var MultiUser.InstallModePage.AllUsers
  Var MultiUser.InstallModePage.CurrentUser
  Var MultiUser.InstallModePage.ReturnValue
  !define MUI_PAGE_CUSTOMFUNCTION_SHOW un.AtModeShow
  !insertmacro FUNCTION_INSTALL_MODE_PAGE_FUNCTION MultiUser.InstallModePre_${MUI_UNIQUEID} MultiUser.InstallModeLeave_${MUI_UNIQUEID} un.
  UninstPage custom un.multiUser.InstallModePre_${MUI_UNIQUEID} un.MultiUser.InstallModeLeave_${MUI_UNIQUEID}

  Function un.AtModeShow
    SetCtlColors $MultiUser.InstallModePage "" FFFFFF
    SetCtlColors $MultiUser.InstallModePage.Text ${AT_TEXT} FFFFFF
    SetCtlColors $MultiUser.InstallModePage.AllUsers ${AT_TEXT} FFFFFF
    SetCtlColors $MultiUser.InstallModePage.CurrentUser ${AT_TEXT} FFFFFF
    SetCtlColors $RadioButtonLabel1 ${AT_MUTED} FFFFFF
    ${AtButtons} "$(AtRemove)" "$(AtCancel)"
  FunctionEnd

  !define MUI_PAGE_CUSTOMFUNCTION_SHOW un.AtRemoving
!macroend
