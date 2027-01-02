//go:build windows

package main

import (
 "syscall"
 "unsafe"
)

func windowsLanguages() []string {
 // MUI_LANGUAGE_NAME: use preferred Windows display languages, not region format.
 proc:=kernel32.NewProc("GetUserPreferredUILanguages")
 var count,size uint32
 if proc.Find()==nil {
  proc.Call(8,uintptr(unsafe.Pointer(&count)),0,uintptr(unsafe.Pointer(&size)))
  if size>0 && size<32768 {
   buf:=make([]uint16,size)
   if ok,_,_:=proc.Call(8,uintptr(unsafe.Pointer(&count)),uintptr(unsafe.Pointer(&buf[0])),uintptr(unsafe.Pointer(&size)));ok!=0 {
    var tags []string
    start:=0
    for i,v:=range buf {if v==0 {if i==start {break}; tags=append(tags,syscall.UTF16ToString(buf[start:i]));start=i+1}}
    if len(tags)>0 {return tags}
   }
  }
 }
 langID:=kernel32.NewProc("GetUserDefaultUILanguage")
 name:=kernel32.NewProc("LCIDToLocaleName")
 if langID.Find()==nil && name.Find()==nil {
  lang,_,_:=langID.Call(); var buf [85]uint16
  if n,_,_:=name.Call(lang,uintptr(unsafe.Pointer(&buf[0])),uintptr(len(buf)),0); n!=0 {return []string{syscall.UTF16ToString(buf[:])}}
 }
 return nil
}

func replaceLocaleFile(from,to string) error {
 // MoveFileExW with REPLACE_EXISTING | WRITE_THROUGH; no delete-then-rename gap.
 proc:=kernel32.NewProc("MoveFileExW")
 a,e:=syscall.UTF16PtrFromString(from); if e!=nil{return e}
 b,e:=syscall.UTF16PtrFromString(to); if e!=nil{return e}
 ok,_,e:=proc.Call(uintptr(unsafe.Pointer(a)),uintptr(unsafe.Pointer(b)),9)
 if ok==0{return e}; return nil
}
