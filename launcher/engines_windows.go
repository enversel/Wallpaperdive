//go:build windows

package main

import (
	"context"
	"errors"
	"fmt"
	"runtime"
	"strings"
	"syscall"
	"time"
	"unsafe"
)

const (
	idEngineList    = 201
	idEngineRefresh = 202
	idEngineInstall = 203
	idEngineSelect  = 204
	idEngineClose   = 205
	idEngineFolder  = 206

	lbAddString    = 0x0180
	lbResetContent = 0x0184
	lbSetCurSel    = 0x0186
	lbGetCurSel    = 0x0188
	lbnSelChange   = 1
)

var engineClassName = syscall.StringToUTF16Ptr("WallpaperdiveLauncherEnginesV1")
var engineClassRegistered bool

type engineDialog struct {
	hwnd, list, detail, status, install, selectModel, refresh, close, folder, storePath uintptr
	catalog                                                                             engineCatalog
	busy                                                                                bool
}

func (a *app) engineControl(class, label string, style uintptr, x, y, width, height, id int) uintptr {
	h, _, _ := createWindow.Call(0, uintptr(unsafe.Pointer(utf16(class))), uintptr(unsafe.Pointer(utf16(label))), wsChild|wsVisible|style, a.px(x), a.px(y), a.px(width), a.px(height), a.engines.hwnd, uintptr(id), 0, 0)
	if h != 0 && a.font != 0 {
		sendMessage.Call(h, wmSetFont, a.font, 1)
	}
	return h
}

func registerEngineWindow() error {
	if engineClassRegistered {
		return nil
	}
	hinst, _, _ := moduleHandle.Call(0)
	cursor, _, _ := loadCursor.Call(0, 32512)
	c := wndClass{Size: uint32(unsafe.Sizeof(wndClass{})), Proc: syscall.NewCallback(engineWindowProc), Instance: hinst, Cursor: cursor, Background: 6, ClassName: uintptr(unsafe.Pointer(engineClassName))}
	if n, _, e := registerClass.Call(uintptr(unsafe.Pointer(&c))); n == 0 {
		return fmt.Errorf(tr("분절 엔진 창 클래스 생성 실패: %v"), e)
	}
	engineClassRegistered = true
	return nil
}

func (a *app) openEngines() {
	if a.busy || a.serverRunning || a.root == "" || a.engines != nil {
		return
	}
	if _, e := engineScriptPath(a.root); e != nil {
		a.messageBox(e.Error(), tr("분절 엔진"), 0x40)
		return
	}
	if occupied, e := portBusy(); e != nil || occupied {
		a.messageBox(tr("기존 서버를 종료한 후 분절 엔진을 관리하세요."), tr("분절 엔진"), 0x40)
		return
	}
	if e := registerEngineWindow(); e != nil {
		a.messageBox(e.Error(), tr("분절 엔진"), 0x30)
		return
	}
	d := &engineDialog{}
	a.engines = d
	hinst, _, _ := moduleHandle.Call(0)
	hwnd, _, e := createWindow.Call(0, uintptr(unsafe.Pointer(engineClassName)), uintptr(unsafe.Pointer(utf16(tr("Wallpaperdive · 분절 엔진 선택 및 다운로드")))), 0x00CA0000, 0x80000000, 0x80000000, a.px(714), a.px(585), a.hwnd, 0, hinst, 0)
	if hwnd == 0 {
		a.engines = nil
		a.messageBox(fmt.Sprintf(tr("분절 엔진 창 생성 실패: %v"), e), tr("분절 엔진"), 0x30)
		return
	}
	d.hwnd = hwnd
	a.engineControl("STATIC", tr("분절 엔진 선택 및 다운로드"), 0, 20, 12, 664, 25, 0)
	a.engineControl("STATIC", tr("설치된 엔진은 Git 외부의 사용자 모델 저장소에 유지됩니다."), 0, 20, 40, 664, 27, 0)
	d.storePath = a.engineControl("EDIT", tr("모델 저장소 확인 중…"), 0x00800000|0x0080|0x0800|wsTabstop, 20, 72, 469, 30, 0)
	d.folder = a.engineControl("BUTTON", tr("모델 폴더 찾기"), wsTabstop, 499, 68, 186, 38, idEngineFolder)
	d.list = a.engineControl("LISTBOX", "", wsTabstop|wsVScroll|0x00800000|1, 20, 122, 665, 145, idEngineList)
	d.detail = a.engineControl("EDIT", tr("모델 목록 확인 중…"), 0x00800000|wsVScroll|0x0004|0x0800|wsTabstop, 20, 273, 665, 143, 0)
	d.status = a.engineControl("STATIC", "", 0, 20, 424, 665, 48, 0)
	d.refresh = a.engineControl("BUTTON", tr("새로고침"), wsTabstop, 20, 480, 115, 40, idEngineRefresh)
	d.install = a.engineControl("BUTTON", tr("다운로드"), wsTabstop, 144, 480, 193, 40, idEngineInstall)
	d.selectModel = a.engineControl("BUTTON", tr("이 엔진 사용"), wsTabstop, 346, 480, 192, 40, idEngineSelect)
	d.close = a.engineControl("BUTTON", tr("닫기"), wsTabstop, 547, 480, 138, 40, idEngineClose)
	if d.list == 0 || d.detail == 0 || d.status == 0 || d.refresh == 0 || d.install == 0 || d.selectModel == 0 || d.close == 0 || d.folder == 0 || d.storePath == 0 {
		destroyWindow.Call(hwnd)
		a.messageBox(tr("분절 엔진 창 컨트롤을 만들지 못했습니다."), tr("분절 엔진"), 0x30)
		return
	}
	enabled.Call(a.hwnd, 0)
	showWindow.Call(hwnd, 1)
	updateWindow.Call(hwnd)
	a.engineBegin("list", "")
}

