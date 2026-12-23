// Command atriumd is the Atrium core: it connects to chat networks, stores
// everything locally and serves the local API for the desktop app.
package main

import (
	"context"
	"crypto/rand"
	"encoding/base64"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io"
	"net"
	"net/http"
	"os"
	"os/signal"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"
	"syscall"
	"time"

	"github.com/rs/zerolog"

	"github.com/IAMichan/atrium/core/internal/agent"
	"github.com/IAMichan/atrium/core/internal/api"
	"github.com/IAMichan/atrium/core/internal/backup"
	"github.com/IAMichan/atrium/core/internal/bridges"
	"github.com/IAMichan/atrium/core/internal/demo"
	"github.com/IAMichan/atrium/core/internal/events"
	"github.com/IAMichan/atrium/core/internal/handsfree"
	"github.com/IAMichan/atrium/core/internal/media"
	"github.com/IAMichan/atrium/core/internal/schedule"
	"github.com/IAMichan/atrium/core/internal/store"
	"github.com/IAMichan/atrium/core/internal/sync"
	"github.com/IAMichan/atrium/core/internal/version"
)

type options struct {
	dataDir      string
	addr         string
	logLevel     string
	allowOrigins string
	demo         bool
	withParent   bool
}

func main() {
	if len(os.Args) > 1 && os.Args[1] == "mcp" {
		if err := runMCP(os.Args[2:]); err != nil {
			fmt.Fprintln(os.Stderr, "atriumd mcp:", err)
			os.Exit(1)
		}
		return
	}
	if len(os.Args) > 1 && os.Args[1] == "cli" {
		ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt)
		code := agent.RunCLI(ctx, agentDirs(), os.Args[2:], os.Stdin, os.Stdout, os.Stderr)
		stop()
		os.Exit(code)
	}
	var o options
	flag.StringVar(&o.dataDir, "data-dir", "", "where to keep all data (default: the OS config directory)")
	flag.StringVar(&o.addr, "addr", "127.0.0.1:0", "loopback address to listen on")
	flag.StringVar(&o.logLevel, "log-level", "info", "trace, debug, info, warn or error")
	flag.StringVar(&o.allowOrigins, "allow-origin", "", "extra browser origins for development, comma separated")
	flag.BoolVar(&o.demo, "demo", false, "use fictional sample data and connect to nothing")
	flag.BoolVar(&o.withParent, "with-parent", false, "exit when stdin closes (used by the desktop app)")
	showVersion := flag.Bool("version", false, "print the version and exit")
	flag.Parse()
	if *showVersion {
		fmt.Println("atriumd", version.Version)
		return
	}
	if err := run(o); err != nil {
		fmt.Fprintln(os.Stderr, "atriumd:", err)
		os.Exit(1)
	}
}

// runMCP serves the tools for AI agents on stdin and stdout. The access file is in the folder of
// this program (Atrium puts a copy there), or in the folder given as the argument.
func runMCP(args []string) error {
	if len(args) > 0 {
		return agent.ServeMCP(context.Background(), args[0], os.Stdin, os.Stdout)
	}
	dirs := agentDirs()
	if len(dirs) == 0 {
		return errors.New("cannot find the folder of this program")
	}
	return agent.ServeMCP(context.Background(), dirs[0], os.Stdin, os.Stdout)
}

// agentDirs are the places with an access file: beside this program, and in the usual data folder.
func agentDirs() (dirs []string) {
	if exe, err := os.Executable(); err == nil {
		dirs = append(dirs, filepath.Dir(exe))
	}
	if base, err := os.UserConfigDir(); err == nil {
		dirs = append(dirs, filepath.Join(base, "Atrium", "core", "agent"))
	}
	return dirs
}

