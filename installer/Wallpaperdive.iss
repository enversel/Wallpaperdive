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
LanguageDetectionMethod=uilanguage

[Languages]
Name: "english"; MessagesFile: "compiler:Default.isl"
Name: "korean"; MessagesFile: "compiler:Languages\Korean.isl"
Name: "chinese"; MessagesFile: "..\release-build\ChineseSimplified.isl"
Name: "japanese"; MessagesFile: "compiler:Languages\Japanese.isl"
Name: "russian"; MessagesFile: "compiler:Languages\Russian.isl"
Name: "spanish"; MessagesFile: "compiler:Languages\Spanish.isl"
Name: "brazilian"; MessagesFile: "compiler:Languages\BrazilianPortuguese.isl"
Name: "german"; MessagesFile: "compiler:Languages\German.isl"
Name: "french"; MessagesFile: "compiler:Languages\French.isl"
Name: "polish"; MessagesFile: "compiler:Languages\Polish.isl"

[CustomMessages]
english.WpdLaunch=Open Wallpaperdive Launcher
korean.WpdLaunch=Wallpaperdive 실행기 열기
chinese.WpdLaunch=打开 Wallpaperdive 启动器
japanese.WpdLaunch=Wallpaperdive ランチャーを開く
russian.WpdLaunch=Открыть лаунчер Wallpaperdive
spanish.WpdLaunch=Abrir el iniciador de Wallpaperdive
brazilian.WpdLaunch=Abrir o iniciador do Wallpaperdive
german.WpdLaunch=Wallpaperdive-Launcher öffnen
french.WpdLaunch=Ouvrir le lanceur Wallpaperdive
polish.WpdLaunch=Otwórz program uruchamiający Wallpaperdive
english.WpdDataFolder=Choose a separate application folder. The Wallpaperdive data folder contains your projects and models, and will not be changed.
korean.WpdDataFolder=별도의 설치 폴더를 선택하세요. 프로젝트 및 모델이 저장된 Wallpaperdive 데이터 폴더는 변경하지 않습니다.
chinese.WpdDataFolder=请选择单独的应用程序目录。包含项目和模型的 Wallpaperdive 数据目录不会被更改。
japanese.WpdDataFolder=別のインストール先を選択してください。プロジェクトやモデルがある Wallpaperdive データフォルダーは変更されません。
russian.WpdDataFolder=Выберите отдельную папку приложения. Папка данных Wallpaperdive с проектами и моделями не будет изменена.
spanish.WpdDataFolder=Elige una carpeta de aplicación independiente. La carpeta de datos de Wallpaperdive contiene tus proyectos y modelos y no se modificará.
brazilian.WpdDataFolder=Escolha uma pasta separada para o aplicativo. A pasta de dados do Wallpaperdive contém seus projetos e modelos e não será alterada.
german.WpdDataFolder=Wählen Sie einen separaten Anwendungsordner. Der Wallpaperdive-Datenordner mit Ihren Projekten und Modellen wird nicht geändert.
french.WpdDataFolder=Choisissez un dossier d’application distinct. Le dossier de données Wallpaperdive contient vos projets et modèles et ne sera pas modifié.
polish.WpdDataFolder=Wybierz osobny folder aplikacji. Folder danych Wallpaperdive zawiera projekty i modele i nie zostanie zmieniony.
english.WpdGitFolder=Choose a separate application folder. Setup will not overwrite a Git checkout.
korean.WpdGitFolder=별도의 설치 폴더를 선택하세요. Git 작업 폴더는 덮어쓰지 않습니다.
chinese.WpdGitFolder=请选择单独的应用程序目录。安装程序不会覆盖 Git 工作区。
japanese.WpdGitFolder=別のインストール先を選択してください。Git の作業フォルダーは上書きしません。
russian.WpdGitFolder=Выберите отдельную папку приложения. Установщик не перезапишет рабочую копию Git.
spanish.WpdGitFolder=Elige una carpeta de aplicación independiente. El instalador no sobrescribirá un repositorio de trabajo de Git.
brazilian.WpdGitFolder=Escolha uma pasta separada para o aplicativo. O instalador não substituirá um checkout do Git.
german.WpdGitFolder=Wählen Sie einen separaten Anwendungsordner. Ein Git-Arbeitsverzeichnis wird nicht überschrieben.
french.WpdGitFolder=Choisissez un dossier d’application distinct. L’installation n’écrasera pas un répertoire de travail Git.
polish.WpdGitFolder=Wybierz osobny folder aplikacji. Instalator nie nadpisze katalogu roboczego Git.
english.WpdNonEmpty=Choose a new or empty directory. Setup will not overwrite arbitrary existing files.
korean.WpdNonEmpty=새 폴더나 빈 폴더를 선택하세요. 기존의 임의 파일은 덮어쓰지 않습니다.
chinese.WpdNonEmpty=请选择新建或空目录。安装程序不会覆盖任意现有文件。
japanese.WpdNonEmpty=新規または空のフォルダーを選択してください。既存の任意のファイルは上書きしません。
russian.WpdNonEmpty=Выберите новую или пустую папку. Установщик не перезапишет произвольные существующие файлы.
spanish.WpdNonEmpty=Elige un directorio nuevo o vacío. El instalador no sobrescribirá archivos existentes arbitrarios.
brazilian.WpdNonEmpty=Escolha um diretório novo ou vazio. O instalador não substituirá arquivos existentes arbitrários.
german.WpdNonEmpty=Wählen Sie ein neues oder leeres Verzeichnis. Vorhandene beliebige Dateien werden nicht überschrieben.
french.WpdNonEmpty=Choisissez un dossier nouveau ou vide. L’installation n’écrasera pas de fichiers existants quelconques.
polish.WpdNonEmpty=Wybierz nowy lub pusty katalog. Instalator nie nadpisze dowolnych istniejących plików.
english.WpdInUse=Close the Wallpaperdive Launcher and save/stop the server console before installing. Application files are still in use.
korean.WpdInUse=설치 전에 Wallpaperdive 실행기를 닫고 서버 콘솔을 저장·종료하세요. 프로그램 파일이 사용 중입니다.
chinese.WpdInUse=安装前请关闭 Wallpaperdive 启动器，并保存并停止服务器控制台。应用程序文件仍在使用中。
japanese.WpdInUse=インストール前に Wallpaperdive ランチャーを閉じ、保存してサーバーコンソールを停止してください。ファイルは使用中です。
russian.WpdInUse=Перед установкой закройте лаунчер Wallpaperdive, сохраните работу и остановите сервер. Файлы приложения ещё используются.
spanish.WpdInUse=Antes de instalar, cierra el iniciador de Wallpaperdive, guarda los cambios y detén la consola del servidor. Los archivos de la aplicación siguen en uso.
brazilian.WpdInUse=Antes de instalar, feche o iniciador do Wallpaperdive, salve as alterações e pare o console do servidor. Os arquivos do aplicativo ainda estão em uso.
german.WpdInUse=Schließen Sie vor der Installation den Wallpaperdive-Launcher, speichern Sie Ihre Arbeit und beenden Sie den Server. Anwendungsdateien sind noch in Gebrauch.
french.WpdInUse=Avant l’installation, fermez le lanceur Wallpaperdive, enregistrez votre travail et arrêtez le serveur. Des fichiers de l’application sont encore utilisés.
polish.WpdInUse=Przed instalacją zamknij program uruchamiający Wallpaperdive, zapisz pracę i zatrzymaj serwer. Pliki aplikacji są nadal używane.
english.WpdUninstallGuard=Save and stop the server, then check that user data is stored outside the installation folder before uninstalling. No files were removed.
korean.WpdUninstallGuard=저장하고 서버를 종료한 다음, 설치 폴더 밖에 사용자 데이터가 있는지 확인한 뒤 제거하세요. 파일은 삭제되지 않았습니다.
chinese.WpdUninstallGuard=请保存并停止服务器，然后确认用户数据位于安装目录之外，再进行卸载。未删除任何文件。
japanese.WpdUninstallGuard=保存してサーバーを停止し、ユーザーデータがインストール先の外にあることを確認してからアンインストールしてください。ファイルは削除されていません。
russian.WpdUninstallGuard=Сохраните работу и остановите сервер. Перед удалением проверьте, что данные пользователя находятся вне папки установки. Файлы не удалены.
spanish.WpdUninstallGuard=Guarda los cambios y detén el servidor. Antes de desinstalar, verifica que los datos del usuario estén fuera de la carpeta de instalación. No se eliminó ningún archivo.
brazilian.WpdUninstallGuard=Salve as alterações e pare o servidor. Antes de desinstalar, verifique se os dados do usuário estão fora da pasta de instalação. Nenhum arquivo foi removido.
german.WpdUninstallGuard=Speichern Sie Ihre Arbeit und beenden Sie den Server. Prüfen Sie vor der Deinstallation, ob Benutzerdaten außerhalb des Installationsordners liegen. Es wurden keine Dateien entfernt.
french.WpdUninstallGuard=Enregistrez votre travail et arrêtez le serveur. Avant la désinstallation, vérifiez que les données utilisateur sont hors du dossier d’installation. Aucun fichier n’a été supprimé.
polish.WpdUninstallGuard=Zapisz pracę i zatrzymaj serwer. Przed odinstalowaniem upewnij się, że dane użytkownika znajdują się poza folderem instalacji. Nie usunięto żadnych plików.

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
Filename: "{app}\WallpaperdiveLauncher.exe"; Description: "{cm:WpdLaunch}"; Flags: nowait postinstall skipifsilent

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
    Result := CustomMessage('WpdDataFolder')
  else if DirExists(AddBackslash(Dir) + '.git') or FileExists(AddBackslash(Dir) + '.git') then
    Result := CustomMessage('WpdGitFolder')
  else if DirExists(Dir) and NonEmptyDir(Dir) and
          not (FileExists(AddBackslash(Dir) + '.wallpaperdive-release') and FileExists(AddBackslash(Dir) + 'unins000.exe')) then
    Result := CustomMessage('WpdNonEmpty')
  else if AppFilesInUse(Dir) then
    Result := CustomMessage('WpdInUse');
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
  Log('Wallpaperdive Setup language: ' + ActiveLanguage());
  Result := DirectoryError();
end;

function InitializeUninstall(): Boolean;
var
  Dir: String;
begin
  Dir := ExpandConstant('{app}');
  Result := not DataDirectoryOverlap(Dir) and not AppFilesInUse(Dir);
  if not Result then
    SuppressibleMsgBox(CustomMessage('WpdUninstallGuard'), mbError, MB_OK, IDOK);
end;
