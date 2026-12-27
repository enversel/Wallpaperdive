package main

// Shared launcher logic. Git commands and Node are invoked with argument
// vectors; only the fixed start.bat command goes through Windows cmd.exe.
import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"runtime"
	"strconv"
	"strings"
	"time"
)

const launcherName = "WallpaperdiveLauncher.exe"
const official = "enversel/Wallpaperdive"

type Update struct {
	Branch, Local, Remote, Release string
	Ahead, Behind                  int
	Dirty                          bool
}
type runner func(context.Context, string, string, ...string) (string, error)
type Progress func(string)

var sumRE = regexp.MustCompile(`^[0-9a-f]{40}$`)
var versionRE = regexp.MustCompile(`^v([0-9]+)\.([0-9]+)\.[0-9]+(?:[+-].*)?$`)

func report(progress Progress, msg string) {
	if progress != nil {
		progress(msg)
	}
}
func validateRoot(dir string) (string, error) {
	abs, err := filepath.Abs(dir)
	if err != nil {
		return "", err
	}
	root, err := filepath.EvalSymlinks(abs)
	if err != nil {
		return "", fmt.Errorf("프로젝트 폴더를 확인하세요.")
	}
	for _, name := range []string{"start.bat", "package.json", "package-lock.json"} {
		f, e := os.Lstat(filepath.Join(root, name))
		if e != nil || !f.Mode().IsRegular() {
			return "", fmt.Errorf("선택한 폴더에 Wallpaperdive의 %s 파일이 없습니다.", name)
		}
	}
	b, err := os.ReadFile(filepath.Join(root, "package.json"))
	if err != nil {
		return "", err
	}
	var pkg struct {
		Name    string            `json:"name"`
		Scripts map[string]string `json:"scripts"`
	}
	if json.Unmarshal(b, &pkg) != nil || pkg.Name != "wallpaperdive" || pkg.Scripts["start"] == "" || pkg.Scripts["build"] == "" {
		return "", errors.New("Wallpaperdive 프로젝트 폴더를 선택하세요.")
	}
	return root, nil
}
func samePath(a, b string) bool {
	a, ea := filepath.EvalSymlinks(a)
	b, eb := filepath.EvalSymlinks(b)
	if ea != nil || eb != nil {
		return false
	}
	if runtime.GOOS == "windows" {
		return strings.EqualFold(filepath.Clean(a), filepath.Clean(b))
	}
	return filepath.Clean(a) == filepath.Clean(b)
}
func officialRemote(s string) bool {
	s = strings.TrimSpace(s)
	return strings.EqualFold(s, "https://github.com/"+official) || strings.EqualFold(s, "https://github.com/"+official+".git") ||
		strings.EqualFold(s, "git@github.com:"+official+".git") || strings.EqualFold(s, "ssh://git@github.com/"+official+".git")
}
func tail(s string, n int) string {
	r := []rune(s)
	if len(r) > n {
		return "…\n" + string(r[len(r)-n:])
	}
	return s
}
func runCommand(ctx context.Context, dir, name string, args ...string) (string, error) {
	cmd := exec.CommandContext(ctx, name, args...)
	cmd.Dir = dir
	configureHidden(cmd)
	// Disable interactive Git credential prompts. A normal local user's configured
	// credential helper still works; no credentials are requested by this tool.
	cmd.Env = append(os.Environ(), "GIT_TERMINAL_PROMPT=0")
	var buf boundedOutput
	cmd.Stdout = &buf
	cmd.Stderr = &buf
	err := cmd.Run()
	result := strings.TrimSpace(buf.String())
	if err != nil {
		if ctx.Err() != nil {
			return result, fmt.Errorf("시간 제한 또는 취소: %w", ctx.Err())
		}
		return result, fmt.Errorf("명령 실패: %s\n%s", filepath.Base(name), tail(result, 6500))
	}
	return result, nil
}

type boundedOutput struct{ b []byte }

func (b *boundedOutput) Write(p []byte) (int, error) {
	const limit = 40000
	if len(p) >= limit {
		b.b = append(b.b[:0], p[len(p)-limit:]...)
		return len(p), nil
	}
	excess := len(b.b) + len(p) - limit
	if excess > 0 {
		b.b = append(b.b[:0], b.b[excess:]...)
	}
	b.b = append(b.b, p...)
	return len(p), nil
}
func (b *boundedOutput) String() string { return string(b.b) }

