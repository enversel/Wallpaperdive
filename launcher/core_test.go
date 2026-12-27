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

func TestLatestReleaseAcrossRenamedBranch(t *testing.T) {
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
	run(root, "init", "--bare", remote)
	run(root, "init", "-b", "Old", author)
	run(author, "config", "user.name", "Fixture")
	run(author, "config", "user.email", "fixture@example.invalid")
	fixture(t, author)
	run(author, "add", ".")
	run(author, "commit", "-m", "old")
	run(author, "remote", "add", "origin", remote)
	run(author, "push", "-u", "origin", "Old")
	run(root, "clone", "-b", "Old", remote, client)
	run(author, "branch", "-m", "New")
	write(t, filepath.Join(author, "release.txt"), "new release")
	run(author, "add", ".")
	run(author, "commit", "-m", "release")
	run(author, "tag", "-a", "v1.0.0", "-m", "stable")
	run(author, "push", "origin", "New", "refs/tags/v1.0.0")
	run(author, "push", "origin", "--delete", "Old")
	head := run(client, "rev-parse", "HEAD")
	releaseHead := run(author, "rev-parse", "HEAD")
	localRunner := func(ctx context.Context, dir, program string, args ...string) (string, error) {
		if strings.Join(args, " ") == "remote get-url origin" {
			return "https://github.com/enversel/Wallpaperdive.git", nil
		}
		return runCommand(ctx, dir, program, args...)
	}
	release := func(context.Context) (string, error) { return "v1.0.0", nil }
	u, e := checkLatestUpdate(ctx, client, git, localRunner, release)
	if e != nil {
		t.Fatal(e)
	}
	if u.Release != "v1.0.0" || u.Branch != "Old" || u.Local != head || u.Remote != releaseHead || !u.canApply() {
		t.Fatalf("%+v", u)
	}
	write(t, filepath.Join(client, "start.bat"), "my edit")
	if e = applyUpdate(ctx, client, git, u, localRunner); e == nil {
		t.Fatal("dirty update allowed")
	}
	run(client, "restore", "start.bat")
	if e = applyUpdate(ctx, client, git, u, localRunner); e != nil {
		t.Fatal(e)
	}
	if run(client, "rev-parse", "HEAD") != releaseHead || run(client, "branch", "--show-current") != "Old" {
		t.Fatal("release update changed branch or failed")
	}
	if validReleaseTag("--bad") || validReleaseTag("test..x") || validReleaseTag("test//x") {
		t.Fatal("unsafe tag accepted")
	}
}