func boolParam(b bool) uintptr {
	if b {
		return 1
	}
	return 0
}

func (d *engineDialog) selectedModel() (engineModel, bool) {
	i, _, _ := sendMessage.Call(d.list, lbGetCurSel, 0, 0)
	if i >= uintptr(len(d.catalog.Engines)) {
		return engineModel{}, false
	}
	return d.catalog.Engines[i], true
}
func (d *engineDialog) updateControls() {
	m, ok := d.selectedModel()
	writeText(d.install, tr("다운로드"))
	writeText(d.selectModel, tr("이 엔진 사용"))
	if ok && m.Installed {
		writeText(d.install, tr("✅ 설치 완료"))
	}
	if ok && m.ID == d.catalog.Selected && m.Installed {
		writeText(d.selectModel, tr("✅ 선택됨"))
	}
	enabled.Call(d.list, boolParam(!d.busy))
	enabled.Call(d.folder, boolParam(!d.busy))
	enabled.Call(d.refresh, boolParam(!d.busy))
	enabled.Call(d.close, boolParam(!d.busy))
	enabled.Call(d.install, boolParam(!d.busy && ok && !m.Installed))
	enabled.Call(d.selectModel, boolParam(!d.busy && ok && m.Installed && m.Kind != "upscale" && m.ID != d.catalog.Selected))
}
func (d *engineDialog) showSelection() {
	m, ok := d.selectedModel()
	if !ok {
		writeText(d.detail, tr("분절 엔진을 선택하세요."))
		d.updateControls()
		return
	}
	state := tr("미설치")
	if m.Installed {
		state = tr("✅ 설치 완료")
		if m.ID == d.catalog.Selected {
			state += tr(" · 현재 선택됨")
		}
	}
	lines := []string{
		tr("엔진: ") + m.Name,
		tr("권장 사양: ") + m.Requirements,
		tr("모델 용량: ") + modelSize(m.DownloadBytes) + tr(" (공통 실행 환경 별도)"),
		tr("상태: ") + state,
		tr("다운로드 출처: ") + m.SourceURL,
	}
	if m.OfficialURL != "" && m.OfficialURL != m.SourceURL {
		lines = append(lines, tr("공식 프로젝트: ")+m.OfficialURL)
	}
	if m.Reason != "" {
		lines = append(lines, tr("안내: ")+m.Reason)
	}
	writeText(d.detail, strings.Join(lines, "\r\n"))
	d.updateControls()
}
func (d *engineDialog) render(c engineCatalog, preferred string) {
	d.catalog = c
	if c.StorePath != "" {
		writeText(d.storePath, c.StorePath)
	} else {
		writeText(d.storePath, tr("이 브랜치는 모델 폴더 지정 미지원"))
	}
	sendMessage.Call(d.list, lbResetContent, 0, 0)
	index := 0
	for i, m := range c.Engines {
		label := tr("미설치  ·  ") + m.Name
		if m.Installed {
			label = "✅  ·  " + m.Name
		}
		if m.ID == c.Selected {
			label += tr("  [사용 중]")
		}
		sendMessage.Call(d.list, lbAddString, 0, uintptr(unsafe.Pointer(utf16(label))))
		if m.ID == preferred || (preferred == "" && m.ID == c.Selected) {
			index = i
		}
	}
	if len(c.Engines) > 0 {
		sendMessage.Call(d.list, lbSetCurSel, uintptr(index), 0)
	}
	d.showSelection()
}
func (a *app) engineBegin(action, id string) {
	d := a.engines
	if d == nil || d.busy {
		return
	}
	if action != "list" && action != "set-store" {
		m, ok := d.selectedModel()
		if !ok || id != m.ID || (action != "install" && action != "select") ||
			(action == "install" && m.Installed) || (action == "select" && (!m.Installed || m.Kind == "upscale" || id == d.catalog.Selected)) {
			return
		}
	}
	d.busy = true
	d.updateControls()
	text := tr("설치된 엔진 검증 중…")
	if action == "install" {
		text = tr("모델 다운로드 및 설치 준비 중… (용량과 인터넷 속도에 따라 시간이 걸릴 수 있습니다.)")
	} else if action == "set-store" {
		text = tr("모델 저장소를 변경하고 있습니다…")
	} else if action == "select" {
		text = tr("사용할 엔진을 저장하고 있습니다…")
	}
	writeText(d.status, text)
	root := a.root
	go func() {
		node, e := nodeTool(root)
		if e != nil {
			a.emit(jobResult{kind: "engine-finished", err: e})
			return
		}
		// The list is bounded by a short read timeout. A real download/install
		// instead follows manager termination without a launcher wall-clock cut-off.
		list := func() (engineCatalog, error) {
			ctx, cancel := context.WithTimeout(context.Background(), 90*time.Second)
			defer cancel()
			version, e := runCommand(ctx, root, node, "--version")
			if e != nil {
				return engineCatalog{}, e
			}
			if !supportedNode(version) {
				return engineCatalog{}, fmt.Errorf(tr("Node.js 22.17 이상이 필요합니다. 현재: %s"), tail(version, 40))
			}
			return engineList(ctx, root, node, runCommand)
		}
		if action == "set-store" {
			if occupied, err := portBusy(); err != nil || occupied {
				a.emit(jobResult{kind: "engine-finished", err: errors.New(tr("기존 서버를 종료한 후 모델 폴더를 변경하세요."))})
				return
			}
			ctx, cancel := context.WithTimeout(context.Background(), 90*time.Second)
			e = engineSetStore(ctx, root, node, id, runCommand)
			cancel()
		} else if action != "list" {
			if occupied, err := portBusy(); err != nil || occupied {
				a.emit(jobResult{kind: "engine-finished", err: errors.New(tr("기존 서버를 종료한 후 분절 엔진을 관리하세요."))})
				return
			}
			// Recheck the catalog immediately before install/select. A stale
			// button never authorizes an unknown engine ID.
			current, err := list()
			m, ok := current.model(id)
			if err != nil || !ok || (action == "select" && !m.Installed) {
				if err == nil {
					err = errors.New(tr("모델 설치 상태가 변경되었습니다. 새로고침 후 다시 시도하세요."))
				}
				a.emit(jobResult{kind: "engine-finished", err: err})
				return
			}
			if action == "select" || !m.Installed {
				e = engineAction(context.Background(), root, node, action, id, func(s string) { a.emit(jobResult{kind: "engine-progress", text: s}) })
			}
		}
		c, listErr := list()
		if listErr != nil {
			if e == nil {
				e = listErr
			}
			a.emit(jobResult{kind: "engine-finished", err: e, preferredEngine: id})
			return
		}
		if e == nil && action == "install" && !c.installed(id) {
			e = errors.New(tr("다운로드가 끝났지만 모델/실행 환경 검증이 완료되지 않았습니다."))
		}
		if e == nil && action == "set-store" && !strings.EqualFold(c.StorePath, id) {
			e = errors.New(tr("선택한 모델 저장소의 저장을 확인하지 못했습니다."))
		}
		if e == nil && action == "select" && c.Selected != id {
			e = errors.New(tr("선택한 엔진의 저장을 확인하지 못했습니다."))
		}
		status := tr("설치된 모델을 확인했습니다.")
		if action == "install" {
			status = tr("✅ 다운로드 및 실행 환경 확인 완료.")
		} else if action == "set-store" {
			status = tr("✅ 모델 폴더 변경 완료. 기존 파일은 이동하지 않았습니다.")
			id = ""
		} else if action == "select" {
			status = tr("✅ 사용할 분절 엔진을 저장했습니다.")
		}
		a.emit(jobResult{kind: "engine-finished", err: e, text: status, engines: &c, preferredEngine: id})
	}()
}

