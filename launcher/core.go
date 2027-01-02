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
	Branch, Local, Remote, TargetBranch, TargetLocal string
	Ahead, Behind, TargetAhead                       int
	TargetTime                                       int64
	Dirty                                            bool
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
		return "", errors.New(tr("프로젝트 폴더를 확인하세요."))
	}
	for _, name := range []string{"start.bat", "package.json", "package-lock.json"} {
		f, e := os.Lstat(filepath.Join(root, name))
		if e != nil || !f.Mode().IsRegular() {
			return "", fmt.Errorf(tr("선택한 폴더에 Wallpaperdive의 %s 파일이 없습니다."), name)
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
		return "", errors.New(tr("Wallpaperdive 프로젝트 폴더를 선택하세요."))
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
	cmd.Env = append(launcherEnvironment(dir), "GIT_TERMINAL_PROMPT=0")
	var buf boundedOutput
	cmd.Stdout = &buf
	cmd.Stderr = &buf
	err := cmd.Run()
	result := strings.TrimSpace(buf.String())
	if err != nil {
		if ctx.Err() != nil {
			return result, fmt.Errorf(tr("시간 제한 또는 취소: %w"), ctx.Err())
		}
		return result, fmt.Errorf(tr("명령 실패: %s\n%s"), filepath.Base(name), tail(result, 6500))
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
		return "", fmt.Errorf(tr("%s가 PATH에 없습니다. 설치 후 다시 실행하세요."), name)
	}
	return p, nil
}

// The installer owns this private runtime; ordinary Git checkouts keep using
// the existing system PATH. Never silently fall back if the package is broken.
const releaseMarker = ".wallpaperdive-release"
const releasesURL = "https://github.com/enversel/Wallpaperdive/releases/latest"

func releaseInstall(root string) bool {
	if root == "" {
		return false
	}
	info, err := os.Lstat(filepath.Join(root, releaseMarker))
	return err == nil && info.Mode().IsRegular()
}

func bundledNode(root string) (string, error) {
	canonical, rootErr := filepath.EvalSymlinks(root)
	if rootErr != nil {
		return "", errors.New(tr("설치 폴더를 확인할 수 없습니다."))
	}
	root = canonical
	p := filepath.Join(root, "runtime", "node", "node.exe")
	info, err := os.Lstat(p)
	actual, resolveErr := filepath.EvalSymlinks(p)
	clean, resolved := filepath.Clean(p), filepath.Clean(actual)
	if runtime.GOOS == "windows" {
		clean, resolved = strings.ToLower(clean), strings.ToLower(resolved)
	}
	if err != nil || !info.Mode().IsRegular() || resolveErr != nil || clean != resolved {
		return "", errors.New(tr("설치된 Node.js 런타임을 찾을 수 없습니다. 공식 Setup 파일로 재설치하세요."))
	}
	// Reject directory junctions/symlinks that resolve outside the validated
	// app root, rather than letting an arbitrary path enter the child PATH.
	for _, dir := range []string{filepath.Join(root, "runtime"), filepath.Join(root, "runtime", "node")} {
		st, e := os.Lstat(dir)
		if e != nil || !st.IsDir() || st.Mode()&os.ModeSymlink != 0 {
			return "", errors.New(tr("설치된 Node.js 런타임 폴더를 확인할 수 없습니다."))
		}
	}
	if !fileExists(filepath.Join(filepath.Dir(p), "node_modules", "npm", "bin", "npm-cli.js")) {
		return "", errors.New(tr("설치된 npm을 찾을 수 없습니다. 공식 Setup 파일로 재설치하세요."))
	}
	return p, nil
}

func nodeTool(root string) (string, error) {
	if releaseInstall(root) {
		return bundledNode(root)
	}
	return tool("node")
}

func launcherEnvironment(root string) []string {
	env := os.Environ()
	if !releaseInstall(root) {
		return env
	}
	node, err := bundledNode(root)
	if err != nil {
		return env
	}
	path := filepath.Dir(node) + string(os.PathListSeparator) + os.Getenv("PATH")
	for i, item := range env {
		if key, _, ok := strings.Cut(item, "="); ok && strings.EqualFold(key, "PATH") {
			env[i] = key + "=" + path
			return env
		}
	}
	return append(env, "PATH="+path)
}

func gitState(ctx context.Context, root, git string, run runner) (Update, error) {
	return gitStateTo(ctx, root, git, "", run)
}
func gitStateTo(ctx context.Context, root, git, remoteCommit string, run runner) (Update, error) {
	var u Update
	out, err := run(ctx, root, git, "rev-parse", "--show-toplevel")
	if err != nil || !samePath(root, out) {
		return u, errors.New(tr("Git 저장소가 아닌 설치본입니다. 서버 실행은 가능하지만 Git 업데이트는 지원하지 않습니다."))
	}
	// Restrict network fetch to the actual official repository with the current
	// tracked branch. Never switch branches, override a remote, or reset files.
	out, err = run(ctx, root, git, "remote", "get-url", "origin")
	if err != nil || !officialRemote(out) {
		return u, errors.New(tr("공식 Wallpaperdive origin이 아니므로 실행기 업데이트를 중단했습니다."))
	}
	u.Branch, err = run(ctx, root, git, "symbolic-ref", "--quiet", "--short", "HEAD")
	if err != nil || u.Branch == "" {
		return u, errors.New(tr("현재 브랜치가 없습니다. detached HEAD에서는 업데이트하지 않습니다."))
	}
	target := "@{upstream}"
	if remoteCommit == "" {
		upstream, err := run(ctx, root, git, "rev-parse", "--abbrev-ref", "--symbolic-full-name", target)
		if err != nil || upstream != "origin/"+u.Branch {
			return u, errors.New(tr("현재 브랜치가 origin의 동명 브랜치를 추적하지 않습니다."))
		}
	} else {
		if !sumRE.MatchString(remoteCommit) {
			return u, errors.New(tr("원격 커밋을 확인하지 못했습니다."))
		}
		target = remoteCommit
	}
	u.Local, err = run(ctx, root, git, "rev-parse", "HEAD")
	if err != nil || !sumRE.MatchString(u.Local) {
		return u, errors.New(tr("현재 커밋을 확인하지 못했습니다."))
	}
	u.Remote, err = run(ctx, root, git, "rev-parse", target)
	if err != nil || !sumRE.MatchString(u.Remote) {
		return u, errors.New(tr("원격 커밋을 확인하지 못했습니다."))
	}
	out, err = run(ctx, root, git, "rev-list", "--left-right", "--count", "HEAD..."+target)
	if err != nil {
		return u, err
	}
	n, scan := fmt.Sscan(out, &u.Ahead, &u.Behind)
	if n != 2 || scan != nil || u.Ahead < 0 || u.Behind < 0 {
		return u, errors.New(tr("업데이트 차이를 확인하지 못했습니다."))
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
		return Update{}, errors.New(tr("확인 중 브랜치 또는 로컬 커밋이 바뀌었습니다. 다시 확인하세요."))
	}
	return after, nil
}

// Select the latest actual branch head by commit committer time, not by
// branch name or published release. A tie prefers the user's current branch;
// otherwise compare names deterministically. Origin/HEAD is only an alias.
type branchHead struct {
	name, sha string
	unix      int64
}

func newestBranch(out, current string) (branchHead, error) {
	var best branchHead
	for _, line := range strings.Split(out, "\n") {
		if line == "" {
			continue
		}
		fields := strings.Split(line, "\t")
		if len(fields) < 3 || len(fields) > 4 {
			return best, errors.New(tr("원격 브랜치 목록 형식 오류"))
		}
		if len(fields) == 4 && fields[3] != "" {
			continue
		}
		if !strings.HasPrefix(fields[2], "refs/remotes/origin/") {
			return best, errors.New(tr("원격 브랜치 형식 오류"))
		}
		name := strings.TrimPrefix(fields[2], "refs/remotes/origin/")
		if name == "HEAD" {
			continue
		}
		stamp, err := strconv.ParseInt(fields[0], 10, 64)
		if err != nil || stamp < 0 || !sumRE.MatchString(fields[1]) || name == "" || strings.HasPrefix(name, "-") || len(name) > 255 {
			return best, errors.New(tr("원격 브랜치 또는 커밋 정보 오류"))
		}
		candidate := branchHead{name, fields[1], stamp}
		if best.name == "" || candidate.unix > best.unix || (candidate.unix == best.unix && (candidate.name == current || best.name != current && candidate.name < best.name)) {
			best = candidate
		}
	}
	if best.name == "" {
		return best, errors.New(tr("공식 원격 브랜치가 없습니다."))
	}
	return best, nil
}
func checkLatestBranchUpdate(ctx context.Context, root, git string, run runner) (Update, error) {
	// Verify the checkout and origin before any network action. No dependency
	// on the current branch upstream: it might have been renamed or removed.
	top, err := run(ctx, root, git, "rev-parse", "--show-toplevel")
	if err != nil || !samePath(root, top) {
		return Update{}, errors.New(tr("Git 프로젝트 폴더를 확인하세요."))
	}
	origin, err := run(ctx, root, git, "remote", "get-url", "origin")
	if err != nil || !officialRemote(origin) {
		return Update{}, errors.New(tr("공식 Wallpaperdive origin이 아닙니다."))
	}
	branch, err := run(ctx, root, git, "symbolic-ref", "--quiet", "--short", "HEAD")
	if err != nil || branch == "" {
		return Update{}, errors.New(tr("업데이트할 로컬 브랜치가 없습니다."))
	}
	head, err := run(ctx, root, git, "rev-parse", "HEAD")
	if err != nil || !sumRE.MatchString(head) {
		return Update{}, errors.New(tr("로컬 커밋 확인 실패"))
	}
	// Even a single-branch clone must see every official branch. The explicit
	// refspec updates only origin's remote-tracking refs, never local branches.
	if _, err = run(ctx, root, git, "fetch", "--prune", "--no-tags", "origin", "+refs/heads/*:refs/remotes/origin/*"); err != nil {
		return Update{}, err
	}
	out, err := run(ctx, root, git, "for-each-ref", "--sort=-committerdate", "--count=64", "--format=%(committerdate:unix)%09%(objectname)%09%(refname)%09%(symref)", "refs/remotes/origin/")
	if err != nil {
		return Update{}, err
	}
	newest, err := newestBranch(out, branch)
	if err != nil {
		return Update{}, err
	}
	if _, err = run(ctx, root, git, "check-ref-format", "refs/heads/"+newest.name); err != nil {
		return Update{}, errors.New(tr("최신 브랜치 이름을 확인할 수 없습니다."))
	}
	u, err := gitStateTo(ctx, root, git, newest.sha, run)
	if err != nil {
		return u, err
	}
	if u.Local != head || u.Branch != branch {
		return Update{}, errors.New(tr("확인 중 로컬 브랜치 또는 커밋이 변경되었습니다."))
	}
	u.TargetBranch = newest.name
	u.TargetTime = newest.unix
	// Find the exact local target ref (not a nested prefix). It can be absent
	// or behind, but the launcher must never replace divergent local history.
	out, err = run(ctx, root, git, "for-each-ref", "--format=%(refname)%09%(objectname)", "refs/heads/"+newest.name)
	if err != nil {
		return Update{}, err
	}
	for _, line := range strings.Split(out, "\n") {
		fields := strings.Split(line, "\t")
		if len(fields) == 2 && fields[0] == "refs/heads/"+newest.name {
			if !sumRE.MatchString(fields[1]) {
				return Update{}, errors.New(tr("기존 대상 브랜치 확인 실패"))
			}
			u.TargetLocal = fields[1]
		}
	}
	if u.TargetLocal != "" {
		out, err = run(ctx, root, git, "rev-list", "--left-right", "--count", u.TargetLocal+"..."+u.Remote)
		if err != nil {
			return Update{}, err
		}
		var behind int
		n, e := fmt.Sscan(out, &u.TargetAhead, &behind)
		if n != 2 || e != nil || u.TargetAhead < 0 || behind < 0 {
			return Update{}, errors.New(tr("대상 브랜치의 로컬 변경 확인 실패"))
		}
	}
	if u.TargetBranch == u.Branch && u.TargetLocal != u.Local {
		return Update{}, errors.New(tr("확인 중 대상 브랜치가 변경되었습니다."))
	}
	return u, nil
}
func applyBranchUpdate(ctx context.Context, root, git string, expected Update, run runner) error {
	if !expected.canApply() || expected.TargetBranch == "" {
		return errors.New(tr("이 상태에서는 자동 업데이트할 수 없습니다."))
	}
	now, err := checkLatestBranchUpdate(ctx, root, git, run)
	if err != nil {
		return err
	}
	if now != expected || !now.canApply() {
		return errors.New(tr("확인 이후 최신 브랜치 또는 로컬 상태가 변경되었습니다. 다시 확인하세요."))
	}
	if now.TargetBranch != now.Branch {
		if now.TargetLocal == "" {
			// Create a new local branch pointing at the pinned confirmed SHA, not a
			// mutable remote ref. Tracking is set only on this newly created branch.
			if _, err = run(ctx, root, git, "switch", "--no-overwrite-ignore", "--no-track", "-c", now.TargetBranch, now.Remote); err != nil {
				return err
			}
			if _, err = run(ctx, root, git, "branch", "--set-upstream-to=origin/"+now.TargetBranch, now.TargetBranch); err != nil {
				// A single-branch clone may not map this remote ref in its
				// config yet. Add only this official remote branch mapping;
				// retain every existing fetch refspec and local branch.
				if _, addErr := run(ctx, root, git, "remote", "set-branches", "--add", "origin", now.TargetBranch); addErr != nil {
					return fmt.Errorf(tr("브랜치는 전환됐지만 추적 설정 실패: %w"), addErr)
				}
				if _, err = run(ctx, root, git, "branch", "--set-upstream-to=origin/"+now.TargetBranch, now.TargetBranch); err != nil {
					return fmt.Errorf(tr("브랜치는 전환됐지만 추적 설정 실패: %w"), err)
				}
			}
		} else {
			if _, err = run(ctx, root, git, "switch", "--no-overwrite-ignore", "--no-guess", now.TargetBranch); err != nil {
				return err
			}
			head, e := run(ctx, root, git, "rev-parse", "HEAD")
			if e != nil || head != now.TargetLocal {
				return errors.New(tr("대상 로컬 브랜치가 변경되었습니다. 기존 커밋은 보존했습니다."))
			}
		}
	}
	if _, err = run(ctx, root, git, "merge", "--ff-only", "--no-edit", "--no-overwrite-ignore", now.Remote); err != nil {
		return err
	}
	head, err := run(ctx, root, git, "rev-parse", "HEAD")
	if err != nil || head != now.Remote {
		return errors.New(tr("업데이트 후 커밋 확인 실패"))
	}
	branch, err := run(ctx, root, git, "symbolic-ref", "--quiet", "--short", "HEAD")
	if err != nil || branch != now.TargetBranch {
		return errors.New(tr("업데이트 후 브랜치 확인 실패"))
	}
	return nil
}
func (u Update) canApply() bool {
	if u.TargetBranch != "" {
		if u.Dirty || !sumRE.MatchString(u.Remote) || u.Local == u.Remote || u.TargetAhead > 0 {
			return false
		}
		if u.TargetBranch == u.Branch {
			return u.Behind > 0 && u.Ahead == 0
		}
		return true
	}
	return u.Behind > 0 && u.Ahead == 0 && !u.Dirty && sumRE.MatchString(u.Remote)
}
func applyUpdate(ctx context.Context, root, git string, expected Update, run runner) error {
	if expected.TargetBranch != "" {
		return applyBranchUpdate(ctx, root, git, expected, run)
	}
	if !expected.canApply() {
		return errors.New(tr("이 상태에서는 자동 업데이트할 수 없습니다."))
	}
	now, err := gitState(ctx, root, git, run)
	if err != nil {
		return err
	}
	if now != expected || !now.canApply() {
		return errors.New(tr("확인 이후 저장소 상태가 바뀌었습니다. 업데이트를 다시 확인하세요."))
	}
	// Merge only the exact commit confirmed by the user (fetch + ff-only merge
	// is the non-destructive equivalent of pull --ff-only). No force/stash/reset.
	if _, err = run(ctx, root, git, "merge", "--ff-only", "--no-edit", "--no-overwrite-ignore", now.Remote); err != nil {
		return err
	}
	head, err := run(ctx, root, git, "rev-parse", "HEAD")
	if err != nil || head != now.Remote {
		return errors.New(tr("업데이트 후 커밋 확인에 실패했습니다."))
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
		return "", errors.New(tr("PORT 환경 변수가 올바르지 않습니다."))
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
	return "", errors.New(tr("npm이 포함된 Node.js 설치를 확인할 수 없습니다. 공식 Node.js 설치가 필요합니다."))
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
		return "", errors.New(tr("패키지 잠금 파일이 너무 큽니다."))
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
		return errors.New(tr("종속성 폴더 위치를 확인할 수 없습니다."))
	}
	dest := filepath.Join(dir, ".wallpaperdive-launcher-lock")
	if info, e := os.Lstat(dest); e == nil && !info.Mode().IsRegular() {
		return errors.New(tr("종속성 상태 파일이 일반 파일이 아닙니다."))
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
	report(progress, tr("Node.js 환경 확인 중…"))
	v, e := run(ctx, root, node, "--version")
	if e != nil {
		return e
	}
	if !supportedNode(v) {
		return fmt.Errorf(tr("Node.js 22.17 이상이 필요합니다. 현재: %s"), tail(v, 40))
	}
	need, stamp, e := preparationNeeded(root, v)
	if e != nil {
		return e
	}
	if need {
		report(progress, tr("종속성 설치 중 (첫 실행 또는 패키지 변경)…"))
		if _, e = run(ctx, root, node, npm, "ci", "--no-audit", "--no-fund"); e != nil {
			return e
		}
		if e = writeStamp(root, stamp); e != nil {
			return e
		}
	}
	report(progress, tr("현재 소스로 빌드 중…"))
	if _, e = run(ctx, root, node, npm, "run", "build"); e != nil {
		return e
	}
	if !fileExists(filepath.Join(root, "dist", "index.html")) || !fileExists(filepath.Join(root, "dist", "runtime.js")) {
		return errors.New(tr("빌드 결과 파일을 찾을 수 없습니다."))
	}
	return nil
}
