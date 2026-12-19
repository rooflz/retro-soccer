package config

import (
	"os"
	"path/filepath"
	"reflect"
	"testing"
)

func TestLoadRepoGameplayJSONMatchesDefault(t *testing.T) {
	cfg, err := Load(filepath.Join("..", "..", "config", "gameplay.json"))
	if err != nil {
		t.Fatalf("Load(../../config/gameplay.json) error: %v", err)
	}

	def := Default()
	if !reflect.DeepEqual(cfg, def) {
		t.Fatalf("loaded gameplay.json differs from Default():\n got: %+v\nwant: %+v", cfg, def)
	}
	if cfg.Pitch.GoalHalfWidth != 4.5 || cfg.Pitch.GoalHeight != 3.8 {
		t.Fatalf("unexpected pitch goal dimensions: halfWidth=%v height=%v", cfg.Pitch.GoalHalfWidth, cfg.Pitch.GoalHeight)
	}
	if cfg.DribbleAndShot.ShotChargeTimeSec != 0.72 ||
		cfg.DribbleAndShot.MaxShotSpeed != 40.0 ||
		cfg.DribbleAndShot.AwfulEarlyEnd != 0.24 ||
		cfg.DribbleAndShot.GreenZoneStart != 0.64 ||
		cfg.DribbleAndShot.GreenZoneEnd != 0.88 ||
		cfg.DribbleAndShot.GreenPowerBonus != 1.28 ||
		cfg.DribbleAndShot.GreenCurveBonus != 1.65 ||
		cfg.DribbleAndShot.OverchargeThreshold != 0.94 ||
		cfg.DribbleAndShot.YellowPowerMult != 0.82 ||
		cfg.DribbleAndShot.YellowCurveMult != 0.62 ||
		cfg.DribbleAndShot.YellowScatterMeters != 1.25 ||
		cfg.DribbleAndShot.CurlerSpin != 22.0 ||
		cfg.DribbleAndShot.TrivelaSpin != 27.0 ||
		cfg.DribbleAndShot.ChipArcVel != 14.2 ||
		cfg.DribbleAndShot.ChipSpeedMult != 0.56 ||
		cfg.DribbleAndShot.GoalAimSweepSpeed != 2.4 {
		t.Fatalf("unexpected skill-shot config defaults: %+v", cfg.DribbleAndShot)
	}
	if cfg.Goalie.MoveSpeed != 10.5 ||
		cfg.Goalie.ReachHeight != 2.25 ||
		cfg.Goalie.CentralReachHeight != 3.15 ||
		cfg.Goalie.DiveReachHeight != 2.70 ||
		cfg.Goalie.ReactionDelaySec != 0.14 ||
		cfg.Goalie.Accel != 42.0 ||
		cfg.Goalie.RushOutDist != 10.5 ||
		cfg.Goalie.DiveSpeed != 16.5 ||
		cfg.Goalie.DiveRecoverySec != 0.45 {
		t.Fatalf("unexpected goalie config defaults: %+v", cfg.Goalie)
	}
	if cfg.Skills.JukeSpeed != 24.0 ||
		cfg.Skills.JukeDurationSec != 0.22 ||
		cfg.Skills.JukeTurboCost != 15.0 ||
		cfg.Skills.JukeCooldownSec != 0.9 ||
		cfg.Skills.AnkleBreakerRadius != 3.0 ||
		cfg.Skills.AnkleBreakerSuperGain != 20.0 ||
		cfg.Skills.FlickUpVel != 11.8 ||
		cfg.Skills.FlickForwardSpeed != 15.5 ||
		cfg.Skills.FlickHurdleDurationSec != 0.38 ||
		cfg.Skills.FlickTurboCost != 15.0 ||
		cfg.Skills.FlickCooldownSec != 1.2 ||
		cfg.Skills.SlideSpeed != 24.5 ||
		cfg.Skills.SlideDurationSec != 0.34 ||
		cfg.Skills.SlideRecoverySec != 0.42 ||
		cfg.Skills.SlideTurboCost != 15.0 ||
		cfg.Skills.SlideCooldownSec != 1.1 ||
		cfg.Skills.SlideTripStunSec != 0.7 ||
		cfg.Skills.JockeySpeedMult != 0.74 ||
		cfg.Skills.JockeyInterceptRadius != 1.85 ||
		cfg.Skills.JockeySuperGain != 20.0 {
		t.Fatalf("unexpected skills config defaults: %+v", cfg.Skills)
	}
}

