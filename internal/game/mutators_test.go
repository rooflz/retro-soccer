package game

import (
	"math"
	"testing"

	"cage-jam/internal/config"
)

func almostEqual(a, b float64) bool {
	return math.Abs(a-b) < 1e-9
}

func TestMutatorListAndValidation(t *testing.T) {
	ids := MutatorIDs()
	if len(ids) != 7 {
		t.Fatalf("expected 7 mutators, got %d (%v)", len(ids), ids)
	}
	for _, id := range ids {
		if !IsValidMutator(id) {
			t.Errorf("expected %q to be valid", id)
		}
	}
	if IsValidMutator("nonexistent_mutator") {
		t.Error("expected unknown mutator to be invalid")
	}

	// Mutating returned slice must not alter registry.
	ids[0] = "corrupted"
	if !IsValidMutator(MutatorClassic) {
		t.Fatal("mutating MutatorIDs() affected IsValidMutator")
	}
}

func TestApplyMutatorAllPresetsAndImmutability(t *testing.T) {
	base := config.Default()

	// Classic
	classic := ApplyMutator(base, MutatorClassic)
	if classic.Mutator.ID != MutatorClassic || classic.Mutator.HeadScale != 1.0 || classic.Mutator.AudioPitchScale != 1.0 {
		t.Fatalf("unexpected classic mutator meta: %+v", classic.Mutator)
	}
	if !almostEqual(classic.Player.Friction, base.Player.Friction) {
		t.Fatalf("classic changed friction: %v", classic.Player.Friction)
	}

	// Big Head Mode
	bigHead := ApplyMutator(base, MutatorBigHead)
	if !almostEqual(bigHead.Mutator.HeadScale, 2.6) || !almostEqual(bigHead.Mutator.AudioPitchScale, 1.35) {
		t.Fatalf("unexpected big_head meta: %+v", bigHead.Mutator)
	}

	// Bumper Cars
	bumper := ApplyMutator(base, MutatorBumperCars)
	if !almostEqual(bumper.Shove.KnockbackSpeed, base.Shove.KnockbackSpeed*2.2) ||
		!almostEqual(bumper.Shove.DiveKnockbackSpeed, base.Shove.DiveKnockbackSpeed*2.2) ||
		!almostEqual(bumper.Shove.CooldownSec, base.Shove.CooldownSec*0.5) ||
		!almostEqual(bumper.Shove.StunDurationSec, base.Shove.StunDurationSec*1.3) ||
		!almostEqual(bumper.Shove.DiveStunDurationSec, base.Shove.DiveStunDurationSec*1.3) {
		t.Fatalf("unexpected bumper_cars shove config: %+v", bumper.Shove)
	}

	// Moon Ball
	moon := ApplyMutator(base, MutatorMoonBall)
	if !almostEqual(moon.DribbleAndShot.BallGravity, base.DribbleAndShot.BallGravity*0.45) ||
		!almostEqual(moon.Pitch.WallBounce, base.Pitch.WallBounce*1.2) ||
		!almostEqual(moon.DribbleAndShot.BallRadius, base.DribbleAndShot.BallRadius*1.5) {
		t.Fatalf("unexpected moon_ball config: dribble=%+v pitch=%+v", moon.DribbleAndShot, moon.Pitch)
	}

	// Ice Rink
	ice := ApplyMutator(base, MutatorIceRink)
	if !almostEqual(ice.Player.Friction, 0.97) {
		t.Fatalf("ice_rink friction = %v, want 0.97", ice.Player.Friction)
	}

	// Giant Beach Ball
	beach := ApplyMutator(base, MutatorGiantBeachBall)
	if !almostEqual(beach.DribbleAndShot.BallRadius, base.DribbleAndShot.BallRadius*2.4) ||
		!almostEqual(beach.DribbleAndShot.MinShotSpeed, base.DribbleAndShot.MinShotSpeed*0.7) ||
		!almostEqual(beach.DribbleAndShot.MaxShotSpeed, base.DribbleAndShot.MaxShotSpeed*0.7) ||
		!almostEqual(beach.DribbleAndShot.PassSpeed, base.DribbleAndShot.PassSpeed*0.7) ||
		!almostEqual(beach.DribbleAndShot.MegaShotSpeed, base.DribbleAndShot.MegaShotSpeed*0.7) ||
		!almostEqual(beach.DribbleAndShot.BallGroundBounce, 0.9) ||
		!almostEqual(beach.Pitch.WallBounce, 1.15) {
		t.Fatalf("unexpected giant_beach_ball config: dribble=%+v pitch=%+v", beach.DribbleAndShot, beach.Pitch)
	}

	// Blitz Chaos
	blitz := ApplyMutator(base, MutatorBlitzChaos)
	if !blitz.Match.FriendlyFireInPlay ||
		!almostEqual(blitz.Shove.DiveDurationSec, base.Shove.DiveDurationSec*2.0) ||
		!almostEqual(blitz.Shove.CooldownSec, base.Shove.CooldownSec*0.2) ||
		!almostEqual(blitz.Shove.DiveTurboCost, base.Shove.DiveTurboCost*0.5) {
		t.Fatalf("unexpected blitz_chaos config: match=%+v shove=%+v", blitz.Match, blitz.Shove)
	}

	// Unknown falls back to classic
	unknown := ApplyMutator(base, "bogus")
	if unknown.Mutator.ID != MutatorClassic {
		t.Fatalf("unknown mutator fallback ID = %q, want %q", unknown.Mutator.ID, MutatorClassic)
	}

	// Base config remains unmodified (including slice deep copy)
	blitz.Style.TauntPhrases[0] = "MUTATED!"
	def := config.Default()
	if !almostEqual(base.Shove.KnockbackSpeed, def.Shove.KnockbackSpeed) ||
		!almostEqual(base.Player.Friction, def.Player.Friction) ||
		!almostEqual(base.DribbleAndShot.BallRadius, def.DribbleAndShot.BallRadius) ||
		base.Match.FriendlyFireInPlay != def.Match.FriendlyFireInPlay ||
		base.Style.TauntPhrases[0] == "MUTATED!" {
		t.Fatal("ApplyMutator mutated base GameplayConfig")
	}
}

func TestRandomMutatorExclusion(t *testing.T) {
	for _, exclude := range MutatorIDs() {
		for range 30 {
			picked := RandomMutator(exclude)
			if !IsValidMutator(picked) {
				t.Fatalf("RandomMutator(%q) returned invalid ID %q", exclude, picked)
			}
			if picked == exclude {
				t.Fatalf("RandomMutator(%q) failed to exclude %q", exclude, exclude)
			}
		}
	}

	if picked := RandomMutator(""); !IsValidMutator(picked) {
		t.Fatalf("RandomMutator(\"\") returned invalid ID %q", picked)
	}
}
