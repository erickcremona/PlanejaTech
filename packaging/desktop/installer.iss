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