// Do not resolve commands in the checked-out folder. Go exec.LookPath rejects
// a relative current-directory lookup; absolute system PATH binaries only.
func tool(name string) (string, error) {
	p, err := exec.LookPath(name)
	if err != nil || !filepath.IsAbs(p) {
		return "", fmt.Errorf("%s가 PATH에 없습니다. 설치 후 다시 실행하세요.", name)
	}
	return p, nil
}
func gitState(ctx context.Context, root, git string, run runner) (Update, error) {
	return gitStateTo(ctx, root, git, "", "", run)
}
func gitStateTo(ctx context.Context, root, git, release, releaseCommit string, run runner) (Update, error) {
	var u Update
	u.Release = release
	out, err := run(ctx, root, git, "rev-parse", "--show-toplevel")
	if err != nil || !samePath(root, out) {
		return u, errors.New("Git 저장소가 아닌 설치본입니다. 서버 실행은 가능하지만 Git 업데이트는 지원하지 않습니다.")
	}
	// Restrict network fetch to the actual official repository with the current
	// tracked branch. Never switch branches, override a remote, or reset files.
	out, err = run(ctx, root, git, "remote", "get-url", "origin")
	if err != nil || !officialRemote(out) {
		return u, errors.New("공식 Wallpaperdive origin이 아니므로 실행기 업데이트를 중단했습니다.")
	}
	u.Branch, err = run(ctx, root, git, "symbolic-ref", "--quiet", "--short", "HEAD")
	if err != nil || u.Branch == "" {
		return u, errors.New("현재 브랜치가 없습니다. detached HEAD에서는 업데이트하지 않습니다.")
	}
	target := "@{upstream}"
	if release == "" {
		upstream, err := run(ctx, root, git, "rev-parse", "--abbrev-ref", "--symbolic-full-name", target)
		if err != nil || upstream != "origin/"+u.Branch {
			return u, errors.New("현재 브랜치가 origin의 동명 브랜치를 추적하지 않습니다.")
		}
	} else {
		if !sumRE.MatchString(releaseCommit) {
			return u, errors.New("릴리즈 커밋을 확인하지 못했습니다.")
		}
		target = releaseCommit
	}
	u.Local, err = run(ctx, root, git, "rev-parse", "HEAD")
	if err != nil || !sumRE.MatchString(u.Local) {
		return u, errors.New("현재 커밋을 확인하지 못했습니다.")
	}
	u.Remote, err = run(ctx, root, git, "rev-parse", target)
	if err != nil || !sumRE.MatchString(u.Remote) {
		return u, errors.New("원격 커밋을 확인하지 못했습니다.")
	}
	out, err = run(ctx, root, git, "rev-list", "--left-right", "--count", "HEAD..."+target)
	if err != nil {
		return u, err
	}
	n, scan := fmt.Sscan(out, &u.Ahead, &u.Behind)
	if n != 2 || scan != nil || u.Ahead < 0 || u.Behind < 0 {
		return u, errors.New("업데이트 차이를 확인하지 못했습니다.")
	}
	out, err = run(ctx, root, git, "status", "--porcelain", "--untracked-files=all")
	if err != nil {
		return u, err
	}
	for _, line := range strings.Split(out, "\n") {
		line = strings.TrimSpace(line)
		// The first installation may precede the .gitignore update. Ignore only
		// this exact untracked launcher file, never a tracked/staged modification.
		if line == "" || line == "?? "+launcherName {
			continue
		}
		u.Dirty = true
	}
	return u, nil
}
func checkUpdate(ctx context.Context, root, git string, run runner) (Update, error) {
	before, err := gitState(ctx, root, git, run)
	if err != nil {
		return Update{}, err
	}
	if _, err = run(ctx, root, git, "fetch", "--prune", "--no-tags", "origin"); err != nil {
		return Update{}, err
	}
	after, err := gitState(ctx, root, git, run)
	if err != nil {
		return after, err
	}
	if before.Branch != after.Branch || before.Local != after.Local {
		return Update{}, errors.New("확인 중 브랜치 또는 로컬 커밋이 바뀌었습니다. 다시 확인하세요.")
	}
	return after, nil
}

