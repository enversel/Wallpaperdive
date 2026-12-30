//go:build windows

package main

import (
	"context"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"syscall"
	"time"
	"unsafe"
)

var (
	user32        = syscall.NewLazyDLL("user32.dll")
	kernel32      = syscall.NewLazyDLL("kernel32.dll")
	gdi32         = syscall.NewLazyDLL("gdi32.dll")
	shell32       = syscall.NewLazyDLL("shell32.dll")
	ole32         = syscall.NewLazyDLL("ole32.dll")
	registerClass = user32.NewProc("RegisterClassExW")
	createWindow  = user32.NewProc("CreateWindowExW")
	defaultProc   = user32.NewProc("DefWindowProcW")
	getMessage    = user32.NewProc("GetMessageW")
	translate     = user32.NewProc("TranslateMessage")
	dispatch      = user32.NewProc("DispatchMessageW")
	postMessage   = user32.NewProc("PostMessageW")
	postQuit      = user32.NewProc("PostQuitMessage")
	setText       = user32.NewProc("SetWindowTextW")
	sendMessage   = user32.NewProc("SendMessageW")
	enabled       = user32.NewProc("EnableWindow")
	showWindow    = user32.NewProc("ShowWindow")
	updateWindow  = user32.NewProc("UpdateWindow")
	destroyWindow = user32.NewProc("DestroyWindow")
	msgBox        = user32.NewProc("MessageBoxW")
	loadCursor    = user32.NewProc("LoadCursorW")
	moduleHandle  = kernel32.NewProc("GetModuleHandleW")
	createMutex   = kernel32.NewProc("CreateMutexW")
	closeHandle   = kernel32.NewProc("CloseHandle")
	createFont    = gdi32.NewProc("CreateFontW")
	deleteObject  = gdi32.NewProc("DeleteObject")
	browseFolder  = shell32.NewProc("SHBrowseForFolderW")
	folderPath    = shell32.NewProc("SHGetPathFromIDListW")
	comInit       = ole32.NewProc("CoInitializeEx")
	comUninit     = ole32.NewProc("CoUninitialize")
	freeMem       = ole32.NewProc("CoTaskMemFree")
)

const (
	wmCommand = 0x0111
	wmClose   = 0x0010
	wmDestroy = 0x0002
	wmSetFont = 0x0030
	wmResult  = 0x8001
	idCheck   = 101
	idRun     = 102
	idFolder  = 103
	idEngines = 104
	wsChild   = 0x40000000
	wsVisible = 0x10000000
	wsTabstop = 0x00010000
	wsVScroll = 0x00200000
)

type wndClass struct {
	Size, Style                                                        uint32
	Proc                                                               uintptr
	ClsExtra, WndExtra                                                 int32
	Instance, Icon, Cursor, Background, MenuName, ClassName, SmallIcon uintptr
}
type point struct{ X, Y int32 }
type message struct {
	Window         uintptr
	Message        uint32
	WParam, LParam uintptr
	Time           uint32
	Point          point
	Private        uint32
}
type browseInfo struct {
	Owner, Root, DisplayName, Title uintptr
	Flags                           uint32
	Callback, Param                 uintptr
	Image                           int32
}
type jobResult struct {
	kind, text, details string
	update              *Update
	engines             *engineCatalog
	preferredEngine     string
	err                 error
}
type app struct {
	root                                                                                 string
	hwnd, check, run, folder, engineButton, engineLabel, rootLabel, status, detail, font uintptr
	engines                                                                              *engineDialog
	busy, serverRunning                                                                  bool
	scale                                                                                float64
	results                                                                              chan jobResult
}

var current *app
var className = syscall.StringToUTF16Ptr("WallpaperdiveLauncherV1")

