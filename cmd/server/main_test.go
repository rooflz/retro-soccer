package main

import (
	"bytes"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"cage-jam/internal/auth"
	"cage-jam/internal/game"
	"cage-jam/internal/protocol"

	"github.com/gorilla/websocket"
)

func wsURLFromHTTP(httpURL string) string {
	return "ws" + strings.TrimPrefix(httpURL, "http") + "/ws"
}

func readMessageUntil(t *testing.T, conn *websocket.Conn, timeout time.Duration, match func(msgType string, raw []byte) bool) []byte {
	t.Helper()
	deadline := time.Now().Add(timeout)
	for time.Now().Before(deadline) {
		_ = conn.SetReadDeadline(deadline)
		_, raw, err := conn.ReadMessage()
		if err != nil {
			t.Fatalf("read ws message failed while waiting: %v", err)
		}
		var env protocol.IncomingEnvelope
		if err := json.Unmarshal(raw, &env); err != nil {
			continue
		}
		if match(env.Type, raw) {
			return raw
		}
	}
	t.Fatalf("timed out after %v waiting for matching ws message", timeout)
	return nil
}

func TestEndToEndAuthAndOriginEnforcement(t *testing.T) {
	cfgPath := filepath.Join("..", "..", "config", "gameplay.json")
	webDir := filepath.Join("..", "..", "web")

	authMgr := auth.NewManager(auth.Config{
		Enabled:       true,
		Passphrase:    "blitz-secret",
		Secret:        []byte("0123456789abcdef0123456789abcdef"),
		AllowedOrigin: "https://cage-jam.fly.dev",
		MaxConnsPerIP: 6,
		TokenTTL:      time.Hour,
	})
	rm := game.NewRoomManager(cfgPath)
	defer rm.CloseAll()

	ts := httptest.NewServer(NewServer(authMgr, rm, webDir))
	defer ts.Close()

	// 1. Auth status unauthenticated
	resp, err := http.Get(ts.URL + "/api/auth/status")
	if err != nil {
		t.Fatalf("GET /api/auth/status: %v", err)
	}
	var status struct {
		AuthEnabled   bool `json:"authEnabled"`
		Authenticated bool `json:"authenticated"`
	}
	_ = json.NewDecoder(resp.Body).Decode(&status)
	resp.Body.Close()
	if !status.AuthEnabled || status.Authenticated {
		t.Fatalf("expected authEnabled=true authenticated=false, got %+v", status)
	}

	// 2. WS without Origin -> 403
	_, wsResp, err := websocket.DefaultDialer.Dial(wsURLFromHTTP(ts.URL), nil)
	if err == nil {
		t.Fatalf("expected unauthenticated WS without origin to fail")
	}
	if wsResp == nil || wsResp.StatusCode != http.StatusForbidden {
		t.Fatalf("expected 403 Forbidden for missing Origin, got %v", wsResp)
	}

	// 3. WS with valid Origin but no token -> 401
	hdr := http.Header{"Origin": []string{"https://cage-jam.fly.dev"}}
	_, wsResp, err = websocket.DefaultDialer.Dial(wsURLFromHTTP(ts.URL), hdr)
	if err == nil {
		t.Fatalf("expected unauthenticated WS with origin to fail")
	}
	if wsResp == nil || wsResp.StatusCode != http.StatusUnauthorized {
		t.Fatalf("expected 401 Unauthorized without token, got %v", wsResp)
	}

	// 4. Wrong passphrase -> 401
	badResp, err := http.Post(ts.URL+"/auth", "application/json", bytes.NewBufferString(`{"passphrase":"wrong"}`))
	if err != nil {
		t.Fatalf("POST /auth wrong: %v", err)
	}
	badResp.Body.Close()
	if badResp.StatusCode != http.StatusUnauthorized {
		t.Fatalf("expected 401 for wrong passphrase, got %d", badResp.StatusCode)
	}

	// 5. Correct passphrase -> 200 + token + cookie
	okResp, err := http.Post(ts.URL+"/auth", "application/json", bytes.NewBufferString(`{"passphrase":"blitz-secret"}`))
	if err != nil {
		t.Fatalf("POST /auth ok: %v", err)
	}
	defer okResp.Body.Close()
	if okResp.StatusCode != http.StatusOK {
		t.Fatalf("expected 200 for valid passphrase, got %d", okResp.StatusCode)
	}
	var loginData struct {
		OK    bool   `json:"ok"`
		Token string `json:"token"`
	}
	_ = json.NewDecoder(okResp.Body).Decode(&loginData)
	if !loginData.OK || loginData.Token == "" {
		t.Fatalf("expected ok=true and non-empty token, got %+v", loginData)
	}

	// 6. Authenticated WS upgrade with exact Origin succeeds
	conn, _, err := websocket.DefaultDialer.Dial(wsURLFromHTTP(ts.URL)+"?token="+loginData.Token, hdr)
	if err != nil {
		t.Fatalf("expected authenticated WS dial to succeed, got %v", err)
	}
	conn.Close()
}

