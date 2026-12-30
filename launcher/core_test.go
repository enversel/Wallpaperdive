package main

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func write(t *testing.T, p, s string) {
	t.Helper()
	if e := os.MkdirAll(filepath.Dir(p), 0700); e != nil {
		t.Fatal(e)
	}
	if e := os.WriteFile(p, []byte(s), 0600); e != nil {
		t.Fatal(e)
	}
}
func fixture(t *testing.T, root string) {
	t.Helper()
	write(t, filepath.Join(root, "start.bat"), "@echo off\r\n")
	write(t, filepath.Join(root, "package.json"), `{"name":"wallpaperdive","scripts":{"start":"node server.js","build":"node build.js"}}`)
	write(t, filepath.Join(root, "package-lock.json"), "test-lock")
}
func TestRootAndNodeGate(t *testing.T) {
	root := filepath.Join(t.TempDir(), "벽지 프로젝트")
	fixture(t, root)
	if _, err := validateRoot(root); err != nil {
		t.Fatal(err)
	}
	if _, err := validateRoot(filepath.Dir(root)); err == nil {
		t.Fatal("wrong directory accepted")
	}
	for _, v := range []string{"v22.17.0", "v24.1.2", "v22.99.1"} {
		if !supportedNode(v) {
			t.Fatal(v)
		}
	}
	for _, v := range []string{"v22.16.9", "v20.1.0", "22.17.0", "garbage"} {
		if supportedNode(v) {
			t.Fatal(v)
		}
	}
	if !officialRemote("https://github.com/enversel/Wallpaperdive.git") || !officialRemote("git@github.com:enversel/Wallpaperdive.git") || officialRemote("https://bogus.example/enversel/Wallpaperdive.git") || officialRemote("https://github.com/enversel/Wallpaperdive.git/a") {
		t.Fatal("remote allowlist")
	}
}
func TestSafeGitCheckAndFastForward(t *testing.T) {
	git, e := tool("git")
	if e != nil {
		t.Skip("git missing")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 50*time.Second)
	defer cancel()
	work := t.TempDir()
	remote := filepath.Join(work, "remote.git")
	author := filepath.Join(work, "author")
	client := filepath.Join(work, "벽지 client")
	run := func(dir string, args ...string) string {
		t.Helper()
		out, e := runCommand(ctx, dir, git, args...)
		if e != nil {
			t.Fatalf("%v: %v", args, e)
		}
		return out
	}
	run(work, "init", "--bare", remote)
	run(work, "init", "-b", "Dive", author)
	run(author, "config", "user.name", "Fixture")
	run(author, "config", "user.email", "fixture@example.invalid")
	fixture(t, author)
	run(author, "add", ".")
	run(author, "commit", "-m", "first")
	run(author, "remote", "add", "origin", remote)
	run(author, "push", "-u", "origin", "Dive")
	run(work, "clone", "-b", "Dive", remote, client)
	local := run(client, "rev-parse", "HEAD")
	write(t, filepath.Join(author, "new.txt"), "updated")
	run(author, "add", "new.txt")
	run(author, "commit", "-m", "second")
	run(author, "push")
	remoteCommit := run(author, "rev-parse", "HEAD")
	// The actual fetch/merge is on a private local fixture; expose the official
	// expected URL to the allowlist only. No real network or user repo touched.
	localRunner := func(ctx context.Context, dir, program string, args ...string) (string, error) {
		if strings.Join(args, " ") == "remote get-url origin" {
			return "https://github.com/enversel/Wallpaperdive.git", nil
		}
		return runCommand(ctx, dir, program, args...)
	}
	write(t, filepath.Join(client, launcherName), "untracked launcher")
	u, e := checkUpdate(ctx, client, git, localRunner)
	if e != nil {
		t.Fatal(e)
	}
	if !u.canApply() || u.Local != local || u.Remote != remoteCommit || u.Behind != 1 {
		t.Fatalf("%+v", u)
	}
	if run(client, "rev-parse", "HEAD") != local {
		t.Fatal("read-only check changed working tree")
	}
	write(t, filepath.Join(client, "start.bat"), "my own changes")
	if e = applyUpdate(ctx, client, git, u, localRunner); e == nil {
		t.Fatal("dirty worktree update not rejected")
	}
	if run(client, "rev-parse", "HEAD") != local {
		t.Fatal("unsafe change")
	}
	run(client, "restore", "start.bat")
	if e = applyUpdate(ctx, client, git, u, localRunner); e != nil {
		t.Fatal(e)
	}
	if run(client, "rev-parse", "HEAD") != remoteCommit || !fileExists(filepath.Join(client, "new.txt")) {
		t.Fatal("fast-forward did not apply")
	}
	if b, _ := os.ReadFile(filepath.Join(client, launcherName)); string(b) != "untracked launcher" {
		t.Fatal("launcher overwritten")
	}
	if e = applyUpdate(ctx, client, git, u, localRunner); e == nil {
		t.Fatal("stale confirmation accepted")
	}
	run(client, "config", "user.name", "Fixture")
	run(client, "config", "user.email", "fixture@example.invalid")
	write(t, filepath.Join(client, "local.txt"), "local")
	run(client, "add", "local.txt")
	run(client, "commit", "-m", "local")
	write(t, filepath.Join(author, "another.txt"), "remote")
	run(author, "add", "another.txt")
	run(author, "commit", "-m", "another")
	run(author, "push")
	d, e := checkUpdate(ctx, client, git, localRunner)
	if e != nil || d.canApply() || d.Ahead != 1 || d.Behind != 1 {
		t.Fatalf("divergent branch %+v %v", d, e)
	}
	if e = applyUpdate(ctx, client, git, d, localRunner); e == nil {
		t.Fatal("diverged update accepted")
	}
}
func TestPrepareInstallsOnlyWhenNeededAndAlwaysBuilds(t *testing.T) {
	root := t.TempDir()
	fixture(t, root)
	ctx := context.Background()
	installs, builds := 0, 0
	mock := func(ctx context.Context, dir, node string, args ...string) (string, error) {
		if strings.Join(args, " ") == "--version" {
			return "v22.17.0", nil
		}
		if len(args) < 2 || args[0] != "fixture-npm" {
			t.Fatalf("unexpected call %v", args)
		}
		switch args[1] {
		case "ci":
			installs++
			write(t, filepath.Join(dir, "node_modules", "tsx", "package.json"), "{}")
			write(t, filepath.Join(dir, "node_modules", "sharp", "package.json"), "{}")
		case "run":
			builds++
			write(t, filepath.Join(dir, "dist", "index.html"), "index")
			write(t, filepath.Join(dir, "dist", "runtime.js"), "runtime")
		default:
			t.Fatalf("unexpected call %v", args)
		}
		return "", nil
	}
	if e := prepare(ctx, root, "fixture-node", "fixture-npm", mock, nil); e != nil {
		t.Fatal(e)
	}
	if e := prepare(ctx, root, "fixture-node", "fixture-npm", mock, nil); e != nil {
		t.Fatal(e)
	}
	if installs != 1 || builds != 2 {
		t.Fatalf("install %d builds %d", installs, builds)
	}
	write(t, filepath.Join(root, "package-lock.json"), "changed")
	if e := prepare(ctx, root, "fixture-node", "fixture-npm", mock, nil); e != nil {
		t.Fatal(e)
	}
	if installs != 2 || builds != 3 {
		t.Fatal("changed lock not reinstalled")
	}
	failBuild := func(ctx context.Context, dir, node string, args ...string) (string, error) {
		if len(args) > 1 && args[1] == "run" {
			return "", errors.New("fixture build failed")
		}
		return mock(ctx, dir, node, args...)
	}
	if e := prepare(ctx, root, "fixture-node", "fixture-npm", failBuild, nil); e == nil {
		t.Fatal("build failure not propagated")
	}
}

