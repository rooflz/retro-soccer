package game

import (
	"math/rand/v2"

	"cage-jam/internal/config"
)

// Mutator identifiers.
const (
	MutatorClassic        = "classic"
	MutatorBigHead        = "big_head"
	MutatorBumperCars     = "bumper_cars"
	MutatorMoonBall       = "moon_ball"
	MutatorIceRink        = "ice_rink"
	MutatorGiantBeachBall = "giant_beach_ball"
	MutatorBlitzChaos     = "blitz_chaos"
)

type mutatorDef struct {
	meta  config.MutatorMeta
	apply func(cfg *config.GameplayConfig)
}

var mutatorOrder = []string{
	MutatorClassic,
	MutatorBigHead,
	MutatorBumperCars,
	MutatorMoonBall,
	MutatorIceRink,
	MutatorGiantBeachBall,
	MutatorBlitzChaos,
}

var mutators = map[string]mutatorDef{
	MutatorClassic: {
		meta: config.MutatorMeta{
			ID:              MutatorClassic,
			Name:            "Classic Cage",
			Description:     "Standard balanced arcade chaos.",
			HeadScale:       1.0,
			AudioPitchScale: 1.0,
		},
		apply: func(cfg *config.GameplayConfig) {},
	},
	MutatorBigHead: {
		meta: config.MutatorMeta{
			ID:              MutatorBigHead,
			Name:            "Big Head Mode",
			Description:     "2.6x head scale and squeaky high-pitched SFX.",
			HeadScale:       2.6,
			AudioPitchScale: 1.35,
		},
		apply: func(cfg *config.GameplayConfig) {},
	},
	MutatorBumperCars: {
		meta: config.MutatorMeta{
			ID:              MutatorBumperCars,
			Name:            "Bumper Cars",
			Description:     "2.2x shove knockback, half cooldown, longer stuns.",
			HeadScale:       1.0,
			AudioPitchScale: 1.0,
		},
		apply: func(cfg *config.GameplayConfig) {
			cfg.Shove.KnockbackSpeed *= 2.2
			cfg.Shove.DiveKnockbackSpeed *= 2.2
			cfg.Shove.CooldownSec *= 0.5
			cfg.Shove.StunDurationSec *= 1.3
			cfg.Shove.DiveStunDurationSec *= 1.3
		},
	},
	MutatorMoonBall: {
		meta: config.MutatorMeta{
			ID:              MutatorMoonBall,
			Name:            "Moon Ball",
			Description:     "Low gravity, 1.5x ball size, and extra bouncy walls.",
			HeadScale:       1.0,
			AudioPitchScale: 1.0,
		},
		apply: func(cfg *config.GameplayConfig) {
			cfg.DribbleAndShot.BallGravity *= 0.45
			cfg.Pitch.WallBounce *= 1.2
			cfg.DribbleAndShot.BallRadius *= 1.5
		},
	},
	MutatorIceRink: {
		meta: config.MutatorMeta{
			ID:              MutatorIceRink,
			Name:            "Ice Rink",
			Description:     "Ultra-low turf friction for chaotic drifting.",
			HeadScale:       1.0,
			AudioPitchScale: 1.0,
		},
		apply: func(cfg *config.GameplayConfig) {
			cfg.Player.Friction = 0.97
		},
	},
	MutatorGiantBeachBall: {
		meta: config.MutatorMeta{
			ID:              MutatorGiantBeachBall,
			Name:            "Giant Beach Ball",
			Description:     "Massive 2.4x ball, floaty shots, and huge bounce.",
			HeadScale:       1.0,
			AudioPitchScale: 1.0,
		},
		apply: func(cfg *config.GameplayConfig) {
			cfg.DribbleAndShot.BallRadius *= 2.4
			cfg.DribbleAndShot.MinShotSpeed *= 0.7
			cfg.DribbleAndShot.MaxShotSpeed *= 0.7
			cfg.DribbleAndShot.PassSpeed *= 0.7
			cfg.DribbleAndShot.MegaShotSpeed *= 0.7
			cfg.DribbleAndShot.BallGroundBounce = 0.9
			cfg.Pitch.WallBounce = 1.15
		},
	},
	MutatorBlitzChaos: {
		meta: config.MutatorMeta{
			ID:              MutatorBlitzChaos,
			Name:            "Blitz Chaos",
			Description:     "Friendly fire ON, 2x Spear Dive distance, rapid shoves.",
			HeadScale:       1.0,
			AudioPitchScale: 1.0,
		},
		apply: func(cfg *config.GameplayConfig) {
			cfg.Match.FriendlyFireInPlay = true
			cfg.Shove.DiveDurationSec *= 2.0
			cfg.Shove.CooldownSec *= 0.2
			cfg.Shove.DiveTurboCost *= 0.5
		},
	},
}

// MutatorIDs returns a copy of all valid mutator IDs in canonical order.
func MutatorIDs() []string {
	out := make([]string, len(mutatorOrder))
	copy(out, mutatorOrder)
	return out
}

// IsValidMutator reports whether id is a recognized mutator identifier.
func IsValidMutator(id string) bool {
	_, ok := mutators[id]
	return ok
}

// ApplyMutator returns a cloned copy of base with the named mutator overrides applied.
// Unknown IDs fall back to "classic".
func ApplyMutator(base config.GameplayConfig, id string) config.GameplayConfig {
	def, ok := mutators[id]
	if !ok {
		def = mutators[MutatorClassic]
	}
	cfg := base.Clone()
	cfg.Mutator = def.meta
	def.apply(&cfg)
	return cfg
}

// RandomMutator selects a random mutator ID, avoiding excludeID when possible.
func RandomMutator(excludeID string) string {
	pool := make([]string, 0, len(mutatorOrder))
	for _, id := range mutatorOrder {
		if id != excludeID {
			pool = append(pool, id)
		}
	}
	if len(pool) == 0 {
		return MutatorClassic
	}
	return pool[rand.IntN(len(pool))]
}