func TestEndToEndMultiplayerFlowBossModeHotReloadAndCleanup(t *testing.T) {
	// Copy gameplay.json into temp dir with short match duration so we can test full lifecycle + live hot-reload
	srcCfg, err := os.ReadFile(filepath.Join("..", "..", "config", "gameplay.json"))
	if err != nil {
		t.Fatalf("read repo gameplay.json: %v", err)
	}
	var initialCfg map[string]any
	if err := json.Unmarshal(srcCfg, &initialCfg); err != nil {
		t.Fatalf("parse srcCfg: %v", err)
	}
	matchMap := initialCfg["match"].(map[string]any)
	matchMap["durationSeconds"] = 1
	matchMap["kickoffCountdownSeconds"] = 0.2
	matchMap["suddenDeathEnabled"] = false
	initialBytes, _ := json.MarshalIndent(initialCfg, "", "  ")

	tmpCfgPath := filepath.Join(t.TempDir(), "gameplay.json")
	if err := os.WriteFile(tmpCfgPath, initialBytes, 0o600); err != nil {
		t.Fatalf("write temp gameplay.json: %v", err)
	}

	webDir := filepath.Join("..", "..", "web")
	authMgr := auth.NewManager(auth.Config{Enabled: false, MaxConnsPerIP: 10})
	rm := game.NewRoomManager(tmpCfgPath)
	defer rm.CloseAll()

	ts := httptest.NewServer(NewServer(authMgr, rm, webDir))
	defer ts.Close()

	dialAndJoin := func(code, name, hat string, teamPref int) (*websocket.Conn, protocol.WelcomeMsg) {
		conn, _, err := websocket.DefaultDialer.Dial(wsURLFromHTTP(ts.URL), nil)
		if err != nil {
			t.Fatalf("dial ws (%s): %v", name, err)
		}
		err = conn.WriteJSON(protocol.JoinMsg{
			Type:     protocol.TypeJoin,
			Code:     code,
			Name:     name,
			Hat:      hat,
			TeamPref: teamPref,
		})
		if err != nil {
			t.Fatalf("send join (%s): %v", name, err)
		}
		raw := readMessageUntil(t, conn, 2*time.Second, func(mt string, _ []byte) bool {
			return mt == protocol.TypeWelcome
		})
		var w protocol.WelcomeMsg
		if err := json.Unmarshal(raw, &w); err != nil {
			t.Fatalf("unmarshal welcome: %v", err)
		}
		return conn, w
	}

	// 1. Create room (p1 on Team 0) and join 2 more players (p2, p3 on Team 1 -> 2v1 Boss Mode)
	c1, w1 := dialAndJoin("", "Dad", "crown", 0)
	c2, _ := dialAndJoin(w1.RoomCode, "Son", "traffic_cone", 1)
	c3, _ := dialAndJoin(w1.RoomCode, "Friend", "rubber_duck", 1)

	if len(w1.RoomCode) != 4 {
		t.Fatalf("expected 4-letter room code, got %q", w1.RoomCode)
	}
	if rm.RoomCount() != 1 {
		t.Fatalf("expected 1 active room, got %d", rm.RoomCount())
	}

	// 2. Verify live warmup snapshots and player movement via InputMsg
	snapRaw1 := readMessageUntil(t, c1, 2*time.Second, func(mt string, _ []byte) bool {
		return mt == protocol.TypeSnapshot
	})
	var s1 protocol.SnapshotMsg
	_ = json.Unmarshal(snapRaw1, &s1)
	var startX float64
	for _, p := range s1.Players {
		if p.ID == w1.PlayerID {
			startX = p.X
		}
	}

	for seq := uint32(1); seq <= 8; seq++ {
		_ = c1.WriteJSON(protocol.InputMsg{
			Type: protocol.TypeInput,
			Seq:  seq,
			DX:   1.0,
			DZ:   0.0,
		})
		time.Sleep(15 * time.Millisecond)
	}

	snapRaw2 := readMessageUntil(t, c1, 2*time.Second, func(mt string, raw []byte) bool {
		if mt != protocol.TypeSnapshot {
			return false
		}
		var s protocol.SnapshotMsg
		if json.Unmarshal(raw, &s) != nil {
			return false
		}
		for _, p := range s.Players {
			if p.ID == w1.PlayerID && p.AckSeq >= 4 && p.X > startX+0.1 {
				return true
			}
		}
		return false
	})
	if len(snapRaw2) == 0 {
		t.Fatalf("expected p1 to move in authoritative snapshot")
	}

	// 3. Start match -> verify COUNTDOWN + 2v1 BOSS MODE
	if err := c1.WriteJSON(protocol.LobbyActionMsg{
		Type:   protocol.TypeLobbyAction,
		Action: protocol.ActionStart,
	}); err != nil {
		t.Fatalf("send start: %v", err)
	}

	rawStartState := readMessageUntil(t, c1, 2*time.Second, func(mt string, raw []byte) bool {
		if mt != protocol.TypeRoomState {
			return false
		}
		var rs protocol.RoomStateMsg
		if json.Unmarshal(raw, &rs) != nil {
			return false
		}
		return rs.Phase == protocol.PhaseCountdown
	})
	var startRS protocol.RoomStateMsg
	_ = json.Unmarshal(rawStartState, &startRS)
	bossCount := 0
	for _, p := range startRS.Players {
		if p.IsBoss {
			bossCount++
			if p.ID != w1.PlayerID {
				t.Fatalf("expected solo Team 0 player %s to be Boss, got %s", w1.PlayerID, p.ID)
			}
		}
	}
	if bossCount != 1 {
		t.Fatalf("expected exactly 1 Boss in 2v1 match, got %d", bossCount)
	}

	// 3b. Wait for short match to finish -> EventMatchEnd with awards for all 3 players
	rawEnd := readMessageUntil(t, c1, 3*time.Second, func(mt string, raw []byte) bool {
		if mt != protocol.TypeEvent {
			return false
		}
		var ev protocol.EventMsg
		return json.Unmarshal(raw, &ev) == nil && ev.Event == protocol.EventMatchEnd
	})
	var endEv protocol.EventMsg
	_ = json.Unmarshal(rawEnd, &endEv)
	if len(endEv.Awards) != 3 {
		t.Fatalf("expected 3 post-match awards, got %d", len(endEv.Awards))
	}

	// 4. Hot-reload gameplay.json on Rematch without restarting server
	initialCfg["player"].(map[string]any)["runSpeed"] = 27.5
	editedBytes, _ := json.MarshalIndent(initialCfg, "", "  ")
	if err := os.WriteFile(tmpCfgPath, editedBytes, 0o600); err != nil {
		t.Fatalf("write edited gameplay.json: %v", err)
	}

	if err := c1.WriteJSON(protocol.LobbyActionMsg{
		Type:   protocol.TypeLobbyAction,
		Action: protocol.ActionRematch,
	}); err != nil {
		t.Fatalf("send rematch: %v", err)
	}

	_ = readMessageUntil(t, c1, 2*time.Second, func(mt string, raw []byte) bool {
		if mt != protocol.TypeRoomState {
			return false
		}
		var rs struct {
			Phase  string `json:"phase"`
			Config struct {
				Player struct {
					RunSpeed float64 `json:"runSpeed"`
				} `json:"player"`
			} `json:"config"`
		}
		if json.Unmarshal(raw, &rs) != nil {
			return false
		}
		return rs.Phase == protocol.PhaseCountdown && rs.Config.Player.RunSpeed == 27.5
	})

	// 5. Disconnect all clients -> empty room terminates and cleans up
	c1.Close()
	c2.Close()
	c3.Close()

	deadline := time.Now().Add(2 * time.Second)
	for time.Now().Before(deadline) {
		if rm.RoomCount() == 0 {
			break
		}
		time.Sleep(20 * time.Millisecond)
	}
	if rm.RoomCount() != 0 {
		t.Fatalf("expected empty room to be cleaned up, still have %d rooms", rm.RoomCount())
	}
}