func (a *app) chooseModelFolder() {
	d := a.engines
	if d == nil || d.busy {
		return
	}
	var display, pathbuf [260]uint16
	title := utf16(tr("모델 저장소(Engines)로 사용할 폴더 선택"))
	bi := browseInfo{Owner: d.hwnd, DisplayName: uintptr(unsafe.Pointer(&display[0])), Title: uintptr(unsafe.Pointer(title)), Flags: 0x41}
	pidl, _, _ := browseFolder.Call(uintptr(unsafe.Pointer(&bi)))
	runtime.KeepAlive(title)
	runtime.KeepAlive(&display)
	if pidl == 0 {
		return
	}
	defer freeMem.Call(pidl)
	ok, _, _ := folderPath.Call(pidl, uintptr(unsafe.Pointer(&pathbuf[0])))
	if ok == 0 {
		msgBox.Call(d.hwnd, uintptr(unsafe.Pointer(utf16(tr("모델 폴더 경로를 확인하지 못했습니다.")))), uintptr(unsafe.Pointer(utf16(tr("분절 엔진")))), 0x30)
		return
	}
	a.engineBegin("set-store", syscall.UTF16ToString(pathbuf[:]))
}
func (a *app) processEngine(r jobResult) {
	d := a.engines
	if d == nil {
		return
	}
	if r.kind == "engine-progress" {
		writeText(d.status, r.text)
		return
	}
	d.busy = false
	if r.engines != nil {
		d.render(*r.engines, r.preferredEngine)
		m, ok := r.engines.model(r.engines.Selected)
		if ok && m.Installed {
			writeText(a.engineLabel, tr("선택: ")+m.Name)
		} else {
			writeText(a.engineLabel, tr("선택된 엔진 없음"))
		}
	}
	if r.err != nil {
		writeText(d.status, tr("작업을 완료하지 못했습니다. 아래 안내를 확인하세요."))
		writeText(d.detail, strings.ReplaceAll(tail(r.err.Error(), 6500), "\n", "\r\n"))
		// Even if the final listing failed, do not show old verified state as
		// current. A successful refresh is required before any install/select.
		if r.engines == nil {
			d.catalog = engineCatalog{}
			writeText(a.engineLabel, tr("모델 설치 상태 확인 필요"))
			sendMessage.Call(d.list, lbResetContent, 0, 0)
		}
	} else {
		writeText(d.status, r.text)
	}
	d.updateControls()
}
func engineWindowProc(hwnd uintptr, msg uint32, wp, lp uintptr) uintptr {
	a := current
	if a != nil && a.engines != nil {
		d := a.engines
		switch msg {
		case wmCommand:
			id, code := wp&0xffff, wp>>16&0xffff
			if id == idEngineList && code == lbnSelChange && !d.busy {
				d.showSelection()
				return 0
			}
			if code == 0 && !d.busy {
				switch id {
				case idEngineRefresh:
					m, _ := d.selectedModel()
					a.engineBegin("list", m.ID)
					return 0
				case idEngineInstall:
					if m, ok := d.selectedModel(); ok {
						a.engineBegin("install", m.ID)
					}
					return 0
				case idEngineSelect:
					if m, ok := d.selectedModel(); ok {
						a.engineBegin("select", m.ID)
					}
					return 0
				case idEngineFolder:
					a.chooseModelFolder()
					return 0
				case idEngineClose:
					destroyWindow.Call(hwnd)
					return 0
				}
			}
		case wmClose:
			if d.busy {
				msgBox.Call(hwnd, uintptr(unsafe.Pointer(utf16(tr("설치 작업이 끝날 때까지 기다려 주세요.")))), uintptr(unsafe.Pointer(utf16(tr("분절 엔진")))), 0x40)
				return 0
			}
			destroyWindow.Call(hwnd)
			return 0
		case wmDestroy:
			a.engines = nil
			enabled.Call(a.hwnd, 1)
			setForeground := user32.NewProc("SetForegroundWindow")
			setForeground.Call(a.hwnd)
			return 0
		}
	}
	v, _, _ := defaultProc.Call(hwnd, uintptr(msg), wp, lp)
	return v
}
