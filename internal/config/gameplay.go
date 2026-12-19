package config

import (
	"encoding/json"
	"fmt"
	"math"
	"os"
	"strings"
)

// MatchConfig controls match clock, phases, and rule toggles.
type MatchConfig struct {
	DurationSeconds         float64 `json:"durationSeconds"`
	GoalCelebrationSeconds  float64 `json:"goalCelebrationSeconds"`
	KickoffCountdownSeconds float64 `json:"kickoffCountdownSeconds"`
	SuddenDeathEnabled      bool    `json:"suddenDeathEnabled"`
	OnFireStreakRequired    int     `json:"onFireStreakRequired"`
	BossModeAutoEnable2v1   bool    `json:"bossModeAutoEnable2v1"`
	LateHitsEnabled         bool    `json:"lateHitsEnabled"`
	FriendlyFireInPlay      bool    `json:"friendlyFireInPlay"`
	FriendlyFirePostGoal    bool    `json:"friendlyFirePostGoal"`
}

// PitchConfig controls arena dimensions, goals, and wall restitution.
type PitchConfig struct {
	HalfLength    float64 `json:"halfLength"`
	HalfWidth     float64 `json:"halfWidth"`
	CornerBevel   float64 `json:"cornerBevel"`
	GoalHalfWidth float64 `json:"goalHalfWidth"`
	GoalHeight    float64 `json:"goalHeight"`
	GoalDepth     float64 `json:"goalDepth"`
	WallBounce    float64 `json:"wallBounce"`
}

// PlayerConfig controls player collider, movement, jump/ragdoll physics, and turbo stamina.
type PlayerConfig struct {
	Radius             float64 `json:"radius"`
	RunSpeed           float64 `json:"runSpeed"`
	TurboSpeed         float64 `json:"turboSpeed"`
	Accel              float64 `json:"accel"`
	Friction           float64 `json:"friction"`
	TurboMax           float64 `json:"turboMax"`
	TurboDrainPerSec   float64 `json:"turboDrainPerSec"`
	TurboRegenPerSec   float64 `json:"turboRegenPerSec"`
	TurboRegenDelaySec float64 `json:"turboRegenDelaySec"`
	JumpVel            float64 `json:"jumpVel"`
	Gravity            float64 `json:"gravity"`
	RagdollBounce      float64 `json:"ragdollBounce"`
	ManualRagdollSec   float64 `json:"manualRagdollSec"`
}

// BossModeConfig controls 2v1 solo boss player multipliers.
type BossModeConfig struct {
	Scale                    float64 `json:"scale"`
	TurboRegenMultiplier     float64 `json:"turboRegenMultiplier"`
	ShoveKnockbackMultiplier float64 `json:"shoveKnockbackMultiplier"`
	StunDurationMultiplier   float64 `json:"stunDurationMultiplier"`
}

// DribbleAndShotConfig controls ball physics, dribbling, shooting, and super gain.
type DribbleAndShotConfig struct {
	BallRadius          float64 `json:"ballRadius"`
	BallGravity         float64 `json:"ballGravity"`
	BallGroundBounce    float64 `json:"ballGroundBounce"`
	DribbleSnapRadius   float64 `json:"dribbleSnapRadius"`
	DribbleOffset       float64 `json:"dribbleOffset"`
	KickReachRadius     float64 `json:"kickReachRadius"`
	StealImmunitySec    float64 `json:"stealImmunitySec"`
	MinShotSpeed        float64 `json:"minShotSpeed"`
	MaxShotSpeed        float64 `json:"maxShotSpeed"`
	ShotChargeTimeSec   float64 `json:"shotChargeTimeSec"`
	AwfulEarlyEnd       float64 `json:"awfulEarlyEnd"`
	GreenZoneStart      float64 `json:"greenZoneStart"`
	GreenZoneEnd        float64 `json:"greenZoneEnd"`
	GreenPowerBonus     float64 `json:"greenPowerBonus"`
	GreenCurveBonus     float64 `json:"greenCurveBonus"`
	OverchargeThreshold float64 `json:"overchargeThreshold"`
	YellowPowerMult     float64 `json:"yellowPowerMult"`
	YellowCurveMult     float64 `json:"yellowCurveMult"`
	YellowScatterMeters float64 `json:"yellowScatterMeters"`
	CurlerSpin          float64 `json:"curlerSpin"`
	TrivelaSpin         float64 `json:"trivelaSpin"`
	CurveSpinStrength   float64 `json:"curveSpinStrength"`
	ChipArcVel          float64 `json:"chipArcVel"`
	ChipSpeedMult       float64 `json:"chipSpeedMult"`
	LobSpeedMult        float64 `json:"lobSpeedMult"`
	LobMinUpVel         float64 `json:"lobMinUpVel"`
	GoalAimSweepSpeed   float64 `json:"goalAimSweepSpeed"`
	PassSpeed           float64 `json:"passSpeed"`
	MegaShotSpeed       float64 `json:"megaShotSpeed"`
	SuperGainOnShove    float64 `json:"superGainOnShove"`
	SuperGainOnPass     float64 `json:"superGainOnPass"`
	SuperGainOnGoal     float64 `json:"superGainOnGoal"`
}

