package auth

import (
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/hex"
	"encoding/json"
	"errors"
	"net"
	"net/http"
	"os"
	"strconv"
	"strings"
	"sync"
	"time"
)

const (
	// CookieName is the HttpOnly session cookie storing the signed auth token.
	CookieName = "cage_jam_session"

	defaultMaxConnsPerIP = 6
	defaultTokenTTL      = 24 * time.Hour
	tokenSecretBytes     = 32
	tokenNonceBytes      = 16
	maxLoginBodyBytes    = 1024
	loginRateLimit       = 12
	loginRateWindow      = time.Minute
	pruneThreshold       = 1024
)

// Config holds authentication and connection-limit settings.
type Config struct {
	Enabled       bool
	Passphrase    string
	Secret        []byte
	AllowedOrigin string
	MaxConnsPerIP int
	TokenTTL      time.Duration
}

// ConfigFromEnv loads auth configuration from process environment variables.
func ConfigFromEnv() Config {
	rawEnabled := strings.ToLower(strings.TrimSpace(os.Getenv("AUTH_ENABLED")))
	enabled := rawEnabled == "true" || rawEnabled == "1"

	var secret []byte
	if s := os.Getenv("AUTH_SECRET"); s != "" {
		secret = []byte(s)
	} else {
		secret = generateRandomBytes(tokenSecretBytes)
	}

	return Config{
		Enabled:       enabled,
		Passphrase:    os.Getenv("GAME_PASSPHRASE"),
		Secret:        secret,
		AllowedOrigin: strings.TrimSpace(os.Getenv("ALLOWED_ORIGIN")),
		MaxConnsPerIP: defaultMaxConnsPerIP,
		TokenTTL:      defaultTokenTTL,
	}
}

// Manager handles passphrase login, HMAC session tokens, WS origin/auth checks,
// login rate limiting, and per-IP active WebSocket connection caps.
type Manager struct {
	cfg Config
	now func() time.Time

	mu            sync.Mutex
	connCounts    map[string]int
	loginAttempts map[string][]time.Time
}

// NewManager creates an auth Manager with safe defaults applied.
func NewManager(cfg Config) *Manager {
	if len(cfg.Secret) == 0 {
		cfg.Secret = generateRandomBytes(tokenSecretBytes)
	} else {
		copied := make([]byte, len(cfg.Secret))
		copy(copied, cfg.Secret)
		cfg.Secret = copied
	}
	if cfg.MaxConnsPerIP <= 0 {
		cfg.MaxConnsPerIP = defaultMaxConnsPerIP
	}
	if cfg.TokenTTL <= 0 {
		cfg.TokenTTL = defaultTokenTTL
	}

	return &Manager{
		cfg:           cfg,
		now:           time.Now,
		connCounts:    make(map[string]int),
		loginAttempts: make(map[string][]time.Time),
	}
}

// Enabled reports whether passphrase authentication is enforced.
func (m *Manager) Enabled() bool {
	return m.cfg.Enabled
}

// IssueToken returns a new signed token formatted as <expiryUnix>.<nonceHex>.<sigHex>.
func (m *Manager) IssueToken() (string, error) {
	nonce := make([]byte, tokenNonceBytes)
	if _, err := rand.Read(nonce); err != nil {
		return "", err
	}
	expiry := m.now().Add(m.cfg.TokenTTL).Unix()
	payload := strconv.FormatInt(expiry, 10) + "." + hex.EncodeToString(nonce)
	sig := m.signPayload(payload)
	return payload + "." + hex.EncodeToString(sig), nil
}

// VerifyToken checks structure, signature, and expiration of a signed session token.
func (m *Manager) VerifyToken(token string) bool {
	parts := strings.Split(token, ".")
	if len(parts) != 3 {
		return false
	}
	expiryStr, nonceHex, sigHex := parts[0], parts[1], parts[2]
	if expiryStr == "" || nonceHex == "" || sigHex == "" {
		return false
	}

	expiryUnix, err := strconv.ParseInt(expiryStr, 10, 64)
	if err != nil || strconv.FormatInt(expiryUnix, 10) != expiryStr {
		return false
	}
	if expiryUnix <= m.now().Unix() {
		return false
	}

	if _, err := hex.DecodeString(nonceHex); err != nil {
		return false
	}
	sigBytes, err := hex.DecodeString(sigHex)
	if err != nil || len(sigBytes) != sha256.Size {
		return false
	}

	expectedSig := m.signPayload(expiryStr + "." + nonceHex)
	return hmac.Equal(sigBytes, expectedSig)
}

