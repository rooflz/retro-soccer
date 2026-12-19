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
}