// ShoveConfig controls quick shove, Blitz Spear Dive, and Human Bowling mechanics.
type ShoveConfig struct {
	Range                float64 `json:"range"`
	ConeHalfAngleDeg     float64 `json:"coneHalfAngleDeg"`
	LungeSpeed           float64 `json:"lungeSpeed"`
	KnockbackSpeed       float64 `json:"knockbackSpeed"`
	StunDurationSec      float64 `json:"stunDurationSec"`
	CooldownSec          float64 `json:"cooldownSec"`
	BallPopUpVel         float64 `json:"ballPopUpVel"`
	DiveTurboCost        float64 `json:"diveTurboCost"`
	DiveSpeed            float64 `json:"diveSpeed"`
	DiveDurationSec      float64 `json:"diveDurationSec"`
	DiveKnockbackSpeed   float64 `json:"diveKnockbackSpeed"`
	DiveStunDurationSec  float64 `json:"diveStunDurationSec"`
	DiveWhiffRecoverySec float64 `json:"diveWhiffRecoverySec"`
	BowlingMinSpeed      float64 `json:"bowlingMinSpeed"`
	BowlingTransferRatio float64 `json:"bowlingTransferRatio"`
}

// GoalieConfig controls AI goalie movement, stamina, stun, and Keeper Rage.
type GoalieConfig struct {
	Radius             float64 `json:"radius"`
	MoveSpeed          float64 `json:"moveSpeed"`
	MaxStamina         float64 `json:"maxStamina"`
	StaminaRegenPerSec float64 `json:"staminaRegenPerSec"`
	NormalShotDamage   float64 `json:"normalShotDamage"`
	OnFireShotDamage   float64 `json:"onFireShotDamage"`
	ShoveDamage        float64 `json:"shoveDamage"`
	DiveInstantStun    bool    `json:"diveInstantStun"`
	StunDurationSec    float64 `json:"stunDurationSec"`
	RageDurationSec    float64 `json:"rageDurationSec"`
	RageTriggerRadius  float64 `json:"rageTriggerRadius"`
	RageKnockbackSpeed float64 `json:"rageKnockbackSpeed"`
	ReachHeight        float64 `json:"reachHeight"`
	CentralReachHeight float64 `json:"centralReachHeight"`
	DiveReachHeight    float64 `json:"diveReachHeight"`
	ReactionDelaySec   float64 `json:"reactionDelaySec"`
	Accel              float64 `json:"accel"`
	RushOutDist        float64 `json:"rushOutDist"`
	DiveSpeed          float64 `json:"diveSpeed"`
	DiveRecoverySec    float64 `json:"diveRecoverySec"`
}

// SkillsConfig controls offensive and defensive skill moves (juke, rainbow flick, slide tackle, jockey).
type SkillsConfig struct {
	JukeSpeed              float64 `json:"jukeSpeed"`
	JukeDurationSec        float64 `json:"jukeDurationSec"`
	JukeTurboCost          float64 `json:"jukeTurboCost"`
	JukeCooldownSec        float64 `json:"jukeCooldownSec"`
	AnkleBreakerRadius     float64 `json:"ankleBreakerRadius"`
	AnkleBreakerSuperGain  float64 `json:"ankleBreakerSuperGain"`
	FlickUpVel             float64 `json:"flickUpVel"`
	FlickForwardSpeed      float64 `json:"flickForwardSpeed"`
	FlickHurdleDurationSec float64 `json:"flickHurdleDurationSec"`
	FlickTurboCost         float64 `json:"flickTurboCost"`
	FlickCooldownSec       float64 `json:"flickCooldownSec"`
	SlideSpeed             float64 `json:"slideSpeed"`
	SlideDurationSec       float64 `json:"slideDurationSec"`
	SlideRecoverySec       float64 `json:"slideRecoverySec"`
	SlideTurboCost         float64 `json:"slideTurboCost"`
	SlideCooldownSec       float64 `json:"slideCooldownSec"`
	SlideTripStunSec       float64 `json:"slideTripStunSec"`
	JockeySpeedMult        float64 `json:"jockeySpeedMult"`
	JockeyInterceptRadius  float64 `json:"jockeyInterceptRadius"`
	JockeySuperGain        float64 `json:"jockeySuperGain"`
}

// StyleConfig controls arena/team colors and comic taunt callouts.
type StyleConfig struct {
	ArenaFloorHex  string   `json:"arenaFloorHex"`
	ArenaStripeHex string   `json:"arenaStripeHex"`
	TeamRedHex     string   `json:"teamRedHex"`
	TeamBlueHex    string   `json:"teamBlueHex"`
	TauntPhrases   []string `json:"tauntPhrases"`
}

// MutatorMeta describes active mutator visual/audio metadata.
type MutatorMeta struct {
	ID              string  `json:"id"`
	Name            string  `json:"name"`
	Description     string  `json:"description"`
	HeadScale       float64 `json:"headScale"`
	AudioPitchScale float64 `json:"audioPitchScale"`
}

// GameplayConfig is the complete gameplay tuning configuration sent to clients and used by simulation.
type GameplayConfig struct {
	Match          MatchConfig          `json:"match"`
	Pitch          PitchConfig          `json:"pitch"`
	Player         PlayerConfig         `json:"player"`
	BossMode       BossModeConfig       `json:"bossMode"`
	DribbleAndShot DribbleAndShotConfig `json:"dribbleAndShot"`
	Shove          ShoveConfig          `json:"shove"`
	Goalie         GoalieConfig         `json:"goalie"`
	Skills         SkillsConfig         `json:"skills"`
	Style          StyleConfig          `json:"style"`
	Mutator        MutatorMeta          `json:"mutator"`
}

