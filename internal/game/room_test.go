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
	"cage-jam/internal/maps"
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

	// Fill room to maxPlayersPerRoom (8) and verify 9th join is rejected.
	for i := 0; i < 7; i++ {
		if _, _, err := rm.JoinOrCreate(protocol.JoinMsg{Code: room.Code(), Name: "Extra", TeamPref: -1}, &fakeSender{}); err != nil {
			t.Fatalf("expected room to accept player %d: %v", i+2, err)
		}
	}
	if _, _, err := rm.JoinOrCreate(protocol.JoinMsg{Code: room.Code(), Name: "Overflow", TeamPref: -1}, &fakeSender{}); err == nil {
		t.Fatal("expected error joining full 8-player room")
	}
}

func TestMapObstaclesAndRoomMapSwitch(t *testing.T) {
	// 1. Cylinder bumper and box obstacle collisions in Sim.
	s := newTestSim(nil)
	m := maps.DefaultStadium()
	m.Obstacles = []maps.MapObstacle{
		{Type: "bumper", X: 5.0, Y: 0.0, Z: 0.0, Radius: 1.5, Height: 3.0, Bounce: 1.4},
		{Type: "box", X: -5.0, Y: 0.0, Z: 0.0, Width: 3.0, Depth: 3.0, Height: 3.0, Bounce: 0.9},
	}
	s.SetMap(m)

	// Ball hits bumper at (5,0) -> rebounds cleanly along -X with boost.
	s.Ball = Ball{
		X: 3.1, Y: 0.8, Z: 0,
		VX: 15.0, VY: 0, VZ: 0,
		Active: true, LastTouchTeam: -1, PrevTouchTeam: -1,
	}
	s.Step(testDt)
	if s.Ball.VX >= -10.0 {
		t.Fatalf("expected bumper to bounce ball hard along -X, got vx=%.2f x=%.2f", s.Ball.VX, s.Ball.X)
	}

	// Ball hits box obstacle at (-5,0) -> rebounds cleanly along +X.
	s.Ball = Ball{
		X: -3.1, Y: 0.8, Z: 0,
		VX: -18.0, VY: 0, VZ: 0,
		Active: true, LastTouchTeam: -1, PrevTouchTeam: -1,
	}
	s.Step(testDt)
	if s.Ball.VX <= 5.0 {
		t.Fatalf("expected box obstacle to bounce ball along +X, got vx=%.2f x=%.2f", s.Ball.VX, s.Ball.X)
	}

	// Player cannot walk through box obstacle.
	p := s.AddPlayer("p1", "Red", 0, "none")
	p.X, p.Z = -3.0, 0
	s.SetInput(p.ID, protocol.InputMsg{DX: -1, DZ: 0})
	for i := 0; i < 10; i++ {
		s.Step(testDt)
	}
	minSafeX := -5.0 + 1.5 + s.Cfg.Player.Radius - 0.05
	if p.X < minSafeX {
		t.Fatalf("expected player blocked by box obstacle (x >= %.2f), got x=%.2f", minSafeX, p.X)
	}

	// 2. RoomManager loads sibling maps/ dir, lists maps, switches via ActionMap, merges config, hot-reloads on rematch.
	tmpDir := t.TempDir()
	cfgPath := filepath.Join(tmpDir, "gameplay.json")
	cfgData, _ := json.MarshalIndent(config.Default(), "", "  ")
	if err := os.WriteFile(cfgPath, cfgData, 0o644); err != nil {
		t.Fatalf("write config: %v", err)
	}
	mapsDir := filepath.Join(tmpDir, "maps")
	if err := os.MkdirAll(mapsDir, 0o755); err != nil {
		t.Fatalf("mkdir maps: %v", err)
	}

	classic := maps.DefaultStadium()
	classicBytes, _ := json.MarshalIndent(classic, "", "  ")
	if err := os.WriteFile(filepath.Join(mapsDir, "stadium_classic.json"), classicBytes, 0o644); err != nil {
		t.Fatalf("write stadium_classic: %v", err)
	}

	moon := maps.DefaultStadium()
	moon.ID = "pinball_moon"
	moon.Name = "Pinball Moon"
	moon.Pitch.HalfLength = 36.0
	moon.Physics.GravityMult = 0.5
	moon.Visuals.TurfHex = "#334455"
	moon.Visuals.StripeHex = "#223344"
	moon.Obstacles = []maps.MapObstacle{{Type: "bumper", X: 0, Y: 0, Z: 8, Radius: 2.0, Height: 3.0, Bounce: 1.5}}
	moonBytes, _ := json.MarshalIndent(moon, "", "  ")
	if err := os.WriteFile(filepath.Join(mapsDir, "pinball_moon.json"), moonBytes, 0o644); err != nil {
		t.Fatalf("write pinball_moon: %v", err)
	}

	rm := NewRoomManager(cfgPath)
	defer rm.CloseAll()

	sender := &fakeSender{}
	room, p1, err := rm.JoinOrCreate(protocol.JoinMsg{Name: "Mapper", TeamPref: 0}, sender)
	if err != nil {
		t.Fatalf("create room: %v", err)
	}

	waitForCondition(t, time.Second, func() bool {
		rs, ok := sender.lastRoomState()
		if !ok || rs.MapID != "stadium_classic" {
			return false
		}
		raw, _ := json.Marshal(rs.Maps)
		var list []maps.MapSummary
		return json.Unmarshal(raw, &list) == nil && len(list) == 2
	}, "expected default map stadium_classic and 2 map summaries in RoomStateMsg")

	// Switch to pinball_moon in WARMUP.
	room.HandleLobbyAction(p1, protocol.LobbyActionMsg{Action: protocol.ActionMap, Value: "pinball_moon"})
	waitForCondition(t, time.Second, func() bool {
		rs, ok := sender.lastRoomState()
		if !ok || rs.MapID != "pinball_moon" {
			return false
		}
		rawCfg, _ := json.Marshal(rs.Config)
		var got config.GameplayConfig
		if json.Unmarshal(rawCfg, &got) != nil {
			return false
		}
		return got.Pitch.HalfLength == 36.0 &&
			got.Player.Gravity == config.Default().Player.Gravity*0.5 &&
			got.Style.ArenaFloorHex == "#334455" &&
			got.Style.ArenaStripeHex == "#223344"
	}, "expected ActionMap to switch room to pinball_moon and merge pitch/physics/visuals into Config")

	// Ignore invalid map ID cleanly.
	room.HandleLobbyAction(p1, protocol.LobbyActionMsg{Action: protocol.ActionMap, Value: "no_such_map"})
	time.Sleep(50 * time.Millisecond)
	rs, _ := sender.lastRoomState()
	if rs.MapID != "pinball_moon" {
		t.Fatalf("expected invalid map switch to be ignored, got mapId=%q", rs.MapID)
	}

	// Edit pinball_moon.json on disk and verify Start/Rematch hot-reloads it!
	moon.Pitch.HalfLength = 32.0
	moonBytes2, _ := json.MarshalIndent(moon, "", "  ")
	if err := os.WriteFile(filepath.Join(mapsDir, "pinball_moon.json"), moonBytes2, 0o644); err != nil {
		t.Fatalf("overwrite pinball_moon: %v", err)
	}
	room.HandleLobbyAction(p1, protocol.LobbyActionMsg{Action: protocol.ActionRematch})
	waitForCondition(t, time.Second, func() bool {
		rs, ok := sender.lastRoomState()
		if !ok || rs.Phase != protocol.PhaseCountdown {
			return false
		}
		rawCfg, _ := json.Marshal(rs.Config)
		var got config.GameplayConfig
		if json.Unmarshal(rawCfg, &got) != nil {
			return false
		}
		return got.Pitch.HalfLength == 32.0
	}, "expected rematch to hot-reload updated map JSON (halfLength=32.0)")
}

