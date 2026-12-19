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
	if cfg.Pitch.HalfLength != 90.0 || cfg.Pitch.HalfWidth != 56.0 || cfg.Pitch.CornerBevel != 5.0 ||
		cfg.Pitch.GoalHalfWidth != 8.0 || cfg.Pitch.GoalHeight != 6.0 || cfg.Pitch.GoalDepth != 5.0 ||
		cfg.Pitch.WallBounce != 0.78 {
		t.Fatalf("unexpected life-size pitch dimensions: %+v", cfg.Pitch)
	}
	if cfg.Player.Radius != 0.85 || cfg.Player.RunSpeed != 12.5 || cfg.Player.TurboSpeed != 18.5 ||
		cfg.Player.Accel != 65.0 || cfg.Player.JumpVel != 11.5 || cfg.Player.Gravity != 28.0 ||
		cfg.Player.RagdollBounce != 0.52 || cfg.Player.ManualRagdollSec != 1.65 {
		t.Fatalf("unexpected player config defaults: %+v", cfg.Player)
	}
	if cfg.DribbleAndShot.BallRadius != 0.34 ||
		cfg.DribbleAndShot.DribbleSnapRadius != 1.65 ||
		cfg.DribbleAndShot.DribbleOffset != 1.20 ||
		cfg.DribbleAndShot.KickReachRadius != 2.8 ||
		cfg.DribbleAndShot.MinShotSpeed != 30.0 ||
		cfg.DribbleAndShot.ShotChargeTimeSec != 0.72 ||
		cfg.DribbleAndShot.MaxShotSpeed != 57.0 ||
		cfg.DribbleAndShot.AwfulEarlyEnd != 0.24 ||
		cfg.DribbleAndShot.GreenZoneStart != 0.64 ||
		cfg.DribbleAndShot.GreenZoneEnd != 0.88 ||
		cfg.DribbleAndShot.GreenPowerBonus != 1.22 ||
		cfg.DribbleAndShot.GreenCurveBonus != 1.30 ||
		cfg.DribbleAndShot.OverchargeThreshold != 0.94 ||
		cfg.DribbleAndShot.YellowPowerMult != 0.82 ||
		cfg.DribbleAndShot.YellowCurveMult != 0.62 ||
		cfg.DribbleAndShot.YellowScatterMeters != 1.25 ||
		cfg.DribbleAndShot.CurlerSpin != 10.5 ||
		cfg.DribbleAndShot.TrivelaSpin != 12.5 ||
		cfg.DribbleAndShot.CurveSpinStrength != 22.5 ||
		cfg.DribbleAndShot.ChipArcVel != 14.2 ||
		cfg.DribbleAndShot.ChipSpeedMult != 0.56 ||
		cfg.DribbleAndShot.LobSpeedMult != 0.65 ||
		cfg.DribbleAndShot.LobMinUpVel != 11.5 ||
		cfg.DribbleAndShot.GoalAimSweepSpeed != 2.4 ||
		cfg.DribbleAndShot.PassSpeed != 38.0 ||
		cfg.DribbleAndShot.MegaShotSpeed != 78.0 {
		t.Fatalf("unexpected skill-shot config defaults: %+v", cfg.DribbleAndShot)
	}
	if cfg.Shove.Range != 2.6 || cfg.Shove.LungeSpeed != 18.0 || cfg.Shove.DiveSpeed != 25.0 ||
		cfg.Shove.StunDurationSec != 1.35 || cfg.Shove.DiveStunDurationSec != 1.85 {
		t.Fatalf("unexpected shove config defaults: %+v", cfg.Shove)
	}
	if cfg.Goalie.Radius != 1.35 ||
		cfg.Goalie.MoveSpeed != 11.5 ||
		cfg.Goalie.ReachHeight != 3.4 ||
		cfg.Goalie.CentralReachHeight != 4.5 ||
		cfg.Goalie.DiveReachHeight != 4.0 ||
		cfg.Goalie.ReactionDelaySec != 0.14 ||
		cfg.Goalie.Accel != 44.0 ||
		cfg.Goalie.RushOutDist != 22.0 ||
		cfg.Goalie.DiveSpeed != 19.0 ||
		cfg.Goalie.DiveRecoverySec != 0.45 {
		t.Fatalf("unexpected goalie config defaults: %+v", cfg.Goalie)
	}
	if cfg.Skills.JukeSpeed != 18.0 ||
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
		cfg.Skills.SlideSpeed != 16.5 ||
		cfg.Skills.SlideDurationSec != 0.24 ||
		cfg.Skills.SlideRecoverySec != 0.32 ||
		cfg.Skills.SlideTurboCost != 15.0 ||
		cfg.Skills.SlideCooldownSec != 1.1 ||
		cfg.Skills.SlideTripStunSec != 2.1 ||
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
			"goalDepth": -2,
			"wallBounce": -2
		},
		"player": {
			"radius": -1.5,
			"runSpeed": 0,
			"friction": 1.4,
			"jumpVel": -3,
			"gravity": 0,
			"ragdollBounce": 1.5,
			"manualRagdollSec": -1
		},
		"dribbleAndShot": {
			"ballRadius": -0.3,
			"kickReachRadius": 0,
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
			"lobSpeedMult": 2.5,
			"lobMinUpVel": -4.0,
			"curlerSpin": -5.0,
			"curveSpinStrength": -8.0,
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
	if cfg.Pitch.GoalDepth <= 0 {
		t.Errorf("GoalDepth = %v, want > 0", cfg.Pitch.GoalDepth)
	}
	if cfg.Pitch.WallBounce <= 0 {
		t.Errorf("WallBounce = %v, want > 0", cfg.Pitch.WallBounce)
	}
	if cfg.Player.Radius <= 0 || cfg.Player.RunSpeed <= 0 {
		t.Errorf("Player radius/runSpeed must be > 0, got %v / %v", cfg.Player.Radius, cfg.Player.RunSpeed)
	}
	if cfg.Player.JumpVel <= 0 || cfg.Player.Gravity <= 0 || cfg.Player.ManualRagdollSec <= 0 {
		t.Errorf("Player jumpVel/gravity/manualRagdollSec must be > 0, got %v / %v / %v", cfg.Player.JumpVel, cfg.Player.Gravity, cfg.Player.ManualRagdollSec)
	}
	if cfg.Player.RagdollBounce < 0 || cfg.Player.RagdollBounce >= 1 {
		t.Errorf("RagdollBounce = %v, want in [0, 1)", cfg.Player.RagdollBounce)
	}
	if cfg.Player.Friction <= 0 || cfg.Player.Friction >= 1 {
		t.Errorf("Friction = %v, want strictly in (0, 1)", cfg.Player.Friction)
	}
	if cfg.DribbleAndShot.BallRadius <= 0 || cfg.DribbleAndShot.KickReachRadius <= 0 {
		t.Errorf("BallRadius/KickReachRadius must be > 0, got %v / %v", cfg.DribbleAndShot.BallRadius, cfg.DribbleAndShot.KickReachRadius)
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
	if cfg.DribbleAndShot.ChipSpeedMult > 1.5 || cfg.DribbleAndShot.LobSpeedMult > 1.5 || cfg.DribbleAndShot.LobMinUpVel <= 0 || cfg.DribbleAndShot.CurlerSpin < 0 || cfg.DribbleAndShot.CurveSpinStrength < 0 || cfg.DribbleAndShot.GoalAimSweepSpeed <= 0 {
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
