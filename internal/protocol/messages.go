package protocol

import "fmt"

// WebSocket wire message types.
const (
	// Client -> Server
	TypeJoin        = "join"
	TypeLobbyAction = "lobby_action"
	TypeInput       = "input"

	// Server -> Client
	TypeWelcome   = "welcome"
	TypeRoomState = "room_state"
	TypeSnapshot  = "snapshot"
	TypeEvent     = "event"
	TypeError     = "error"
)

// Room / match phase values.
const (
	PhaseWarmup    = "WARMUP"
	PhaseCountdown = "COUNTDOWN"
	PhasePlaying   = "PLAYING"
	PhaseGoal      = "GOAL"
	PhaseOvertime  = "OVERTIME"
	PhasePostmatch = "POSTMATCH"
)

// Player simulation states.
const (
	StateNormal       = "NORMAL"
	StateDiving       = "DIVING"
	StateStunned      = "STUNNED"
	StateBellyFlop    = "BELLY_FLOP"
	StateJuking       = "JUKING"
	StateHurdling     = "HURDLING"
	StateSliding      = "SLIDING"
	StateSlideRecover = "SLIDE_RECOVER"
	StateJockey       = "JOCKEY"
	StateRagdoll      = "RAGDOLL"
)

// AI goalie simulation states.
const (
	GoalieNormal  = "NORMAL"
	GoalieStunned = "STUNNED"
	GoalieRage    = "RAGE"
)

// Lobby action names.
const (
	ActionTeam            = "team"
	ActionHat             = "hat"
	ActionReady           = "ready"
	ActionMutator         = "mutator"
	ActionMap             = "map"
	ActionBossToggle      = "boss_toggle"
	ActionStart           = "start"
	ActionRematch         = "rematch"
	ActionRouletteRematch = "roulette_rematch"
	ActionAddBot          = "add_bot"
	ActionRemoveBot       = "remove_bot"
)

// Shot type identifiers.
const (
	ShotPower   = "power"
	ShotCurler  = "curler"
	ShotTrivela = "trivela"
	ShotChip    = "chip"
	ShotLob     = "lob"
	ShotMega    = "mega"
)

// Shot timing quality identifiers.
const (
	QualityAwfulEarly = "awful_early"
	QualityEarly      = "early"
	QualityGreen      = "green"
	QualityLateYellow = "late_yellow"
	QualityLate       = "late"
)

// Shot blunder type identifiers.
const (
	BlunderWhiff   = "whiff"
	BlunderShank   = "shank"
	BlunderTrickle = "trickle"
)

// Discrete gameplay event kinds.
const (
	EventShoveHit      = "shove_hit"
	EventDiveWhiff     = "dive_whiff"
	EventBowlingStrike = "bowling_strike"
	EventGoalScored    = "goal_scored"
	EventLateHit       = "late_hit"
	EventGoalieBlasted = "goalie_blasted"
	EventKeeperRevenge = "keeper_revenge"
	EventOnFire        = "on_fire"
	EventMegaShot      = "mega_shot"
	EventPerfectShot   = "perfect_shot"
	EventGoalieSave    = "goalie_save"
	EventTaunt         = "taunt"
	EventMatchEnd      = "match_end"
	EventBossMode      = "boss_mode"
	EventKick          = "kick"
	EventPass          = "pass"
	EventCountdown     = "countdown"
	EventPostHit       = "post_hit"
	EventJuke          = "juke"
	EventAnkleBreaker  = "ankle_breaker"
	EventRainbowFlick  = "rainbow_flick"
	EventSlideTackle   = "slide_tackle"
	EventClutchBlock   = "clutch_block"
	EventIntercept     = "intercept"
	EventShotBlunder   = "shot_blunder"
	EventRagdoll       = "ragdoll"
	EventHeader        = "header"
	EventControlSwitch = "control_switch"
)

var validHats = []string{
	"none",
	"traffic_cone",
	"crown",
	"shark_fin",
	"toaster",
	"top_hat",
	"rubber_duck",
}

var validHatSet = map[string]bool{
	"none":         true,
	"traffic_cone": true,
	"crown":        true,
	"shark_fin":    true,
	"toaster":      true,
	"top_hat":      true,
	"rubber_duck":  true,
}

// ValidHats returns a copy of the supported low-poly hat IDs.
func ValidHats() []string {
	out := make([]string, len(validHats))
	copy(out, validHats)
	return out
}

// IsValidHat reports whether hat is one of the supported hat identifiers.
func IsValidHat(hat string) bool {
	return validHatSet[hat]
}

// IncomingEnvelope peeks the top-level "type" field of any flat wire message.
type IncomingEnvelope struct {
	Type string `json:"type"`
}