func TestLoadMergesDefaultsAndClampsUnsafeValues(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "bad_values.json")
	content := `{
		"match": {
			"durationSeconds": -10,
			"onFireStreakRequired": 0
		},
		"pitch": {
			"halfLength": 0,
			"cornerBevel": 99,
			"wallBounce": -2
		},
		"player": {
			"radius": -1.5,
			"runSpeed": 0,
			"friction": 1.4
		},
		"dribbleAndShot": {
			"ballRadius": -0.3,
			"minShotSpeed": 30,
			"maxShotSpeed": 10,
			"awfulEarlyEnd": 0.95,
			"greenZoneStart": 0.75,
			"greenZoneEnd": 0.40,
			"overchargeThreshold": 0.50,
			"yellowPowerMult": -1.0,
			"yellowCurveMult": 5.0,
			"yellowScatterMeters": 10.0,
			"chipSpeedMult": 3.0,
			"curlerSpin": -5.0,
			"goalAimSweepSpeed": 0
		},
		"shove": {
			"coneHalfAngleDeg": 240,
			"diveSpeed": -5
		},
		"goalie": {
			"radius": 0,
			"moveSpeed": -3,
			"reachHeight": 2.4,
			"centralReachHeight": 1.2,
			"diveReachHeight": 1.8,
			"reactionDelaySec": -0.2,
			"accel": -10,
			"rushOutDist": -4,
			"diveSpeed": 0,
			"diveRecoverySec": -1
		},
		"skills": {
			"jukeSpeed": -5,
			"jukeTurboCost": -10,
			"flickUpVel": 0,
			"slideRecoverySec": -2,
			"jockeySpeedMult": 4.0,
			"jockeyInterceptRadius": -1
		},
		"style": {
			"teamRedHex": "",
			"tauntPhrases": ["  ", ""]
		}
	}`
	if err := os.WriteFile(path, []byte(content), 0o600); err != nil {
		t.Fatalf("write temp config: %v", err)
	}

	cfg, err := Load(path)
	if err != nil {
		t.Fatalf("Load() unexpected error: %v", err)
	}

	def := Default()
	if cfg.Match.DurationSeconds != def.Match.DurationSeconds {
		t.Errorf("DurationSeconds = %v, want %v", cfg.Match.DurationSeconds, def.Match.DurationSeconds)
	}
	if cfg.Match.OnFireStreakRequired < 1 {
		t.Errorf("OnFireStreakRequired = %d, want >= 1", cfg.Match.OnFireStreakRequired)
	}
	if cfg.Pitch.HalfLength <= 0 {
		t.Errorf("HalfLength = %v, want > 0", cfg.Pitch.HalfLength)
	}
	if cfg.Pitch.CornerBevel > cfg.Pitch.HalfWidth*0.5 {
		t.Errorf("CornerBevel = %v, exceeded halfWidth*0.5 (%v)", cfg.Pitch.CornerBevel, cfg.Pitch.HalfWidth*0.5)
	}
	if cfg.Pitch.WallBounce <= 0 {
		t.Errorf("WallBounce = %v, want > 0", cfg.Pitch.WallBounce)
	}
	if cfg.Player.Radius <= 0 || cfg.Player.RunSpeed <= 0 {
		t.Errorf("Player radius/runSpeed must be > 0, got %v / %v", cfg.Player.Radius, cfg.Player.RunSpeed)
	}
	if cfg.Player.Friction <= 0 || cfg.Player.Friction >= 1 {
		t.Errorf("Friction = %v, want strictly in (0, 1)", cfg.Player.Friction)
	}
	if cfg.DribbleAndShot.BallRadius <= 0 {
		t.Errorf("BallRadius = %v, want > 0", cfg.DribbleAndShot.BallRadius)
	}
	if cfg.DribbleAndShot.MaxShotSpeed < cfg.DribbleAndShot.MinShotSpeed {
		t.Errorf("MaxShotSpeed (%v) < MinShotSpeed (%v)", cfg.DribbleAndShot.MaxShotSpeed, cfg.DribbleAndShot.MinShotSpeed)
	}
	if cfg.Shove.ConeHalfAngleDeg <= 0 || cfg.Shove.ConeHalfAngleDeg > 180 {
		t.Errorf("ConeHalfAngleDeg = %v, want in (0, 180]", cfg.Shove.ConeHalfAngleDeg)
	}
	if cfg.Shove.DiveSpeed <= 0 {
		t.Errorf("DiveSpeed = %v, want > 0", cfg.Shove.DiveSpeed)
	}
	if cfg.Goalie.Radius <= 0 || cfg.Goalie.MoveSpeed <= 0 {
		t.Errorf("Goalie radius/moveSpeed must be > 0, got %v / %v", cfg.Goalie.Radius, cfg.Goalie.MoveSpeed)
	}
	if cfg.DribbleAndShot.AwfulEarlyEnd <= 0 || cfg.DribbleAndShot.AwfulEarlyEnd > cfg.DribbleAndShot.GreenZoneStart {
		t.Errorf("AwfulEarlyEnd (%v) out of (0, GreenZoneStart=%v]", cfg.DribbleAndShot.AwfulEarlyEnd, cfg.DribbleAndShot.GreenZoneStart)
	}
	if cfg.DribbleAndShot.GreenZoneEnd < cfg.DribbleAndShot.GreenZoneStart {
		t.Errorf("GreenZoneEnd (%v) < GreenZoneStart (%v)", cfg.DribbleAndShot.GreenZoneEnd, cfg.DribbleAndShot.GreenZoneStart)
	}
	if cfg.DribbleAndShot.OverchargeThreshold < cfg.DribbleAndShot.GreenZoneEnd {
		t.Errorf("OverchargeThreshold (%v) < GreenZoneEnd (%v)", cfg.DribbleAndShot.OverchargeThreshold, cfg.DribbleAndShot.GreenZoneEnd)
	}
	if cfg.DribbleAndShot.YellowPowerMult <= 0 || cfg.DribbleAndShot.YellowPowerMult > 1.2 ||
		cfg.DribbleAndShot.YellowCurveMult < 0 || cfg.DribbleAndShot.YellowCurveMult > 1.2 ||
		cfg.DribbleAndShot.YellowScatterMeters < 0 || cfg.DribbleAndShot.YellowScatterMeters > 5.0 {
		t.Errorf("unsafe yellow timing values survived clamping: %+v", cfg.DribbleAndShot)
	}
	if cfg.DribbleAndShot.ChipSpeedMult > 1.5 || cfg.DribbleAndShot.CurlerSpin < 0 || cfg.DribbleAndShot.GoalAimSweepSpeed <= 0 {
		t.Errorf("unsafe dribbleAndShot values survived clamping: %+v", cfg.DribbleAndShot)
	}
	if cfg.Goalie.CentralReachHeight < cfg.Goalie.ReachHeight ||
		cfg.Goalie.DiveReachHeight < cfg.Goalie.ReachHeight ||
		cfg.Goalie.ReactionDelaySec < 0 ||
		cfg.Goalie.Accel <= 0 ||
		cfg.Goalie.RushOutDist < 0 ||
		cfg.Goalie.DiveSpeed <= 0 ||
		cfg.Goalie.DiveRecoverySec < 0 {
		t.Errorf("unsafe goalie values survived clamping: %+v", cfg.Goalie)
	}
	if cfg.Skills.JukeSpeed <= 0 ||
		cfg.Skills.JukeTurboCost < 0 ||
		cfg.Skills.FlickUpVel <= 0 ||
		cfg.Skills.SlideRecoverySec < 0 ||
		cfg.Skills.JockeySpeedMult > 1.5 ||
		cfg.Skills.JockeyInterceptRadius <= 0 {
		t.Errorf("unsafe skills values survived clamping: %+v", cfg.Skills)
	}
	if cfg.Style.TeamRedHex != def.Style.TeamRedHex {
		t.Errorf("TeamRedHex = %q, want %q", cfg.Style.TeamRedHex, def.Style.TeamRedHex)
	}
	if len(cfg.Style.TauntPhrases) == 0 {
		t.Fatal("TauntPhrases should not be empty after clamping")
	}

	// Verify friction below 0 also clamps inside (0, 1).
	pathLowFriction := filepath.Join(dir, "low_friction.json")
	if err := os.WriteFile(pathLowFriction, []byte(`{"player":{"friction":-0.5}}`), 0o600); err != nil {
		t.Fatalf("write temp config: %v", err)
	}
	cfgLow, err := Load(pathLowFriction)
	if err != nil {
		t.Fatalf("Load() unexpected error: %v", err)
	}
	if cfgLow.Player.Friction <= 0 || cfgLow.Player.Friction >= 1 {
		t.Errorf("Friction = %v, want strictly in (0, 1)", cfgLow.Player.Friction)
	}
}

func TestLoadErrorsOnBadJSONOrMissingFile(t *testing.T) {
	if _, err := Load(filepath.Join(t.TempDir(), "does_not_exist.json")); err == nil {
		t.Fatal("expected error for missing file")
	}

	badPath := filepath.Join(t.TempDir(), "bad.json")
	if err := os.WriteFile(badPath, []byte(`{"match": {broken`), 0o600); err != nil {
		t.Fatalf("write bad json: %v", err)
	}
	if _, err := Load(badPath); err == nil {
		t.Fatal("expected error for invalid JSON")
	}
}

func TestCloneDeepCopiesSlices(t *testing.T) {
	orig := Default()
	cloned := orig.Clone()
	cloned.Style.TauntPhrases[0] = "MUTATED!"
	cloned.Style.TauntPhrases = append(cloned.Style.TauntPhrases, "EXTRA!")

	if orig.Style.TauntPhrases[0] == "MUTATED!" {
		t.Fatal("mutating cloned TauntPhrases modified original")
	}
	if len(orig.Style.TauntPhrases) == len(cloned.Style.TauntPhrases) {
		t.Fatal("appending to cloned TauntPhrases modified original length")
	}
}
