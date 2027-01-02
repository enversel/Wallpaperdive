package main

import (
 "encoding/json"
 "os"
 "path/filepath"
 "testing"
 "strings"
)

func TestLocaleSelectionAndPersistence(t *testing.T) {
 p:=filepath.Join(t.TempDir(),"nested","locale.json")
 if got:=resolveLocale(p,[]string{"ar-SA","ja-JP"});got!="ja-JP" {t.Fatal(got)}
 if got:=resolveLocale(p,[]string{"zh-Hant-TW","ar-SA"});got!="en-US" {t.Fatal(got)}
 for source,want:=range map[string]string{"en-GB":"en-US","es-MX":"es-419","pt-PT":"pt-BR","zh-Hans-SG":"zh-CN","ko":"ko-KR","de-AT":"de-DE"} {
  if matchLocale(source)!=want {t.Fatal(source)}
 }
 for _,l:=range localeNames {
  if e:=saveLocale(p,l);e!=nil {t.Fatal(e)}
  if got:=resolveLocale(p,[]string{"ko-KR"});got!=l {t.Fatalf("stored %s, read %s",l,got)}
  b,e:=os.ReadFile(p);if e!=nil {t.Fatal(e)}
  var val localePreference
  if json.Unmarshal(b,&val)!=nil || val.Version!=1 || val.Locale!=l {t.Fatalf("invalid preference: %s",b)}
 }
 if e:=saveLocale(p,"unknown");e==nil {t.Fatal("accepted unknown locale")}
 if readLocale(p)!="pl-PL" {t.Fatal("invalid selection overwrote existing preference")}
 if e:=os.WriteFile(p,[]byte(`{"version":1,"locale":"unknown"}`),0600);e!=nil {t.Fatal(e)}
 if got:=resolveLocale(p,[]string{"fr-FR"});got!="fr-FR" {t.Fatal(got)}
}

func TestLocaleFileLocation(t *testing.T) {
 t.Setenv("WALLPAPERDIVE_HOME","")
 t.Setenv("LOCALAPPDATA",t.TempDir())
 if localeFile()!=filepath.Join(os.Getenv("LOCALAPPDATA"),"Wallpaperdive","locale.json") {t.Fatal(localeFile())}
 t.Setenv("WALLPAPERDIVE_HOME",t.TempDir())
 if localeFile()!=filepath.Join(os.Getenv("WALLPAPERDIVE_HOME"),"locale.json") {t.Fatal(localeFile())}
}

func TestLauncherTranslationCoverage(t *testing.T) {
 defer activeLocale.Store("ko-KR")
 for index,l:=range localeNames {
  activeLocale.Store(l)
  for _,key:=range []string{"업데이트 확인","실행","폴더 선택","분절 엔진 선택 / 다운로드","언어","다운로드","이 엔진 사용"} {
   v:=tr(key)
   if v=="" || (l!="ko-KR" && v==key) {t.Fatalf("%s missing %s",l,key)}
   // Identical words across languages are valid (e.g. German Download).
   // Verify the actual catalog entry and that tr selects it instead of fallback.
   if index>=2 {
    row,ok:=localizedMessages[key]
    if !ok || len(row)!=len(localeNames)-2 || row[index-2]=="" || v!=row[index-2] {t.Fatalf("%s missing or incorrect control translation %s",l,key)}
   } else if l=="en-US" && (englishMessages[key]=="" || v!=englishMessages[key]) {t.Fatalf("missing English control translation %s",key)}
  }
  if strings.Contains(tr("새 업데이트 %d개 발견."),"%d")==false {t.Fatalf("%s missing format",l)}
 }
}
