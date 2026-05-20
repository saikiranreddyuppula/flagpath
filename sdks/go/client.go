// Package flagstone is the native Go SDK for Flagstone.
//
// Typical usage:
//
//	client := flagstone.NewClient(flagstone.Options{
//	    APIKey:  "flg_sk_...",
//	    BaseURL: "https://flagstone.example.com",
//	})
//	if err := client.Start(context.Background()); err != nil { panic(err) }
//	defer client.Stop(context.Background())
//
//	on := client.BoolVariation("checkout-v2", flagstone.EvalContext{"userId": "u_42"}, false)
//
// The client polls /api/v1/sdk/v1/config every PollIntervalSeconds and caches
// the ruleset in memory; evaluation is local and synchronous.
package flagstone

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"net/http"
	"sync"
	"sync/atomic"
	"time"

	core "github.com/flagstone-dev/flagstone/sdks/core-go"
)

// EvalContext is re-exported so callers don't need to import core-go directly.
type EvalContext = core.EvalContext

// EvalResult is re-exported.
type EvalResult = core.EvalResult

// Reason is the structured evaluation reason re-exported from core-go.
//
// Reason.Kind matches the OpenFeature-canonical vocabulary used by all
// Flagstone SDKs: "TARGETING_MATCH", "FALLTHROUGH", "DISABLED", "ARCHIVED",
// "PREREQUISITE_FAILED", "PREREQUISITE_CYCLE", "ERROR".
type Reason = core.Reason

// Options configures a Client.
type Options struct {
	APIKey              string        // required, e.g. "flg_sk_..."
	BaseURL             string        // required, e.g. "https://flagstone.example.com"
	PollIntervalSeconds int           // default 30
	HTTPTimeout         time.Duration // default 10s
	HTTPClient          *http.Client  // optional override
	Logger              Logger        // optional
}

// Logger is the minimal logging interface the client uses. Pass nil to silence.
type Logger interface {
	Printf(format string, args ...interface{})
}

type stdLogger struct{}

func (stdLogger) Printf(format string, args ...interface{}) { log.Printf(format, args...) }

// Client is the SDK runtime.
type Client struct {
	opts   Options
	logger Logger
	http   *http.Client

	mu      sync.RWMutex
	ruleset atomic.Pointer[core.Ruleset]
	etag    string

	cancel  context.CancelFunc
	stopped chan struct{}

	// analytics buffer (eval pings)
	evtMu  sync.Mutex
	events []evalEvent
}

type evalEvent struct {
	FlagKey   string `json:"flag_key"`
	Variant   string `json:"variant"`
	Reason    Reason `json:"reason"`
	Timestamp string `json:"ts"`
}

// NewClient constructs a Client. It does not perform I/O — call Start.
func NewClient(opts Options) *Client {
	if opts.PollIntervalSeconds <= 0 {
		opts.PollIntervalSeconds = 30
	}
	if opts.HTTPTimeout <= 0 {
		opts.HTTPTimeout = 10 * time.Second
	}
	if opts.HTTPClient == nil {
		opts.HTTPClient = &http.Client{Timeout: opts.HTTPTimeout}
	}
	logger := opts.Logger
	if logger == nil {
		logger = stdLogger{}
	}
	return &Client{
		opts:    opts,
		logger:  logger,
		http:    opts.HTTPClient,
		stopped: make(chan struct{}),
	}
}

// Start performs an initial config fetch and spins up the polling goroutine.
// The first fetch is synchronous; if it fails, Start returns an error and the
// caller may decide whether to retry or proceed with no flags loaded.
func (c *Client) Start(ctx context.Context) error {
	if c.opts.APIKey == "" {
		return errors.New("flagstone: APIKey is required")
	}
	if c.opts.BaseURL == "" {
		return errors.New("flagstone: BaseURL is required")
	}
	if err := c.fetchOnce(ctx); err != nil {
		return err
	}

	pollCtx, cancel := context.WithCancel(context.Background())
	c.cancel = cancel
	go c.pollLoop(pollCtx)
	go c.flushLoop(pollCtx)
	return nil
}

// Stop drains analytics and cancels polling. Safe to call multiple times.
func (c *Client) Stop(ctx context.Context) error {
	if c.cancel != nil {
		c.cancel()
		c.cancel = nil
	}
	// Best-effort flush.
	_ = c.flushEvents(ctx)
	return nil
}

// fetchOnce hits /api/v1/sdk/v1/config with If-None-Match. On 200 it swaps
// the ruleset; on 304 it does nothing.
func (c *Client) fetchOnce(ctx context.Context) error {
	url := c.opts.BaseURL + "/api/v1/sdk/v1/config"
	req, err := http.NewRequestWithContext(ctx, "GET", url, nil)
	if err != nil {
		return err
	}
	req.Header.Set("Authorization", "Bearer "+c.opts.APIKey)
	req.Header.Set("Accept", "application/json")
	c.mu.RLock()
	prev := c.etag
	c.mu.RUnlock()
	if prev != "" {
		req.Header.Set("If-None-Match", prev)
	}

	resp, err := c.http.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()

	switch resp.StatusCode {
	case http.StatusNotModified:
		return nil
	case http.StatusOK:
		// fall through
	default:
		return fmt.Errorf("flagstone: config fetch returned %d", resp.StatusCode)
	}

	body, err := io.ReadAll(resp.Body)
	if err != nil {
		return err
	}
	var rs core.Ruleset
	if err := json.Unmarshal(body, &rs); err != nil {
		return fmt.Errorf("flagstone: decoding config: %w", err)
	}
	rs.Index()

	c.mu.Lock()
	c.etag = resp.Header.Get("ETag")
	c.mu.Unlock()
	c.ruleset.Store(&rs)
	return nil
}

