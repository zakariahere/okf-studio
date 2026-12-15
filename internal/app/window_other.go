//go:build !windows

package app

// RunWindow has no native window outside Windows yet; the caller opens the browser.
func RunWindow(address, dataDir string) bool { return false }
