#ifndef StageDir
#error StageDir required
#endif
#ifndef OutputDir
#error OutputDir required
#endif
#ifndef AppVersion
#define AppVersion "6.5.66"
#endif
[Setup]
AppId={{6F060291-B7E9-4CF8-BC52-8CA6E5887AE5}
AppName=PlanejaTech - Estudio Desktop (Homologacao)
AppVersion={#AppVersion}
AppPublisher=PlanejaTech
DefaultDirName={localappdata}\Programs\PlanejaTech-Desktop-Homologacao
DefaultGroupName=PlanejaTech - Desktop
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
MinVersion=10.0
DisableProgramGroupPage=yes
DisableDirPage=yes
OutputBaseFilename=PlanejaTech-Desktop-Homologacao-x64
OutputDir={#OutputDir}
Compression=lzma2
SolidCompression=yes
Uninstallable=yes
UninstallDisplayName=PlanejaTech - Desktop (Homologacao)
SignedUninstaller=no
CloseApplications=no
RestartApplications=no
SetupLogging=yes
WizardStyle=modern
SetupIconFile={#StageDir}\resources\app\desktop\planejatech.ico
UninstallDisplayIcon={app}\payload\resources\app\desktop\planejatech.ico
[Languages]
Name: "brazilianportuguese"; MessagesFile: "compiler:Languages\BrazilianPortuguese.isl"
[Files]
Source: "{#StageDir}\*"; DestDir: "{app}\payload"; Flags: ignoreversion recursesubdirs createallsubdirs
[Icons]
Name: "{userprograms}\PlanejaTech - Estudio Desktop"; Filename: "{app}\payload\PlanejaTech.exe"; WorkingDir: "{app}\payload"; IconFilename: "{app}\payload\resources\app\desktop\planejatech.ico"

[Code]
// The sealed resources/app tree must contain exactly its manifest. Mixing old
// and new Vite hashed assets causes the app to refuse startup. Retain previous
// program files intact via same-volume rename; never traverse or delete data.
var
  OldApp, BackupApp: String;
  MovedOldApp, InstalledOK: Boolean;

function AvailableSibling(const Prefix: String): String;
var
  I: Integer;
  Candidate: String;
begin
  Result := '';
  for I := 1 to 9999 do
  begin
    Candidate := Prefix + IntToStr(I);
    if not DirExists(Candidate) and not FileExists(Candidate) then
    begin
      Result := Candidate;
      Exit;
    end;
  end;
end;

function PrepareToInstall(var NeedsRestart: Boolean): String;
begin
  Result := '';
  if MovedOldApp then Exit;
  OldApp := ExpandConstant('{app}\payload\resources\app');
  if not DirExists(OldApp) then Exit;
  BackupApp := AvailableSibling(OldApp + '.previous-');
  if BackupApp = '' then
  begin
    Result := 'Nao foi possivel reservar a copia do programa anterior. Os dados nao foram alterados.';
    Exit;
  end;
  if not RenameFile(OldApp, BackupApp) then
  begin
    Result := 'Feche o PlanejaTech e tente atualizar novamente. A instalacao anterior foi preservada.';
    Exit;
  end;
  MovedOldApp := True;
  Log('Previous sealed program directory preserved: ' + BackupApp);
end;

procedure CurStepChanged(CurStep: TSetupStep);
begin
  if CurStep = ssDone then InstalledOK := True;
end;

procedure DeinitializeSetup;
var
  PartialApp: String;
begin
  if not MovedOldApp or InstalledOK then Exit;
  // If installation was cancelled/failed, keep a partially written tree
  // separate and restore the previous program tree when possible.
  if DirExists(OldApp) then
  begin
    PartialApp := AvailableSibling(OldApp + '.incomplete-');
    if PartialApp = '' then Exit;
    if not RenameFile(OldApp, PartialApp) then
    begin
      Log('Rollback blocked by an in-use program tree. Previous program files retained.');
      Exit;
    end;
  end;
  if RenameFile(BackupApp, OldApp) then
    Log('Restored previous program directory after interrupted setup.')
  else
    Log('Rollback could not rename previous tree; backup remains: ' + BackupApp);
end;