func (c *Client) pollLoop(ctx context.Context) {
	defer close(c.stopped)
	tick := time.NewTicker(time.Duration(c.opts.PollIntervalSeconds) * time.Second)
	defer tick.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-tick.C:
			if err := c.fetchOnce(ctx); err != nil {
				c.logger.Printf("flagstone: poll error: %v", err)
			}
		}
	}
}

func (c *Client) flushLoop(ctx context.Context) {
	tick := time.NewTicker(15 * time.Second)
	defer tick.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-tick.C:
			if err := c.flushEvents(ctx); err != nil {
				c.logger.Printf("flagstone: flush error: %v", err)
			}
		}
	}
}

func (c *Client) flushEvents(ctx context.Context) error {
	c.evtMu.Lock()
	if len(c.events) == 0 {
		c.evtMu.Unlock()
		return nil
	}
	batch := c.events
	c.events = nil
	c.evtMu.Unlock()

	body, err := json.Marshal(map[string]interface{}{"events": batch})
	if err != nil {
		return err
	}
	req, err := http.NewRequestWithContext(ctx, "POST", c.opts.BaseURL+"/api/v1/sdk/v1/events", bytes.NewReader(body))
	if err != nil {
		return err
	}
	req.Header.Set("Authorization", "Bearer "+c.opts.APIKey)
	req.Header.Set("Content-Type", "application/json")
	resp, err := c.http.Do(req)
	if err != nil {
		// Re-buffer on failure (best-effort, capped).
		c.evtMu.Lock()
		c.events = append(batch, c.events...)
		if len(c.events) > 10000 {
			c.events = c.events[len(c.events)-10000:]
		}
		c.evtMu.Unlock()
		return err
	}
	resp.Body.Close()
	return nil
}

func (c *Client) recordEval(res EvalResult) {
	c.evtMu.Lock()
	c.events = append(c.events, evalEvent{
		FlagKey: res.FlagKey, Variant: res.Variant, Reason: res.Reason,
		Timestamp: time.Now().UTC().Format(time.RFC3339),
	})
	if len(c.events) > 10000 {
		c.events = c.events[len(c.events)-10000:]
	}
	c.evtMu.Unlock()
}

// Evaluate returns the full result. Callers needing just the value should
// prefer {Bool,String,Number,JSON}Variation.
func (c *Client) Evaluate(flagKey string, ctx EvalContext) EvalResult {
	rs := c.ruleset.Load()
	if rs == nil {
		return EvalResult{FlagKey: flagKey, Reason: core.ReasonErrorCode("NO_RULESET")}
	}
	res := core.Evaluate(rs, flagKey, ctx)
	c.recordEval(res)
	return res
}

// BoolVariation evaluates a boolean flag, falling back to defaultValue on any
// error or type mismatch.
func (c *Client) BoolVariation(flagKey string, ctx EvalContext, defaultValue bool) bool {
	res := c.Evaluate(flagKey, ctx)
	if res.Variant == "" || len(res.Value) == 0 {
		return defaultValue
	}
	var b bool
	if err := json.Unmarshal(res.Value, &b); err != nil {
		return defaultValue
	}
	return b
}

// StringVariation evaluates a string flag.
func (c *Client) StringVariation(flagKey string, ctx EvalContext, defaultValue string) string {
	res := c.Evaluate(flagKey, ctx)
	if res.Variant == "" || len(res.Value) == 0 {
		return defaultValue
	}
	var s string
	if err := json.Unmarshal(res.Value, &s); err != nil {
		return defaultValue
	}
	return s
}

// NumberVariation evaluates a numeric flag.
func (c *Client) NumberVariation(flagKey string, ctx EvalContext, defaultValue float64) float64 {
	res := c.Evaluate(flagKey, ctx)
	if res.Variant == "" || len(res.Value) == 0 {
		return defaultValue
	}
	var n float64
	if err := json.Unmarshal(res.Value, &n); err != nil {
		return defaultValue
	}
	return n
}

// JSONVariation returns the raw JSON value. Caller decodes.
func (c *Client) JSONVariation(flagKey string, ctx EvalContext, defaultValue json.RawMessage) json.RawMessage {
	res := c.Evaluate(flagKey, ctx)
	if res.Variant == "" || len(res.Value) == 0 {
		return defaultValue
	}
	return res.Value
}

// SetRulesetForTesting injects a ruleset directly, bypassing the polling
// loop. Intended for tests and embedded fallback rulesets.
func (c *Client) SetRulesetForTesting(rs *core.Ruleset) {
	if rs != nil {
		rs.Index()
	}
	c.ruleset.Store(rs)
}
