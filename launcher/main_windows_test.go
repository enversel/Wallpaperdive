//go:build windows

package main

import (
	"context"
	"fmt"
	"net"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"syscall"
	"testing"
	"time"
	"unsafe"
)

func TestWindowsBatchUsesProjectDirectory(t *testing.T) {
	root := filepath.Join(t.TempDir(), "한글 Space")
	fixture(t, root)
	write(t, filepath.Join(root, "start.bat"), "@echo off\r\necho OK>launcher-marker.txt\r\nexit /b 0\r\n")
	cmd, e := batchCommand(root)
	if e != nil {
		t.Fatal(e)
	}
	if e = cmd.Start(); e != nil {
		t.Fatal(e)
	}
	done := make(chan error, 1)
	go func() { done <- cmd.Wait() }()
	select {
	case e = <-done:
		if e != nil {
			t.Fatal(e)
		}
	case <-time.After(20 * time.Second):
		cmd.Process.Kill()
		t.Fatal("batch timeout")
	}
	b, e := os.ReadFile(filepath.Join(root, "launcher-marker.txt"))
	if e != nil || string(b) != "OK\r\n" {
		t.Fatalf("batch did not run in correct folder: %q %v", b, e)
	}
}
func TestNativeWindowButtons(t *testing.T) {
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	a, e := createApp()
	if e != nil {
		t.Fatal(e)
	}
	defer func() {
		destroyWindow.Call(a.hwnd)
		if a.font != 0 {
			deleteObject.Call(a.font)
		}
	}()
	getText := user32.NewProc("GetWindowTextW")
	textOf := func(h uintptr) string {
		var b [128]uint16
		getText.Call(h, uintptr(unsafe.Pointer(&b[0])), 128)
		return syscall.UTF16ToString(b[:])
	}
	if textOf(a.check) != "업데이트 확인" || textOf(a.run) != "실행" || textOf(a.folder) != "폴더 선택" || textOf(a.engineButton) != "분절 엔진 선택 / 다운로드" {
		t.Fatal("native controls missing")
	}
	root := t.TempDir()
	fixture(t, root)
	a.setRoot(root)
	isEnabled := user32.NewProc("IsWindowEnabled")
	for _, h := range []uintptr{a.check, a.run, a.folder, a.engineButton} {
		if n, _, _ := isEnabled.Call(h); n == 0 {
			t.Fatal("expected enabled native control")
		}
	}
	a.busy = true
	a.buttons()
	for _, h := range []uintptr{a.check, a.run, a.folder, a.engineButton} {
		if n, _, _ := isEnabled.Call(h); n != 0 {
			t.Fatal("busy control not disabled")
		}
	}
	a.busy = false
	a.buttons()
	testEngineDialog(t, a)
 // Exercise the real ComboBox command path and ensure the shared preference
 // and translated native button labels change together.
 t.Setenv("WALLPAPERDIVE_HOME", t.TempDir())
 defer activeLocale.Store("ko-KR")
 sendMessage.Call(a.language, cbSetCurSel, 3, 0) // Japanese
 windowProc(a.hwnd, wmCommand, uintptr(idLanguage)|(uintptr(cbnSelChange)<<16), a.language)
 if getLocale()!="ja-JP" || readLocale(localeFile())!="ja-JP" || textOf(a.run)!="起動" || textOf(a.check)!="更新を確認" {
  t.Fatal("native language selection failed")
 }
 sendMessage.Call(a.language, cbSetCurSel, 0, 0)
 windowProc(a.hwnd, wmCommand, uintptr(idLanguage)|(uintptr(cbnSelChange)<<16), a.language)
 if getLocale()!="ko-KR" || readLocale(localeFile())!="ko-KR" || textOf(a.run)!="실행" {t.Fatal("native language reset failed")}
}

