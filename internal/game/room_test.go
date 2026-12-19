package game

import (
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"cage-jam/internal/config"
	"cage-jam/internal/protocol"
)

type fakeSender struct {
	mu     sync.Mutex
	msgs   [][]byte
	closed bool
}

func (f *fakeSender) SendBytes(data []byte) bool {
	f.mu.Lock()
	defer f.mu.Unlock()
	if f.closed {
		return false
	}
	cp := make([]byte, len(data))
	copy(cp, data)
	f.msgs = append(f.msgs, cp)
	return true
}

func (f *fakeSender) Close() {
	f.mu.Lock()
	f.closed = true
	f.mu.Unlock()
}

func (f *fakeSender) lastRoomState() (protocol.RoomStateMsg, bool) {
	f.mu.Lock()
	defer f.mu.Unlock()
	for i := len(f.msgs) - 1; i >= 0; i-- {
		var env protocol.IncomingEnvelope
		if json.Unmarshal(f.msgs[i], &env) != nil || env.Type != protocol.TypeRoomState {
			continue
		}
		var rs protocol.RoomStateMsg
		if json.Unmarshal(f.msgs[i], &rs) == nil {
			return rs, true
		}
	}
	return protocol.RoomStateMsg{}, false
}

func (f *fakeSender) hasEvent(eventName string) bool {
	f.mu.Lock()
	defer f.mu.Unlock()
	for _, raw := range f.msgs {
		var env protocol.IncomingEnvelope
		if json.Unmarshal(raw, &env) != nil || env.Type != protocol.TypeEvent {
			continue
		}
		var ev protocol.EventMsg
		if json.Unmarshal(raw, &ev) == nil && ev.Event == eventName {
			return true
		}
	}
	return false
}

func waitForCondition(t *testing.T, timeout time.Duration, fn func() bool, msg string) {
	t.Helper()
	deadline := time.Now().Add(timeout)
	for time.Now().Before(deadline) {
		if fn() {
			return
		}
		time.Sleep(10 * time.Millisecond)
	}
	t.Fatal(msg)
}

func writeTempConfig(t *testing.T, cfg config.GameplayConfig) string {
	t.Helper()
	path := filepath.Join(t.TempDir(), "gameplay.json")
	data, err := json.MarshalIndent(cfg, "", "  ")
	if err != nil {
		t.Fatalf("marshal config: %v", err)
	}
	if err := os.WriteFile(path, data, 0o644); err != nil {
		t.Fatalf("write config: %v", err)
	}
	return path
}

func TestRoomCodeAlphabetAndNameSanitization(t *testing.T) {
	for i := 0; i < 200; i++ {
		code, err := generateRoomCode()
		if err != nil {
			t.Fatalf("generateRoomCode failed: %v", err)
		}
		if len(code) != 4 {
			t.Fatalf("expected 4-char room code, got %q", code)
		}
		for _, bad := range []string{"O", "0", "I", "1"} {
			if strings.Contains(code, bad) {
				t.Fatalf("room code %q contains forbidden char %q", code, bad)
			}
		}
	}

	if got := sanitizePlayerName("!!!$$$"); got != "Player" {
		t.Fatalf("expected fallback Player, got %q", got)
	}
	if got := sanitizePlayerName("  SuperLongName12345  "); len(got) > 10 {
		t.Fatalf("expected sanitized name <= 10 chars, got %q (%d)", got, len(got))
	}
	if got := sanitizePlayerName("Dad_01-X"); got != "Dad_01-X" {
		t.Fatalf("expected valid chars preserved, got %q", got)
	}
}