func utf16(s string) *uint16 {
	// Windows strings must be NUL-terminated; strip untrusted embedded NUL.
	return syscall.StringToUTF16Ptr(strings.ReplaceAll(s, "\x00", ""))
}
func (a *app) px(n int) uintptr { return uintptr(int(float64(n)*a.scale + .5)) }
func writeText(h uintptr, s string) {
	if h != 0 {
		setText.Call(h, uintptr(unsafe.Pointer(utf16(s))))
	}
}
func (a *app) messageBox(text, title string, flags uintptr) uintptr {
	v, _, _ := msgBox.Call(a.hwnd, uintptr(unsafe.Pointer(utf16(text))), uintptr(unsafe.Pointer(utf16(title))), flags)
	return v
}
func (a *app) control(class, text string, style uintptr, x, y, width, height, id int) uintptr {
	h, _, _ := createWindow.Call(0, uintptr(unsafe.Pointer(utf16(class))), uintptr(unsafe.Pointer(utf16(text))), wsChild|wsVisible|style, a.px(x), a.px(y), a.px(width), a.px(height), a.hwnd, uintptr(id), 0, 0)
	if h != 0 && a.font != 0 {
		sendMessage.Call(h, wmSetFont, a.font, 1)
	}
	return h
}
func (a *app) buttons() {
	allow := !a.busy && !a.serverRunning
	var b uintptr
	if allow {
		b = 1
	}
	var f uintptr
	if allow {
		f = 1
	}
	enabled.Call(a.folder, f)
	if a.root == "" {
		b = 0
	}
	enabled.Call(a.check, b)
	enabled.Call(a.run, b)
	enabled.Call(a.engineButton, b)
}
func (a *app) setRoot(root string) {
	a.root = root
	writeText(a.engineLabel, "모델 설치 상태는 선택 창에서 확인")
	if root != "" {
		writeText(a.rootLabel, "프로젝트: "+root)
		if releaseInstall(root) {
			writeText(a.status, "설치판 준비됨. 실행 또는 공식 릴리즈를 확인하세요.")
		} else {
			writeText(a.status, "준비됨. 업데이트를 확인하거나 실행하세요.")
		}
	} else {
		writeText(a.rootLabel, "프로젝트: 선택되지 않음")
		writeText(a.status, "Wallpaperdive 폴더를 먼저 선택하세요.")
	}
	a.buttons()
}
func (a *app) choose() {
	if a.busy || a.serverRunning || a.engines != nil {
		return
	}
	var display, pathbuf [260]uint16
	folderTitle := utf16("start.bat이 있는 Wallpaperdive 폴더 선택")
	bi := browseInfo{Owner: a.hwnd, DisplayName: uintptr(unsafe.Pointer(&display[0])), Title: uintptr(unsafe.Pointer(folderTitle)), Flags: 0x41}
	pidl, _, _ := browseFolder.Call(uintptr(unsafe.Pointer(&bi)))
	runtime.KeepAlive(folderTitle)
	runtime.KeepAlive(&display)
	if pidl == 0 {
		return
	}
	defer freeMem.Call(pidl)
	ok, _, _ := folderPath.Call(pidl, uintptr(unsafe.Pointer(&pathbuf[0])))
	if ok == 0 {
		a.messageBox("폴더 경로를 확인하지 못했습니다.", "Wallpaperdive", 0x30)
		return
	}
	root, e := validateRoot(syscall.UTF16ToString(pathbuf[:]))
	if e != nil {
		a.messageBox(e.Error(), "프로젝트 선택", 0x30)
		return
	}
	a.setRoot(root)
	writeText(a.detail, "선택한 폴더의 start.bat을 실행합니다. 저장된 프로젝트 폴더는 변경하지 않습니다.")
}
func (a *app) emit(r jobResult) { a.results <- r; postMessage.Call(a.hwnd, wmResult, 0, 0) }
func (a *app) begin(status string, task func(string)) {
	if a.busy || a.serverRunning || a.root == "" || a.engines != nil {
		return
	}
	a.busy = true
	a.buttons()
	writeText(a.status, status)
	writeText(a.detail, "")
	root := a.root
	go task(root)
}
func (a *app) checkUpdate() {
	if releaseInstall(a.root) {
		// Release installations have no Git repository and never switch to
		// experimental branches. Open only the fixed official release page.
		if a.busy || a.serverRunning || a.engines != nil {
			return
		}
		r, _, _ := shell32.NewProc("ShellExecuteW").Call(a.hwnd,
			uintptr(unsafe.Pointer(utf16("open"))),
			uintptr(unsafe.Pointer(utf16(releasesURL))), 0, 0, 1)
		if r <= 32 {
			writeText(a.status, "릴리즈 페이지를 열지 못했습니다.")
		} else {
			writeText(a.status, "공식 릴리즈 페이지를 열었습니다.")
		}
		writeText(a.detail, "새 Setup 파일을 내려받아 업데이트하세요. 개발 브랜치 전환은 수행하지 않습니다.\r\n"+releasesURL)
		return
	}
	a.begin("공식 전체 브랜치의 최신 커밋 확인 중…", func(root string) {
		ctx, cancel := context.WithTimeout(context.Background(), 90*time.Second)
		defer cancel()
		git, e := tool("git")
		if e != nil {
			a.emit(jobResult{kind: "check", err: e})
			return
		}
		u, e := checkLatestBranchUpdate(ctx, root, git, runCommand)
		if e != nil {
			a.emit(jobResult{kind: "check", err: e})
			return
		}
		a.emit(jobResult{kind: "check", update: &u})
	})
}
func (a *app) apply(u Update) {
	a.begin("확인한 커밋으로 안전하게 업데이트 중…", func(root string) {
		occupied, e := portBusy()
		if e != nil || occupied {
			if e == nil {
				e = fmt.Errorf("서버가 실행 중입니다. 저장하고 서버 콘솔을 Ctrl+C로 종료한 뒤 업데이트하세요.")
			}
			a.emit(jobResult{kind: "apply", err: e})
			return
		}
		ctx, cancel := context.WithTimeout(context.Background(), 90*time.Second)
		defer cancel()
		git, e := tool("git")
		if e == nil {
			e = applyUpdate(ctx, root, git, u, runCommand)
		}
		a.emit(jobResult{kind: "apply", err: e, text: "업데이트 완료. 실행 시 필요한 설치와 빌드가 자동으로 진행됩니다.", details: "현재 브랜치: " + u.TargetBranch + "\r\n적용한 커밋: " + u.Remote[:7]})
	})
}
func batchCommand(root string) (*exec.Cmd, error) {
	validated, e := validateRoot(root)
	if e != nil {
		return nil, e
	}
	// Resolve only the OS command interpreter, not arbitrary cmd in PATH, and
	// keep the batch command constant; the selected path is the working directory.
	windows := os.Getenv("SystemRoot")
	if windows == "" {
		return nil, fmt.Errorf("Windows 시스템 경로를 확인할 수 없습니다.")
	}
	exe := filepath.Join(windows, "System32", "cmd.exe")
	if !fileExists(exe) {
		return nil, fmt.Errorf("Windows 명령 프로세서를 찾지 못했습니다.")
	}
	cmd := exec.Command(exe, "/d", "/c", `.\start.bat`)
	cmd.Dir = validated
	cmd.Env = launcherEnvironment(validated)
	cmd.SysProcAttr = &syscall.SysProcAttr{CreationFlags: 0x00000010} // CREATE_NEW_CONSOLE
	return cmd, nil
}
func (a *app) runServer() {
	a.begin("실행 준비 중…", func(root string) {
		occupied, e := portBusy()
		if e != nil || occupied {
			if e == nil {
				e = fmt.Errorf("지정된 포트가 이미 사용 중입니다. 기존 서버 콘솔을 확인하세요.")
			}
			a.emit(jobResult{kind: "run", err: e})
			return
		}
		node, e := nodeTool(root)
		if e != nil {
			a.emit(jobResult{kind: "run", err: e})
			return
		}
		npm, e := npmCLI(node)
		if e != nil {
			a.emit(jobResult{kind: "run", err: e})
			return
		}
		ctx, cancel := context.WithTimeout(context.Background(), 12*time.Minute)
		e = prepare(ctx, root, node, npm, runCommand, func(s string) { a.emit(jobResult{kind: "progress", text: s}) })
		cancel()
		if e != nil {
			a.emit(jobResult{kind: "run", err: e})
			return
		}
		occupied, e = portBusy()
		if e != nil || occupied {
			if e == nil {
				e = fmt.Errorf("준비 중 지정 포트가 사용되기 시작했습니다. 기존 서버를 확인하세요.")
			}
			a.emit(jobResult{kind: "run", err: e})
			return
		}
		cmd, e := batchCommand(root)
		if e == nil {
			e = cmd.Start()
		}
		if e != nil {
			a.emit(jobResult{kind: "run", err: e})
			return
		}
		a.emit(jobResult{kind: "started", text: "서버 콘솔 실행됨. 브라우저가 자동으로 열립니다.", details: "종료: 작업을 저장하고 열린 서버 콘솔에서 Ctrl+C.\r\n콘솔이 종료될 때까지 새 서버 실행과 업데이트를 비활성화합니다."})
		e = cmd.Wait()
		a.emit(jobResult{kind: "stopped", err: e, text: "서버 콘솔 종료됨. 다시 실행할 수 있습니다."})
	})
}
func (a *app) process(r jobResult) {
	if strings.HasPrefix(r.kind, "engine-") {
		a.processEngine(r)
		return
	}
	if r.kind == "progress" {
		writeText(a.status, r.text)
		return
	}
	if r.kind == "started" {
		a.busy = false
		a.serverRunning = true
		a.buttons()
		writeText(a.status, r.text)
		writeText(a.detail, r.details)
		return
	}
	if r.kind == "stopped" {
		a.serverRunning = false
		a.busy = false
		a.buttons()
		writeText(a.status, r.text)
		if r.err != nil {
			writeText(a.detail, "서버 콘솔이 종료되었습니다. 문제가 발생했다면 콘솔과 Wallpaperdive 로그를 확인하세요.")
		}
		return
	}
	a.busy = false
	a.buttons()
	if r.err != nil {
		writeText(a.status, "작업을 완료하지 못했습니다. 아래 안내를 확인하세요.")
		writeText(a.detail, strings.ReplaceAll(tail(r.err.Error(), 6500), "\n", "\r\n"))
		return
	}
	if r.kind == "apply" {
		writeText(a.status, r.text)
		writeText(a.detail, r.details)
		return
	}
	if r.kind == "check" && r.update != nil {
		u := *r.update
		d := fmt.Sprintf("현재 브랜치: %s\r\n로컬: %s  |  원격: %s\r\n로컬 앞섬: %d · 원격 앞섬: %d", u.Branch, u.Local[:7], u.Remote[:7], u.Ahead, u.Behind)
		d += "\r\n최신 원격 브랜치: " + u.TargetBranch + " · " + time.Unix(u.TargetTime, 0).Local().Format("2006-01-02 15:04:05")
		if u.TargetAhead > 0 {
			d += "\r\n최신 브랜치의 로컬 커밋이 앞서거나 갈라졌습니다. 기존 작업을 보존합니다."
		}
		if u.Dirty {
			d += "\r\n로컬 변경 사항이 있어 자동 적용할 수 없습니다. 기존 파일은 그대로 유지됩니다."
		}
		writeText(a.detail, d)
		switch {
		case u.Local == u.Remote:
			writeText(a.status, "이미 최신 원격 커밋입니다.")
		case u.canApply():
			occupied, e := portBusy()
			if e != nil || occupied {
				writeText(a.status, "업데이트 있음. 기존 서버를 종료한 뒤 다시 확인하세요.")
				return
			}
			if u.TargetBranch != u.Branch {
				writeText(a.status, "최신 브랜치 "+u.TargetBranch+" 발견.")
			} else {
				writeText(a.status, fmt.Sprintf("새 업데이트 %d개 발견.", u.Behind))
			}
			message := fmt.Sprintf("최신 %s 브랜치의 %s 커밋으로 업데이트할까요?\n기존 로컬 변경이나 커밋을 덮어쓰지 않습니다.", u.TargetBranch, u.Remote[:7])
			if u.TargetBranch != u.Branch {
				message = fmt.Sprintf("현재 %s → 최신 %s 브랜치 (%s)로 전환할까요?\n현재 브랜치와 커밋은 그대로 남으며 변경을 강제 삭제하지 않습니다.", u.Branch, u.TargetBranch, u.Remote[:7])
			}
			if a.messageBox(message, "최신 브랜치 적용", 0x24) == 6 {
				a.apply(u)
			}
		default:
			writeText(a.status, "자동 적용할 수 없는 브랜치 상태입니다. 로컬 파일은 보존했습니다.")
		}
	}
}
func windowProc(hwnd uintptr, msg uint32, wp, lp uintptr) uintptr {
	a := current
	if a != nil {
		switch msg {
		case wmCommand:
			if wp>>16&0xffff == 0 {
				switch wp & 0xffff {
				case idCheck:
					a.checkUpdate()
					return 0
				case idRun:
					a.runServer()
					return 0
				case idEngines:
					a.openEngines()
					return 0
				case idFolder:
					a.choose()
					return 0
				}
			}
		case wmResult:
			select {
			case r := <-a.results:
				a.process(r)
			default:
			}
			return 0
		case wmClose:
			if a.engines != nil {
				// The owned dialog must close first, preserving any install work.
				postMessage.Call(a.engines.hwnd, wmClose, 0, 0)
				return 0
			}
			if a.busy {
				a.messageBox("설치/업데이트 작업이 끝날 때까지 기다려 주세요.", "진행 중", 0x40)
				return 0
			}
			if a.serverRunning && a.messageBox("실행기를 닫아도 서버 콘솔은 계속 실행됩니다. 실행기만 닫을까요?", "서버 실행 중", 0x24) != 6 {
				return 0
			}
			destroyWindow.Call(hwnd)
			return 0
		case wmDestroy:
			postQuit.Call(0)
			return 0
		}
	}
	v, _, _ := defaultProc.Call(hwnd, uintptr(msg), wp, lp)
	return v
}
func initialRoot() string {
	paths := []string{}
	if exe, e := os.Executable(); e == nil {
		paths = append(paths, filepath.Dir(exe))
	}
	if dir, e := os.Getwd(); e == nil {
		paths = append(paths, dir)
	}
	if drive := os.Getenv("SystemDrive"); drive != "" {
		paths = append(paths, drive+`\Wallpaperdive`)
	}
	for _, p := range paths {
		if root, e := validateRoot(p); e == nil {
			return root
		}
	}
	return ""
}
func createApp() (*app, error) {
	scale := 1.0
	dpiAware := user32.NewProc("SetProcessDPIAware")
	if dpiAware.Find() == nil {
		dpiAware.Call()
	}
	dpiProc := user32.NewProc("GetDpiForSystem")
	if dpiProc.Find() == nil {
		dpi, _, _ := dpiProc.Call()
		if dpi >= 72 && dpi <= 384 {
			scale = float64(dpi) / 96
		}
	}
	a := &app{scale: scale, results: make(chan jobResult, 32)}
	hinst, _, _ := moduleHandle.Call(0)
	cursor, _, _ := loadCursor.Call(0, 32512)
	c := wndClass{Size: uint32(unsafe.Sizeof(wndClass{})), Proc: syscall.NewCallback(windowProc), Instance: hinst, Cursor: cursor, Background: 6, ClassName: uintptr(unsafe.Pointer(className))}
	if n, _, e := registerClass.Call(uintptr(unsafe.Pointer(&c))); n == 0 {
		return nil, fmt.Errorf("창 클래스 생성 실패: %v", e)
	}
	current = a
	hwnd, _, e := createWindow.Call(0, uintptr(unsafe.Pointer(className)), uintptr(unsafe.Pointer(utf16("Wallpaperdive · 서버 실행기"))), 0x00CA0000, 0x80000000, 0x80000000, a.px(640), a.px(444), 0, 0, hinst, 0)
	if hwnd == 0 {
		return nil, fmt.Errorf("실행기 창 생성 실패: %v", e)
	}
	a.hwnd = hwnd
	font, _, _ := createFont.Call(uintptr(int32(-int32(a.px(16)))), 0, 0, 0, 400, 0, 0, 0, 1, 0, 0, 5, 0, uintptr(unsafe.Pointer(utf16("맑은 고딕"))))
	a.font = font
	a.control("STATIC", "Wallpaperdive", 0, 20, 12, 590, 26, 0)
	a.rootLabel = a.control("STATIC", "프로젝트:", 0x8000, 20, 44, 460, 24, 0)
	a.folder = a.control("BUTTON", "폴더 선택", wsTabstop, 492, 42, 110, 30, idFolder)
	a.check = a.control("BUTTON", "업데이트 확인", wsTabstop, 20, 83, 282, 45, idCheck)
	a.run = a.control("BUTTON", "실행", wsTabstop|1, 320, 83, 282, 45, idRun)
	a.engineButton = a.control("BUTTON", "분절 엔진 선택 / 다운로드", wsTabstop, 20, 141, 282, 38, idEngines)
	a.engineLabel = a.control("STATIC", "", 0, 320, 150, 282, 32, 0)
	a.status = a.control("STATIC", "준비 중…", 0, 20, 192, 585, 44, 0)
	a.detail = a.control("EDIT", "", 0x00800000|wsVScroll|0x0004|0x0800, 20, 240, 582, 137, 0)
	if a.check == 0 || a.run == 0 || a.folder == 0 || a.status == 0 || a.detail == 0 || a.rootLabel == 0 || a.engineButton == 0 || a.engineLabel == 0 {
		destroyWindow.Call(hwnd)
		return nil, fmt.Errorf("실행기 컨트롤을 만들지 못했습니다.")
	}
	a.setRoot(initialRoot())
	writeText(a.detail, "실행 시 필요한 Node.js 패키지 설치와 빌드를 자동으로 처리한 뒤 start.bat을 실행합니다.\r\n업데이트는 확인 후 적용하며, 저장된 프로젝트 데이터와 로컬 소스를 강제로 변경하지 않습니다.")
	return a, nil
}