// Use a local, isolated Node CLI fixture to exercise the real Windows button
// dispatch, subprocess, progress, refreshed verification and modal behavior.
// No model is downloaded and no real user installation is touched.
func testEngineDialog(t *testing.T, a *app) {
	node, err := tool("node")
	if err != nil {
		t.Log("Node.js unavailable for integration fixture")
		return
	}
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	v, err := runCommand(ctx, a.root, node, "--version")
	if err != nil || !supportedNode(v) {
		t.Logf("Node.js 22.17+ required: %s %v", v, err)
		return
	}
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	port := fmt.Sprint(ln.Addr().(*net.TCPAddr).Port)
	ln.Close()
	t.Setenv("PORT", port)
	root := t.TempDir()
	fixture(t, root)
	t.Setenv("WD_TEST_ENGINE", filepath.Join(t.TempDir(), "installed-model"))
	write(t, filepath.Join(root, "scripts", engineScript), `
import * as fs from "node:fs";
const marker = process.env.WD_TEST_ENGINE;
const installed = fs.existsSync(marker);
const [command, id] = process.argv.slice(2);
if (command === "list") {
  console.log(JSON.stringify({engines:[{id:"sam2-1-tiny",name:"SAM 2.1 Tiny",requirements:"RAM 8 GB GPU 4 GB",sourceUrl:"https://github.com/facebookresearch/sam2",downloadBytes:10000000,installed},{id:"sam2-1-small",name:"SAM 2.1 Small",requirements:"RAM 8 GB GPU 4 GB",sourceUrl:"https://github.com/facebookresearch/sam2",downloadBytes:12000000,installed:false}],selected:installed?"sam2-1-tiny":null}));
} else if (command === "install" && id==="sam2-1-tiny") {
  console.log("Downloading fixture 50%");
  fs.writeFileSync(marker, "verified");
  console.log("Model verified");
} else if (command === "install" && id==="sam2-1-small") {
  console.log("Download claimed complete without installed state");
} else process.exit(1);
`)
	a.setRoot(root)
	a.openEngines()
	d := a.engines
	if d == nil || !d.busy {
		t.Fatal("native engine dialog did not begin listing")
	}
	defer func() {
		if a.engines != nil {
			destroyWindow.Call(a.engines.hwnd)
		}
	}()
	isEnabled := user32.NewProc("IsWindowEnabled")
	getText := user32.NewProc("GetWindowTextW")
	enabledOf := func(h uintptr) bool { n, _, _ := isEnabled.Call(h); return n != 0 }
	textOf := func(h uintptr) string {
		var b [1024]uint16
		getText.Call(h, uintptr(unsafe.Pointer(&b[0])), 1024)
		return syscall.UTF16ToString(b[:])
	}
	waitFinished := func() jobResult {
		t.Helper()
		timeout := time.After(30*time.Second)
		for {
			select {
			case r := <-a.results:
				a.process(r)
				if r.kind == "engine-finished" {
					return r
				}
			case <-timeout:
				t.Fatal("engine dialog operation timed out")
				return jobResult{}
			}
		}
	}
	if enabledOf(a.hwnd) || enabledOf(d.install) || enabledOf(d.close) {
		t.Fatal("dialog or install controls were not disabled during listing")
	}
	if r := waitFinished(); r.err != nil {
		t.Fatal(r.err)
	}
	if !enabledOf(d.install) || enabledOf(d.selectModel) || !strings.Contains(textOf(d.detail), "github.com/facebookresearch/sam2") {
		t.Fatal("uninstalled engine state invalid")
	}
	// Send the same BN_CLICKED command a user's button press emits.
	sendMessage.Call(d.hwnd, wmCommand, idEngineInstall, d.install)
	if !d.busy || enabledOf(d.install) || enabledOf(d.close) || enabledOf(d.refresh) {
		t.Fatal("engine dialog is not protected during install")
	}
	if r := waitFinished(); r.err != nil {
		t.Fatal(r.err)
	}
	if !d.catalog.installed("sam2-1-tiny") || d.catalog.Selected != "sam2-1-tiny" ||
		!strings.Contains(textOf(d.install), "설치 완료") || enabledOf(d.install) {
		t.Fatal("verified install was not reflected by engine button")
	}
	sendMessage.Call(d.hwnd, wmCommand, idEngineClose, d.close)
	if a.engines != nil || !enabledOf(a.hwnd) {
		t.Fatal("closing dialog did not restore launcher")
	}
	a.openEngines()
	if a.engines == nil {
		t.Fatal("could not reopen engine manager")
	}
	if r := waitFinished(); r.err != nil {
		t.Fatal(r.err)
	}
	if !a.engines.catalog.installed("sam2-1-tiny") || a.engines.catalog.Selected != "sam2-1-tiny" {
		t.Fatal("existing install not recognized on reopening launcher dialog")
	}
	// A nominally successful process is not enough; verification must
	// report installed before showing ✅ or disabling download.
	d = a.engines
	sendMessage.Call(d.list, lbSetCurSel, 1, 0)
	sendMessage.Call(d.hwnd, wmCommand, idEngineList|(lbnSelChange<<16), d.list)
	sendMessage.Call(d.hwnd, wmCommand, idEngineInstall, d.install)
	if r := waitFinished(); r.err == nil {
		t.Fatal("unverified install was treated as success")
	}
	if d.catalog.installed("sam2-1-small") || textOf(d.install) != "다운로드" || !enabledOf(d.install) {
		t.Fatal("failed verification was not shown as retryable download state")
	}
}
