package main

// The launcher delegates model/storage verification to the shared engine
// manager. It neither constructs a downloader URL nor considers a file name
// alone sufficient to mark an engine installed.
import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"strings"
	"sync"
	"time"
	"unicode"
)

const engineScript = "segmentation-engine.mjs"

type engineModel struct {
	ID            string `json:"id"`
	Kind          string `json:"kind"`
	Name          string `json:"name"`
	Requirements  string `json:"requirements"`
	SourceURL     string `json:"sourceUrl"`
	OfficialURL   string `json:"officialUrl"`
	DownloadBytes int64  `json:"downloadBytes"`
	Installed     bool   `json:"installed"`
	Reason        string `json:"reason"`
}

type engineCatalog struct {
	Engines   []engineModel `json:"engines"`
	Selected  string        `json:"selected"`
	StorePath string        `json:"storePath"`
}

var engineIDRE = regexp.MustCompile(`^[a-z0-9][a-z0-9-]{0,63}$`)

func engineSourceURL(raw string) bool {
	u, e := url.ParseRequestURI(raw)
	return e == nil && u.Scheme == "https" && u.User == nil && u.Hostname() != "" && !strings.ContainsAny(raw, "\r\n\x00")
}

func parseEngineCatalog(data string) (engineCatalog, error) {
	var c engineCatalog
	if len(data) > 40000 || json.Unmarshal([]byte(data), &c) != nil || len(c.Engines) == 0 || len(c.Engines) > 32 {
		return c, errors.New(tr("분절 엔진 목록 응답 형식이 올바르지 않습니다."))
	}
	ids := make(map[string]bool)
	for _, m := range c.Engines {
		if !engineIDRE.MatchString(m.ID) || ids[m.ID] || strings.TrimSpace(m.Name) == "" || len(m.Name) > 250 ||
			strings.TrimSpace(m.Requirements) == "" || len(m.Requirements) > 1600 || m.DownloadBytes <= 0 ||
			!engineSourceURL(m.SourceURL) || (m.OfficialURL != "" && !engineSourceURL(m.OfficialURL)) {
			return c, errors.New(tr("분절 엔진 목록에 유효하지 않은 항목이 있습니다."))
		}
		ids[m.ID] = true
	}
	if c.StorePath != "" && (!filepath.IsAbs(c.StorePath) || len(c.StorePath) > 4096 || strings.ContainsAny(c.StorePath, "\r\n\x00")) {
		return c, errors.New(tr("모델 저장소 경로가 올바르지 않습니다."))
	}
	if c.Selected != "" && !c.installed(c.Selected) {
		return c, errors.New(tr("선택된 엔진이 설치 상태가 아닙니다."))
	}
	return c, nil
}

func (c engineCatalog) model(id string) (engineModel, bool) {
	for _, m := range c.Engines {
		if m.ID == id {
			return m, true
		}
	}
	return engineModel{}, false
}

func (c engineCatalog) installed(id string) bool {
	m, ok := c.model(id)
	return ok && m.Installed
}

func engineScriptPath(root string) (string, error) {
	validated, err := validateRoot(root)
	if err != nil {
		return "", err
	}
	p := filepath.Join(validated, "scripts", engineScript)
	s, e := os.Lstat(p)
	if e != nil || !s.Mode().IsRegular() || s.Mode()&os.ModeSymlink != 0 {
		return "", errors.New(tr("이 프로젝트에는 분절 엔진 관리 기능이 없습니다. 지원 브랜치를 확인하거나 업데이트하세요."))
	}
	// Reject an engine manager reached through a reparse/symlink outside the
	// checked-out scripts directory.
	scripts := filepath.Join(validated, "scripts")
	dirInfo, e := os.Lstat(scripts)
	if e != nil || !dirInfo.IsDir() || dirInfo.Mode()&os.ModeSymlink != 0 {
		return "", errors.New(tr("분절 엔진 스크립트 폴더를 확인할 수 없습니다."))
	}
	actual, e := filepath.EvalSymlinks(p)
	want := p
	if runtimeWindows := filepath.Separator == '\\'; runtimeWindows {
		actual, want = strings.ToLower(actual), strings.ToLower(want)
	}
	if e != nil || filepath.Clean(actual) != filepath.Clean(want) {
		return "", errors.New(tr("분절 엔진 스크립트 경로를 확인할 수 없습니다."))
	}
	return p, nil
}

