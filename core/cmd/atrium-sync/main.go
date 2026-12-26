// Command atrium-sync is the optional sync server for Atrium. It stores
// end-to-end encrypted records and never sees a name, a setting or a message.
// See docs/sync.md for the settings (all by environment variables).
package main

import (
	"context"
	"errors"
	"flag"
	"fmt"
	"log/slog"
	"net"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/IAMichan/atrium/core/internal/syncserver"
)

func main() {
	healthcheck := flag.Bool("healthcheck", false, "ask a running server if it is healthy and exit (for container health checks)")
	flag.Parse()
	cfg, err := syncserver.ConfigFromEnv(os.Getenv)
	if err != nil {
		fmt.Fprintln(os.Stderr, "atrium-sync:", err)
		os.Exit(2)
	}
	if *healthcheck {
		os.Exit(check(cfg.Addr))
	}
	if err := run(cfg); err != nil {
		fmt.Fprintln(os.Stderr, "atrium-sync:", err)
		os.Exit(1)
	}
}

func check(addr string) int {
	_, port := splitPort(addr)
	c := http.Client{Timeout: 3 * time.Second}
	resp, err := c.Get("http://127.0.0.1:" + port + "/healthz")
	if err != nil || resp.StatusCode != http.StatusOK {
		return 1
	}
	return 0
}

func splitPort(addr string) (string, string) {
	for i := len(addr) - 1; i >= 0; i-- {
		if addr[i] == ':' {
			return addr[:i], addr[i+1:]
		}
	}
	return "", addr
}

func run(cfg syncserver.Config) error {
	log := slog.New(slog.NewTextHandler(os.Stderr, nil))
	cfg.Log = log
	srv, err := syncserver.New(cfg)
	if err != nil {
		return err
	}
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	go srv.Run(ctx)

	hs := newHTTP(ctx, cfg.Addr, srv.Handler())
	switch {
	case cfg.Signup == syncserver.SignupClosed:
		log.Info("sign-up is closed")
	case cfg.Signup == syncserver.SignupInvite && cfg.InviteCode == "":
		log.Warn("sign-up needs an invite code but ATRIUM_SYNC_INVITE_CODE is not set: nobody can sign up yet")
	default:
		log.Info("sign-up", "mode", cfg.Signup)
	}
	if len(cfg.TrustedProxies) == 0 {
		log.Warn("ATRIUM_SYNC_TRUSTED_PROXY is not set: every client counts as the address it connects from. " +
			"That is right when this server faces the internet directly. Behind a reverse proxy it is required: " +
			"set it to the proxy's address or network, or all clients share one address (strict, on purpose)")
	} else {
		log.Info("trusted proxies", "count", len(cfg.TrustedProxies))
	}
	log.Info("atrium-sync listening", "addr", cfg.Addr, "data", cfg.DataDir)
	errCh := make(chan error, 1)
	go func() { errCh <- hs.ListenAndServe() }()
	select {
	case err = <-errCh:
		if !errors.Is(err, http.ErrServerClosed) {
			_ = srv.Close()
			return err
		}
	case <-ctx.Done():
	}
	log.Info("shutting down")
	sctx, cancel := context.WithTimeout(context.Background(), 8*time.Second)
	defer cancel()
	_ = hs.Shutdown(sctx)
	return srv.Close() // flushes the write-ahead log into the database file
}

// newHTTP sets the limits on a connection. WebSockets take theirs over, so these do not end them.
func newHTTP(ctx context.Context, addr string, h http.Handler) *http.Server {
	return &http.Server{
		Addr:              addr,
		Handler:           h,
		ReadHeaderTimeout: 10 * time.Second,
		ReadTimeout:       60 * time.Second,
		WriteTimeout:      5 * time.Minute, // for who asks for much and does not read it
		IdleTimeout:       120 * time.Second,
		MaxHeaderBytes:    64 << 10,
		BaseContext:       func(_ net.Listener) context.Context { return ctx },
	}
}