func run(o options) error {
	level, err := zerolog.ParseLevel(o.logLevel)
	if err != nil {
		return err
	}
	log := zerolog.New(zerolog.ConsoleWriter{Out: os.Stderr, TimeFormat: time.TimeOnly, NoColor: true}).
		Level(level).With().Timestamp().Logger()

	if o.dataDir == "" {
		base, err := os.UserConfigDir()
		if err != nil {
			return err
		}
		o.dataDir = filepath.Join(base, "Atrium", "core")
	}
	if o.demo {
		// The demo never touches real data and starts fresh every time.
		if o.dataDir, err = os.MkdirTemp("", "atrium-demo-"); err != nil {
			return err
		}
		defer func() { _ = os.RemoveAll(o.dataDir) }()
	}
	if err = os.MkdirAll(o.dataDir, 0o700); err != nil {
		return err
	}
	if err = requireLoopback(o.addr); err != nil {
		return err
	}

	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	if o.withParent {
		go func() {
			_, _ = io.Copy(io.Discard, os.Stdin)
			stop()
		}()
	}

	if o.demo {
		if err = demo.Preload(ctx, o.dataDir); err != nil {
			return err
		}
	}
	// A backup that was checked and accepted takes the place of the data, before anything opens it.
	if applied, err := backup.ApplyPending(o.dataDir, time.Now()); err != nil {
		return fmt.Errorf("restore the backup: %w", err)
	} else if applied {
		log.Info().Msg("A backup was restored")
	}
	hub := events.NewHub()
	st, err := store.Open(ctx, filepath.Join(o.dataDir, "atrium.db"), hub)
	if err != nil {
		return fmt.Errorf("open database: %w", err)
	}
	defer func() { _ = st.Close() }()
	md, err := media.New(filepath.Join(o.dataDir, "media"))
	if err != nil {
		return err
	}
	// Optional: the largest file kept (default 2 GiB) and the free disk space below which nothing
	// is downloaded by itself (default 2 GiB), both in megabytes.
	md.SetLimits(megabytes("ATRIUM_MAX_FILE_MB"), uint64(megabytes("ATRIUM_MIN_FREE_MB")))

	var backend api.Backend
	if o.demo {
		if backend, err = demo.New(ctx, st, md); err != nil {
			return fmt.Errorf("seed demo: %w", err)
		}
	} else {
		mgr := bridges.NewManager(log, st, md, o.dataDir)
		if err = mgr.Start(ctx); err != nil {
			return err
		}
		defer mgr.Stop()
		backend = mgr
	}

	sched := schedule.New(log, st, backend)

	// Optional account and sync; it does nothing until the person signs in.
	syncDir := filepath.Join(o.dataDir, "sync")
	if err = os.MkdirAll(syncDir, 0o700); err != nil {
		return err
	}
	host, _ := os.Hostname()
	syncer, err := sync.New(sync.Options{Log: log, Store: st, Hub: hub, Dir: syncDir, DeviceName: host, Platform: runtime.GOOS})
	if err != nil {
		return fmt.Errorf("open sync state: %w", err)
	}
	defer func() { _ = syncer.Close() }()
	sched.Skip = syncer.Skip
	syncer.Start(ctx)
	go sched.Run(ctx)

	token, err := newToken()
	if err != nil {
		return err
	}
	exe, err := os.Executable()
	if err != nil {
		return err
	}
	agents := agent.NewAccess(filepath.Join(o.dataDir, "agent"), exe)
	voice, err := handsfree.New(handsfree.Options{Log: log, Store: st, Media: md, Hub: hub, Coder: coder(o.demo), Dir: filepath.Join(o.dataDir, "handsfree")})
	if err != nil {
		return fmt.Errorf("open the hands-free settings: %w", err)
	}
	srv, err := api.New(api.Options{
		Log: log, Store: st, Media: md, Hub: hub, Backend: backend, Scheduler: sched, Sync: syncer, Agent: agents, Handsfree: voice, Token: token, Demo: o.demo, DataDir: o.dataDir,
		WebHost:        bridges.WebHost,
		AllowedOrigins: strings.FieldsFunc(o.allowOrigins, func(r rune) bool { return r == ',' }),
	})
	if err != nil {
		return err
	}
	ln, err := net.Listen("tcp", o.addr)
	if err != nil {
		return err
	}
	// Agents are an extra: a problem with their files must not stop the app.
	if err = agents.Start("http://" + ln.Addr().String()); err != nil {
		log.Warn().Err(err).Msg("AI agents cannot connect")
	}
	handler := srv.Handler()
	voice.Start(ctx)
	hs := &http.Server{
		Handler:           handler,
		ReadHeaderTimeout: 10 * time.Second,
		BaseContext:       func(net.Listener) context.Context { return ctx },
	}
	errCh := make(chan error, 1)
	go func() { errCh <- hs.Serve(ln) }()

	ready, err := json.Marshal(map[string]any{
		"event": "ready", "version": version.Version, "port": ln.Addr().(*net.TCPAddr).Port, "token": token,
	})
	if err != nil {
		return err
	}
	fmt.Println(string(ready))

	select {
	case err = <-errCh:
		if !errors.Is(err, http.ErrServerClosed) {
			return err
		}
	case <-ctx.Done():
	}
	log.Info().Msg("Shutting down")
	sctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()
	_ = hs.Shutdown(sctx)
	return nil
}

// coder is T3 Code on this computer. The demo never starts a real agent; ATRIUM_T3_CLI gives it, or a
// developer, another program that answers like `t3`.
func coder(demo bool) handsfree.Coder {
	cli := os.Getenv("ATRIUM_T3_CLI")
	if demo && cli == "" {
		return nil
	}
	return &handsfree.T3{CLI: cli}
}

func requireLoopback(addr string) error {
	host, _, err := net.SplitHostPort(addr)
	if err != nil {
		return err
	}
	if ip := net.ParseIP(host); host != "localhost" && (ip == nil || !ip.IsLoopback()) {
		return fmt.Errorf("refusing to listen on %q: the API is for this device only", host)
	}
	return nil
}

func newToken() (string, error) {
	b := make([]byte, 32)
	if _, err := rand.Read(b); err != nil {
		return "", err
	}
	return base64.RawURLEncoding.EncodeToString(b), nil
}

// megabytes reads a size in megabytes from the environment; 0 when it is not set or not a number.
func megabytes(name string) int64 {
	n, err := strconv.ParseInt(os.Getenv(name), 10, 64)
	if err != nil || n <= 0 || n > 1<<30 {
		return 0
	}
	return n << 20
}
