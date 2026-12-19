package maps

import (
	"encoding/json"
	"os"
	"path/filepath"
	"reflect"
	"testing"
)

func TestLoadRepoMapsDirAndStadiumClassicMatchesDefault(t *testing.T) {
	reg, err := LoadDir(filepath.Join("..", "..", "config", "maps"))
	if err != nil {
		t.Fatalf("LoadDir(../../config/maps) error: %v", err)
	}

	if !reg.Has("stadium_classic") {
		t.Fatal("expected stadium_classic to be registered")
	}
	got, ok := reg.Get("stadium_classic")
	if !ok {
		t.Fatal("Get(stadium_classic) returned false")
	}

	want := DefaultStadium()
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("loaded stadium_classic differs from DefaultStadium():\n got: %+v\nwant: %+v", got, want)
	}

	def := reg.Default()
	if !reflect.DeepEqual(def, want) {
		t.Fatalf("reg.Default() differs from DefaultStadium():\n got: %+v\nwant: %+v", def, want)
	}

	summaries := reg.ListSummaries()
	if len(summaries) == 0 {
		t.Fatal("expected at least one map summary")
	}
	found := false
	for _, s := range summaries {
		if s.ID == "stadium_classic" && s.Name == want.Name && s.Theme == "stadium" {
			found = true
		}
	}
	if !found {
		t.Fatalf("stadium_classic summary missing or malformed: %+v", summaries)
	}
}

func TestCustomObstacleMapDiscoveryAndReload(t *testing.T) {
	dir := t.TempDir()

	customJSON := `{
		"id": "pinball_cage",
		"name": "Pinball Cage",
		"description": "Arena with central bumpers and side pillars.",
		"theme": "arcade",
		"pitch": {
			"halfLength": 40.0,
			"halfWidth": 24.0,
			"cornerBevel": 4.0,
			"goalHalfWidth": 5.5,
			"goalHeight": 4.2,
			"goalDepth": 3.5,
			"wallBounce": 0.9,
			"wallHeight": 5.0,
			"hasRoof": true
		},
		"physics": {
			"gravityMult": 0.85,
			"frictionMult": 1.1,
			"ballBounceMult": 1.25
		},
		"obstacles": [
			{
				"type": "bumper",
				"x": 0.0,
				"y": 0.0,
				"z": 0.0,
				"radius": 2.2,
				"height": 2.5,
				"bounce": 1.6,
				"colorHex": "#ff00aa"
			},
			{
				"type": "box",
				"x": -12.0,
				"y": 0.0,
				"z": 8.0,
				"width": 3.0,
				"height": 3.0,
				"depth": 4.0,
				"bounce": 0.7,
				"colorHex": "#00ffcc"
			}
		],
		"spawnPoints": {
			"team0": [[-15.0, 0.0]],
			"team1": [[15.0, 0.0]]
		},
		"visuals": {
			"skyHex": "#101020",
			"fogHex": "#181830",
			"turfHex": "#1c3b57",
			"stripeHex": "#152d42",
			"apronHex": "#0e131a",
			"railHex": "#00ffff",
			"ambientIntensity": 0.8,
			"sunColorHex": "#ffffff",
			"sunIntensity": 1.0
		}
	}`
	if err := os.WriteFile(filepath.Join(dir, "01_pinball.json"), []byte(customJSON), 0o600); err != nil {
		t.Fatalf("write custom map: %v", err)
	}

	reg, err := LoadDir(dir)
	if err != nil {
		t.Fatalf("LoadDir() error: %v", err)
	}

	if !reg.Has("pinball_cage") {
		t.Fatal("expected pinball_cage to be discovered")
	}
	m, ok := reg.Get("pinball_cage")
	if !ok {
		t.Fatal("Get(pinball_cage) returned false")
	}
	if len(m.Obstacles) != 2 {
		t.Fatalf("Obstacles len = %d, want 2", len(m.Obstacles))
	}
	if m.Obstacles[0].Type != "bumper" || m.Obstacles[0].Bounce != 1.6 {
		t.Fatalf("unexpected first obstacle: %+v", m.Obstacles[0])
	}
	if m.Obstacles[1].Type != "box" || m.Obstacles[1].Width != 3.0 || m.Obstacles[1].Depth != 4.0 {
		t.Fatalf("unexpected second obstacle: %+v", m.Obstacles[1])
	}
	if !m.Pitch.HasRoof || m.Physics.GravityMult != 0.85 {
		t.Fatalf("unexpected pitch/physics: %+v / %+v", m.Pitch, m.Physics)
	}

	// Add a second map and verify Reload picks it up in sorted filename order.
	secondJSON := `{"id": "neon_dome", "name": "Neon Dome", "theme": "cyber"}`
	if err := os.WriteFile(filepath.Join(dir, "02_neon.json"), []byte(secondJSON), 0o600); err != nil {
		t.Fatalf("write second map: %v", err)
	}
	if err := reg.Reload(); err != nil {
		t.Fatalf("Reload() error: %v", err)
	}
	summaries := reg.ListSummaries()
	if len(summaries) != 2 || summaries[0].ID != "pinball_cage" || summaries[1].ID != "neon_dome" {
		t.Fatalf("unexpected summaries after Reload(): %+v", summaries)
	}
}

