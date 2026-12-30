#define AppName "Wallpaperdive"
#ifndef AppVersion
  #define AppVersion "0.1.0"
#endif

[Setup]
AppId=Wallpaperdive.Enversel
AppName={#AppName}
AppVersion={#AppVersion}
AppPublisher=enversel
AppPublisherURL=https://github.com/enversel/Wallpaperdive
AppSupportURL=https://github.com/enversel/Wallpaperdive/issues
AppUpdatesURL=https://github.com/enversel/Wallpaperdive/releases/latest
DefaultDirName={localappdata}\Programs\Wallpaperdive
DefaultGroupName=Wallpaperdive
DisableDirPage=no
DisableProgramGroupPage=yes
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
MinVersion=10.0
OutputDir=..\release-build\output
OutputBaseFilename=Wallpaperdive-Setup
Compression=lzma2
SolidCompression=yes
WizardStyle=modern
UninstallDisplayIcon={app}\WallpaperdiveLauncher.exe
AppMutex=Local\WallpaperdiveLauncher-v1
CloseApplications=no
RestartApplications=no
LicenseFile=..\LICENSE
SetupLogging=yes

[Languages]
Name: "english"; MessagesFile: "compiler:Default.isl"

[Tasks]
Name: "desktopicon"; Description: "{cm:CreateDesktopIcon}"; GroupDescription: "{cm:AdditionalIcons}"

[Files]
Source: "..\release-build\payload\*"; DestDir: "{app}"; Excludes: ".wallpaperdive-release"; Flags: ignoreversion recursesubdirs createallsubdirs
; The install marker must be copied even if a previous marker is newer.
Source: "..\release-build\payload\.wallpaperdive-release"; DestDir: "{app}"; Flags: ignoreversion

[Icons]
Name: "{autoprograms}\Wallpaperdive"; Filename: "{app}\WallpaperdiveLauncher.exe"; WorkingDir: "{app}"
Name: "{autodesktop}\Wallpaperdive"; Filename: "{app}\WallpaperdiveLauncher.exe"; WorkingDir: "{app}"; Tasks: desktopicon

[Run]
Filename: "{app}\WallpaperdiveLauncher.exe"; Description: "Open Wallpaperdive Launcher"; Flags: nowait postinstall skipifsilent

[UninstallDelete]
; Generated application-local build/cache only; do not clean project/model data.
Type: filesandordirs; Name: "{app}\node_modules"
Type: filesandordirs; Name: "{app}\dist"

[Code]
function NonEmptyDir(const Dir: String): Boolean;
var
  Rec: TFindRec;
begin
  Result := False;
  if FindFirst(AddBackslash(Dir) + '*', Rec) then
  begin
    try
      repeat
        if (Rec.Name <> '.') and (Rec.Name <> '..') then
        begin
          Result := True;
          Exit;
        end;
      until not FindNext(Rec);
    finally
      FindClose(Rec);
    end;
  end;
end;

function PathsOverlap(const A, B: String): Boolean;
var
  X, Y: String;
begin
  Result := False;
  if (A = '') or (B = '') then Exit;
  X := Lowercase(AddBackslash(ExpandFileName(A)));
  Y := Lowercase(AddBackslash(ExpandFileName(B)));
  Result := (Pos(X, Y) = 1) or (Pos(Y, X) = 1);
end;

function DataDirectoryOverlap(const Dir: String): Boolean;
begin
  Result := PathsOverlap(Dir, ExpandConstant('{localappdata}\Wallpaperdive')) or
    PathsOverlap(Dir, GetEnv('WALLPAPERDIVE_HOME')) or
    PathsOverlap(Dir, GetEnv('WALLPAPERDIVE_ENGINES_DIR'));
end;

function ReplaceableFile(const Filename: String): Boolean;
var
  Stream: TFileStream;
begin
  Result := True;
  if not FileExists(Filename) then Exit;
  try
    { fmOpenReadWrite (2) or fmShareExclusive ($10); opening never writes. }
    Stream := TFileStream.Create(Filename, $12);
    Stream.Free;
  except
    Result := False;
  end;
end;

function AppFilesInUse(const Dir: String): Boolean;
begin
  Result := not ReplaceableFile(AddBackslash(Dir) + 'runtime\node\node.exe') or
            not ReplaceableFile(AddBackslash(Dir) + 'WallpaperdiveLauncher.exe');
end;

function DirectoryError(): String;
var
  Dir: String;
begin
  Result := '';
  Dir := WizardDirValue;
  if DataDirectoryOverlap(Dir) then
    Result := 'Choose a separate application folder. The Wallpaperdive data folder contains your projects and models, and will not be changed.'
  else if DirExists(AddBackslash(Dir) + '.git') or FileExists(AddBackslash(Dir) + '.git') then
    Result := 'Choose a separate application folder. Setup will not overwrite a Git checkout.'
  else if DirExists(Dir) and NonEmptyDir(Dir) and
          not (FileExists(AddBackslash(Dir) + '.wallpaperdive-release') and FileExists(AddBackslash(Dir) + 'unins000.exe')) then
    Result := 'Choose a new or empty directory. Setup will not overwrite arbitrary existing files.'
  else if AppFilesInUse(Dir) then
    Result := 'Close the Wallpaperdive Launcher and save/stop the server console before installing. Application files are still in use.';
end;

function NextButtonClick(CurPageID: Integer): Boolean;
var
  Error: String;
begin
  Result := True;
  if CurPageID = wpSelectDir then
  begin
    Error := DirectoryError();
    if Error <> '' then
    begin
      SuppressibleMsgBox(Error, mbError, MB_OK, IDOK);
      Result := False;
    end;
  end;
end;

function PrepareToInstall(var NeedsRestart: Boolean): String;
begin
  { Recheck silent installs too; the destination must not be arbitrary,
    contain user data, or host a running Wallpaperdive server. }
  Result := DirectoryError();
end;

function InitializeUninstall(): Boolean;
var
  Dir: String;
begin
  Dir := ExpandConstant('{app}');
  Result := not DataDirectoryOverlap(Dir) and not AppFilesInUse(Dir);
  if not Result then
    SuppressibleMsgBox('Save and stop the server, then check that user data is stored outside the installation folder before uninstalling. No files were removed.', mbError, MB_OK, IDOK);
end;