// CI uses the same verified entry point as the Run button, before invoking
// the installed batch file and checking its local HTTP response.
func releaseSmoke() error {
	root := initialRoot()
	if !releaseInstall(root) {
		return fmt.Errorf("설치판을 확인하지 못했습니다.")
	}
	node, e := nodeTool(root)
	if e != nil {
		return e
	}
	npm, e := npmCLI(node)
	if e != nil {
		return e
	}
	ctx, cancel := context.WithTimeout(context.Background(), 12*time.Minute)
	defer cancel()
	return prepare(ctx, root, node, npm, runCommand, func(msg string) { fmt.Println(msg) })
}

func main() {
	runtime.LockOSThread()
	if len(os.Args) == 2 && os.Args[1] == "--release-smoke-test" {
		if e := releaseSmoke(); e != nil {
			fmt.Fprintln(os.Stderr, e)
			os.Exit(1)
		}
		return
	}
	smoke := len(os.Args) == 2 && os.Args[1] == "--smoke-test"
	// Only one launcher in the user's Windows session; never force-close a
	// server or another instance.
	mutex, _, err := createMutex.Call(0, 0, uintptr(unsafe.Pointer(utf16(`Local\WallpaperdiveLauncher-v1`))))
	if mutex != 0 {
		defer closeHandle.Call(mutex)
	} else {
		if smoke {
			os.Exit(1)
		}
		msgBox.Call(0, uintptr(unsafe.Pointer(utf16("실행기 중복 실행 보호를 초기화할 수 없습니다."))), uintptr(unsafe.Pointer(utf16("Wallpaperdive"))), 0x10)
		return
	}
	if err == syscall.Errno(183) {
		if smoke {
			os.Exit(1)
		}
		msgBox.Call(0, uintptr(unsafe.Pointer(utf16("Wallpaperdive 실행기가 이미 열려 있습니다."))), uintptr(unsafe.Pointer(utf16("Wallpaperdive"))), 0x40)
		return
	}
	hr, _, _ := comInit.Call(0, 2)
	if int32(hr) >= 0 {
		defer comUninit.Call()
	}
	a, e := createApp()
	if smoke {
		if e != nil {
			os.Exit(1)
		}
		destroyWindow.Call(a.hwnd)
		if a.font != 0 {
			deleteObject.Call(a.font)
		}
		return
	}
	if e != nil {
		msgBox.Call(0, uintptr(unsafe.Pointer(utf16(e.Error()))), uintptr(unsafe.Pointer(utf16("Wallpaperdive"))), 0x10)
		return
	}
	if a.font != 0 {
		defer deleteObject.Call(a.font)
	}
	showWindow.Call(a.hwnd, 1)
	updateWindow.Call(a.hwnd)
	var m message
	for {
		r, _, _ := getMessage.Call(uintptr(unsafe.Pointer(&m)), 0, 0, 0)
		if int32(r) <= 0 {
			break
		}
		translate.Call(uintptr(unsafe.Pointer(&m)))
		dispatch.Call(uintptr(unsafe.Pointer(&m)))
	}
}
