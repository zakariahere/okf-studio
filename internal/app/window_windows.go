//go:build windows

package app

import (
	"path/filepath"

	webview2 "github.com/jchv/go-webview2"
)

// RunWindow shows the interface in a native window that uses the WebView2
// runtime of Windows (part of Windows 11 and of current Windows 10). It
// returns false when the runtime is missing, so the caller can fall back to
// the person's browser. It blocks until the window closes.
func RunWindow(address, dataDir string) bool {
	w := webview2.NewWithOptions(webview2.WebViewOptions{
		AutoFocus:     true,
		DataPath:      filepath.Join(dataDir, "webview"),
		WindowOptions: webview2.WindowOptions{Title: "OKF Studio", Width: 1440, Height: 920, Center: true},
	})
	if w == nil {
		return false
	}
	defer w.Destroy()
	w.SetSize(1440, 920, webview2.HintNone)
	w.Navigate(address)
	w.Run()
	return true
}