func TestPassToAISwitchesControlButPassToHumanDoesNot(t *testing.T) {
	cfgPath := writeTempConfig(t, config.Default())
	rm := NewRoomManager(cfgPath)
	defer rm.CloseAll()

	sHuman1 := &fakeSender{}
	room, sess1, err := rm.JoinOrCreate(protocol.JoinMsg{Name: "Human1", TeamPref: 0}, sHuman1)
	if err != nil {
		t.Fatalf("create room: %v", err)
	}

	// Add an AI teammate on team 0 via ActionAddBot.
	room.HandleLobbyAction(sess1, protocol.LobbyActionMsg{Action: protocol.ActionAddBot, Value: 0})
	var botID string
	waitForCondition(t, time.Second, func() bool {
		rs, ok := sHuman1.lastRoomState()
		if !ok || len(rs.Players) != 2 {
			return false
		}
		for _, pl := range rs.Players {
			if pl.IsBot && pl.Team == 0 {
				botID = pl.ID
				return true
			}
		}
		return false
	}, "expected AI bot teammate added on team 0")

	// Verify live room cleanup immediately when last human leaves even though bot remains.
	room.RemovePlayer(sess1)
	waitForCondition(t, time.Second, func() bool {
		return rm.RoomCount() == 0
	}, "expected room to terminate immediately when last human leaves even with bot remaining")
	_ = botID

	// Deterministic atomic swap assertions on an isolated room (no goroutine race!).
	r := newRoom("TEST", rm, cfgPath, config.Default())
	hs1 := &fakeSender{}

	rep1 := make(chan joinResp, 1)
	r.handleJoin(joinReq{name: "P1", hat: "none", teamPref: 0, sender: hs1, reply: rep1})
	p1Sess := (<-rep1).playerID

	// Add bot teammate on team 0 via ActionAddBot.
	r.handleAction(p1Sess, protocol.LobbyActionMsg{Action: protocol.ActionAddBot, Value: 0})
	if len(r.sim.Players) != 2 || !r.sim.Players[1].IsBot {
		t.Fatalf("expected bot added on team 0, players=%+v", r.sim.Players)
	}
	aiID := r.sim.Players[1].ID
	r.sim.Phase = protocol.PhasePlaying

	// Place P1 and bot clearly aligned along +X and give P1 the ball.
	p1 := r.sim.playerByID[p1Sess]
	ai := r.sim.playerByID[aiID]
	p1.X, p1.Z, p1.Rot = 0, 0, 1.57079632679
	ai.X, ai.Z = 15, 0
	r.sim.Ball.Active = true
	r.sim.Ball.Owner = p1.ID
	r.sim.Ball.X, r.sim.Ball.Z = p1.X+1.2, 0

	// Human passes to AI teammate -> swaps control atomically!
	r.sim.SetInput(p1.ID, protocol.InputMsg{
		HasLookAim:  true,
		AimYaw:      1.57079632679,
		PassPressed: true,
	})
	r.sim.Step(testDt)

	if r.sessionToPlayer[p1Sess] != aiID {
		t.Fatalf("expected session %q to now control %q, got %q", p1Sess, aiID, r.sessionToPlayer[p1Sess])
	}
	if !p1.IsBot || ai.IsBot {
		t.Fatalf("expected IsBot flags swapped: oldP1.IsBot=%v newAI.IsBot=%v", p1.IsBot, ai.IsBot)
	}
	if !ai.IsHost || p1.IsHost {
		t.Fatalf("expected IsHost transferred to newly controlled player: oldP1.IsHost=%v newAI.IsHost=%v", p1.IsHost, ai.IsHost)
	}
	if !hs1.hasEvent(protocol.EventControlSwitch) {
		t.Fatal("expected EventControlSwitch sent to the switching player")
	}

	// Test 2: Passing from human to another HUMAN teammate must NOT switch control.
	r2 := newRoom("TST2", rm, cfgPath, config.Default())
	hA, hB := &fakeSender{}, &fakeSender{}
	repA, repB := make(chan joinResp, 1), make(chan joinResp, 1)
	r2.handleJoin(joinReq{name: "A", hat: "none", teamPref: 0, sender: hA, reply: repA})
	r2.handleJoin(joinReq{name: "B", hat: "none", teamPref: 0, sender: hB, reply: repB})
	sessA := (<-repA).playerID
	sessB := (<-repB).playerID
	r2.sim.Phase = protocol.PhasePlaying

	pA := r2.sim.playerByID[sessA]
	pB := r2.sim.playerByID[sessB]
	pA.X, pA.Z, pA.Rot = 0, 0, 1.57079632679
	pB.X, pB.Z = 15, 0
	r2.sim.Ball.Active = true
	r2.sim.Ball.Owner = pA.ID
	r2.sim.Ball.X, r2.sim.Ball.Z = pA.X+1.2, 0

	r2.sim.SetInput(pA.ID, protocol.InputMsg{
		HasLookAim:  true,
		AimYaw:      1.57079632679,
		PassPressed: true,
	})
	r2.sim.Step(testDt)

	if r2.sessionToPlayer[sessA] != sessA || r2.sessionToPlayer[sessB] != sessB {
		t.Fatalf("passing to human teammate must NOT switch control: A->%s B->%s",
			r2.sessionToPlayer[sessA], r2.sessionToPlayer[sessB])
	}
	if pA.IsBot || pB.IsBot {
		t.Fatalf("expected both humans to remain non-bot: pA.IsBot=%v pB.IsBot=%v", pA.IsBot, pB.IsBot)
	}
	if hA.hasEvent(protocol.EventControlSwitch) {
		t.Fatal("did not expect EventControlSwitch when passing to a human teammate")
	}

	// Verify ActionRemoveBot removes bot cleanly while preserving humans.
	r.handleAction(aiID, protocol.LobbyActionMsg{Action: protocol.ActionRemoveBot, Value: p1.ID})
	// Note: handleAction expects sessionID, so pass p1Sess!
	r.handleAction(p1Sess, protocol.LobbyActionMsg{Action: protocol.ActionRemoveBot, Value: p1.ID})
	if len(r.sim.Players) != 1 || r.sim.Players[0].ID != aiID {
		t.Fatalf("expected ActionRemoveBot to remove %q and keep %q, got %+v", p1.ID, aiID, r.sim.Players)
	}
}