// Default returns the canonical defaults matching config/gameplay.json.
func Default() GameplayConfig {
	return GameplayConfig{
		Match: MatchConfig{
			DurationSeconds:         90,
			GoalCelebrationSeconds:  2.8,
			KickoffCountdownSeconds: 2.0,
			SuddenDeathEnabled:      true,
			OnFireStreakRequired:    2,
			BossModeAutoEnable2v1:   true,
			LateHitsEnabled:         true,
			FriendlyFireInPlay:      false,
			FriendlyFirePostGoal:    true,
		},
		Pitch: PitchConfig{
			HalfLength:    90.0,
			HalfWidth:     56.0,
			CornerBevel:   5.0,
			GoalHalfWidth: 8.0,
			GoalHeight:    6.0,
			GoalDepth:     5.0,
			WallBounce:    0.78,
		},
		Player: PlayerConfig{
			Radius:             0.85,
			RunSpeed:           12.5,
			TurboSpeed:         18.5,
			Accel:              65.0,
			Friction:           0.84,
			TurboMax:           100.0,
			TurboDrainPerSec:   42.0,
			TurboRegenPerSec:   26.0,
			TurboRegenDelaySec: 0.45,
			JumpVel:            11.5,
			Gravity:            28.0,
			RagdollBounce:      0.52,
			ManualRagdollSec:   1.65,
		},
		BossMode: BossModeConfig{
			Scale:                    1.35,
			TurboRegenMultiplier:     1.35,
			ShoveKnockbackMultiplier: 1.25,
			StunDurationMultiplier:   0.7,
		},
		DribbleAndShot: DribbleAndShotConfig{
			BallRadius:          0.34,
			BallGravity:         24.0,
			BallGroundBounce:    0.65,
			DribbleSnapRadius:   1.65,
			DribbleOffset:       1.20,
			KickReachRadius:     2.8,
			StealImmunitySec:    0.45,
			MinShotSpeed:        30.0,
			MaxShotSpeed:        57.0,
			ShotChargeTimeSec:   0.72,
			AwfulEarlyEnd:       0.24,
			GreenZoneStart:      0.64,
			GreenZoneEnd:        0.88,
			GreenPowerBonus:     1.22,
			GreenCurveBonus:     1.30,
			OverchargeThreshold: 0.94,
			YellowPowerMult:     0.82,
			YellowCurveMult:     0.62,
			YellowScatterMeters: 1.25,
			CurlerSpin:          10.5,
			TrivelaSpin:         12.5,
			CurveSpinStrength:   22.5,
			ChipArcVel:          14.2,
			ChipSpeedMult:       0.56,
			LobSpeedMult:        0.65,
			LobMinUpVel:         11.5,
			GoalAimSweepSpeed:   2.4,
			PassSpeed:           38.0,
			MegaShotSpeed:       78.0,
			SuperGainOnShove:    25.0,
			SuperGainOnPass:     15.0,
			SuperGainOnGoal:     30.0,
		},
		Shove: ShoveConfig{
			Range:                2.6,
			ConeHalfAngleDeg:     55.0,
			LungeSpeed:           18.0,
			KnockbackSpeed:       22.0,
			StunDurationSec:      1.35,
			CooldownSec:          0.75,
			BallPopUpVel:         6.5,
			DiveTurboCost:        25.0,
			DiveSpeed:            25.0,
			DiveDurationSec:      0.32,
			DiveKnockbackSpeed:   30.0,
			DiveStunDurationSec:  1.85,
			DiveWhiffRecoverySec: 0.55,
			BowlingMinSpeed:      12.0,
			BowlingTransferRatio: 0.75,
		},
		Goalie: GoalieConfig{
			Radius:             1.35,
			MoveSpeed:          11.5,
			MaxStamina:         100.0,
			StaminaRegenPerSec: 8.0,
			NormalShotDamage:   35.0,
			OnFireShotDamage:   70.0,
			ShoveDamage:        60.0,
			DiveInstantStun:    true,
			StunDurationSec:    2.5,
			RageDurationSec:    3.5,
			RageTriggerRadius:  2.2,
			RageKnockbackSpeed: 32.0,
			ReachHeight:        3.4,
			CentralReachHeight: 4.5,
			DiveReachHeight:    4.0,
			ReactionDelaySec:   0.14,
			Accel:              44.0,
			RushOutDist:        22.0,
			DiveSpeed:          19.0,
			DiveRecoverySec:    0.45,
		},
		Skills: SkillsConfig{
			JukeSpeed:              18.0,
			JukeDurationSec:        0.22,
			JukeTurboCost:          15.0,
			JukeCooldownSec:        0.9,
			AnkleBreakerRadius:     3.0,
			AnkleBreakerSuperGain:  20.0,
			FlickUpVel:             11.8,
			FlickForwardSpeed:      15.5,
			FlickHurdleDurationSec: 0.38,
			FlickTurboCost:         15.0,
			FlickCooldownSec:       1.2,
			SlideSpeed:             16.5,
			SlideDurationSec:       0.24,
			SlideRecoverySec:       0.32,
			SlideTurboCost:         15.0,
			SlideCooldownSec:       1.1,
			SlideTripStunSec:       2.1,
			JockeySpeedMult:        0.74,
			JockeyInterceptRadius:  1.85,
			JockeySuperGain:        20.0,
		},
		Style: StyleConfig{
			ArenaFloorHex:  "#2e8b57",
			ArenaStripeHex: "#267849",
			TeamRedHex:     "#ff3b30",
			TeamBlueHex:    "#007aff",
			TauntPhrases:   []string{"COOKED!", "BONK!", "TOO EASY!", "MY BAD!", "YEET!", "STAY DOWN!"},
		},
		Mutator: MutatorMeta{
			ID:              "classic",
			Name:            "Classic Cage",
			Description:     "Standard balanced arcade chaos.",
			HeadScale:       1.0,
			AudioPitchScale: 1.0,
		},
	}
}