// JoinMsg is sent by a client to join or create a room.
// TeamPref uses -1 for auto-assign, 0 for Red, 1 for Blue.
type JoinMsg struct {
	Type     string `json:"type"`
	Code     string `json:"code"`
	Name     string `json:"name"`
	Hat      string `json:"hat"`
	TeamPref int    `json:"teamPref"`
}

// LobbyActionMsg is sent by a client to perform a lobby or rematch action.
type LobbyActionMsg struct {
	Type   string `json:"type"`
	Action string `json:"action"`
	Value  any    `json:"value,omitempty"`
}

// ValueString returns Value as a string when it is a string.
func (m LobbyActionMsg) ValueString() (string, bool) {
	s, ok := m.Value.(string)
	return s, ok
}

// ValueBool returns Value as a bool when it is a bool.
func (m LobbyActionMsg) ValueBool() (bool, bool) {
	b, ok := m.Value.(bool)
	return b, ok
}

// ValueInt returns Value as an int when it is numeric (JSON numbers decode as float64 into any).
func (m LobbyActionMsg) ValueInt() (int, bool) {
	switch v := m.Value.(type) {
	case int:
		return v, true
	case int64:
		return int(v), true
	case float64:
		return int(v), true
	case string:
		var parsed int
		if _, err := fmt.Sscanf(v, "%d", &parsed); err == nil {
			return parsed, true
		}
		return 0, false
	default:
		return 0, false
	}
}

// InputMsg carries a single client simulation tick input frame.
type InputMsg struct {
	Type          string  `json:"type"`
	Seq           uint32  `json:"seq"`
	DX            float64 `json:"dx"`
	DZ            float64 `json:"dz"`
	Turbo         bool    `json:"turbo"`
	ShootPressed  bool    `json:"shootPressed"`
	ShootHeld     bool    `json:"shootHeld"`
	ShootReleased bool    `json:"shootReleased"`
	ChargeTime    float64 `json:"chargeTime"`
	PassPressed   bool    `json:"passPressed"`
	TauntPressed  bool    `json:"tauntPressed"`
	ShotType      string  `json:"shotType,omitempty"`
	AimZ          float64 `json:"aimZ,omitempty"`
	HasAim        bool    `json:"hasAim,omitempty"`
	JukePressed    bool    `json:"jukePressed,omitempty"`
	FlickPressed   bool    `json:"flickPressed,omitempty"`
	SlidePressed   bool    `json:"slidePressed,omitempty"`
	JockeyHeld     bool    `json:"jockeyHeld,omitempty"`
	AimYaw         float64 `json:"aimYaw,omitempty"`
	AimPitch       float64 `json:"aimPitch,omitempty"`
	HasLookAim     bool    `json:"hasLookAim,omitempty"`
	CurveDir       int     `json:"curveDir,omitempty"`
	JumpPressed    bool    `json:"jumpPressed,omitempty"`
	LobPressed     bool    `json:"lobPressed,omitempty"`
	LobHeld        bool    `json:"lobHeld,omitempty"`
	LobReleased    bool    `json:"lobReleased,omitempty"`
	RagdollPressed bool    `json:"ragdollPressed,omitempty"`
	CancelPressed  bool    `json:"cancelPressed,omitempty"`
	SwitchPressed  bool    `json:"switchPressed,omitempty"`
}

// WelcomeMsg confirms room join and assigns the client's player ID.
type WelcomeMsg struct {
	Type     string `json:"type"`
	PlayerID string `json:"playerId"`
	RoomCode string `json:"roomCode"`
}

// ErrorMsg reports a non-fatal protocol or lobby error to a client.
type ErrorMsg struct {
	Type    string `json:"type"`
	Message string `json:"message"`
}

// RoomPlayerInfo describes a player in the room lobby/state broadcast.
type RoomPlayerInfo struct {
	ID     string `json:"id"`
	Name   string `json:"name"`
	Team   int    `json:"team"`
	Hat    string `json:"hat"`
	Ready  bool   `json:"ready"`
	IsBoss bool   `json:"isBoss"`
	IsHost bool   `json:"isHost"`
	IsBot  bool   `json:"isBot,omitempty"`
}

// RoomStateMsg broadcasts room membership, phase, mutator, map selection, and active config.
type RoomStateMsg struct {
	Type        string           `json:"type"`
	Code        string           `json:"code"`
	Phase       string           `json:"phase"`
	Mutator     string           `json:"mutator"`
	BossEnabled bool             `json:"bossEnabled"`
	Players     []RoomPlayerInfo `json:"players"`
	Config      any              `json:"config"`
	MapID       string           `json:"mapId,omitempty"`
	Map         any              `json:"map,omitempty"`
	Maps        any              `json:"maps,omitempty"`
}