func TestLatestRemoteBranchAcrossSingleBranchClone(t *testing.T) {
	git, err := tool("git")
	if err != nil {
		t.Skip("git missing")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 50*time.Second)
	defer cancel()
	root := t.TempDir()
	remote := filepath.Join(root, "origin.git")
	author := filepath.Join(root, "author")
	client := filepath.Join(root, "client")
	run := func(dir string, args ...string) string {
		t.Helper()
		v, e := runCommand(ctx, dir, git, args...)
		if e != nil {
			t.Fatalf("%v: %v", args, e)
		}
		return v
	}
	commit := func(dir, message, date string) {
		t.Helper()
		t.Setenv("GIT_AUTHOR_DATE", date)
		t.Setenv("GIT_COMMITTER_DATE", date)
		run(dir, "add", ".")
		run(dir, "commit", "-m", message)
	}
	run(root, "init", "--bare", "--initial-branch=main", remote)
	run(root, "init", "-b", "main", author)
	run(author, "config", "user.name", "Fixture")
	run(author, "config", "user.email", "fixture@example.invalid")
	fixture(t, author)
	commit(author, "main", "2026-12-25T12:00:00Z")
	run(author, "remote", "add", "origin", remote)
	run(author, "push", "-u", "origin", "main")
	mainHead := run(author, "rev-parse", "HEAD")
	run(root, "clone", "--single-branch", "-b", "main", remote, client)
	run(client, "config", "user.name", "Fixture")
	run(client, "config", "user.email", "fixture@example.invalid")
	run(author, "switch", "-c", "SAM2")
	write(t, filepath.Join(author, "new.txt"), "SAM2")
	commit(author, "SAM2", "2026-12-26T12:00:00Z")
	run(author, "push", "origin", "SAM2")
	latest := run(author, "rev-parse", "HEAD")
	run(author, "switch", "-c", "older", mainHead)
	write(t, filepath.Join(author, "old.txt"), "older")
	commit(author, "older", "2026-12-25T13:00:00Z")
	run(author, "push", "origin", "older")
	localRunner := func(ctx context.Context, dir, program string, args ...string) (string, error) {
		if strings.Join(args, " ") == "remote get-url origin" {
			return "https://github.com/enversel/Wallpaperdive.git", nil
		}
		return runCommand(ctx, dir, program, args...)
	}
	u, e := checkLatestBranchUpdate(ctx, client, git, localRunner)
	if e != nil {
		t.Fatal(e)
	}
	if u.TargetBranch != "SAM2" || u.Branch != "main" || u.Local != mainHead || u.Remote != latest || !u.canApply() {
		t.Fatalf("%+v", u)
	}
	write(t, filepath.Join(client, "start.bat"), "my edit")
	if e = applyUpdate(ctx, client, git, u, localRunner); e == nil {
		t.Fatal("dirty switch allowed")
	}
	run(client, "restore", "start.bat")
	// Local unpushed work must remain on main while switching to the newest branch.
	write(t, filepath.Join(client, "local.txt"), "my local work")
	commit(client, "local", "2026-12-26T10:00:00Z")
	localHead := run(client, "rev-parse", "HEAD")
	u, e = checkLatestBranchUpdate(ctx, client, git, localRunner)
	if e != nil || !u.canApply() || u.Ahead != 1 {
		t.Fatalf("local branch %+v %v", u, e)
	}
	if e = applyUpdate(ctx, client, git, u, localRunner); e != nil {
		t.Fatal(e)
	}
	if run(client, "rev-parse", "HEAD") != latest || run(client, "branch", "--show-current") != "SAM2" || run(client, "rev-parse", "refs/heads/main") != localHead {
		t.Fatal("latest branch or previous local commit was not preserved")
	}
	if run(client, "rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{upstream}") != "origin/SAM2" {
		t.Fatal("new branch tracking missing")
	}
	if e = applyUpdate(ctx, client, git, u, localRunner); e == nil {
		t.Fatal("stale confirmation accepted")
	}
	// A further remote update on the same branch simply fast-forwards.
	run(author, "switch", "SAM2")
	write(t, filepath.Join(author, "more.txt"), "updated")
	commit(author, "SAM2 next", "2026-12-27T12:00:00Z")
	run(author, "push", "origin", "SAM2")
	n, e := checkLatestBranchUpdate(ctx, client, git, localRunner)
	if e != nil || !n.canApply() || n.TargetBranch != "SAM2" || n.Behind != 1 {
		t.Fatalf("%+v %v", n, e)
	}
	if e = applyUpdate(ctx, client, git, n, localRunner); e != nil {
		t.Fatal(e)
	}
	// An already existing target branch with divergent local work is never reset.
	run(client, "switch", "-c", "SAM3")
	write(t, filepath.Join(client, "private.txt"), "private")
	commit(client, "local SAM3", "2026-12-27T12:10:00Z")
	privateHead := run(client, "rev-parse", "HEAD")
	run(client, "switch", "SAM2")
	run(author, "switch", "-c", "SAM3")
	write(t, filepath.Join(author, "another.txt"), "remote")
	commit(author, "remote SAM3", "2026-12-27T13:00:00Z")
	run(author, "push", "origin", "SAM3")
	blocked, e := checkLatestBranchUpdate(ctx, client, git, localRunner)
	if e != nil || blocked.TargetBranch != "SAM3" || blocked.canApply() || blocked.TargetAhead != 1 {
		t.Fatalf("%+v %v", blocked, e)
	}
	if e = applyUpdate(ctx, client, git, blocked, localRunner); e == nil {
		t.Fatal("divergent target allowed")
	}
	if run(client, "rev-parse", "refs/heads/SAM3") != privateHead {
		t.Fatal("local target overwritten")
	}
}
func TestNewestBranchTiesAndAliases(t *testing.T) {
	sha := strings.Repeat("a", 40)
	other := strings.Repeat("b", 40)
	raw := "11\t" + sha + "\trefs/remotes/origin/HEAD\trefs/remotes/origin/main\n10\t" + sha + "\trefs/remotes/origin/SAM2\t\n10\t" + other + "\trefs/remotes/origin/main\t\n9\t" + sha + "\trefs/remotes/origin/old"
	best, e := newestBranch(raw, "main")
	if e != nil || best.name != "main" || best.sha != other {
		t.Fatalf("%+v %v", best, e)
	}
	best, e = newestBranch(raw, "other")
	if e != nil || best.name != "SAM2" {
		t.Fatalf("%+v %v", best, e)
	}
}

