package protocol

import (
	"encoding/json"
	"testing"
)

func TestIsValidHat(t *testing.T) {
	expected := []string{"none", "traffic_cone", "crown", "shark_fin", "toaster", "top_hat", "rubber_duck"}
	for _, h := range expected {
		if !IsValidHat(h) {
			t.Errorf("expected hat %q to be valid", h)
		}
	}
	if got := ValidHats(); len(got) != len(expected) {
		t.Errorf("ValidHats() len = %d, want %d", len(got), len(expected))
	}

	// Mutating ValidHats() return slice must not affect internal list.
	hats := ValidHats()
	hats[0] = "evil_hat"
	if IsValidHat("evil_hat") {
		t.Fatal("mutating ValidHats() affected IsValidHat")
	}
	if !IsValidHat("none") {
		t.Fatal("mutating ValidHats() corrupted valid hats")
	}

	for _, bad := range []string{"", "fedora", "CROWN", "traffic cone"} {
		if IsValidHat(bad) {
			t.Errorf("expected hat %q to be invalid", bad)
		}
	}
}

func TestEnvelopeAndFlatWireRoundTrip(t *testing.T) {
	raw := []byte(`{"type":"join","code":"ABCD","name":"Pickle","hat":"crown","teamPref":-1}`)
	var env IncomingEnvelope
	if err := json.Unmarshal(raw, &env); err != nil {
		t.Fatalf("unmarshal envelope: %v", err)
	}
	if env.Type != TypeJoin {
		t.Fatalf("env.Type = %q, want %q", env.Type, TypeJoin)
	}

	var join JoinMsg
	if err := json.Unmarshal(raw, &join); err != nil {
		t.Fatalf("unmarshal join: %v", err)
	}
	if join.Code != "ABCD" || join.Name != "Pickle" || join.Hat != "crown" || join.TeamPref != -1 {
		t.Fatalf("unexpected join struct: %+v", join)
	}

	teamZero := 0
	score := [2]int{0, 0}
	ev := EventMsg{
		Type:       TypeEvent,
		Event:      EventGoalScored,
		Team:       &teamZero,
		WinnerTeam: &teamZero,
		Score:      &score,
		BannerText: "BOOMSHAKALAKA!",
	}
	b, err := json.Marshal(ev)
	if err != nil {
		t.Fatalf("marshal event: %v", err)
	}

	var m map[string]any
	if err := json.Unmarshal(b, &m); err != nil {
		t.Fatalf("unmarshal event map: %v", err)
	}
	if m["type"] != TypeEvent || m["event"] != EventGoalScored {
		t.Fatalf("unexpected event top-level keys: %v", m)
	}
	if v, ok := m["team"].(float64); !ok || v != 0 {
		t.Fatalf("expected team=0 to be preserved, got %v", m["team"])
	}
	if v, ok := m["winnerTeam"].(float64); !ok || v != 0 {
		t.Fatalf("expected winnerTeam=0 to be preserved, got %v", m["winnerTeam"])
	}
	if _, ok := m["score"]; !ok {
		t.Fatal("expected score=[0,0] to be preserved")
	}
}

func TestLobbyActionValueHelpers(t *testing.T) {
	var msg LobbyActionMsg
	if err := json.Unmarshal([]byte(`{"type":"lobby_action","action":"team","value":1}`), &msg); err != nil {
		t.Fatalf("unmarshal: %v", err)
	}
	if v, ok := msg.ValueInt(); !ok || v != 1 {
		t.Fatalf("ValueInt() = (%d, %v), want (1, true)", v, ok)
	}

	if err := json.Unmarshal([]byte(`{"type":"lobby_action","action":"ready","value":true}`), &msg); err != nil {
		t.Fatalf("unmarshal: %v", err)
	}
	if v, ok := msg.ValueBool(); !ok || !v {
		t.Fatalf("ValueBool() = (%v, %v), want (true, true)", v, ok)
	}

	if err := json.Unmarshal([]byte(`{"type":"lobby_action","action":"hat","value":"toaster"}`), &msg); err != nil {
		t.Fatalf("unmarshal: %v", err)
	}
	if v, ok := msg.ValueString(); !ok || v != "toaster" {
		t.Fatalf("ValueString() = (%q, %v), want (\"toaster\", true)", v, ok)
	}

	if err := json.Unmarshal([]byte(`{"type":"lobby_action","action":"map","value":"stadium_classic"}`), &msg); err != nil {
		t.Fatalf("unmarshal map action: %v", err)
	}
	if msg.Action != ActionMap {
		t.Fatalf("Action = %q, want %q", msg.Action, ActionMap)
	}
	if v, ok := msg.ValueString(); !ok || v != "stadium_classic" {
		t.Fatalf("ValueString() = (%q, %v), want (\"stadium_classic\", true)", v, ok)
	}
}