// BallSnap represents the ball's state inside a SnapshotMsg.
type BallSnap struct {
	X        float64 `json:"x"`
	Y        float64 `json:"y"`
	Z        float64 `json:"z"`
	VX       float64 `json:"vx"`
	VY       float64 `json:"vy"`
	VZ       float64 `json:"vz"`
	Owner    string  `json:"owner"`
	Mega     bool    `json:"mega"`
	Fire     bool    `json:"fire"`
	Radius   float64 `json:"radius"`
	SpinY    float64 `json:"spinY,omitempty"`
	ShotType string  `json:"shotType,omitempty"`
	Perfect  bool    `json:"perfect,omitempty"`
}

// PlayerSnap represents a player's state inside a SnapshotMsg.
type PlayerSnap struct {
	ID          string  `json:"id"`
	X           float64 `json:"x"`
	Y           float64 `json:"y,omitempty"`
	Z           float64 `json:"z"`
	VX          float64 `json:"vx"`
	VY          float64 `json:"vy,omitempty"`
	VZ          float64 `json:"vz"`
	Rot         float64 `json:"rot"`
	State       string  `json:"state"`
	Turbo       float64 `json:"turbo"`
	Super       float64 `json:"super"`
	Stun        float64 `json:"stun"`
	Fire        bool    `json:"fire"`
	Charge      float64 `json:"charge"`
	Taunt       float64 `json:"taunt"`
	AckSeq      uint32  `json:"ackSeq"`
	AimZ        float64 `json:"aimZ,omitempty"`
	ShotType    string  `json:"shotType,omitempty"`
	Ragdoll     bool    `json:"ragdoll,omitempty"`
	RagdollSpin float64 `json:"ragdollSpin,omitempty"`
	CurveDir    int     `json:"curveDir,omitempty"`
	AimYaw      float64 `json:"aimYaw,omitempty"`
	AimPitch    float64 `json:"aimPitch,omitempty"`
	IsBot       bool    `json:"isBot,omitempty"`
}

// GoalieSnap represents an AI goalie's state inside a SnapshotMsg.
type GoalieSnap struct {
	Team    int     `json:"team"`
	X       float64 `json:"x"`
	Z       float64 `json:"z"`
	VX      float64 `json:"vx"`
	VZ      float64 `json:"vz"`
	State   string  `json:"state"`
	Stamina float64 `json:"stamina"`
	Stun    float64 `json:"stun"`
	Diving  int     `json:"diving,omitempty"`
}

// SnapshotMsg is broadcast at 20 Hz with authoritative entity positions and timers.
type SnapshotMsg struct {
	Type    string       `json:"type"`
	Tick    uint64       `json:"t"`
	Clock   float64      `json:"clock"`
	Score   [2]int       `json:"score"`
	Ball    BallSnap     `json:"ball"`
	Players []PlayerSnap `json:"players"`
	Goalies []GoalieSnap `json:"goalies"`
}

// Award is a post-match superlative badge assigned to a player.
type Award struct {
	PlayerID   string `json:"playerId"`
	PlayerName string `json:"playerName"`
	Team       int    `json:"team"`
	Title      string `json:"title"`
	StatLine   string `json:"statLine"`
}

// EventMsg carries a discrete reliable trigger for client VFX, SFX, and banners.
type EventMsg struct {
	Type       string   `json:"type"`
	Event      string   `json:"event"`
	AttackerID string   `json:"attackerId,omitempty"`
	VictimID   string   `json:"victimId,omitempty"`
	PlayerID   string   `json:"playerId,omitempty"`
	StrikerID  string   `json:"strikerId,omitempty"`
	ScorerID   string   `json:"scorerId,omitempty"`
	Team       *int     `json:"team,omitempty"`
	X          float64  `json:"x,omitempty"`
	Z          float64  `json:"z,omitempty"`
	IsOwnGoal  bool     `json:"isOwnGoal,omitempty"`
	IsMega     bool     `json:"isMega,omitempty"`
	BannerText string   `json:"bannerText,omitempty"`
	Phrase     string   `json:"phrase,omitempty"`
	IsStomp    bool     `json:"isStomp,omitempty"`
	WinnerTeam *int     `json:"winnerTeam,omitempty"`
	Awards     []Award  `json:"awards,omitempty"`
	Countdown  int      `json:"countdown,omitempty"`
	Score      *[2]int  `json:"score,omitempty"`
	ShotType    string   `json:"shotType,omitempty"`
	Quality     string   `json:"quality,omitempty"`
	BlunderType string   `json:"blunderType,omitempty"`
	IsBanger    bool     `json:"isBanger,omitempty"`
	BangerTag  string   `json:"bangerTag,omitempty"`
	ShotDist   float64  `json:"shotDist,omitempty"`
}
