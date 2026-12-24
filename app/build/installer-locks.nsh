# Waits until no file of the old version is in use. Included by installer.nsh.
# The old uninstaller moves all files away and gives up at the first one that is held, after five
# tries of a second. A virus scanner, or a part of the app that is still leaving, can hold one for
# longer than that. electron-builder then says that the app cannot be closed, which is not true.

!define AT_LOCK_TRIES 120 # of half a second

!macro AtLockFunctions
  Var AtLocked # the first file that is in use, or empty

  # Stack: a folder. Sets $AtLocked when a file in it cannot be moved now.
  Function AtFindLocked
    Exch $R1
    Push $R3
    Push $R4
    Push $0
    Push $1
    FindFirst $R3 $R4 "$R1\*"
    ${DoWhile} $R4 != ""
      ${If} $R4 != "."
      ${AndIf} $R4 != ".."
        ${If} ${FileExists} "$R1\$R4\*.*"
          Push "$R1\$R4"
          Call AtFindLocked
        ${Else}
          # Asks for DELETE, which is what moving needs, and shares everything. Changes nothing.
          System::Call 'kernel32::CreateFileW(w "$R1\$R4", i 0x10000, i 7, p 0, i 3, i 0, p 0)p.r0 ?e'
          Pop $1
          ${If} $0 != -1
            System::Call 'kernel32::CloseHandle(p r0)'
          ${ElseIf} $1 == 32 # ERROR_SHARING_VIOLATION
            StrCpy $AtLocked "$R1\$R4"
          ${EndIf}
        ${EndIf}
        ${If} $AtLocked != ""
          ${Break}
        ${EndIf}
      ${EndIf}
      FindNext $R3 $R4
    ${Loop}
    FindClose $R3
    ClearErrors
    Pop $1
    Pop $0
    Pop $R4
    Pop $R3
    Pop $R1
  FunctionEnd

  # Waits up to a minute, then says which file it is. Without a window it goes on after that: the
  # old uninstaller still has its own tries.
  Function AtWaitForFiles
    Push $R0
    StrCpy $R0 0
    ${Do}
      StrCpy $AtLocked ""
      Push "$INSTDIR"
      Call AtFindLocked
      ${If} $AtLocked == ""
        ${Break}
      ${EndIf}
      IntOp $R0 $R0 + 1
      ${If} $R0 >= ${AT_LOCK_TRIES}
        ${If} ${Silent}
          ${Break}
        ${EndIf}
        MessageBox MB_RETRYCANCEL|MB_ICONEXCLAMATION "$(AtInUse)" IDRETRY +2
        Quit
        StrCpy $R0 0
      ${EndIf}
      Sleep 500
    ${Loop}
    Pop $R0
  FunctionEnd
!macroend