func TestStaticAssetsAndCacheHeaders(t *testing.T) {
	cfgPath := filepath.Join("..", "..", "config", "gameplay.json")
	webDir := filepath.Join("..", "..", "web")
	authMgr := auth.NewManager(auth.Config{Enabled: false, MaxConnsPerIP: 6})
	rm := game.NewRoomManager(cfgPath)
	defer rm.CloseAll()

	ts := httptest.NewServer(NewServer(authMgr, rm, webDir))
	defer ts.Close()

	paths := []string{
		"/",
		"/style.css",
		"/vendor/three.module.js",
		"/vendor/three.core.js",
		"/sfx/sounds.json",
		"/src/main.js",
		"/src/scene.js",
		"/src/entities.js",
		"/src/ragdoll.js",
		"/src/audio.js",
		"/src/net.js",
		"/src/hud.js",
		"/src/input.js",
		"/src/maps/registry.js",
		"/src/maps/stadium_classic.js",
	}

	for _, p := range paths {
		resp, err := http.Get(ts.URL + p)
		if err != nil {
			t.Fatalf("GET %s failed: %v", p, err)
		}
		body, _ := io.ReadAll(resp.Body)
		resp.Body.Close()

		if resp.StatusCode != http.StatusOK {
			t.Fatalf("GET %s expected 200 OK, got %d", p, resp.StatusCode)
		}
		if len(body) == 0 {
			t.Fatalf("GET %s returned empty body", p)
		}
		cc := resp.Header.Get("Cache-Control")
		if strings.HasPrefix(p, "/vendor/") {
			if !strings.Contains(cc, "immutable") {
				t.Fatalf("GET %s expected immutable Cache-Control, got %q", p, cc)
			}
		} else {
			if !strings.Contains(cc, "no-cache") {
				t.Fatalf("GET %s expected no-cache Cache-Control, got %q", p, cc)
			}
		}
		if p == "/" && !strings.Contains(string(body), `name="robots" content="noindex, nofollow"`) {
			t.Fatalf("index.html missing noindex meta tag")
		}
	}
}
