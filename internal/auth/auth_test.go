package auth

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

func TestDisabledAuthAllowsStatusAndWS(t *testing.T) {
	mgr := NewManager(Config{Enabled: false})

	req := httptest.NewRequest(http.MethodGet, "/api/auth/status", nil)
	rec := httptest.NewRecorder()
	mgr.HandleStatus(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("status code = %d, want 200", rec.Code)
	}
	var body struct {
		AuthEnabled   bool `json:"authEnabled"`
		Authenticated bool `json:"authenticated"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &body); err != nil {
		t.Fatalf("decode status: %v", err)
	}
	if body.AuthEnabled || !body.Authenticated {
		t.Fatalf("unexpected status body: %+v", body)
	}

	wsReq := httptest.NewRequest(http.MethodGet, "/ws", nil)
	status, err := mgr.ValidateWebSocket(wsReq)
	if err != nil || status != 0 {
		t.Fatalf("ValidateWebSocket disabled = (%d, %v), want (0, nil)", status, err)
	}
}

func TestEnabledAuthLoginCookieAndToken(t *testing.T) {
	now := time.Unix(1_700_000_000, 0)
	mgr := NewManager(Config{
		Enabled:       true,
		Passphrase:    "super-secret-cage",
		Secret:        []byte("test-hmac-secret-key-0123456789ab"),
		AllowedOrigin: "https://cage-jam.fly.dev",
		TokenTTL:      time.Hour,
	})
	mgr.now = func() time.Time { return now }

	// Unauthenticated status check returns authenticated=false.
	statusRec := httptest.NewRecorder()
	mgr.HandleStatus(statusRec, httptest.NewRequest(http.MethodGet, "/api/auth/status", nil))
	var statusBody struct {
		AuthEnabled   bool `json:"authEnabled"`
		Authenticated bool `json:"authenticated"`
	}
	if err := json.Unmarshal(statusRec.Body.Bytes(), &statusBody); err != nil {
		t.Fatalf("decode status: %v", err)
	}
	if !statusBody.AuthEnabled || statusBody.Authenticated {
		t.Fatalf("expected authEnabled=true, authenticated=false; got %+v", statusBody)
	}

	// Wrong passphrase -> 401.
	badReq := httptest.NewRequest(http.MethodPost, "/auth", bytes.NewBufferString(`{"passphrase":"nope"}`))
	badReq.RemoteAddr = "203.0.113.10:12345"
	badRec := httptest.NewRecorder()
	mgr.HandleLogin(badRec, badReq)
	if badRec.Code != http.StatusUnauthorized {
		t.Fatalf("wrong passphrase status = %d, want 401", badRec.Code)
	}

	// Correct passphrase -> 200 + HttpOnly SameSite=Strict Secure cookie + token.
	okReq := httptest.NewRequest(http.MethodPost, "https://cage-jam.fly.dev/auth", bytes.NewBufferString(`{"passphrase":"super-secret-cage"}`))
	okReq.Host = "cage-jam.fly.dev"
	okReq.Header.Set("X-Forwarded-Proto", "https")
	okReq.RemoteAddr = "203.0.113.10:12345"
	okRec := httptest.NewRecorder()
	mgr.HandleLogin(okRec, okReq)
	if okRec.Code != http.StatusOK {
		t.Fatalf("valid passphrase status = %d, want 200", okRec.Code)
	}
	var loginResp struct {
		OK    bool   `json:"ok"`
		Token string `json:"token"`
	}
	if err := json.Unmarshal(okRec.Body.Bytes(), &loginResp); err != nil {
		t.Fatalf("decode login response: %v", err)
	}
	if !loginResp.OK || loginResp.Token == "" {
		t.Fatalf("unexpected login response: %+v", loginResp)
	}

	cookies := okRec.Result().Cookies()
	if len(cookies) != 1 {
		t.Fatalf("cookie count = %d, want 1", len(cookies))
	}
	cookie := cookies[0]
	if cookie.Name != CookieName {
		t.Fatalf("cookie name = %q, want %q", cookie.Name, CookieName)
	}
	if !cookie.HttpOnly || cookie.SameSite != http.SameSiteStrictMode || !cookie.Secure || cookie.Path != "/" {
		t.Fatalf("unexpected cookie attributes: %+v", cookie)
	}

	// Authenticated status check via cookie -> authenticated=true.
	authStatusReq := httptest.NewRequest(http.MethodGet, "/api/auth/status", nil)
	authStatusReq.AddCookie(cookie)
	authStatusRec := httptest.NewRecorder()
	mgr.HandleStatus(authStatusRec, authStatusReq)
	if err := json.Unmarshal(authStatusRec.Body.Bytes(), &statusBody); err != nil {
		t.Fatalf("decode auth status: %v", err)
	}
	if !statusBody.AuthEnabled || !statusBody.Authenticated {
		t.Fatalf("expected authenticated=true; got %+v", statusBody)
	}

	// WS validation succeeds with matching Origin + cookie.
	wsCookieReq := httptest.NewRequest(http.MethodGet, "/ws", nil)
	wsCookieReq.Header.Set("Origin", "https://cage-jam.fly.dev")
	wsCookieReq.AddCookie(cookie)
	if status, err := mgr.ValidateWebSocket(wsCookieReq); err != nil || status != 0 {
		t.Fatalf("ws cookie validate = (%d, %v), want (0, nil)", status, err)
	}

	// WS validation succeeds with matching Origin + ?token=.
	wsQueryReq := httptest.NewRequest(http.MethodGet, "/ws?token="+loginResp.Token, nil)
	wsQueryReq.Header.Set("Origin", "https://cage-jam.fly.dev")
	if status, err := mgr.ValidateWebSocket(wsQueryReq); err != nil || status != 0 {
		t.Fatalf("ws query validate = (%d, %v), want (0, nil)", status, err)
	}

	// WS validation rejects missing/wrong Origin -> 403.
	wsNoOrigin := httptest.NewRequest(http.MethodGet, "/ws?token="+loginResp.Token, nil)
	if status, err := mgr.ValidateWebSocket(wsNoOrigin); status != http.StatusForbidden || err == nil {
		t.Fatalf("ws missing origin = (%d, %v), want (403, err)", status, err)
	}
	wsBadOrigin := httptest.NewRequest(http.MethodGet, "/ws?token="+loginResp.Token, nil)
	wsBadOrigin.Header.Set("Origin", "https://evil.example")
	if status, err := mgr.ValidateWebSocket(wsBadOrigin); status != http.StatusForbidden || err == nil {
		t.Fatalf("ws wrong origin = (%d, %v), want (403, err)", status, err)
	}

	// WS validation rejects missing token -> 401.
	wsNoToken := httptest.NewRequest(http.MethodGet, "/ws", nil)
	wsNoToken.Header.Set("Origin", "https://cage-jam.fly.dev")
	if status, err := mgr.ValidateWebSocket(wsNoToken); status != http.StatusUnauthorized || err == nil {
		t.Fatalf("ws missing token = (%d, %v), want (401, err)", status, err)
	}

	// Tampered token -> 401.
	tampered := loginResp.Token + "0"
	wsTampered := httptest.NewRequest(http.MethodGet, "/ws?token="+tampered, nil)
	wsTampered.Header.Set("Origin", "https://cage-jam.fly.dev")
	if status, err := mgr.ValidateWebSocket(wsTampered); status != http.StatusUnauthorized || err == nil {
		t.Fatalf("ws tampered token = (%d, %v), want (401, err)", status, err)
	}

	parts := strings.Split(loginResp.Token, ".")
	parts[0] = "1700099999"
	wsForgedExpiry := httptest.NewRequest(http.MethodGet, "/ws?token="+strings.Join(parts, "."), nil)
	wsForgedExpiry.Header.Set("Origin", "https://cage-jam.fly.dev")
	if status, err := mgr.ValidateWebSocket(wsForgedExpiry); status != http.StatusUnauthorized || err == nil {
		t.Fatalf("ws forged expiry = (%d, %v), want (401, err)", status, err)
	}

	// Expired token -> 401.
	now = now.Add(time.Hour)
	wsExpired := httptest.NewRequest(http.MethodGet, "/ws?token="+loginResp.Token, nil)
	wsExpired.Header.Set("Origin", "https://cage-jam.fly.dev")
	if status, err := mgr.ValidateWebSocket(wsExpired); status != http.StatusUnauthorized || err == nil {
		t.Fatalf("ws expired token = (%d, %v), want (401, err)", status, err)
	}
}

func TestEmptyPassphraseNeverGrantsAccess(t *testing.T) {
	mgr := NewManager(Config{
		Enabled:    true,
		Passphrase: "",
	})
	req := httptest.NewRequest(http.MethodPost, "/auth", bytes.NewBufferString(`{"passphrase":""}`))
	req.RemoteAddr = "198.51.100.5:9000"
	rec := httptest.NewRecorder()
	mgr.HandleLogin(rec, req)
	if rec.Code != http.StatusServiceUnavailable {
		t.Fatalf("empty configured passphrase status = %d, want 503", rec.Code)
	}
}

func TestLoginCookieSecureOnLocalhostVsRemote(t *testing.T) {
	mgr := NewManager(Config{
		Enabled:    true,
		Passphrase: "pw",
	})

	localReq := httptest.NewRequest(http.MethodPost, "http://localhost:8080/auth", bytes.NewBufferString(`{"passphrase":"pw"}`))
	localReq.Host = "localhost:8080"
	localReq.RemoteAddr = "127.0.0.1:44444"
	localRec := httptest.NewRecorder()
	mgr.HandleLogin(localRec, localReq)
	if localRec.Code != http.StatusOK {
		t.Fatalf("local login status = %d, want 200", localRec.Code)
	}
	if localRec.Result().Cookies()[0].Secure {
		t.Fatalf("expected Secure=false on plain HTTP localhost")
	}

	remoteReq := httptest.NewRequest(http.MethodPost, "http://cage-jam.fly.dev/auth", bytes.NewBufferString(`{"passphrase":"pw"}`))
	remoteReq.Host = "cage-jam.fly.dev"
	remoteReq.RemoteAddr = "198.51.100.12:44444"
	remoteRec := httptest.NewRecorder()
	mgr.HandleLogin(remoteRec, remoteReq)
	if remoteRec.Code != http.StatusOK {
		t.Fatalf("remote login status = %d, want 200", remoteRec.Code)
	}
	if !remoteRec.Result().Cookies()[0].Secure {
		t.Fatalf("expected Secure=true when AUTH_ENABLED=true on non-localhost host")
	}
}

func TestLoginRateLimit(t *testing.T) {
	now := time.Unix(1_700_000_000, 0)
	mgr := NewManager(Config{
		Enabled:    true,
		Passphrase: "correct",
	})
	mgr.now = func() time.Time { return now }

	for i := 0; i < loginRateLimit; i++ {
		req := httptest.NewRequest(http.MethodPost, "/auth", bytes.NewBufferString(`{"passphrase":"wrong"}`))
		req.RemoteAddr = "203.0.113.77:5555"
		rec := httptest.NewRecorder()
		mgr.HandleLogin(rec, req)
		if rec.Code != http.StatusUnauthorized {
			t.Fatalf("attempt %d status = %d, want 401", i+1, rec.Code)
		}
	}

	// Next attempt within window must be rate-limited (429).
	blockedReq := httptest.NewRequest(http.MethodPost, "/auth", bytes.NewBufferString(`{"passphrase":"correct"}`))
	blockedReq.RemoteAddr = "203.0.113.77:5555"
	blockedRec := httptest.NewRecorder()
	mgr.HandleLogin(blockedRec, blockedReq)
	if blockedRec.Code != http.StatusTooManyRequests {
		t.Fatalf("rate-limited attempt status = %d, want 429", blockedRec.Code)
	}

	// Different IP is unaffected.
	otherReq := httptest.NewRequest(http.MethodPost, "/auth", bytes.NewBufferString(`{"passphrase":"correct"}`))
	otherReq.RemoteAddr = "203.0.113.88:5555"
	otherRec := httptest.NewRecorder()
	mgr.HandleLogin(otherRec, otherReq)
	if otherRec.Code != http.StatusOK {
		t.Fatalf("other IP status = %d, want 200", otherRec.Code)
	}

	// After window expires, original IP can log in again.
	now = now.Add(loginRateWindow + time.Second)
	retryReq := httptest.NewRequest(http.MethodPost, "/auth", bytes.NewBufferString(`{"passphrase":"correct"}`))
	retryReq.RemoteAddr = "203.0.113.77:5555"
	retryRec := httptest.NewRecorder()
	mgr.HandleLogin(retryRec, retryReq)
	if retryRec.Code != http.StatusOK {
		t.Fatalf("post-window attempt status = %d, want 200", retryRec.Code)
	}
}

func TestMaxConnsPerIP(t *testing.T) {
	mgr := NewManager(Config{MaxConnsPerIP: 6})
	ip := "192.0.2.15"

	for i := 0; i < 6; i++ {
		if !mgr.AcquireConn(ip) {
			t.Fatalf("AcquireConn %d failed, want true", i+1)
		}
	}
	if mgr.AcquireConn(ip) {
		t.Fatalf("7th AcquireConn succeeded, want false")
	}
	if !mgr.AcquireConn("192.0.2.16") {
		t.Fatalf("different IP AcquireConn failed, want true")
	}

	mgr.ReleaseConn(ip)
	if !mgr.AcquireConn(ip) {
		t.Fatalf("AcquireConn after release failed, want true")
	}
}

func TestClientIPExtraction(t *testing.T) {
	req := httptest.NewRequest(http.MethodGet, "/", nil)
	req.RemoteAddr = "10.0.0.1:4321"
	req.Header.Set("Fly-Client-IP", "203.0.113.9")
	req.Header.Set("X-Forwarded-For", "198.51.100.2, 10.0.0.1")
	if got := ClientIP(req); got != "203.0.113.9" {
		t.Fatalf("Fly-Client-IP got %q, want 203.0.113.9", got)
	}

	req2 := httptest.NewRequest(http.MethodGet, "/", nil)
	req2.RemoteAddr = "10.0.0.1:4321"
	req2.Header.Set("Fly-Client-IP", "not-an-ip")
	req2.Header.Set("X-Forwarded-For", "198.51.100.2, 10.0.0.1")
	if got := ClientIP(req2); got != "198.51.100.2" {
		t.Fatalf("XFF fallback got %q, want 198.51.100.2", got)
	}

	req3 := httptest.NewRequest(http.MethodGet, "/", nil)
	req3.RemoteAddr = "192.0.2.50:9999"
	if got := ClientIP(req3); got != "192.0.2.50" {
		t.Fatalf("RemoteAddr fallback got %q, want 192.0.2.50", got)
	}
}