func (m *Manager) signPayload(payload string) []byte {
	mac := hmac.New(sha256.New, m.cfg.Secret)
	mac.Write([]byte(payload))
	return mac.Sum(nil)
}

func (m *Manager) verifyPassphrase(candidate string) bool {
	if m.cfg.Passphrase == "" {
		return false
	}
	return subtle.ConstantTimeCompare([]byte(candidate), []byte(m.cfg.Passphrase)) == 1
}

// HandleStatus serves GET /api/auth/status.
func (m *Manager) HandleStatus(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet && r.Method != http.MethodHead {
		w.Header().Set("Allow", "GET, HEAD")
		writeJSON(w, http.StatusMethodNotAllowed, map[string]any{
			"error": "method not allowed",
		})
		return
	}

	authenticated := !m.cfg.Enabled || m.hasValidToken(r)
	writeJSON(w, http.StatusOK, map[string]bool{
		"authEnabled":   m.cfg.Enabled,
		"authenticated": authenticated,
	})
}

// HandleLogin serves POST /auth.
func (m *Manager) HandleLogin(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		w.Header().Set("Allow", http.MethodPost)
		writeJSON(w, http.StatusMethodNotAllowed, map[string]any{
			"ok":    false,
			"error": "method not allowed",
		})
		return
	}

	ip := ClientIP(r)
	if !m.allowLoginAttempt(ip) {
		writeJSON(w, http.StatusTooManyRequests, map[string]any{
			"ok":    false,
			"error": "Too many login attempts",
		})
		return
	}

	if !m.cfg.Enabled {
		writeJSON(w, http.StatusOK, map[string]any{
			"ok":    true,
			"token": "",
		})
		return
	}

	// Never let an unconfigured empty passphrase accidentally grant access.
	if m.cfg.Passphrase == "" {
		writeJSON(w, http.StatusServiceUnavailable, map[string]any{
			"ok":    false,
			"error": "Auth passphrase is not configured",
		})
		return
	}

	r.Body = http.MaxBytesReader(w, r.Body, maxLoginBodyBytes)
	var req struct {
		Passphrase string `json:"passphrase"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		var maxErr *http.MaxBytesError
		if errors.As(err, &maxErr) {
			writeJSON(w, http.StatusRequestEntityTooLarge, map[string]any{
				"ok":    false,
				"error": "Request body too large",
			})
			return
		}
		writeJSON(w, http.StatusBadRequest, map[string]any{
			"ok":    false,
			"error": "Invalid JSON body",
		})
		return
	}

	if !m.verifyPassphrase(req.Passphrase) {
		writeJSON(w, http.StatusUnauthorized, map[string]any{
			"ok":    false,
			"error": "Invalid passphrase",
		})
		return
	}

	token, err := m.IssueToken()
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]any{
			"ok":    false,
			"error": "Failed to issue session token",
		})
		return
	}

	maxAge := int(m.cfg.TokenTTL / time.Second)
	if maxAge < 1 {
		maxAge = 1
	}
	http.SetCookie(w, &http.Cookie{
		Name:     CookieName,
		Value:    token,
		Path:     "/",
		MaxAge:   maxAge,
		Expires:  m.now().Add(m.cfg.TokenTTL),
		HttpOnly: true,
		SameSite: http.SameSiteStrictMode,
		Secure:   m.isSecureRequest(r),
	})

	writeJSON(w, http.StatusOK, map[string]any{
		"ok":    true,
		"token": token,
	})
}

// ValidateWebSocket checks exact Origin matching and signed session auth on WS upgrades.
// Returns (0, nil) when the upgrade is permitted, or (HTTP status, error) on rejection.
func (m *Manager) ValidateWebSocket(r *http.Request) (int, error) {
	if !m.cfg.Enabled {
		return 0, nil
	}

	if m.cfg.AllowedOrigin != "" {
		if r.Header.Get("Origin") != m.cfg.AllowedOrigin {
			return http.StatusForbidden, errors.New("origin not allowed")
		}
	}

	if !m.hasValidToken(r) {
		return http.StatusUnauthorized, errors.New("unauthorized")
	}

	return 0, nil
}

func (m *Manager) hasValidToken(r *http.Request) bool {
	if c, err := r.Cookie(CookieName); err == nil && c.Value != "" {
		if m.VerifyToken(c.Value) {
			return true
		}
	}
	if qToken := r.URL.Query().Get("token"); qToken != "" {
		if m.VerifyToken(qToken) {
			return true
		}
	}
	return false
}

// AcquireConn reserves one active WebSocket slot for ip if below MaxConnsPerIP.
func (m *Manager) AcquireConn(ip string) bool {
	if ip == "" {
		ip = "unknown"
	}
	m.mu.Lock()
	defer m.mu.Unlock()
	if m.connCounts[ip] >= m.cfg.MaxConnsPerIP {
		return false
	}
	m.connCounts[ip]++
	return true
}

// ReleaseConn releases one active WebSocket slot previously acquired for ip.
func (m *Manager) ReleaseConn(ip string) {
	if ip == "" {
		ip = "unknown"
	}
	m.mu.Lock()
	defer m.mu.Unlock()
	count := m.connCounts[ip]
	if count <= 1 {
		delete(m.connCounts, ip)
		return
	}
	m.connCounts[ip] = count - 1
}

// ClientIP extracts the client IP from Fly-Client-IP, first X-Forwarded-For,
// or RemoteAddr, validating header-derived values with net.ParseIP.
func ClientIP(r *http.Request) string {
	if flyIP := strings.TrimSpace(r.Header.Get("Fly-Client-IP")); flyIP != "" {
		if parsed := net.ParseIP(flyIP); parsed != nil {
			return parsed.String()
		}
	}
	if xff := r.Header.Get("X-Forwarded-For"); xff != "" {
		first := strings.TrimSpace(strings.Split(xff, ",")[0])
		if parsed := net.ParseIP(first); parsed != nil {
			return parsed.String()
		}
	}
	remote := strings.TrimSpace(r.RemoteAddr)
	if host, _, err := net.SplitHostPort(remote); err == nil && host != "" {
		return host
	}
	if remote != "" {
		return remote
	}
	return "unknown"
}

func (m *Manager) allowLoginAttempt(ip string) bool {
	if ip == "" {
		ip = "unknown"
	}
	now := m.now()
	cutoff := now.Add(-loginRateWindow)

	m.mu.Lock()
	defer m.mu.Unlock()

	if len(m.loginAttempts) > pruneThreshold {
		for k, times := range m.loginAttempts {
			kept := pruneTimes(times, cutoff)
			if len(kept) == 0 {
				delete(m.loginAttempts, k)
			} else {
				m.loginAttempts[k] = kept
			}
		}
	}

	recent := pruneTimes(m.loginAttempts[ip], cutoff)
	if len(recent) >= loginRateLimit {
		m.loginAttempts[ip] = recent
		return false
	}
	m.loginAttempts[ip] = append(recent, now)
	return true
}

func pruneTimes(times []time.Time, cutoff time.Time) []time.Time {
	idx := 0
	for idx < len(times) && !times[idx].After(cutoff) {
		idx++
	}
	if idx == 0 {
		return times
	}
	if idx >= len(times) {
		return nil
	}
	kept := make([]time.Time, len(times)-idx)
	copy(kept, times[idx:])
	return kept
}

func (m *Manager) isSecureRequest(r *http.Request) bool {
	if r.TLS != nil {
		return true
	}
	if xfp := r.Header.Get("X-Forwarded-Proto"); xfp != "" {
		first := strings.TrimSpace(strings.Split(xfp, ",")[0])
		if strings.EqualFold(first, "https") {
			return true
		}
	}
	return m.cfg.Enabled && !isLocalhost(r.Host)
}

func isLocalhost(host string) bool {
	h := strings.TrimSpace(host)
	if splitHost, _, err := net.SplitHostPort(h); err == nil {
		h = splitHost
	}
	h = strings.TrimPrefix(h, "[")
	h = strings.TrimSuffix(h, "]")
	if strings.EqualFold(h, "localhost") {
		return true
	}
	if ip := net.ParseIP(h); ip != nil && ip.IsLoopback() {
		return true
	}
	return false
}

func generateRandomBytes(n int) []byte {
	buf := make([]byte, n)
	if _, err := rand.Read(buf); err != nil {
		panic("auth: crypto/rand failed: " + err.Error())
	}
	return buf
}

func writeJSON(w http.ResponseWriter, status int, payload any) {
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(payload)
}