func engineList(ctx context.Context, root, node string, run runner) (engineCatalog, error) {
	p, e := engineScriptPath(root)
	if e != nil {
		return engineCatalog{}, e
	}
	out, e := run(ctx, root, node, p, "list")
	if e != nil {
		return engineCatalog{}, e
	}
	return parseEngineCatalog(out)
}

// The installer may emit multiple progress lines per second. Keep only a
// bounded diagnostic tail, and throttle status notifications to the UI.
type engineOutput struct {
	mu       sync.Mutex
	tail     boundedOutput
	line     []byte
	progress Progress
	last     time.Time
}

func cleanEngineLine(s string) string {
	return strings.TrimSpace(strings.Map(func(r rune) rune {
		if unicode.IsControl(r) && r != '\t' {
			return -1
		}
		return r
	}, s))
}
func (b *engineOutput) Write(p []byte) (int, error) {
	b.mu.Lock()
	defer b.mu.Unlock()
	b.tail.Write(p)
	for _, v := range p {
		if v == '\n' || v == '\r' {
			b.emit(false)
		} else if len(b.line) < 4096 {
			b.line = append(b.line, v)
		}
	}
	return len(p), nil
}
func (b *engineOutput) emit(force bool) {
	if len(b.line) != 0 && b.progress != nil && (force || time.Since(b.last) >= 200*time.Millisecond) {
		if s := cleanEngineLine(string(b.line)); s != "" {
			b.progress(tail(s, 320))
			b.last = time.Now()
		}
	}
	b.line = b.line[:0]
}
func (b *engineOutput) diagnostic() string {
	b.mu.Lock()
	defer b.mu.Unlock()
	b.emit(true)
	lines := strings.Split(strings.ReplaceAll(b.tail.String(), "\r", "\n"), "\n")
	for i := range lines {
		lines[i] = cleanEngineLine(lines[i])
	}
	return tail(strings.TrimSpace(strings.Join(lines, "\n")), 6500)
}

// Only the fixed commands and an ID already validated from the catalog can
// reach Node. No shell command string, URL, or path from the UI is evaluated.
func engineAction(ctx context.Context, root, node, action, id string, progress Progress) error {
	if (action != "install" && action != "select") || !engineIDRE.MatchString(id) {
		return errors.New(tr("지원하지 않는 분절 엔진 작업입니다."))
	}
	p, err := engineScriptPath(root)
	if err != nil {
		return err
	}
	cmd := exec.CommandContext(ctx, node, p, action, id)
	cmd.Dir = root
	cmd.Env = launcherEnvironment(root)
	configureHidden(cmd)
	var out = engineOutput{progress: progress}
	cmd.Stdout = &out
	cmd.Stderr = &out
	e := cmd.Run()
	detail := out.diagnostic()
	if e != nil {
		if ctx.Err() != nil {
			return fmt.Errorf(tr("분절 엔진 작업이 취소되었습니다: %w"), ctx.Err())
		}
		if detail == "" {
			detail = e.Error()
		}
		return fmt.Errorf(tr("분절 엔진 %s 실패\n%s"), action, detail)
	}
	return nil
}

// A local folder path is a single argument to the verified fixed script;
// never embed it in a command line or shell command.
func engineSetStore(ctx context.Context, root, node, store string, run runner) error {
	if !filepath.IsAbs(store) || strings.ContainsAny(store, "\r\n\x00") || len(store) > 4096 {
		return errors.New(tr("모델 저장소 폴더가 올바르지 않습니다."))
	}
	p, e := engineScriptPath(root)
	if e != nil {
		return e
	}
	_, e = run(ctx, root, node, p, "set-store", store)
	return e
}
func modelSize(n int64) string {
	if n >= 1<<30 {
		return fmt.Sprintf("%.2f GiB", float64(n)/float64(1<<30))
	}
	return fmt.Sprintf("%.1f MiB", float64(n)/float64(1<<20))
}
