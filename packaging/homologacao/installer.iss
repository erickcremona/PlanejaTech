#ifndef StageDir
#error StageDir required
#endif
#ifndef OutputDir
#error OutputDir required
#endif
[Setup]
AppId={{34ECA5F7-2324-46D4-9962-03FEDB7DAF1C}
AppName=PlanejaTech - Homologacao
AppVersion=0.1.0-test
AppPublisher=PlanejaTech
DefaultDirName={localappdata}\Programs\PlanejaTech-Homologacao
DefaultGroupName=PlanejaTech - Homologacao
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
MinVersion=10.0
DisableProgramGroupPage=yes
DisableDirPage=yes
OutputBaseFilename=PlanejaTech-Homologacao-x64
OutputDir={#OutputDir}
Compression=lzma2
SolidCompression=yes
Uninstallable=yes
UninstallDisplayName=PlanejaTech - Homologacao
CloseApplications=no
RestartApplications=no
SetupLogging=yes
WizardStyle=modern
[Languages]
Name: "brazilianportuguese"; MessagesFile: "compiler:Languages\BrazilianPortuguese.isl"
[Files]
Source: "{#StageDir}\*"; DestDir: "{app}\payload"; Flags: ignoreversion recursesubdirs createallsubdirs
[Icons]
Name: "{userprograms}\PlanejaTech - Homologacao"; Filename: "{app}\payload\Abrir-PlanejaTech.cmd"; WorkingDir: "{app}\payload"
