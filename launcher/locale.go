package main

import (
 "encoding/json"
 "os"
 "path/filepath"
 "strings"
 "sync/atomic"
)

var localeNames = []string{"ko-KR","en-US","zh-CN","ja-JP","ru-RU","es-419","pt-BR","de-DE","fr-FR","pl-PL"}
var localeLabels = []string{"한국어", "English", "简体中文", "日本語", "Русский", "Español (Latinoamérica)", "Português (Brasil)", "Deutsch", "Français", "Polski"}
var activeLocale atomic.Value
func getLocale() string {
 if v := activeLocale.Load(); v != nil {return v.(string)}
 return "ko-KR" // Library calls and unit tests before launcher startup.
}
func supportedLocale(locale string) bool {
 for _, l := range localeNames { if l==locale {return true} }
 return false
}
func matchLocale(tag string) string {
 tag = strings.ToLower(strings.ReplaceAll(strings.TrimSpace(tag),"_","-"))
 for _, l := range localeNames {if strings.ToLower(l)==tag{return l}}
 base:=strings.Split(tag,"-")[0]
 if base=="zh" && (strings.Contains(tag,"-hant") || tag=="zh-tw" || tag=="zh-hk" || tag=="zh-mo") {return ""}
 for _, l:=range localeNames {if strings.Split(l,"-")[0]==base {return l}}
 return ""
}
type localePreference struct {
 Version int `json:"version"`
 Locale string `json:"locale"`
}
func localeFile() string {
 home:=os.Getenv("WALLPAPERDIVE_HOME")
 if home=="" {p:=os.Getenv("LOCALAPPDATA"); if p!="" {home=filepath.Join(p,"Wallpaperdive")}}
 if home=="" {return ""}
 return filepath.Join(home,"locale.json")
}
func readLocale(path string) string {
 if path=="" {return ""}
 fi,e:=os.Lstat(path); if e!=nil || !fi.Mode().IsRegular() || fi.Size()>4096 {return ""}
 b,e:=os.ReadFile(path); if e!=nil{return ""}
 var value localePreference
 if json.Unmarshal(b,&value)!=nil || value.Version!=1 || !supportedLocale(value.Locale) {return ""}
 return value.Locale
}
func resolveLocale(path string, tags []string) string {
 if saved:=readLocale(path); saved!="" {return saved}
 for _,tag:=range tags {if l:=matchLocale(tag); l!="" {return l}}
 return "en-US"
}
func saveLocale(path,locale string) error {
 if path=="" || !supportedLocale(locale) {return os.ErrInvalid}
 if e:=os.MkdirAll(filepath.Dir(path),0700); e!=nil {return e}
 if fi,e:=os.Lstat(path); e==nil && !fi.Mode().IsRegular() {return os.ErrInvalid} else if e!=nil && !os.IsNotExist(e) {return e}
 f,e:=os.CreateTemp(filepath.Dir(path),".locale-*.tmp"); if e!=nil {return e}
 defer os.Remove(f.Name())
 b,e:=json.Marshal(localePreference{1,locale}); if e==nil {_,e=f.Write(b)}
 if e==nil {e=f.Sync()}; closeErr:=f.Close(); if e!=nil{return e}; if closeErr!=nil{return closeErr}
 return replaceLocaleFile(f.Name(),path)
}
func tr(key string) string {
 locale:=getLocale()
 if locale=="ko-KR" {return key}
 if translations,ok:=localizedMessages[key]; ok {
  for i,l:=range localeNames[2:] {if l==locale && i<len(translations) && translations[i]!="" {return translations[i]}}
 }
 if value:=englishMessages[key]; value!="" {return value}
 return key
}