// Only GitHub's published latest stable release, never an arbitrary branch
// name or user-supplied remote. A repository without a release can continue
// using the existing development branch update mechanism.
func latestReleaseTag(ctx context.Context) (string, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, "https://api.github.com/repos/"+official+"/releases/latest", nil)
	if err != nil {
		return "", err
	}
	req.Header.Set("Accept", "application/vnd.github+json")
	req.Header.Set("User-Agent", "WallpaperdiveLauncher")
	client := &http.Client{Timeout: 20 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	res, err := client.Do(req)
	if err != nil {
		return "", err
	}
	defer res.Body.Close()
	if res.StatusCode == http.StatusNotFound {
		return "", nil
	}
	if res.StatusCode != http.StatusOK {
		return "", fmt.Errorf("공식 릴리즈 확인 실패: HTTP %d", res.StatusCode)
	}
	var release struct {
		Tag        string `json:"tag_name"`
		Draft      bool   `json:"draft"`
		Prerelease bool   `json:"prerelease"`
	}
	if err = json.NewDecoder(io.LimitReader(res.Body, 1<<20)).Decode(&release); err != nil {
		return "", errors.New("공식 릴리즈 정보를 읽지 못했습니다.")
	}
	if release.Draft || release.Prerelease || !validReleaseTag(release.Tag) {
		return "", errors.New("공식 릴리즈 태그 형식 오류")
	}
	return release.Tag, nil
}
func validReleaseTag(tag string) bool {
	if len(tag) > 100 || tag == "" || strings.Contains(tag, "..") || strings.Contains(tag, "//") {
		return false
	}
	return regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9._/-]*$`).MatchString(tag)
}
func checkLatestUpdate(ctx context.Context, root, git string, run runner, getRelease func(context.Context) (string, error)) (Update, error) {
	tag, err := getRelease(ctx)
	if err != nil {
		return Update{}, err
	}
	if tag == "" {
		return checkUpdate(ctx, root, git, run)
	}
	if !validReleaseTag(tag) {
		return Update{}, errors.New("릴리즈 태그 형식 오류")
	}
	// Verify the local checkout and official origin BEFORE fetching a tag.
	top, err := run(ctx, root, git, "rev-parse", "--show-toplevel")
	if err != nil || !samePath(root, top) {
		return Update{}, errors.New("Git 프로젝트 폴더를 확인하세요.")
	}
	origin, err := run(ctx, root, git, "remote", "get-url", "origin")
	if err != nil || !officialRemote(origin) {
		return Update{}, errors.New("공식 Wallpaperdive origin이 아닙니다.")
	}
	branch, err := run(ctx, root, git, "symbolic-ref", "--quiet", "--short", "HEAD")
	if err != nil || branch == "" {
		return Update{}, errors.New("업데이트할 로컬 브랜치가 없습니다.")
	}
	head, err := run(ctx, root, git, "rev-parse", "HEAD")
	if err != nil || !sumRE.MatchString(head) {
		return Update{}, errors.New("로컬 커밋 확인 실패")
	}
	if _, err = run(ctx, root, git, "check-ref-format", "refs/tags/"+tag); err != nil {
		return Update{}, errors.New("릴리즈 태그 형식 오류")
	}
	// Fetch exactly the release tag into FETCH_HEAD without overwriting local
	// tags, switching branch, modifying the working tree or resetting history.
	if _, err = run(ctx, root, git, "fetch", "--no-tags", "origin", "refs/tags/"+tag); err != nil {
		return Update{}, err
	}
	commit, err := run(ctx, root, git, "rev-parse", "FETCH_HEAD^{commit}")
	if err != nil || !sumRE.MatchString(commit) {
		return Update{}, errors.New("릴리즈 커밋 확인 실패")
	}
	u, err := gitStateTo(ctx, root, git, tag, commit, run)
	if err != nil {
		return u, err
	}
	if u.Local != head || u.Branch != branch {
		return Update{}, errors.New("확인 중 로컬 브랜치 또는 커밋이 변경되었습니다.")
	}
	return u, nil
}
func (u Update) canApply() bool {
	return u.Behind > 0 && u.Ahead == 0 && !u.Dirty && sumRE.MatchString(u.Remote)
}
func applyUpdate(ctx context.Context, root, git string, expected Update, run runner) error {
	if !expected.canApply() {
		return errors.New("이 상태에서는 자동 업데이트할 수 없습니다.")
	}
	now, err := gitStateTo(ctx, root, git, expected.Release, expected.Remote, run)
	if err != nil {
		return err
	}
	if now != expected || !now.canApply() {
		return errors.New("확인 이후 저장소 상태가 바뀌었습니다. 업데이트를 다시 확인하세요.")
	}
	// Merge only the exact commit confirmed by the user (fetch + ff-only merge
	// is the non-destructive equivalent of pull --ff-only). No force/stash/reset.
	if _, err = run(ctx, root, git, "merge", "--ff-only", "--no-edit", now.Remote); err != nil {
		return err
	}
	head, err := run(ctx, root, git, "rev-parse", "HEAD")
	if err != nil || head != now.Remote {
		return errors.New("업데이트 후 커밋 확인에 실패했습니다.")
	}
	return nil
}
func port() (string, error) {
	p := os.Getenv("PORT")
	if p == "" {
		p = "4731"
	}
	n, e := strconv.Atoi(p)
	if e != nil || n < 1024 || n > 65535 {
		return "", errors.New("PORT 환경 변수가 올바르지 않습니다.")
	}
	return strconv.Itoa(n), nil
}
func portBusy() (bool, error) {
	p, err := port()
	if err != nil {
		return false, err
	}
	c, err := net.DialTimeout("tcp", "127.0.0.1:"+p, 400*time.Millisecond)
	if err == nil {
		c.Close()
		return true, nil
	}
	return false, nil
}
func supportedNode(v string) bool {
	m := versionRE.FindStringSubmatch(strings.TrimSpace(v))
	if m == nil {
		return false
	}
	major, _ := strconv.Atoi(m[1])
	minor, _ := strconv.Atoi(m[2])
	return major > 22 || major == 22 && minor >= 17
}
func npmCLI(node string) (string, error) {
	paths := []string{filepath.Join(filepath.Dir(node), "node_modules", "npm", "bin", "npm-cli.js")}
	if p, err := filepath.EvalSymlinks(node); err == nil {
		paths = append(paths, filepath.Join(filepath.Dir(p), "node_modules", "npm", "bin", "npm-cli.js"))
	}
	if p, err := tool("npm.cmd"); err == nil {
		paths = append(paths, filepath.Join(filepath.Dir(p), "node_modules", "npm", "bin", "npm-cli.js"))
	}
	for _, p := range paths {
		if s, err := os.Stat(p); err == nil && s.Mode().IsRegular() {
			return p, nil
		}
	}
	return "", errors.New("npm이 포함된 Node.js 설치를 확인할 수 없습니다. 공식 Node.js 설치가 필요합니다.")
}
func fileExists(p string) bool { s, e := os.Stat(p); return e == nil && s.Mode().IsRegular() }
func lockDigest(root string) (string, error) {
	f, e := os.Open(filepath.Join(root, "package-lock.json"))
	if e != nil {
		return "", e
	}
	defer f.Close()
	h := sha256.New()
	if stat, e := f.Stat(); e != nil || stat.Size() > 16<<20 {
		return "", errors.New("패키지 잠금 파일이 너무 큽니다.")
	}
	if _, e = io.Copy(h, io.LimitReader(f, 16<<20)); e != nil {
		return "", e
	}
	return hex.EncodeToString(h.Sum(nil)), nil
}
func preparationNeeded(root, nodeVersion string) (bool, string, error) {
	digest, e := lockDigest(root)
	if e != nil {
		return false, "", e
	}
	stamp := digest + "\n" + nodeVersion + "\n"
	old, _ := os.ReadFile(filepath.Join(root, "node_modules", ".wallpaperdive-launcher-lock"))
	return !fileExists(filepath.Join(root, "node_modules", "tsx", "package.json")) || !fileExists(filepath.Join(root, "node_modules", "sharp", "package.json")) || string(old) != stamp, stamp, nil
}
func writeStamp(root, stamp string) error {
	dir := filepath.Join(root, "node_modules")
	info, e := os.Lstat(dir)
	if e != nil || !info.IsDir() || info.Mode()&os.ModeSymlink != 0 {
		return errors.New("종속성 폴더 위치를 확인할 수 없습니다.")
	}
	dest := filepath.Join(dir, ".wallpaperdive-launcher-lock")
	if info, e := os.Lstat(dest); e == nil && !info.Mode().IsRegular() {
		return errors.New("종속성 상태 파일이 일반 파일이 아닙니다.")
	}
	f, e := os.CreateTemp(dir, ".launcher-lock-*")
	if e != nil {
		return e
	}
	name := f.Name()
	defer os.Remove(name)
	if _, e = f.WriteString(stamp); e != nil {
		f.Close()
		return e
	}
	if e = f.Close(); e != nil {
		return e
	}
	return os.Rename(name, dest)
}
func prepare(ctx context.Context, root, node, npm string, run runner, progress Progress) error {
	// Running from a fresh checkout / changed lockfile performs the locked
	// dependency installation. Every launch builds current source to avoid stale
	// dist after manual git updates or local edits. No existing user files touched.
	report(progress, "Node.js 환경 확인 중…")
	v, e := run(ctx, root, node, "--version")
	if e != nil {
		return e
	}
	if !supportedNode(v) {
		return fmt.Errorf("Node.js 22.17 이상이 필요합니다. 현재: %s", tail(v, 40))
	}
	need, stamp, e := preparationNeeded(root, v)
	if e != nil {
		return e
	}
	if need {
		report(progress, "종속성 설치 중 (첫 실행 또는 패키지 변경)…")
		if _, e = run(ctx, root, node, npm, "ci", "--no-audit", "--no-fund"); e != nil {
			return e
		}
		if e = writeStamp(root, stamp); e != nil {
			return e
		}
	}
	report(progress, "현재 소스로 빌드 중…")
	if _, e = run(ctx, root, node, npm, "run", "build"); e != nil {
		return e
	}
	if !fileExists(filepath.Join(root, "dist", "index.html")) || !fileExists(filepath.Join(root, "dist", "runtime.js")) {
		return errors.New("빌드 결과 파일을 찾을 수 없습니다.")
	}
	return nil
}