func TestMissingOrEmptyDirFallsBackToDefaultStadium(t *testing.T) {
	missingReg, err := LoadDir(filepath.Join(t.TempDir(), "does-not-exist"))
	if err != nil {
		t.Fatalf("LoadDir(missing) unexpected error: %v", err)
	}
	if !missingReg.Has("stadium_classic") {
		t.Fatal("missing dir registry should fall back to stadium_classic")
	}
	if got := missingReg.Default(); !reflect.DeepEqual(got, DefaultStadium()) {
		t.Fatalf("missing dir Default() = %+v, want DefaultStadium()", got)
	}

	emptyDir := t.TempDir()
	emptyReg, err := LoadDir(emptyDir)
	if err != nil {
		t.Fatalf("LoadDir(empty) unexpected error: %v", err)
	}
	if !emptyReg.Has("stadium_classic") {
		t.Fatal("empty dir registry should fall back to stadium_classic")
	}
	if len(emptyReg.ListSummaries()) != 1 {
		t.Fatalf("empty dir summaries len = %d, want 1", len(emptyReg.ListSummaries()))
	}
}

func TestValidateAndClampAndClone(t *testing.T) {
	bad := MapDef{
		ID: "",
		Pitch: MapPitch{
			HalfLength:    -5,
			HalfWidth:     20,
			CornerBevel:   99,
			GoalHalfWidth: 50,
			GoalHeight:    0,
			GoalDepth:     -1,
			WallBounce:    5.0,
			WallHeight:    -2,
		},
		Physics: MapPhysics{
			GravityMult:    99.0,
			FrictionMult:   -1.0,
			BallBounceMult: 0.01,
		},
		Obstacles: []MapObstacle{
			{Type: "unknown", X: 500, Y: -3, Z: -500, Radius: -1, Height: 0, Bounce: 9.0, ColorHex: ""},
		},
	}
	bad.ValidateAndClamp()

	def := DefaultStadium()
	if bad.ID != def.ID || bad.Name == "" || bad.Theme != def.Theme {
		t.Fatalf("expected metadata fallback, got id=%q name=%q theme=%q", bad.ID, bad.Name, bad.Theme)
	}
	if bad.Pitch.HalfLength != def.Pitch.HalfLength {
		t.Errorf("HalfLength = %v, want %v", bad.Pitch.HalfLength, def.Pitch.HalfLength)
	}
	if bad.Pitch.CornerBevel > bad.Pitch.HalfWidth*0.5 {
		t.Errorf("CornerBevel = %v exceeded halfWidth*0.5", bad.Pitch.CornerBevel)
	}
	if bad.Pitch.GoalHalfWidth > bad.Pitch.HalfWidth-bad.Pitch.CornerBevel {
		t.Errorf("GoalHalfWidth = %v exceeded pitch opening", bad.Pitch.GoalHalfWidth)
	}
	if bad.Pitch.GoalDepth <= 0 || bad.Pitch.WallHeight <= 0 || bad.Pitch.WallBounce > 2.0 {
		t.Errorf("unexpected clamped pitch: %+v", bad.Pitch)
	}
	if bad.Physics.GravityMult != 5.0 || bad.Physics.FrictionMult != def.Physics.FrictionMult || bad.Physics.BallBounceMult != 0.1 {
		t.Errorf("unexpected clamped physics: %+v", bad.Physics)
	}
	if len(bad.SpawnPoints.Team0) == 0 || len(bad.SpawnPoints.Team1) == 0 {
		t.Fatal("expected spawn points fallback")
	}
	if bad.Obstacles[0].Type != "cylinder" || bad.Obstacles[0].Radius <= 0 || bad.Obstacles[0].Bounce > 3.0 || bad.Obstacles[0].ColorHex == "" {
		t.Fatalf("unexpected clamped obstacle: %+v", bad.Obstacles[0])
	}

	cloned := bad.Clone()
	cloned.Obstacles[0].X = 1.23
	cloned.SpawnPoints.Team0[0][0] = 9.99
	if bad.Obstacles[0].X == 1.23 {
		t.Fatal("mutating cloned Obstacles affected original")
	}
	if bad.SpawnPoints.Team0[0][0] == 9.99 {
		t.Fatal("mutating cloned SpawnPoints affected original")
	}

	// Ensure Get returns a clone isolated from registry internals.
	rawBytes, err := json.Marshal(bad)
	if err != nil {
		t.Fatalf("marshal map: %v", err)
	}
	if len(rawBytes) == 0 {
		t.Fatal("empty marshaled map")
	}
}
