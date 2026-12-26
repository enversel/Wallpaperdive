//go:build windows

package main

import (
	"os"
	"path/filepath"
	"runtime"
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
	if textOf(a.check) != "업데이트 확인" || textOf(a.run) != "실행" || textOf(a.folder) != "폴더 선택" {
		t.Fatal("native controls missing")
	}
	root := t.TempDir()
	fixture(t, root)
	a.setRoot(root)
	isEnabled := user32.NewProc("IsWindowEnabled")
	for _, h := range []uintptr{a.check, a.run, a.folder} {
		if n, _, _ := isEnabled.Call(h); n == 0 {
			t.Fatal("expected enabled native control")
		}
	}
	a.busy = true
	a.buttons()
	for _, h := range []uintptr{a.check, a.run, a.folder} {
		if n, _, _ := isEnabled.Call(h); n != 0 {
			t.Fatal("busy control not disabled")
		}
	}
}