func TestRoomManagerBossModeHotReloadAndCleanup(t *testing.T) {
	cfg := config.Default()
	cfgPath := writeTempConfig(t, cfg)
	rm := NewRoomManager(cfgPath)
	defer rm.CloseAll()

	s1, s2, s3 := &fakeSender{}, &fakeSender{}, &fakeSender{}
	room, p1, err := rm.JoinOrCreate(protocol.JoinMsg{Name: "Boss", Hat: "crown", TeamPref: 0}, s1)
	if err != nil {
		t.Fatalf("create room: %v", err)
	}
	if rm.RoomCount() != 1 {
		t.Fatalf("expected 1 room, got %d", rm.RoomCount())
	}

	// Lowercase code with spaces must normalize cleanly.
	_, p2, err := rm.JoinOrCreate(protocol.JoinMsg{Code: " " + strings.ToLower(room.Code()) + " ", Name: "Blue1", TeamPref: 1}, s2)
	if err != nil {
		t.Fatalf("join room p2: %v", err)
	}
	_, p3, err := rm.JoinOrCreate(protocol.JoinMsg{Code: room.Code(), Name: "Blue2", TeamPref: 1}, s3)
	if err != nil {
		t.Fatalf("join room p3: %v", err)
	}

	// Verify 2v1 Boss Mode auto-activated for p1.
	waitForCondition(t, time.Second, func() bool {
		rs, ok := s1.lastRoomState()
		if !ok || len(rs.Players) != 3 {
			return false
		}
		for _, pl := range rs.Players {
			if pl.ID == p1 {
				return pl.IsBoss && pl.IsHost
			}
		}
		return false
	}, "expected p1 to be auto-promoted to Boss in 2v1")

	// Start match and confirm COUNTDOWN + boss_mode event.
	room.HandleLobbyAction(p1, protocol.LobbyActionMsg{Action: protocol.ActionStart})
	waitForCondition(t, time.Second, func() bool {
		rs, ok := s1.lastRoomState()
		return ok && rs.Phase == protocol.PhaseCountdown && s1.hasEvent(protocol.EventBossMode)
	}, "expected COUNTDOWN phase and boss_mode event on start")

	// Mutate gameplay.json on disk, force POSTMATCH, trigger Rematch, verify hot reload!
	updated := config.Default()
	updated.Player.RunSpeed = 19.75
	updatedData, err := json.MarshalIndent(updated, "", "  ")
	if err != nil {
		t.Fatalf("marshal updated config: %v", err)
	}
	if err := os.WriteFile(cfgPath, updatedData, 0o644); err != nil {
		t.Fatalf("overwrite config: %v", err)
	}

	// Directly enter POSTMATCH via sim? Better: verify rematch from POSTMATCH by triggering via channel-safe test Wait:
	// First remove p1/p2? No, keep room alive; send roulette_rematch after switching phase? Wait:
	// HandleLobbyAction only allows rematch from WARMUP or POSTMATCH. Let's test hot reload using a second room in WARMUP!
	s4 := &fakeSender{}
	room2, p4, err := rm.JoinOrCreate(protocol.JoinMsg{Name: "Tester", Hat: "invalid_hat", TeamPref: -1}, s4)
	if err != nil {
		t.Fatalf("create room2: %v", err)
	}
	room2.HandleLobbyAction(p4, protocol.LobbyActionMsg{Action: protocol.ActionMutator, Value: MutatorMoonBall})
	room2.HandleLobbyAction(p4, protocol.LobbyActionMsg{Action: protocol.ActionRematch})
	waitForCondition(t, time.Second, func() bool {
		rs, ok := s4.lastRoomState()
		if !ok || rs.Phase != protocol.PhaseCountdown {
			return false
		}
		raw, err := json.Marshal(rs.Config)
		if err != nil {
			return false
		}
		var got config.GameplayConfig
		if json.Unmarshal(raw, &got) != nil {
			return false
		}
		return got.Player.RunSpeed == 19.75 && got.Mutator.ID == MutatorMoonBall
	}, "expected hot-reloaded runSpeed=19.75 with Moon Ball mutator applied on rematch")

	// Also verify invalid hat fell back to "none".
	rs2, _ := s4.lastRoomState()
	if rs2.Players[0].Hat != "none" {
		t.Fatalf("expected invalid hat fallback to 'none', got %q", rs2.Players[0].Hat)
	}

	// Remove all players from room1 and room2 and confirm empty rooms clean up immediately.
	room.RemovePlayer(p1)
	room.RemovePlayer(p2)
	room.RemovePlayer(p3)
	room2.RemovePlayer(p4)

	waitForCondition(t, time.Second, func() bool {
		return rm.RoomCount() == 0
	}, "expected all empty rooms to remove themselves and terminate goroutines")
}

func TestRoomManagerHostPromotionAndErrors(t *testing.T) {
	cfgPath := writeTempConfig(t, config.Default())
	rm := NewRoomManager(cfgPath)
	defer rm.CloseAll()

	if _, _, err := rm.JoinOrCreate(protocol.JoinMsg{Code: "ZZZZ", Name: "Lost"}, &fakeSender{}); err == nil {
		t.Fatal("expected error joining nonexistent room")
	}

	s1, s2 := &fakeSender{}, &fakeSender{}
	room, p1, err := rm.JoinOrCreate(protocol.JoinMsg{Name: "Host1", TeamPref: -1}, s1)
	if err != nil {
		t.Fatalf("create room: %v", err)
	}
	_, p2, err := rm.JoinOrCreate(protocol.JoinMsg{Code: room.Code(), Name: "Host2", TeamPref: -1}, s2)
	if err != nil {
		t.Fatalf("join room: %v", err)
	}

	// Remove p1 -> p2 must be promoted to host.
	room.RemovePlayer(p1)
	waitForCondition(t, time.Second, func() bool {
		rs, ok := s2.lastRoomState()
		return ok && len(rs.Players) == 1 && rs.Players[0].ID == p2 && rs.Players[0].IsHost
	}, "expected p2 promoted to host after p1 disconnect")

	// Fill room to maxPlayersPerRoom (4) and verify 5th join is rejected.
	for i := 0; i < 3; i++ {
		if _, _, err := rm.JoinOrCreate(protocol.JoinMsg{Code: room.Code(), Name: "Extra", TeamPref: -1}, &fakeSender{}); err != nil {
			t.Fatalf("expected room to accept player %d: %v", i+2, err)
		}
	}
	if _, _, err := rm.JoinOrCreate(protocol.JoinMsg{Code: room.Code(), Name: "Overflow", TeamPref: -1}, &fakeSender{}); err == nil {
		t.Fatal("expected error joining full 4-player room")
	}
}