func TestReleaseRuntimeIsolation(t *testing.T) {
	root := t.TempDir()
	fixture(t, root)
	if releaseInstall(root) {
		t.Fatal("ordinary checkout classified as release")
	}
	write(t, filepath.Join(root, releaseMarker), "v0.1.0")
	if !releaseInstall(root) {
		t.Fatal("release marker ignored")
	}
	if _, err := nodeTool(root); err == nil {
		t.Fatal("missing bundled runtime fell back to system Node")
	}
	node := filepath.Join(root, "runtime", "node", "node.exe")
	write(t, node, "fixture")
	write(t, filepath.Join(filepath.Dir(node), "node_modules", "npm", "bin", "npm-cli.js"), "fixture")
	got, err := nodeTool(root)
	if err != nil || !samePath(got, node) {
		t.Fatalf("wrong bundled runtime: %s %v", got, err)
	}
	expectedRuntimeDir := filepath.Dir(node)
	var found bool
	for _, item := range launcherEnvironment(root) {
		if k, v, ok := strings.Cut(item, "="); ok && strings.EqualFold(k, "PATH") {
			found = true
			first, _, _ := strings.Cut(v, string(os.PathListSeparator))
			if !samePath(first, expectedRuntimeDir) {
				t.Fatalf("bundled runtime must be first in child PATH, got %s", v)
			}
		}
	}
	if !found {
		t.Fatal("child PATH missing")
	}
}