func TestRagdoll3DProtocolExtensionsRoundTrip(t *testing.T) {
	if StateRagdoll != "RAGDOLL" || ActionMap != "map" || EventRagdoll != "ragdoll" || EventHeader != "header" || ShotLob != "lob" {
		t.Fatalf("unexpected protocol constants: state=%q action=%q ragdoll=%q header=%q shot=%q",
			StateRagdoll, ActionMap, EventRagdoll, EventHeader, ShotLob)
	}

	inRaw := []byte(`{
		"type":"input",
		"seq":42,
		"dx":0.5,
		"dz":-0.8,
		"aimYaw":1.25,
		"aimPitch":0.35,
		"hasLookAim":true,
		"curveDir":-1,
		"jumpPressed":true,
		"lobPressed":true,
		"lobHeld":true,
		"lobReleased":true,
		"ragdollPressed":true,
		"cancelPressed":true
	}`)
	var in InputMsg
	if err := json.Unmarshal(inRaw, &in); err != nil {
		t.Fatalf("unmarshal InputMsg: %v", err)
	}
	if !in.HasLookAim || in.AimYaw != 1.25 || in.AimPitch != 0.35 || in.CurveDir != -1 ||
		!in.JumpPressed || !in.LobPressed || !in.LobHeld || !in.LobReleased ||
		!in.RagdollPressed || !in.CancelPressed {
		t.Fatalf("unexpected InputMsg fields: %+v", in)
	}

	snap := PlayerSnap{
		ID:          "p1",
		X:           10,
		Y:           2.5,
		Z:           -4,
		VX:          5,
		VY:          3.2,
		VZ:          -1,
		State:       StateRagdoll,
		Ragdoll:     true,
		RagdollSpin: 6.28,
		CurveDir:    1,
		AimYaw:      -0.75,
		AimPitch:    0.4,
	}
	snapBytes, err := json.Marshal(snap)
	if err != nil {
		t.Fatalf("marshal PlayerSnap: %v", err)
	}
	var snapOut PlayerSnap
	if err := json.Unmarshal(snapBytes, &snapOut); err != nil {
		t.Fatalf("unmarshal PlayerSnap: %v", err)
	}
	if snapOut != snap {
		t.Fatalf("PlayerSnap round-trip mismatch: got %+v, want %+v", snapOut, snap)
	}

	room := RoomStateMsg{
		Type:    TypeRoomState,
		Code:    "CAGE",
		Phase:   PhaseWarmup,
		Mutator: "classic",
		MapID:   "stadium_classic",
		Map:     map[string]any{"id": "stadium_classic"},
		Maps:    []map[string]any{{"id": "stadium_classic"}},
	}
	roomBytes, err := json.Marshal(room)
	if err != nil {
		t.Fatalf("marshal RoomStateMsg: %v", err)
	}
	var roomMap map[string]any
	if err := json.Unmarshal(roomBytes, &roomMap); err != nil {
		t.Fatalf("unmarshal RoomStateMsg map: %v", err)
	}
	if roomMap["mapId"] != "stadium_classic" || roomMap["map"] == nil || roomMap["maps"] == nil {
		t.Fatalf("missing map fields in RoomStateMsg: %+v", roomMap)
	}
}
