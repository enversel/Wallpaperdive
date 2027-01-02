//go:build !windows

package main

import "os"

func replaceLocaleFile(from,to string) error {return os.Rename(from,to)}
