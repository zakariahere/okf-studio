// OKF Studio: a portable desktop app in which business people read, review
// and edit Open Knowledge Format (OKF) knowledge bases kept in Git.
package main

import (
	"flag"
	"fmt"
	"net/http"
	"os"
	"path/filepath"
	"runtime"
	"time"

	"okfstudio/internal/app"
	"okfstudio/internal/webui"
)

func init() {
	// The native window must stay on the thread that created it.
	runtime.LockOSThread()
}

func fatal(dataDir string, err error) {
	message := fmt.Sprintf("OKF Studio could not start: %v\n", err)
	fmt.Fprint(os.Stderr, message)
	if dataDir != "" {
		_ = os.WriteFile(filepath.Join(dataDir, "last-error.txt"), []byte(message), 0o600)
	}
	os.Exit(1)
}

func main() {
	dev := flag.Bool("dev", false, "serve the API on 127.0.0.1:7411 without a window, for the Vite dev server")
	browser := flag.Bool("browser", false, "open the interface in the default browser instead of a window")
	data := flag.String("data", "", "directory for settings and downloaded repositories (default: beside the executable)")
	port := flag.Int("port", 0, "port to listen on (default: a free port)")
	version := flag.Bool("version", false, "print the version")
	flag.Parse()
	if *version {
		fmt.Println("OKF Studio", app.Version)
		return
	}

	dataDir, err := app.DataDir(*data)
	if err != nil {
		fatal("", err)
	}
	studio, err := app.Open(dataDir)
	if err != nil {
		fatal(dataDir, err)
	}
	addr := fmt.Sprintf("127.0.0.1:%d", *port)
	if *dev && *port == 0 {
		addr = "127.0.0.1:7411"
	}
	server, err := app.NewServer(studio, webui.FS(), addr, *dev)
	if err != nil {
		fatal(dataDir, err)
	}
	go func() {
		if err := http.Serve(server.Listener, server.Handler()); err != nil {
			fatal(dataDir, err)
		}
	}()

	if *dev {
		fmt.Println("OKF Studio API on http://" + server.Listener.Addr().String() + " (development mode, no key)")
		select {}
	}
	if !*browser && app.RunWindow(server.URL(), dataDir) {
		return
	}
	// No native window: use the browser, and stop once its tab has been closed
	// for a while. The interface calls the API every few seconds while open.
	if err := app.OpenExternal(server.URL()); err != nil {
		fatal(dataDir, err)
	}
	fmt.Println("OKF Studio is open in your browser. This program stops when you close that tab.")
	for {
		time.Sleep(10 * time.Second)
		if server.IdleFor() > 90*time.Second {
			return
		}
	}
}