// Clone returns a deep copy of GameplayConfig so callers can mutate slices safely.
func (c GameplayConfig) Clone() GameplayConfig {
	if c.Style.TauntPhrases != nil {
		phrases := make([]string, len(c.Style.TauntPhrases))
		copy(phrases, c.Style.TauntPhrases)
		c.Style.TauntPhrases = phrases
	}
	return c
}

// Load reads a JSON config file at path, merges it over Default(), validates and clamps
// unsafe values, and returns the resulting GameplayConfig.
func Load(path string) (GameplayConfig, error) {
	data, err := os.ReadFile(path)
	if err != nil {
		return GameplayConfig{}, fmt.Errorf("read gameplay config %q: %w", path, err)
	}

	cfg := Default()
	if err := json.Unmarshal(data, &cfg); err != nil {
		return GameplayConfig{}, fmt.Errorf("parse gameplay config %q: %w", path, err)
	}

	cfg.ValidateAndClamp()
	return cfg, nil
}

// ValidateAndClamp clamps or restores unsafe tuning values to safe simulation bounds.
func (c *GameplayConfig) ValidateAndClamp() {
	def := Default()

	// Match
	c.Match.DurationSeconds = positiveOrDefault(c.Match.DurationSeconds, def.Match.DurationSeconds)
	c.Match.GoalCelebrationSeconds = clampNonNeg(c.Match.GoalCelebrationSeconds, def.Match.GoalCelebrationSeconds)
	c.Match.KickoffCountdownSeconds = clampNonNeg(c.Match.KickoffCountdownSeconds, def.Match.KickoffCountdownSeconds)
	if c.Match.OnFireStreakRequired < 1 {
		c.Match.OnFireStreakRequired = 1
	}

	// Pitch
	c.Pitch.HalfLength = positiveOrDefault(c.Pitch.HalfLength, def.Pitch.HalfLength)
	c.Pitch.HalfWidth = positiveOrDefault(c.Pitch.HalfWidth, def.Pitch.HalfWidth)
	if isInvalidFloat(c.Pitch.CornerBevel) || c.Pitch.CornerBevel < 0 {
		c.Pitch.CornerBevel = 0
	}
	maxBevel := math.Min(c.Pitch.HalfLength, c.Pitch.HalfWidth) * 0.5
	if c.Pitch.CornerBevel > maxBevel {
		c.Pitch.CornerBevel = maxBevel
	}
	c.Pitch.GoalHalfWidth = positiveOrDefault(c.Pitch.GoalHalfWidth, def.Pitch.GoalHalfWidth)
	maxGoalHalf := c.Pitch.HalfWidth - c.Pitch.CornerBevel
	if maxGoalHalf > 0 && c.Pitch.GoalHalfWidth > maxGoalHalf {
		c.Pitch.GoalHalfWidth = maxGoalHalf
	}
	c.Pitch.GoalHeight = positiveOrDefault(c.Pitch.GoalHeight, def.Pitch.GoalHeight)
	c.Pitch.GoalDepth = positiveOrDefault(c.Pitch.GoalDepth, def.Pitch.GoalDepth)
	if isInvalidFloat(c.Pitch.WallBounce) || c.Pitch.WallBounce <= 0 {
		c.Pitch.WallBounce = def.Pitch.WallBounce
	} else if c.Pitch.WallBounce > 2.0 {
		c.Pitch.WallBounce = 2.0
	}

	// Player
	c.Player.Radius = positiveOrDefault(c.Player.Radius, def.Player.Radius)
	c.Player.RunSpeed = positiveOrDefault(c.Player.RunSpeed, def.Player.RunSpeed)
	c.Player.TurboSpeed = positiveOrDefault(c.Player.TurboSpeed, def.Player.TurboSpeed)
	c.Player.Accel = positiveOrDefault(c.Player.Accel, def.Player.Accel)
	if isInvalidFloat(c.Player.Friction) {
		c.Player.Friction = def.Player.Friction
	} else if c.Player.Friction <= 0 {
		c.Player.Friction = 0.05
	} else if c.Player.Friction >= 1.0 {
		c.Player.Friction = 0.99
	}
	c.Player.TurboMax = positiveOrDefault(c.Player.TurboMax, def.Player.TurboMax)
	c.Player.TurboDrainPerSec = clampNonNeg(c.Player.TurboDrainPerSec, def.Player.TurboDrainPerSec)
	c.Player.TurboRegenPerSec = clampNonNeg(c.Player.TurboRegenPerSec, def.Player.TurboRegenPerSec)
	c.Player.TurboRegenDelaySec = clampNonNeg(c.Player.TurboRegenDelaySec, def.Player.TurboRegenDelaySec)
	c.Player.JumpVel = positiveOrDefault(c.Player.JumpVel, def.Player.JumpVel)
	c.Player.Gravity = positiveOrDefault(c.Player.Gravity, def.Player.Gravity)
	if isInvalidFloat(c.Player.RagdollBounce) {
		c.Player.RagdollBounce = def.Player.RagdollBounce
	} else if c.Player.RagdollBounce < 0 {
		c.Player.RagdollBounce = 0
	} else if c.Player.RagdollBounce >= 1.0 {
		c.Player.RagdollBounce = 0.99
	}
	c.Player.ManualRagdollSec = positiveOrDefault(c.Player.ManualRagdollSec, def.Player.ManualRagdollSec)

	// BossMode
	c.BossMode.Scale = positiveOrDefault(c.BossMode.Scale, def.BossMode.Scale)
	c.BossMode.TurboRegenMultiplier = positiveOrDefault(c.BossMode.TurboRegenMultiplier, def.BossMode.TurboRegenMultiplier)
	c.BossMode.ShoveKnockbackMultiplier = positiveOrDefault(c.BossMode.ShoveKnockbackMultiplier, def.BossMode.ShoveKnockbackMultiplier)
	c.BossMode.StunDurationMultiplier = positiveOrDefault(c.BossMode.StunDurationMultiplier, def.BossMode.StunDurationMultiplier)

	// DribbleAndShot
	c.DribbleAndShot.BallRadius = positiveOrDefault(c.DribbleAndShot.BallRadius, def.DribbleAndShot.BallRadius)
	c.DribbleAndShot.BallGravity = positiveOrDefault(c.DribbleAndShot.BallGravity, def.DribbleAndShot.BallGravity)
	if isInvalidFloat(c.DribbleAndShot.BallGroundBounce) {
		c.DribbleAndShot.BallGroundBounce = def.DribbleAndShot.BallGroundBounce
	} else if c.DribbleAndShot.BallGroundBounce < 0 {
		c.DribbleAndShot.BallGroundBounce = 0
	} else if c.DribbleAndShot.BallGroundBounce >= 1.0 {
		c.DribbleAndShot.BallGroundBounce = 0.99
	}
	c.DribbleAndShot.DribbleSnapRadius = positiveOrDefault(c.DribbleAndShot.DribbleSnapRadius, def.DribbleAndShot.DribbleSnapRadius)
	c.DribbleAndShot.DribbleOffset = positiveOrDefault(c.DribbleAndShot.DribbleOffset, def.DribbleAndShot.DribbleOffset)
	c.DribbleAndShot.KickReachRadius = positiveOrDefault(c.DribbleAndShot.KickReachRadius, def.DribbleAndShot.KickReachRadius)
	c.DribbleAndShot.StealImmunitySec = clampNonNeg(c.DribbleAndShot.StealImmunitySec, def.DribbleAndShot.StealImmunitySec)
	c.DribbleAndShot.MinShotSpeed = positiveOrDefault(c.DribbleAndShot.MinShotSpeed, def.DribbleAndShot.MinShotSpeed)
	c.DribbleAndShot.MaxShotSpeed = positiveOrDefault(c.DribbleAndShot.MaxShotSpeed, def.DribbleAndShot.MaxShotSpeed)
	if c.DribbleAndShot.MaxShotSpeed < c.DribbleAndShot.MinShotSpeed {
		c.DribbleAndShot.MaxShotSpeed = c.DribbleAndShot.MinShotSpeed
	}
	c.DribbleAndShot.ShotChargeTimeSec = positiveOrDefault(c.DribbleAndShot.ShotChargeTimeSec, def.DribbleAndShot.ShotChargeTimeSec)
	if isInvalidFloat(c.DribbleAndShot.GreenZoneStart) || c.DribbleAndShot.GreenZoneStart <= 0 || c.DribbleAndShot.GreenZoneStart >= 1.0 {
		c.DribbleAndShot.GreenZoneStart = def.DribbleAndShot.GreenZoneStart
	}
	if isInvalidFloat(c.DribbleAndShot.AwfulEarlyEnd) || c.DribbleAndShot.AwfulEarlyEnd <= 0 || c.DribbleAndShot.AwfulEarlyEnd >= 1.0 {
		c.DribbleAndShot.AwfulEarlyEnd = def.DribbleAndShot.AwfulEarlyEnd
	}
	if c.DribbleAndShot.AwfulEarlyEnd > c.DribbleAndShot.GreenZoneStart {
		c.DribbleAndShot.AwfulEarlyEnd = c.DribbleAndShot.GreenZoneStart
	}
	if isInvalidFloat(c.DribbleAndShot.GreenZoneEnd) || c.DribbleAndShot.GreenZoneEnd <= 0 || c.DribbleAndShot.GreenZoneEnd > 1.0 {
		c.DribbleAndShot.GreenZoneEnd = def.DribbleAndShot.GreenZoneEnd
	}
	if c.DribbleAndShot.GreenZoneEnd < c.DribbleAndShot.GreenZoneStart {
		c.DribbleAndShot.GreenZoneEnd = c.DribbleAndShot.GreenZoneStart
	}
	c.DribbleAndShot.GreenPowerBonus = positiveOrDefault(c.DribbleAndShot.GreenPowerBonus, def.DribbleAndShot.GreenPowerBonus)
	c.DribbleAndShot.GreenCurveBonus = positiveOrDefault(c.DribbleAndShot.GreenCurveBonus, def.DribbleAndShot.GreenCurveBonus)
	if isInvalidFloat(c.DribbleAndShot.OverchargeThreshold) || c.DribbleAndShot.OverchargeThreshold <= 0 || c.DribbleAndShot.OverchargeThreshold > 1.0 {
		c.DribbleAndShot.OverchargeThreshold = def.DribbleAndShot.OverchargeThreshold
	}
	if c.DribbleAndShot.OverchargeThreshold < c.DribbleAndShot.GreenZoneEnd {
		c.DribbleAndShot.OverchargeThreshold = c.DribbleAndShot.GreenZoneEnd
	}
	if isInvalidFloat(c.DribbleAndShot.YellowPowerMult) || c.DribbleAndShot.YellowPowerMult <= 0 {
		c.DribbleAndShot.YellowPowerMult = def.DribbleAndShot.YellowPowerMult
	} else if c.DribbleAndShot.YellowPowerMult > 1.2 {
		c.DribbleAndShot.YellowPowerMult = 1.2
	}
	if isInvalidFloat(c.DribbleAndShot.YellowCurveMult) || c.DribbleAndShot.YellowCurveMult < 0 {
		c.DribbleAndShot.YellowCurveMult = def.DribbleAndShot.YellowCurveMult
	} else if c.DribbleAndShot.YellowCurveMult > 1.2 {
		c.DribbleAndShot.YellowCurveMult = 1.2
	}
	if isInvalidFloat(c.DribbleAndShot.YellowScatterMeters) || c.DribbleAndShot.YellowScatterMeters < 0 {
		c.DribbleAndShot.YellowScatterMeters = def.DribbleAndShot.YellowScatterMeters
	} else if c.DribbleAndShot.YellowScatterMeters > 5.0 {
		c.DribbleAndShot.YellowScatterMeters = 5.0
	}
	c.DribbleAndShot.CurlerSpin = clampNonNeg(c.DribbleAndShot.CurlerSpin, def.DribbleAndShot.CurlerSpin)
	c.DribbleAndShot.TrivelaSpin = clampNonNeg(c.DribbleAndShot.TrivelaSpin, def.DribbleAndShot.TrivelaSpin)
	c.DribbleAndShot.CurveSpinStrength = clampNonNeg(c.DribbleAndShot.CurveSpinStrength, def.DribbleAndShot.CurveSpinStrength)
	c.DribbleAndShot.ChipArcVel = positiveOrDefault(c.DribbleAndShot.ChipArcVel, def.DribbleAndShot.ChipArcVel)
	if isInvalidFloat(c.DribbleAndShot.ChipSpeedMult) || c.DribbleAndShot.ChipSpeedMult <= 0 {
		c.DribbleAndShot.ChipSpeedMult = def.DribbleAndShot.ChipSpeedMult
	} else if c.DribbleAndShot.ChipSpeedMult > 1.5 {
		c.DribbleAndShot.ChipSpeedMult = 1.5
	}
	if isInvalidFloat(c.DribbleAndShot.LobSpeedMult) || c.DribbleAndShot.LobSpeedMult <= 0 {
		c.DribbleAndShot.LobSpeedMult = def.DribbleAndShot.LobSpeedMult
	} else if c.DribbleAndShot.LobSpeedMult > 1.5 {
		c.DribbleAndShot.LobSpeedMult = 1.5
	}
	c.DribbleAndShot.LobMinUpVel = positiveOrDefault(c.DribbleAndShot.LobMinUpVel, def.DribbleAndShot.LobMinUpVel)
	c.DribbleAndShot.GoalAimSweepSpeed = positiveOrDefault(c.DribbleAndShot.GoalAimSweepSpeed, def.DribbleAndShot.GoalAimSweepSpeed)
	c.DribbleAndShot.PassSpeed = positiveOrDefault(c.DribbleAndShot.PassSpeed, def.DribbleAndShot.PassSpeed)
	c.DribbleAndShot.MegaShotSpeed = positiveOrDefault(c.DribbleAndShot.MegaShotSpeed, def.DribbleAndShot.MegaShotSpeed)
	c.DribbleAndShot.SuperGainOnShove = clampNonNeg(c.DribbleAndShot.SuperGainOnShove, def.DribbleAndShot.SuperGainOnShove)
	c.DribbleAndShot.SuperGainOnPass = clampNonNeg(c.DribbleAndShot.SuperGainOnPass, def.DribbleAndShot.SuperGainOnPass)
	c.DribbleAndShot.SuperGainOnGoal = clampNonNeg(c.DribbleAndShot.SuperGainOnGoal, def.DribbleAndShot.SuperGainOnGoal)

	// Shove
	c.Shove.Range = positiveOrDefault(c.Shove.Range, def.Shove.Range)
	if isInvalidFloat(c.Shove.ConeHalfAngleDeg) || c.Shove.ConeHalfAngleDeg <= 0 || c.Shove.ConeHalfAngleDeg > 180 {
		c.Shove.ConeHalfAngleDeg = def.Shove.ConeHalfAngleDeg
	}
	c.Shove.LungeSpeed = positiveOrDefault(c.Shove.LungeSpeed, def.Shove.LungeSpeed)
	c.Shove.KnockbackSpeed = positiveOrDefault(c.Shove.KnockbackSpeed, def.Shove.KnockbackSpeed)
	c.Shove.StunDurationSec = positiveOrDefault(c.Shove.StunDurationSec, def.Shove.StunDurationSec)
	c.Shove.CooldownSec = clampNonNeg(c.Shove.CooldownSec, def.Shove.CooldownSec)
	c.Shove.BallPopUpVel = clampNonNeg(c.Shove.BallPopUpVel, def.Shove.BallPopUpVel)
	c.Shove.DiveTurboCost = clampNonNeg(c.Shove.DiveTurboCost, def.Shove.DiveTurboCost)
	c.Shove.DiveSpeed = positiveOrDefault(c.Shove.DiveSpeed, def.Shove.DiveSpeed)
	c.Shove.DiveDurationSec = positiveOrDefault(c.Shove.DiveDurationSec, def.Shove.DiveDurationSec)
	c.Shove.DiveKnockbackSpeed = positiveOrDefault(c.Shove.DiveKnockbackSpeed, def.Shove.DiveKnockbackSpeed)
	c.Shove.DiveStunDurationSec = positiveOrDefault(c.Shove.DiveStunDurationSec, def.Shove.DiveStunDurationSec)
	c.Shove.DiveWhiffRecoverySec = positiveOrDefault(c.Shove.DiveWhiffRecoverySec, def.Shove.DiveWhiffRecoverySec)
	c.Shove.BowlingMinSpeed = positiveOrDefault(c.Shove.BowlingMinSpeed, def.Shove.BowlingMinSpeed)
	if isInvalidFloat(c.Shove.BowlingTransferRatio) || c.Shove.BowlingTransferRatio <= 0 {
		c.Shove.BowlingTransferRatio = def.Shove.BowlingTransferRatio
	} else if c.Shove.BowlingTransferRatio > 1.5 {
		c.Shove.BowlingTransferRatio = 1.5
	}

	// Goalie
	c.Goalie.Radius = positiveOrDefault(c.Goalie.Radius, def.Goalie.Radius)
	c.Goalie.MoveSpeed = positiveOrDefault(c.Goalie.MoveSpeed, def.Goalie.MoveSpeed)
	c.Goalie.MaxStamina = positiveOrDefault(c.Goalie.MaxStamina, def.Goalie.MaxStamina)
	c.Goalie.StaminaRegenPerSec = clampNonNeg(c.Goalie.StaminaRegenPerSec, def.Goalie.StaminaRegenPerSec)
	c.Goalie.NormalShotDamage = clampNonNeg(c.Goalie.NormalShotDamage, def.Goalie.NormalShotDamage)
	c.Goalie.OnFireShotDamage = clampNonNeg(c.Goalie.OnFireShotDamage, def.Goalie.OnFireShotDamage)
	c.Goalie.ShoveDamage = clampNonNeg(c.Goalie.ShoveDamage, def.Goalie.ShoveDamage)
	c.Goalie.StunDurationSec = positiveOrDefault(c.Goalie.StunDurationSec, def.Goalie.StunDurationSec)
	c.Goalie.RageDurationSec = positiveOrDefault(c.Goalie.RageDurationSec, def.Goalie.RageDurationSec)
	c.Goalie.RageTriggerRadius = positiveOrDefault(c.Goalie.RageTriggerRadius, def.Goalie.RageTriggerRadius)
	c.Goalie.RageKnockbackSpeed = positiveOrDefault(c.Goalie.RageKnockbackSpeed, def.Goalie.RageKnockbackSpeed)
	c.Goalie.ReachHeight = positiveOrDefault(c.Goalie.ReachHeight, def.Goalie.ReachHeight)
	c.Goalie.CentralReachHeight = positiveOrDefault(c.Goalie.CentralReachHeight, def.Goalie.CentralReachHeight)
	if c.Goalie.CentralReachHeight < c.Goalie.ReachHeight {
		c.Goalie.CentralReachHeight = c.Goalie.ReachHeight
	}
	c.Goalie.DiveReachHeight = positiveOrDefault(c.Goalie.DiveReachHeight, def.Goalie.DiveReachHeight)
	if c.Goalie.DiveReachHeight < c.Goalie.ReachHeight {
		c.Goalie.DiveReachHeight = c.Goalie.ReachHeight
	}
	c.Goalie.ReactionDelaySec = clampNonNeg(c.Goalie.ReactionDelaySec, def.Goalie.ReactionDelaySec)
	c.Goalie.Accel = positiveOrDefault(c.Goalie.Accel, def.Goalie.Accel)
	c.Goalie.RushOutDist = clampNonNeg(c.Goalie.RushOutDist, def.Goalie.RushOutDist)
	c.Goalie.DiveSpeed = positiveOrDefault(c.Goalie.DiveSpeed, def.Goalie.DiveSpeed)
	c.Goalie.DiveRecoverySec = clampNonNeg(c.Goalie.DiveRecoverySec, def.Goalie.DiveRecoverySec)

	// Skills
	c.Skills.JukeSpeed = positiveOrDefault(c.Skills.JukeSpeed, def.Skills.JukeSpeed)
	c.Skills.JukeDurationSec = positiveOrDefault(c.Skills.JukeDurationSec, def.Skills.JukeDurationSec)
	c.Skills.JukeTurboCost = clampNonNeg(c.Skills.JukeTurboCost, def.Skills.JukeTurboCost)
	c.Skills.JukeCooldownSec = clampNonNeg(c.Skills.JukeCooldownSec, def.Skills.JukeCooldownSec)
	c.Skills.AnkleBreakerRadius = positiveOrDefault(c.Skills.AnkleBreakerRadius, def.Skills.AnkleBreakerRadius)
	c.Skills.AnkleBreakerSuperGain = clampNonNeg(c.Skills.AnkleBreakerSuperGain, def.Skills.AnkleBreakerSuperGain)
	c.Skills.FlickUpVel = positiveOrDefault(c.Skills.FlickUpVel, def.Skills.FlickUpVel)
	c.Skills.FlickForwardSpeed = positiveOrDefault(c.Skills.FlickForwardSpeed, def.Skills.FlickForwardSpeed)
	c.Skills.FlickHurdleDurationSec = positiveOrDefault(c.Skills.FlickHurdleDurationSec, def.Skills.FlickHurdleDurationSec)
	c.Skills.FlickTurboCost = clampNonNeg(c.Skills.FlickTurboCost, def.Skills.FlickTurboCost)
	c.Skills.FlickCooldownSec = clampNonNeg(c.Skills.FlickCooldownSec, def.Skills.FlickCooldownSec)
	c.Skills.SlideSpeed = positiveOrDefault(c.Skills.SlideSpeed, def.Skills.SlideSpeed)
	c.Skills.SlideDurationSec = positiveOrDefault(c.Skills.SlideDurationSec, def.Skills.SlideDurationSec)
	c.Skills.SlideRecoverySec = clampNonNeg(c.Skills.SlideRecoverySec, def.Skills.SlideRecoverySec)
	c.Skills.SlideTurboCost = clampNonNeg(c.Skills.SlideTurboCost, def.Skills.SlideTurboCost)
	c.Skills.SlideCooldownSec = clampNonNeg(c.Skills.SlideCooldownSec, def.Skills.SlideCooldownSec)
	c.Skills.SlideTripStunSec = positiveOrDefault(c.Skills.SlideTripStunSec, def.Skills.SlideTripStunSec)
	if isInvalidFloat(c.Skills.JockeySpeedMult) || c.Skills.JockeySpeedMult <= 0 {
		c.Skills.JockeySpeedMult = def.Skills.JockeySpeedMult
	} else if c.Skills.JockeySpeedMult > 1.5 {
		c.Skills.JockeySpeedMult = 1.5
	}
	c.Skills.JockeyInterceptRadius = positiveOrDefault(c.Skills.JockeyInterceptRadius, def.Skills.JockeyInterceptRadius)
	c.Skills.JockeySuperGain = clampNonNeg(c.Skills.JockeySuperGain, def.Skills.JockeySuperGain)

	// Style
	if strings.TrimSpace(c.Style.ArenaFloorHex) == "" {
		c.Style.ArenaFloorHex = def.Style.ArenaFloorHex
	}
	if strings.TrimSpace(c.Style.ArenaStripeHex) == "" {
		c.Style.ArenaStripeHex = def.Style.ArenaStripeHex
	}
	if strings.TrimSpace(c.Style.TeamRedHex) == "" {
		c.Style.TeamRedHex = def.Style.TeamRedHex
	}
	if strings.TrimSpace(c.Style.TeamBlueHex) == "" {
		c.Style.TeamBlueHex = def.Style.TeamBlueHex
	}
	cleanPhrases := make([]string, 0, len(c.Style.TauntPhrases))
	for _, p := range c.Style.TauntPhrases {
		if trimmed := strings.TrimSpace(p); trimmed != "" {
			cleanPhrases = append(cleanPhrases, trimmed)
		}
	}
	if len(cleanPhrases) == 0 {
		cleanPhrases = append([]string(nil), def.Style.TauntPhrases...)
	}
	c.Style.TauntPhrases = cleanPhrases

	// Mutator
	if strings.TrimSpace(c.Mutator.ID) == "" {
		c.Mutator.ID = def.Mutator.ID
	}
	if strings.TrimSpace(c.Mutator.Name) == "" {
		c.Mutator.Name = def.Mutator.Name
	}
	if strings.TrimSpace(c.Mutator.Description) == "" && c.Mutator.ID == def.Mutator.ID {
		c.Mutator.Description = def.Mutator.Description
	}
	c.Mutator.HeadScale = positiveOrDefault(c.Mutator.HeadScale, def.Mutator.HeadScale)
	c.Mutator.AudioPitchScale = positiveOrDefault(c.Mutator.AudioPitchScale, def.Mutator.AudioPitchScale)
}

func isInvalidFloat(v float64) bool {
	return math.IsNaN(v) || math.IsInf(v, 0)
}

func positiveOrDefault(v, fallback float64) float64 {
	if isInvalidFloat(v) || v <= 0 {
		return fallback
	}
	return v
}

func clampNonNeg(v, fallback float64) float64 {
	if isInvalidFloat(v) {
		return fallback
	}
	if v < 0 {
		return 0
	}
	return v
}
