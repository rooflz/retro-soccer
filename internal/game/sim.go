package game

import (
	"fmt"
	"math"
	"math/rand/v2"

	"cage-jam/internal/config"
	"cage-jam/internal/maps"
	"cage-jam/internal/protocol"
)

const (
	defaultGoalDepth         = 3.8
	goalPostRadius        = 0.25
	goalExplosionRadius   = 14.0
	goalShockwaveSpeed    = 24.0
	bangerExplosionRadius = 18.0
	bangerShockwaveSpeed  = 30.0
	goalShockwaveStun     = 0.5
	assistWindowSec       = 4.0
	megaShotMinNormCharge    = 0.70
	oneTimerWindowSec        = 0.45
	selfFlickVolleyWindowSec = 0.85
	trivelaRampTimeSec       = 0.14
	onFireSpeedMult          = 1.20
	onFireShotMult           = 1.25
	playerTurnRateRad        = 14.0
)

var goalBanners = []string{
	"BOOMSHAKALAKA!",
	"COOKED!",
	"CAGE BREAKER!",
	"TOP BINS!",
	"BUCKETS!",
}

// Ball represents the authoritative 2.5D soccer ball state.
type Ball struct {
	X               float64
	Y               float64
	Z               float64
	PrevX           float64
	PrevY           float64
	PrevZ           float64
	VX              float64
	VY              float64
	VZ              float64
	Owner           string
	Mega            bool
	Fire            bool
	Active          bool
	SpinY           float64
	SpinDip         float64
	FlightTime      float64
	ShotType        string
	Perfect         bool
	ShotOriginX     float64
	ShotOriginZ     float64
	ShotIsOneTimer  bool
	WasPerfect      bool
	HitPostAt       float64
	LastPostEventAt float64
	LastPassFromID  string
	LastPassTime    float64
	LastFlickFromID string
	LastFlickTime   float64
	LastTouchID     string
	LastTouchTeam   int
	PrevTouchID     string
	PrevTouchTeam   int
	PrevTouchTime   float64
}

// Player holds the authoritative state and match statistics for one connected player.
type Player struct {
	ID                string
	Name              string
	Team              int
	Hat               string
	Ready             bool
	IsBoss            bool
	IsHost            bool
	X                 float64
	Y                 float64
	Z                 float64
	VX                float64
	VY                float64
	VZ                float64
	Rot               float64 // Facing angle in radians: atan2(dx, dz), so forward is (sin(Rot), cos(Rot)).
	AimYaw            float64
	AimPitch          float64
	CurveDir          int
	Ragdoll           bool
	RagdollSpin       float64
	State             string
	Turbo             float64
	TurboRegenDelay   float64
	Super             float64
	Stun              float64
	OnFire            bool
	Charge            float64
	Charging          bool
	LobCharging       bool
	AimZ              float64
	ShotType          string
	Taunt             float64
	TauntCooldown     float64
	StealImmunity     float64
	PickupCooldown    float64
	ShoveCooldown     float64
	DiveTimer         float64
	DiveDirX          float64
	DiveDirZ          float64
	DiveHitSomething  bool
	SkillTimer        float64
	JukeCooldown      float64
	FlickCooldown     float64
	SlideCooldown     float64
	SkillDirX         float64
	SkillDirZ         float64
	SlideHitSomething bool
	AnkleBreakTriggered bool
	BowlingActive       bool
	BowlingAttackerID   string
	BowlingHitIDs       map[string]bool

	// Player AI / control-switch metadata.
	IsBot                 bool
	BotChargeTarget       float64
	BotActionCooldown     float64
	PendingSwitchTargetID string

	LastInput                protocol.InputMsg
	HasPendingShootPressed   bool
	HasPendingShootReleased  bool
	HasPendingPassPressed    bool
	HasPendingTauntPressed   bool
	HasPendingJukePressed    bool
	HasPendingFlickPressed   bool
	HasPendingSlidePressed   bool
	HasPendingJumpPressed    bool
	HasPendingLobPressed     bool
	HasPendingLobReleased    bool
	HasPendingRagdollPressed bool
	HasPendingCancelPressed  bool
	HasPendingSwitchPressed  bool
	AckSeq                   uint32

	Stats PlayerStats
}

// Sim runs the deterministic 3D arcade soccer simulation without timers or goroutines.
type Sim struct {
	Cfg               config.GameplayConfig
	ActiveMap         maps.MapDef
	Phase             string
	Tick              uint64
	SimTime           float64
	Clock             float64
	PhaseTimer        float64
	LastCountdownSent int
	PendingMatchEnd   bool
	Score             [2]int
	StreakPlayerID    string
	StreakTeam        int
	StreakCount       int

	Ball       Ball
	Players    []*Player
	playerByID map[string]*Player
	Goalies    [2]*Goalie

	EmitEvent              func(protocol.EventMsg)
	OnPhaseChange          func()
	OnRequestControlSwitch func(fromPlayerID, toBotID string)
}

// NewSim constructs a new simulation initialized in WARMUP phase.
func NewSim(cfg config.GameplayConfig) *Sim {
	s := &Sim{
		Cfg:               cfg.Clone(),
		ActiveMap:         maps.DefaultStadium(),
		Phase:             protocol.PhaseWarmup,
		Clock:             cfg.Match.DurationSeconds,
		LastCountdownSent: -1,
		StreakTeam:        -1,
		Players:           make([]*Player, 0, 8),
		playerByID:        make(map[string]*Player, 8),
	}
	s.resetGoalies()
	s.ResetBallToCenter()
	return s
}

// SetMap assigns the active map definition (obstacles, spawns, metadata) for the simulation.
func (s *Sim) SetMap(m maps.MapDef) {
	m.ValidateAndClamp()
	s.ActiveMap = m.Clone()
}

func (s *Sim) goalDepth() float64 {
	if s.Cfg.Pitch.GoalDepth > 0 {
		return s.Cfg.Pitch.GoalDepth
	}
	return defaultGoalDepth
}

func (s *Sim) spawnPosFor(team, idx int) (x, z, rot float64) {
	rot = math.Pi / 2
	spawns := s.ActiveMap.SpawnPoints.Team0
	sign := -1.0
	if team == 1 {
		rot = -math.Pi / 2
		spawns = s.ActiveMap.SpawnPoints.Team1
		sign = 1.0
	}
	if idx >= 0 && idx < len(spawns) {
		x, z = spawns[idx][0], spawns[idx][1]
	} else {
		row := idx / 2
		col := idx % 2
		x = sign * (18.0 + float64(row)*14.0)
		if col == 0 {
			z = -7.0 * float64(row+1)
		} else {
			z = 7.0 * float64(row+1)
		}
	}
	maxX := math.Max(1.0, s.Cfg.Pitch.HalfLength-1.5)
	maxZ := math.Max(1.0, s.Cfg.Pitch.HalfWidth-1.5)
	x = clampFloat(x, -maxX, maxX)
	z = clampFloat(z, -maxZ, maxZ)
	return x, z, rot
}

// AddPlayer adds a player to the simulation and positions them at their team's spawn point.
func (s *Sim) AddPlayer(id, name string, team int, hat string) *Player {
	if team != 0 && team != 1 {
		team = 0
	}
	sameTeamCount := 0
	for _, existing := range s.Players {
		if existing.Team == team {
			sameTeamCount++
		}
	}
	x, z, rot := s.spawnPosFor(team, sameTeamCount)

	p := &Player{
		ID:            id,
		Name:          name,
		Team:          team,
		Hat:           hat,
		X:             x,
		Y:             0,
		Z:             z,
		Rot:           rot,
		AimYaw:        rot,
		AimPitch:      0,
		State:         protocol.StateNormal,
		Turbo:         s.Cfg.Player.TurboMax,
		BowlingHitIDs: make(map[string]bool),
	}
	s.Players = append(s.Players, p)
	s.playerByID[id] = p
	return p
}

// RemovePlayer deletes a player from the simulation and releases ball ownership if held.
func (s *Sim) RemovePlayer(id string) {
	if s.Ball.Owner == id {
		s.Ball.Owner = ""
	}
	delete(s.playerByID, id)
	for i, p := range s.Players {
		if p.ID == id {
			s.Players = append(s.Players[:i], s.Players[i+1:]...)
			break
		}
	}
}

// SetInput sanitizes and stores a player's latest input while latching edge-triggered actions.
func (s *Sim) SetInput(playerID string, msg protocol.InputMsg) {
	p, ok := s.playerByID[playerID]
	if !ok {
		return
	}
	dx := sanitizeFloat(msg.DX)
	dz := sanitizeFloat(msg.DZ)
	mag := math.Hypot(dx, dz)
	if mag > 1.0 {
		dx /= mag
		dz /= mag
	}
	msg.DX = dx
	msg.DZ = dz
	msg.ChargeTime = clampFloat(sanitizeFloat(msg.ChargeTime), 0, s.Cfg.DribbleAndShot.ShotChargeTimeSec)
	msg.AimZ = clampFloat(sanitizeFloat(msg.AimZ), -1.25, 1.25)
	msg.AimYaw = sanitizeFloat(msg.AimYaw)
	msg.AimPitch = clampFloat(sanitizeFloat(msg.AimPitch), -0.35, 0.55)
	msg.CurveDir = clampInt(msg.CurveDir, -5, 5)
	msg.ShotType = normalizeShotType(msg.ShotType)

	if msg.HasLookAim {
		p.AimYaw = msg.AimYaw
		p.AimPitch = msg.AimPitch
	}
	p.CurveDir = msg.CurveDir

	if msg.ShootPressed {
		p.HasPendingShootPressed = true
	}
	if msg.ShootReleased {
		p.HasPendingShootReleased = true
	}
	if msg.PassPressed {
		p.HasPendingPassPressed = true
	}
	if msg.TauntPressed {
		p.HasPendingTauntPressed = true
	}
	if msg.JukePressed {
		p.HasPendingJukePressed = true
	}
	if msg.FlickPressed {
		p.HasPendingFlickPressed = true
	}
	if msg.SlidePressed {
		p.HasPendingSlidePressed = true
	}
	if msg.JumpPressed {
		p.HasPendingJumpPressed = true
	}
	if msg.LobPressed {
		p.HasPendingLobPressed = true
	}
	if msg.LobReleased {
		p.HasPendingLobReleased = true
	}
	if msg.RagdollPressed {
		p.HasPendingRagdollPressed = true
	}
	if msg.CancelPressed {
		p.HasPendingCancelPressed = true
	}
	if msg.SwitchPressed {
		p.HasPendingSwitchPressed = true
	}

	p.LastInput = msg
	p.AckSeq = msg.Seq
}

// ResetBallToCenter places a fresh active ball at midfield.
func (s *Sim) ResetBallToCenter() {
	y := s.Cfg.DribbleAndShot.BallRadius
	s.Ball = Ball{
		X:             0,
		Y:             y,
		Z:             0,
		PrevX:         0,
		PrevY:         y,
		PrevZ:         0,
		Active:        true,
		LastTouchTeam: -1,
		PrevTouchTeam: -1,
	}
}

// ResetForKickoff places all players, goalies, and the ball at kickoff spots while preserving score/stats.
func (s *Sim) ResetForKickoff() {
	var teamPlayers [2][]*Player
	for _, p := range s.Players {
		teamPlayers[p.Team] = append(teamPlayers[p.Team], p)
	}
	for team := 0; team < 2; team++ {
		list := teamPlayers[team]
		for i, p := range list {
			x, z, rot := s.spawnPosFor(team, i)
			p.X = x
			p.Y = 0
			p.Z = z
			p.VX = 0
			p.VY = 0
			p.VZ = 0
			p.Rot = rot
			p.AimYaw = rot
			p.AimPitch = 0
			p.CurveDir = 0
			p.Ragdoll = false
			p.RagdollSpin = 0
			p.State = protocol.StateNormal
			p.Turbo = s.Cfg.Player.TurboMax
			p.TurboRegenDelay = 0
			p.Stun = 0
			p.Charge = 0
			p.Charging = false
			p.LobCharging = false
			p.AimZ = 0
			p.ShotType = ""
			p.Taunt = 0
			p.StealImmunity = 0
			p.PickupCooldown = 0
			p.ShoveCooldown = 0
			p.DiveTimer = 0
			p.DiveHitSomething = false
			p.SkillTimer = 0
			p.JukeCooldown = 0
			p.FlickCooldown = 0
			p.SlideCooldown = 0
			p.SkillDirX = 0
			p.SkillDirZ = 0
			p.SlideHitSomething = false
			p.AnkleBreakTriggered = false
			p.BowlingActive = false
			p.BowlingAttackerID = ""
			clear(p.BowlingHitIDs)
			p.HasPendingShootPressed = false
			p.HasPendingShootReleased = false
			p.HasPendingPassPressed = false
			p.HasPendingTauntPressed = false
			p.HasPendingJukePressed = false
			p.HasPendingFlickPressed = false
			p.HasPendingSlidePressed = false
			p.HasPendingJumpPressed = false
			p.HasPendingLobPressed = false
			p.HasPendingLobReleased = false
			p.HasPendingRagdollPressed = false
			p.HasPendingCancelPressed = false
			p.HasPendingSwitchPressed = false
			p.BotChargeTarget = 0
			p.BotActionCooldown = 0
			p.PendingSwitchTargetID = ""
		}
	}
	s.resetGoalies()
	s.ResetBallToCenter()
}

// ResetMatch applies cfg, resets scores/stats/streaks, positions entities for kickoff, and starts COUNTDOWN.
func (s *Sim) ResetMatch(cfg config.GameplayConfig) {
	s.Cfg = cfg.Clone()
	s.Score = [2]int{0, 0}
	s.Clock = s.Cfg.Match.DurationSeconds
	s.PendingMatchEnd = false
	s.StreakPlayerID = ""
	s.StreakTeam = -1
	s.StreakCount = 0
	s.LastCountdownSent = -1

	for _, p := range s.Players {
		p.Super = 0
		p.OnFire = false
		p.Stats = PlayerStats{}
		p.TauntCooldown = 0
	}

	s.ResetForKickoff()
	s.Phase = protocol.PhaseCountdown
	s.PhaseTimer = s.Cfg.Match.KickoffCountdownSeconds
}

// Step advances the simulation by a fixed dt (in seconds).
func (s *Sim) Step(dt float64) {
	if dt <= 0 || math.IsNaN(dt) || math.IsInf(dt, 0) {
		return
	}
	s.Tick++
	s.SimTime += dt

	switch s.Phase {
	case protocol.PhaseCountdown:
		s.stepCountdown(dt)
		return
	case protocol.PhasePostmatch:
		s.clearPendingEdges()
		return
	case protocol.PhaseGoal:
		s.stepGoalCelebration(dt)
		return
	case protocol.PhasePlaying:
		s.Clock -= dt
		if s.Clock <= 0 {
			s.Clock = 0
			if s.Score[0] == s.Score[1] && s.Cfg.Match.SuddenDeathEnabled {
				s.Phase = protocol.PhaseOvertime
				s.notifyPhaseChange()
			} else {
				s.finishMatch()
				return
			}
		}
	case protocol.PhaseOvertime, protocol.PhaseWarmup:
		// No clock countdown during overtime or warmup.
	}

	s.updateBots(dt)
	s.updatePlayers(dt)
	s.updateGoalies(dt)
	s.resolvePlayerPairCollisions()
	s.resolveGoaliePlayerCollisions()
	s.updateBall(dt)
	s.resolveGoalieBallCollisions()
	s.checkGoalScored()
	s.clearPendingEdges()
}

// Snapshot builds a protocol SnapshotMsg representing the current authoritative world state.
func (s *Sim) Snapshot() protocol.SnapshotMsg {
	players := make([]protocol.PlayerSnap, len(s.Players))
	for i, p := range s.Players {
		players[i] = protocol.PlayerSnap{
			ID:          p.ID,
			X:           p.X,
			Y:           p.Y,
			Z:           p.Z,
			VX:          p.VX,
			VY:          p.VY,
			VZ:          p.VZ,
			Rot:         p.Rot,
			State:       p.State,
			Turbo:       p.Turbo,
			Super:       p.Super,
			Stun:        p.Stun,
			Fire:        p.OnFire,
			Charge:      p.Charge,
			Taunt:       p.Taunt,
			AckSeq:      p.AckSeq,
			AimZ:        p.AimZ,
			ShotType:    p.ShotType,
			Ragdoll:     p.Ragdoll,
			RagdollSpin: p.RagdollSpin,
			CurveDir:    p.CurveDir,
			AimYaw:      p.AimYaw,
			AimPitch:    p.AimPitch,
			IsBot:       p.IsBot,
		}
	}

	goalies := make([]protocol.GoalieSnap, 2)
	for i := 0; i < 2; i++ {
		g := s.Goalies[i]
		if g == nil {
			continue
		}
		goalies[i] = protocol.GoalieSnap{
			Team:    g.Team,
			X:       g.X,
			Z:       g.Z,
			VX:      g.VX,
			VZ:      g.VZ,
			State:   g.State,
			Stamina: g.Stamina,
			Stun:    g.Stun,
			Diving:  g.Diving,
		}
	}

	return protocol.SnapshotMsg{
		Type:  protocol.TypeSnapshot,
		Tick:  s.Tick,
		Clock: s.Clock,
		Score: s.Score,
		Ball: protocol.BallSnap{
			X:        s.Ball.X,
			Y:        s.Ball.Y,
			Z:        s.Ball.Z,
			VX:       s.Ball.VX,
			VY:       s.Ball.VY,
			VZ:       s.Ball.VZ,
			Owner:    s.Ball.Owner,
			Mega:     s.Ball.Mega,
			Fire:     s.Ball.Fire,
			Radius:   s.Cfg.DribbleAndShot.BallRadius,
			SpinY:    s.Ball.SpinY,
			ShotType: s.Ball.ShotType,
			Perfect:  s.Ball.Perfect,
		},
		Players: players,
		Goalies: goalies,
	}
}

func (s *Sim) stepCountdown(dt float64) {
	// Players remain anchored at kickoff spots, but can turn and taunt.
	for _, p := range s.Players {
		p.VX = 0
		p.VZ = 0
		if p.Taunt > 0 {
			p.Taunt = math.Max(0, p.Taunt-dt)
		}
		if p.TauntCooldown > 0 {
			p.TauntCooldown = math.Max(0, p.TauntCooldown-dt)
		}
		if math.Hypot(p.LastInput.DX, p.LastInput.DZ) > 0.1 {
			targetRot := math.Atan2(p.LastInput.DX, p.LastInput.DZ)
			p.Rot = rotateToward(p.Rot, targetRot, playerTurnRateRad*dt)
		}
		if p.HasPendingTauntPressed {
			s.tryTaunt(p)
		}
	}

	sec := int(math.Ceil(s.PhaseTimer))
	if sec > 0 && sec != s.LastCountdownSent {
		s.LastCountdownSent = sec
		s.emit(protocol.EventMsg{
			Type:       protocol.TypeEvent,
			Event:      protocol.EventCountdown,
			Countdown:  sec,
			BannerText: fmt.Sprintf("%d", sec),
		})
	}

	s.PhaseTimer -= dt
	if s.PhaseTimer <= 0 {
		s.PhaseTimer = 0
		s.emit(protocol.EventMsg{
			Type:       protocol.TypeEvent,
			Event:      protocol.EventCountdown,
			Countdown:  0,
			BannerText: "GO!",
		})
		s.Phase = protocol.PhasePlaying
		s.notifyPhaseChange()
	}
	s.clearPendingEdges()
}

func (s *Sim) stepGoalCelebration(dt float64) {
	// Late Hits window: players, bots, turbo, shoves, dives, bowling, taunts, and goalies stay 100% live.
	s.updateBots(dt)
	s.updatePlayers(dt)
	s.updateGoalies(dt)
	s.resolvePlayerPairCollisions()
	s.resolveGoaliePlayerCollisions()
	s.clearPendingEdges()

	s.PhaseTimer -= dt
	if s.PhaseTimer <= 0 {
		s.PhaseTimer = 0
		if s.PendingMatchEnd {
			s.PendingMatchEnd = false
			s.finishMatch()
			return
		}
		s.ResetForKickoff()
		s.Phase = protocol.PhaseCountdown
		s.PhaseTimer = s.Cfg.Match.KickoffCountdownSeconds
		s.LastCountdownSent = -1
		s.notifyPhaseChange()
	}
}

func (s *Sim) finishMatch() {
	s.Phase = protocol.PhasePostmatch
	s.Ball.Active = false
	s.Ball.Owner = ""

	winnerTeam := -1
	if s.Score[0] > s.Score[1] {
		winnerTeam = 0
	} else if s.Score[1] > s.Score[0] {
		winnerTeam = 1
	}

	candidates := make([]AwardCandidate, len(s.Players))
	for i, p := range s.Players {
		candidates[i] = AwardCandidate{
			PlayerID:   p.ID,
			PlayerName: p.Name,
			Team:       p.Team,
			Stats:      p.Stats,
		}
		p.Ready = false
	}
	awards := ComputeAwards(candidates)

	s.notifyPhaseChange()
	scoreCopy := s.Score
	s.emit(protocol.EventMsg{
		Type:       protocol.TypeEvent,
		Event:      protocol.EventMatchEnd,
		WinnerTeam: &winnerTeam,
		Awards:     awards,
		Score:      &scoreCopy,
	})
}

func (s *Sim) clearPendingEdges() {
	for _, p := range s.Players {
		p.HasPendingShootPressed = false
		p.HasPendingShootReleased = false
		p.HasPendingPassPressed = false
		p.HasPendingTauntPressed = false
		p.HasPendingJukePressed = false
		p.HasPendingFlickPressed = false
		p.HasPendingSlidePressed = false
		p.HasPendingJumpPressed = false
		p.HasPendingLobPressed = false
		p.HasPendingLobReleased = false
		p.HasPendingRagdollPressed = false
		p.HasPendingCancelPressed = false
		p.HasPendingSwitchPressed = false
	}
}

func (s *Sim) updatePlayers(dt float64) {
	for _, p := range s.Players {
		if p.Taunt > 0 {
			p.Taunt = math.Max(0, p.Taunt-dt)
		}
		if p.TauntCooldown > 0 {
			p.TauntCooldown = math.Max(0, p.TauntCooldown-dt)
		}
		if p.StealImmunity > 0 {
			p.StealImmunity = math.Max(0, p.StealImmunity-dt)
		}
		if p.PickupCooldown > 0 {
			p.PickupCooldown = math.Max(0, p.PickupCooldown-dt)
		}
		if p.ShoveCooldown > 0 {
			p.ShoveCooldown = math.Max(0, p.ShoveCooldown-dt)
		}
		if p.JukeCooldown > 0 {
			p.JukeCooldown = math.Max(0, p.JukeCooldown-dt)
		}
		if p.FlickCooldown > 0 {
			p.FlickCooldown = math.Max(0, p.FlickCooldown-dt)
		}
		if p.SlideCooldown > 0 {
			p.SlideCooldown = math.Max(0, p.SlideCooldown-dt)
		}

		if !p.IsBot && p.HasPendingSwitchPressed {
			p.HasPendingSwitchPressed = false
			s.tryManualSwitch(p)
			if p.IsBot {
				continue
			}
		}

		switch p.State {
		case protocol.StateStunned:
			p.Charging = false
			p.LobCharging = false
			p.Charge = 0
			p.AimZ = 0
			p.ShotType = ""
			friction := math.Max(0.92, s.Cfg.Player.Friction)
			damp := math.Pow(friction, dt*30.0)
			p.X += p.VX * dt
			p.Z += p.VZ * dt
			p.VX *= damp
			p.VZ *= damp
			s.clampEntityWalls(p, true)

			if math.Hypot(p.VX, p.VZ) <= s.Cfg.Shove.BowlingMinSpeed {
				p.BowlingActive = false
			}

			p.Stun -= dt
			if p.Stun <= 0 {
				p.Stun = 0
				p.State = protocol.StateNormal
				p.Ragdoll = false
				p.RagdollSpin = 0
				p.BowlingActive = false
				p.BowlingAttackerID = ""
				clear(p.BowlingHitIDs)
			}

		case protocol.StateRagdoll:
			p.Charging = false
			p.LobCharging = false
			p.Charge = 0
			p.AimZ = 0
			p.ShotType = ""
			p.Ragdoll = true
			friction := math.Max(0.92, s.Cfg.Player.Friction)
			damp := math.Pow(friction, dt*30.0)
			p.X += p.VX * dt
			p.Z += p.VZ * dt
			p.VX *= damp
			p.VZ *= damp
			s.clampEntityWalls(p, true)

			if math.Hypot(p.VX, p.VZ) <= s.Cfg.Shove.BowlingMinSpeed {
				p.BowlingActive = false
			}

			p.Stun -= dt
			if p.Stun <= 0 {
				p.Stun = 0
				p.State = protocol.StateNormal
				p.Ragdoll = false
				p.RagdollSpin = 0
				p.BowlingActive = false
				p.BowlingAttackerID = ""
				clear(p.BowlingHitIDs)
			}

		case protocol.StateBellyFlop:
			p.Charging = false
			p.LobCharging = false
			p.Charge = 0
			p.AimZ = 0
			p.ShotType = ""
			friction := math.Max(0.92, s.Cfg.Player.Friction)
			damp := math.Pow(friction, dt*30.0)
			p.X += p.VX * dt
			p.Z += p.VZ * dt
			p.VX *= damp
			p.VZ *= damp
			s.clampEntityWalls(p, true)

			p.Stun -= dt
			if p.Stun <= 0 {
				p.Stun = 0
				p.State = protocol.StateNormal
				p.Ragdoll = false
				p.RagdollSpin = 0
			}

		case protocol.StateDiving:
			p.Charging = false
			p.Charge = 0
			p.AimZ = 0
			p.ShotType = ""
			p.VX = p.DiveDirX * s.Cfg.Shove.DiveSpeed
			p.VZ = p.DiveDirZ * s.Cfg.Shove.DiveSpeed
			p.X += p.VX * dt
			p.Z += p.VZ * dt
			s.clampEntityWalls(p, false)

			if s.checkDiveHits(p) {
				p.DiveHitSomething = true
				p.State = protocol.StateNormal
				p.DiveTimer = 0
				p.VX *= 0.25
				p.VZ *= 0.25
				continue
			}

			p.DiveTimer -= dt
			if p.DiveTimer <= 0 {
				p.DiveTimer = 0
				if !p.DiveHitSomething {
					p.State = protocol.StateBellyFlop
					p.Stun = s.Cfg.Shove.DiveWhiffRecoverySec
					s.launchPlayerRagdoll(p, 4.5, 8.0)
					if s.Phase != protocol.PhaseWarmup {
						p.Stats.DiveWhiffs++
					}
					s.emit(protocol.EventMsg{
						Type:     protocol.TypeEvent,
						Event:    protocol.EventDiveWhiff,
						PlayerID: p.ID,
						X:        p.X,
						Z:        p.Z,
					})
				} else {
					p.State = protocol.StateNormal
				}
			}

		case protocol.StateJuking:
			p.Charging = false
			p.Charge = 0
			p.AimZ = 0
			p.ShotType = ""
			p.VX = p.SkillDirX * s.Cfg.Skills.JukeSpeed
			p.VZ = p.SkillDirZ * s.Cfg.Skills.JukeSpeed
			p.X += p.VX * dt
			p.Z += p.VZ * dt
			s.clampEntityWalls(p, false)
			p.StealImmunity = math.Max(p.StealImmunity, 0.25)
			s.checkAnkleBreaker(p, s.Cfg.Skills.AnkleBreakerRadius, false)

			p.SkillTimer -= dt
			if p.SkillTimer <= 0 {
				p.SkillTimer = 0
				p.State = protocol.StateNormal
			}

		case protocol.StateHurdling:
			p.Charging = false
			p.Charge = 0
			p.AimZ = 0
			p.ShotType = ""
			hurdleSpeed := s.Cfg.Skills.FlickForwardSpeed * 0.92
			p.VX = p.SkillDirX * hurdleSpeed
			p.VZ = p.SkillDirZ * hurdleSpeed
			p.X += p.VX * dt
			p.Z += p.VZ * dt
			s.clampEntityWalls(p, false)
			s.checkAnkleBreaker(p, 2.4, true)

			p.SkillTimer -= dt
			if p.SkillTimer <= 0 {
				p.SkillTimer = 0
				p.State = protocol.StateNormal
			}

		case protocol.StateSliding:
			p.Charging = false
			p.Charge = 0
			p.AimZ = 0
			p.ShotType = ""
			p.VX = p.SkillDirX * s.Cfg.Skills.SlideSpeed
			p.VZ = p.SkillDirZ * s.Cfg.Skills.SlideSpeed
			p.X += p.VX * dt
			p.Z += p.VZ * dt
			s.clampEntityWalls(p, false)

			if s.checkSlideHits(p) {
				p.SlideHitSomething = true
				p.State = protocol.StateNormal
				p.SkillTimer = 0
				p.VX *= 0.35
				p.VZ *= 0.35
				continue
			}

			p.SkillTimer -= dt
			if p.SkillTimer <= 0 {
				p.SkillTimer = 0
				if !p.SlideHitSomething {
					p.State = protocol.StateSlideRecover
					p.Stun = s.Cfg.Skills.SlideRecoverySec
				} else {
					p.State = protocol.StateNormal
				}
			}

		case protocol.StateSlideRecover:
			p.Charging = false
			p.Charge = 0
			p.AimZ = 0
			p.ShotType = ""
			friction := 0.80
			damp := math.Pow(friction, dt*30.0)
			p.X += p.VX * dt
			p.Z += p.VZ * dt
			p.VX *= damp
			p.VZ *= damp
			s.clampEntityWalls(p, false)

			p.Stun -= dt
			if p.Stun <= 0 {
				p.Stun = 0
				p.State = protocol.StateNormal
				p.Ragdoll = false
				p.RagdollSpin = 0
			}

		case protocol.StateJockey:
			s.updateJockeyPlayer(p, dt)

		default: // StateNormal
			p.State = protocol.StateNormal
			p.Ragdoll = false
			p.RagdollSpin = 0
			s.updateNormalPlayer(p, dt)
		}

		// Vertical 3D jump/ragdoll gravity integration and bounce.
		if p.Y > 0 || p.VY != 0 {
			p.VY -= s.Cfg.Player.Gravity * dt
			p.Y += p.VY * dt
			if p.Y < 0 {
				p.Y = 0
				if p.Ragdoll && p.VY < -2.5 {
					p.VY = -p.VY * s.Cfg.Player.RagdollBounce
					p.RagdollSpin *= 0.65
				} else {
					p.VY = 0
				}
			}
		}
	}
}

func (s *Sim) launchPlayerRagdoll(p *Player, launchVY, spin float64) {
	p.Ragdoll = true
	if p.VY < launchVY {
		p.VY = launchVY
	}
	p.RagdollSpin = spin
}

func (s *Sim) triggerManualRagdoll(p *Player) {
	fx, fz := math.Sin(p.Rot), math.Cos(p.Rot)
	if p.LastInput.HasLookAim {
		fx, fz = math.Sin(p.AimYaw), math.Cos(p.AimYaw)
		p.Rot = p.AimYaw
	}
	if s.Ball.Owner == p.ID {
		s.Ball.Owner = ""
		s.Ball.VX = p.VX*0.5 + fx*3.0
		s.Ball.VZ = p.VZ*0.5 + fz*3.0
		s.Ball.VY = 2.0
		s.Ball.Mega = false
		s.Ball.Fire = false
		s.Ball.clearFlightState()
		s.Ball.clearShotMeta()
		p.PickupCooldown = 0.45
	}
	p.State = protocol.StateRagdoll
	p.Ragdoll = true
	p.Stun = s.Cfg.Player.ManualRagdollSec
	p.VY = 7.5
	p.VX += fx * 11.0
	p.VZ += fz * 11.0
	p.RagdollSpin = 14.0
	p.Charging = false
	p.LobCharging = false
	p.Charge = 0
	p.AimZ = 0
	p.ShotType = ""
	p.DiveTimer = 0
	p.DiveHitSomething = false
	p.SkillTimer = 0

	s.emit(protocol.EventMsg{
		Type:     protocol.TypeEvent,
		Event:    protocol.EventRagdoll,
		PlayerID: p.ID,
		X:        p.X,
		Z:        p.Z,
	})
}

func (s *Sim) updateNormalPlayer(p *Player, dt float64) {
	in := p.LastInput
	moveMag := math.Hypot(in.DX, in.DZ)
	ownsBall := s.Ball.Active && s.Ball.Owner == p.ID
	distBallXZ := math.Hypot(s.Ball.X-p.X, s.Ball.Z-p.Z)
	kickReach := s.Cfg.DribbleAndShot.KickReachRadius
	canKickFreeBall := s.Ball.Active && s.Ball.Owner == "" && !p.Ragdoll &&
		distBallXZ <= kickReach && s.Ball.Y <= p.Y+2.4 && p.PickupCooldown <= 0
	canChargeFreeBall := s.Ball.Active && s.Ball.Owner == "" && !p.Ragdoll &&
		distBallXZ <= kickReach+1.2 && s.Ball.Y <= p.Y+3.0 && p.PickupCooldown <= 0

	// Cancel charge (R) immediately with zero blunder.
	if p.HasPendingCancelPressed && (p.Charging || p.LobCharging) {
		p.Charging = false
		p.LobCharging = false
		p.Charge = 0
		p.AimZ = 0
		p.ShotType = ""
		p.HasPendingShootReleased = false
		p.HasPendingLobReleased = false
	}

	// Manual ragdoll flop (G) works both on-ball and off-ball.
	if p.HasPendingRagdollPressed {
		s.triggerManualRagdoll(p)
		return
	}

	// 3D Jump (Space).
	if p.HasPendingJumpPressed && p.Y <= 0.01 {
		p.VY = s.Cfg.Player.JumpVel
	}

	if !ownsBall && !canChargeFreeBall {
		p.Charging = false
		p.LobCharging = false
		p.Charge = 0
		p.AimZ = 0
		p.ShotType = ""
	}
	if !ownsBall {
		if p.HasPendingSlidePressed {
			if p.SlideCooldown <= 0 && s.canAffordTurbo(p, s.Cfg.Skills.SlideTurboCost) {
				s.startSlideTackle(p)
				return
			}
		} else if in.JockeyHeld {
			p.State = protocol.StateJockey
			s.updateJockeyPlayer(p, dt)
			return
		}
	}

	var isChargingLob bool
	var isChargingShot bool
	if ownsBall {
		isChargingLob = !p.HasPendingPassPressed && !p.HasPendingCancelPressed &&
			(p.LobCharging || p.HasPendingLobPressed || in.LobHeld || (p.LobCharging && p.HasPendingLobReleased))
		isChargingShot = !isChargingLob && !p.HasPendingPassPressed && !p.HasPendingCancelPressed &&
			(p.Charging || p.HasPendingShootPressed || in.ShootHeld || p.HasPendingShootReleased)
	} else if canChargeFreeBall {
		isChargingLob = !p.HasPendingPassPressed && !p.HasPendingCancelPressed &&
			(p.LobCharging || p.HasPendingLobPressed || in.LobHeld || (p.LobCharging && p.HasPendingLobReleased))
		// Require ShootHeld (or active charge) for free-ball LMB pre-charging so bare ShootPressed
		// off-ball continues to trigger Blitz Spear Dive / Quick Shove when not holding a volley.
		isChargingShot = !isChargingLob && !p.HasPendingPassPressed && !p.HasPendingCancelPressed &&
			(p.Charging || in.ShootHeld || p.HasPendingShootReleased)
	}

	isCharging := isChargingShot || isChargingLob
	if isChargingLob {
		p.LobCharging = true
		p.Charging = false
		p.ShotType = protocol.ShotLob
	} else if isChargingShot {
		p.Charging = true
		p.LobCharging = false
		if in.ShotType != "" {
			p.ShotType = in.ShotType
		} else if in.Turbo {
			p.ShotType = protocol.ShotCurler
		} else if p.ShotType == "" || p.ShotType == protocol.ShotLob {
			p.ShotType = protocol.ShotPower
		}
		if in.HasAim {
			p.AimZ = clampFloat(in.AimZ, -1.25, 1.25)
		} else {
			p.AimZ = clampFloat(p.AimZ+in.DZ*s.Cfg.DribbleAndShot.GoalAimSweepSpeed*dt, -1.25, 1.25)
		}
	}

	if isCharging && in.HasLookAim {
		p.Rot = rotateToward(p.Rot, p.AimYaw, playerTurnRateRad*dt)
	} else if isCharging && !s.isClearingShot(p) {
		goalX := s.targetGoalX(p.Team)
		targetZ := p.AimZ * math.Max(0.1, s.Cfg.Pitch.GoalHalfWidth-(s.Cfg.DribbleAndShot.BallRadius+goalPostRadius+0.07))
		aimDX := goalX - p.X
		aimDZ := targetZ - p.Z
		if math.Hypot(aimDX, aimDZ) > 1e-4 {
			targetRot := math.Atan2(aimDX, aimDZ)
			p.Rot = rotateToward(p.Rot, targetRot, playerTurnRateRad*dt)
		}
	} else if moveMag > 0.05 {
		targetRot := math.Atan2(in.DX, in.DZ)
		p.Rot = rotateToward(p.Rot, targetRot, playerTurnRateRad*dt)
	}

	usingTurbo := false
	if !isCharging && in.Turbo && moveMag > 0.05 {
		if p.OnFire {
			usingTurbo = true
			p.Turbo = s.Cfg.Player.TurboMax
			if s.Phase == protocol.PhasePlaying || s.Phase == protocol.PhaseOvertime {
				p.Stats.TurboTicks++
			}
		} else if p.Turbo > 0 {
			usingTurbo = true
			p.Turbo = math.Max(0, p.Turbo-s.Cfg.Player.TurboDrainPerSec*dt)
			p.TurboRegenDelay = s.Cfg.Player.TurboRegenDelaySec
			if s.Phase == protocol.PhasePlaying || s.Phase == protocol.PhaseOvertime {
				p.Stats.TurboTicks++
			}
		}
	} else {
		if p.TurboRegenDelay > 0 {
			p.TurboRegenDelay = math.Max(0, p.TurboRegenDelay-dt)
		} else {
			regen := s.Cfg.Player.TurboRegenPerSec
			if p.IsBoss {
				regen *= s.Cfg.BossMode.TurboRegenMultiplier
			}
			p.Turbo = math.Min(s.Cfg.Player.TurboMax, p.Turbo+regen*dt)
		}
	}

	targetSpeed := s.Cfg.Player.RunSpeed
	if isCharging {
		targetSpeed *= 0.82
	} else if usingTurbo {
		targetSpeed = s.Cfg.Player.TurboSpeed
	}
	if p.OnFire {
		targetSpeed *= onFireSpeedMult
	}

	if moveMag > 0.05 {
		tvx := in.DX * targetSpeed
		tvz := in.DZ * targetSpeed
		diffX := tvx - p.VX
		diffZ := tvz - p.VZ
		diffMag := math.Hypot(diffX, diffZ)
		maxDelta := s.Cfg.Player.Accel * dt
		if diffMag <= maxDelta || diffMag < 1e-6 {
			p.VX = tvx
			p.VZ = tvz
		} else {
			p.VX += (diffX / diffMag) * maxDelta
			p.VZ += (diffZ / diffMag) * maxDelta
		}
	} else {
		damp := math.Pow(s.Cfg.Player.Friction, dt*30.0)
		p.VX *= damp
		p.VZ *= damp
		if math.Hypot(p.VX, p.VZ) < 0.05 {
			p.VX = 0
			p.VZ = 0
		}
	}

	p.X += p.VX * dt
	p.Z += p.VZ * dt
	s.clampEntityWalls(p, false)

	// Refresh free-ball reach after movement so running into a volley counts cleanly.
	distBallXZ = math.Hypot(s.Ball.X-p.X, s.Ball.Z-p.Z)
	canKickFreeBall = s.Ball.Active && s.Ball.Owner == "" && !p.Ragdoll &&
		distBallXZ <= kickReach && s.Ball.Y <= p.Y+2.4 && p.PickupCooldown <= 0

	if p.HasPendingTauntPressed {
		s.tryTaunt(p)
	}

	if ownsBall {
		if p.HasPendingJukePressed && p.JukeCooldown <= 0 && s.canAffordTurbo(p, s.Cfg.Skills.JukeTurboCost) {
			s.startQuickJuke(p)
			return
		}
		if p.HasPendingFlickPressed && p.FlickCooldown <= 0 && s.canAffordTurbo(p, s.Cfg.Skills.FlickTurboCost) {
			s.startRainbowFlick(p)
			return
		}
		if p.HasPendingPassPressed {
			s.performPass(p)
			return
		}
	}

	if isChargingLob {
		if p.HasPendingLobPressed {
			p.LobCharging = true
		}
		if in.LobHeld {
			p.LobCharging = true
			p.Charge = math.Min(p.Charge+dt, s.Cfg.DribbleAndShot.ShotChargeTimeSec)
		}
		if p.HasPendingLobReleased {
			if ownsBall || canKickFreeBall {
				s.performLob(p)
			} else {
				p.LobCharging = false
				p.Charge = 0
				p.ShotType = ""
			}
			return
		}
	} else if isChargingShot {
		if p.HasPendingShootPressed {
			p.Charging = true
		}
		if in.ShootHeld {
			p.Charging = true
			p.Charge = math.Min(p.Charge+dt, s.Cfg.DribbleAndShot.ShotChargeTimeSec)
		}
		if p.HasPendingShootReleased {
			if ownsBall || canKickFreeBall {
				s.performShot(p)
			} else {
				p.Charging = false
				p.Charge = 0
				p.AimZ = 0
				p.ShotType = ""
			}
			return
		}
	} else if !ownsBall && !p.HasPendingSlidePressed && !in.JockeyHeld && in.ShotType != protocol.ShotChip && p.HasPendingShootPressed && p.ShoveCooldown <= 0 {
		// Off-ball LMB/ShootPressed triggers Blitz Spear Dive (with Shift + enough turbo) or Quick Shove.
		canDive := in.Turbo && (p.OnFire || p.Turbo >= s.Cfg.Shove.DiveTurboCost)
		if canDive {
			s.startBlitzDive(p)
		} else {
			s.performQuickShove(p)
		}
	}
}

func (s *Sim) updateJockeyPlayer(p *Player, dt float64) {
	in := p.LastInput
	if p.HasPendingRagdollPressed {
		s.triggerManualRagdoll(p)
		return
	}
	if p.HasPendingJumpPressed && p.Y <= 0.01 {
		p.VY = s.Cfg.Player.JumpVel
	}
	ownsBall := s.Ball.Active && s.Ball.Owner == p.ID
	if ownsBall || !in.JockeyHeld {
		p.State = protocol.StateNormal
		s.updateNormalPlayer(p, dt)
		return
	}
	p.Charging = false
	p.LobCharging = false
	p.Charge = 0
	p.AimZ = 0
	p.ShotType = ""

	if p.HasPendingSlidePressed && p.SlideCooldown <= 0 && s.canAffordTurbo(p, s.Cfg.Skills.SlideTurboCost) {
		s.startSlideTackle(p)
		return
	}

	// Regenerate turbo while holding jockey stance.
	if p.TurboRegenDelay > 0 {
		p.TurboRegenDelay = math.Max(0, p.TurboRegenDelay-dt)
	} else {
		regen := s.Cfg.Player.TurboRegenPerSec
		if p.IsBoss {
			regen *= s.Cfg.BossMode.TurboRegenMultiplier
		}
		p.Turbo = math.Min(s.Cfg.Player.TurboMax, p.Turbo+regen*dt)
	}

	moveMag := math.Hypot(in.DX, in.DZ)
	targetSpeed := s.Cfg.Player.RunSpeed * s.Cfg.Skills.JockeySpeedMult
	if p.OnFire {
		targetSpeed *= onFireSpeedMult
	}
	if moveMag > 0.05 {
		tvx := in.DX * targetSpeed
		tvz := in.DZ * targetSpeed
		diffX := tvx - p.VX
		diffZ := tvz - p.VZ
		diffMag := math.Hypot(diffX, diffZ)
		maxDelta := s.Cfg.Player.Accel * 1.8 * dt
		if diffMag <= maxDelta || diffMag < 1e-6 {
			p.VX = tvx
			p.VZ = tvz
		} else {
			p.VX += (diffX / diffMag) * maxDelta
			p.VZ += (diffZ / diffMag) * maxDelta
		}
	} else {
		damp := math.Pow(0.72, dt*30.0)
		p.VX *= damp
		p.VZ *= damp
		if math.Hypot(p.VX, p.VZ) < 0.05 {
			p.VX = 0
			p.VZ = 0
		}
	}

	if s.Ball.Active {
		bdx := s.Ball.X - p.X
		bdz := s.Ball.Z - p.Z
		if math.Hypot(bdx, bdz) > 1e-4 {
			p.Rot = math.Atan2(bdx, bdz)
		}
	}

	p.X += p.VX * dt
	p.Z += p.VZ * dt
	s.clampEntityWalls(p, false)
}

func (s *Sim) startQuickJuke(p *Player) {
	skills := s.Cfg.Skills
	s.spendTurbo(p, skills.JukeTurboCost)

	dirX, dirZ := -math.Cos(p.Rot), math.Sin(p.Rot)
	if (p.Z > 1.0 && dirZ > 0) || (p.Z < -1.0 && dirZ < 0) {
		dirX, dirZ = -dirX, -dirZ
	}
	if mag := math.Hypot(p.LastInput.DX, p.LastInput.DZ); mag > 0.1 {
		dirX = p.LastInput.DX / mag
		dirZ = p.LastInput.DZ / mag
	}
	p.Rot = math.Atan2(dirX, dirZ)
	p.State = protocol.StateJuking
	p.SkillTimer = skills.JukeDurationSec
	p.JukeCooldown = skills.JukeCooldownSec
	p.SkillDirX = dirX
	p.SkillDirZ = dirZ
	p.AnkleBreakTriggered = false
	p.Charging = false
	p.Charge = 0
	p.AimZ = 0
	p.ShotType = ""
	p.StealImmunity = math.Max(p.StealImmunity, 0.25)

	s.emit(protocol.EventMsg{
		Type:     protocol.TypeEvent,
		Event:    protocol.EventJuke,
		PlayerID: p.ID,
		X:        p.X,
		Z:        p.Z,
	})
}

func (s *Sim) startRainbowFlick(p *Player) {
	skills := s.Cfg.Skills
	s.spendTurbo(p, skills.FlickTurboCost)

	dirX, dirZ := math.Sin(p.Rot), math.Cos(p.Rot)
	if mag := math.Hypot(p.LastInput.DX, p.LastInput.DZ); mag > 0.1 {
		dirX = p.LastInput.DX / mag
		dirZ = p.LastInput.DZ / mag
		p.Rot = math.Atan2(dirX, dirZ)
	}
	p.State = protocol.StateHurdling
	p.SkillTimer = skills.FlickHurdleDurationSec
	p.FlickCooldown = skills.FlickCooldownSec
	p.PickupCooldown = 0.22
	p.SkillDirX = dirX
	p.SkillDirZ = dirZ
	p.AnkleBreakTriggered = false
	p.Charging = false
	p.Charge = 0
	p.AimZ = 0
	p.ShotType = ""

	b := &s.Ball
	b.Owner = ""
	b.Mega = false
	b.Fire = p.OnFire
	b.clearFlightState()
	b.clearShotMeta()
	b.VX = dirX * skills.FlickForwardSpeed
	b.VZ = dirZ * skills.FlickForwardSpeed
	b.VY = skills.FlickUpVel
	b.LastPassFromID = p.ID
	b.LastPassTime = s.SimTime
	b.LastFlickFromID = p.ID
	b.LastFlickTime = s.SimTime
	s.recordBallTouch(p.ID, p.Team)

	s.emit(protocol.EventMsg{
		Type:       protocol.TypeEvent,
		Event:      protocol.EventRainbowFlick,
		PlayerID:   p.ID,
		X:          p.X,
		Z:          p.Z,
		BannerText: "RAINBOW FLICK!",
	})
}

func (s *Sim) startSlideTackle(p *Player) {
	skills := s.Cfg.Skills
	s.spendTurbo(p, skills.SlideTurboCost)

	dirX, dirZ := math.Sin(p.Rot), math.Cos(p.Rot)
	if mag := math.Hypot(p.LastInput.DX, p.LastInput.DZ); mag > 0.1 {
		dirX = p.LastInput.DX / mag
		dirZ = p.LastInput.DZ / mag
		p.Rot = math.Atan2(dirX, dirZ)
	}
	p.State = protocol.StateSliding
	p.SkillTimer = skills.SlideDurationSec
	p.SlideCooldown = skills.SlideCooldownSec
	p.SkillDirX = dirX
	p.SkillDirZ = dirZ
	p.SlideHitSomething = false
	p.Charging = false
	p.Charge = 0
	p.AimZ = 0
	p.ShotType = ""

	s.emit(protocol.EventMsg{
		Type:     protocol.TypeEvent,
		Event:    protocol.EventSlideTackle,
		PlayerID: p.ID,
		X:        p.X,
		Z:        p.Z,
	})
}

func (s *Sim) checkAnkleBreaker(attacker *Player, radius float64, hurdleOnly bool) {
	if attacker.AnkleBreakTriggered {
		return
	}
	for _, victim := range s.Players {
		if victim.ID == attacker.ID || victim.Team == attacker.Team {
			continue
		}
		whiffed := false
		if hurdleOnly {
			whiffed = victim.State == protocol.StateSliding || victim.State == protocol.StateDiving
		} else {
			whiffed = victim.State == protocol.StateDiving ||
				victim.State == protocol.StateSliding ||
				victim.State == protocol.StateSlideRecover ||
				victim.ShoveCooldown > s.Cfg.Shove.CooldownSec-0.22
		}
		if !whiffed {
			continue
		}
		if math.Hypot(victim.X-attacker.X, victim.Z-attacker.Z) > radius {
			continue
		}

		attacker.AnkleBreakTriggered = true
		s.addSuper(attacker, s.Cfg.Skills.AnkleBreakerSuperGain)
		if victim.State == protocol.StateSlideRecover {
			victim.Stun += 0.35
		} else if victim.State != protocol.StateStunned && victim.State != protocol.StateBellyFlop {
			victim.State = protocol.StateSlideRecover
			victim.Stun = math.Max(victim.Stun, 0.45)
		}
		victim.Charging = false
		victim.Charge = 0
		victim.AimZ = 0
		victim.ShotType = ""
		victim.DiveTimer = 0
		victim.DiveHitSomething = false
		victim.SkillTimer = 0

		s.emit(protocol.EventMsg{
			Type:       protocol.TypeEvent,
			Event:      protocol.EventAnkleBreaker,
			AttackerID: attacker.ID,
			VictimID:   victim.ID,
			X:          attacker.X,
			Z:          attacker.Z,
			BannerText: "ANKLES BROKEN!",
		})
		return
	}
}

func (s *Sim) checkSlideHits(attacker *Player) bool {
	aRad := s.playerRadius(attacker)

	// 1. Check shot/pass block (CLUTCH BLOCK!).
	b := &s.Ball
	bRad := s.Cfg.DribbleAndShot.BallRadius
	if b.Active && b.Owner == "" && b.Y <= 1.6 && math.Hypot(b.VX, b.VZ) > 10.0 &&
		math.Hypot(b.X-attacker.X, b.Z-attacker.Z) <= aRad+bRad+0.45 {
		outX := 1.0
		if attacker.Team == 1 {
			outX = -1.0
		}
		b.VX *= -0.55
		if b.VX*outX < 6.0 {
			b.VX = outX * math.Max(10.0, math.Abs(b.VX))
		}
		b.VY = 4.5
		b.Mega = false
		b.Fire = false
		b.clearFlightState()
		b.clearShotMeta()
		b.LastPassFromID = ""
		b.LastPassTime = 0
		b.LastFlickFromID = ""
		b.LastFlickTime = 0
		s.recordBallTouch(attacker.ID, attacker.Team)
		s.addSuper(attacker, 20.0)
		attacker.SlideHitSomething = true
		if attacker.PickupCooldown < 0.15 {
			attacker.PickupCooldown = 0.15
		}
		s.emit(protocol.EventMsg{
			Type:       protocol.TypeEvent,
			Event:      protocol.EventClutchBlock,
			PlayerID:   attacker.ID,
			X:          b.X,
			Z:          b.Z,
			BannerText: "CLUTCH BLOCK!",
		})
		return true
	}

	// 2. Check opponent dispossession / trip (respects JUKING i-frames and HURDLING leap immunity).
	for _, victim := range s.Players {
		if !s.canHitPlayer(attacker, victim) {
			continue
		}
		if math.Hypot(victim.X-attacker.X, victim.Z-attacker.Z) > aRad+s.playerRadius(victim)+0.3 {
			continue
		}
		if s.Ball.Owner == victim.ID {
			s.popBallLoose(victim)
			s.Ball.VX = attacker.SkillDirX * 12.0
			s.Ball.VZ = attacker.SkillDirZ * 12.0
			s.Ball.VY = 4.0
			if attacker.PickupCooldown < 0.15 {
				attacker.PickupCooldown = 0.15
			}
		}
		kb := 21.0 * s.bossKnockbackMult(attacker)
		victim.VX = attacker.SkillDirX * kb
		victim.VZ = attacker.SkillDirZ * kb
		victim.State = protocol.StateStunned
		victim.Stun = s.Cfg.Skills.SlideTripStunSec * s.bossStunMult(victim)
		s.launchPlayerRagdoll(victim, 10.5, 18.0)
		victim.Charging = false
		victim.LobCharging = false
		victim.Charge = 0
		victim.AimZ = 0
		victim.ShotType = ""
		victim.DiveTimer = 0
		victim.DiveHitSomething = false
		victim.SkillTimer = 0
		s.activatePlayerBowling(victim, attacker.ID)
		s.addSuper(attacker, 20.0)

		if s.Phase != protocol.PhaseWarmup {
			attacker.Stats.ShovesLanded++
			victim.Stats.TimesFlattened++
		}
		attacker.SlideHitSomething = true

		if s.Phase == protocol.PhaseGoal && s.Cfg.Match.LateHitsEnabled {
			attacker.Stats.LateHits++
			banner := "LATE HIT!"
			if s.Tick%2 == 1 {
				banner = "UNNECESSARY ROUGHNESS!"
			}
			s.emit(protocol.EventMsg{
				Type:       protocol.TypeEvent,
				Event:      protocol.EventLateHit,
				AttackerID: attacker.ID,
				VictimID:   victim.ID,
				X:          victim.X,
				Z:          victim.Z,
				BannerText: banner,
			})
			return true
		}

		s.emit(protocol.EventMsg{
			Type:       protocol.TypeEvent,
			Event:      protocol.EventShoveHit,
			AttackerID: attacker.ID,
			VictimID:   victim.ID,
			X:          victim.X,
			Z:          victim.Z,
		})
		return true
	}

	// 3. Check opposing goalie (respects GoalieRage immunity and skips already-stunned keepers).
	for _, g := range s.Goalies {
		if g == nil || g.Team == attacker.Team || g.State == protocol.GoalieRage || g.State == protocol.GoalieStunned {
			continue
		}
		if math.Hypot(g.X-attacker.X, g.Z-attacker.Z) > aRad+s.Cfg.Goalie.Radius+0.35 {
			continue
		}
		s.addSuper(attacker, s.Cfg.DribbleAndShot.SuperGainOnShove)
		blastX := attacker.SkillDirX * 18.0
		blastZ := attacker.SkillDirZ * 9.0
		if g.Team == 0 && blastX > -12.0 {
			blastX = -18.0
		} else if g.Team == 1 && blastX < 12.0 {
			blastX = 18.0
		}
		s.applyGoalieStun(g, attacker.ID, attacker.Team, blastX, blastZ)
		attacker.SlideHitSomething = true
		return true
	}

	return false
}

func (s *Sim) canAffordTurbo(p *Player, cost float64) bool {
	return p.OnFire || p.Turbo >= cost
}

func (s *Sim) spendTurbo(p *Player, cost float64) {
	if !p.OnFire && cost > 0 {
		p.Turbo = math.Max(0, p.Turbo-cost)
		p.TurboRegenDelay = s.Cfg.Player.TurboRegenDelaySec
	}
}

func (s *Sim) performShot(p *Player) {
	s.executeKick(p, false)
}

func (s *Sim) performLob(p *Player) {
	s.executeKick(p, true)
}

func (s *Sim) executeKick(p *Player, isLob bool) {
	b := &s.Ball
	cfgShot := s.Cfg.DribbleAndShot
	chargeTime := cfgShot.ShotChargeTimeSec
	if chargeTime <= 0 {
		chargeTime = 0.72
	}
	t := clampFloat(p.Charge/chargeTime, 0, 1.0)
	curveT := math.Pow(t, 0.85)
	minSpeed := cfgShot.MinShotSpeed * 0.72

	shotType := normalizeShotType(p.ShotType)
	if isLob {
		shotType = protocol.ShotLob
	} else if shotType == "" {
		shotType = protocol.ShotPower
	}
	aimZ := clampFloat(p.AimZ, -1.25, 1.25)
	useLookAim := p.LastInput.HasLookAim
	pitchLift := clampFloat(p.AimPitch, -0.35, 0.55)
	curveDir := p.CurveDir

	// One-Timer / Volley bonus when shooting within 0.45s of receiving a teammate pass
	// or within 0.85s of a player's own Rainbow Flick while descending.
	isOneTimer := false
	if b.LastPassFromID != "" && b.LastPassFromID != p.ID && (s.SimTime-b.LastPassTime) <= oneTimerWindowSec {
		if passer, ok := s.playerByID[b.LastPassFromID]; ok && passer.Team == p.Team {
			isOneTimer = true
		}
	} else if b.LastFlickFromID == p.ID && b.VY <= 0 && (s.SimTime-b.LastFlickTime) <= selfFlickVolleyWindowSec {
		isOneTimer = true
	}

	isMega := !isLob && p.Super >= 100.0 && t >= megaShotMinNormCharge
	clearing := !useLookAim && s.isClearingShot(p)

	goalX := s.targetGoalX(p.Team)
	postMargin := s.Cfg.DribbleAndShot.BallRadius + goalPostRadius + 0.07
	targetZ := aimZ * math.Max(0.1, s.Cfg.Pitch.GoalHalfWidth-postMargin)

	var dirX, dirZ float64
	dist := 12.0
	if useLookAim {
		dirX, dirZ = math.Sin(p.AimYaw), math.Cos(p.AimYaw)
		dist = math.Hypot(goalX-b.X, -b.Z)
		targetZ = b.Z + dirZ*dist
	} else if clearing {
		dirX, dirZ = math.Sin(p.Rot), math.Cos(p.Rot)
		targetZ = b.Z + dirZ*10.0
	} else {
		dx := goalX - b.X
		dz := targetZ - b.Z
		dist = math.Hypot(dx, dz)
		if dist > 1e-4 {
			dirX, dirZ = dx/dist, dz/dist
		} else if p.Team == 0 {
			dirX, dirZ = 1, 0
		} else {
			dirX, dirZ = -1, 0
		}
	}

	b.Owner = ""
	b.SpinY = 0
	b.SpinDip = 0
	b.FlightTime = 0
	b.Perfect = false
	b.clearShotMeta()
	b.ShotOriginX = b.X
	b.ShotOriginZ = b.Z
	b.ShotIsOneTimer = isOneTimer
	b.LastPassFromID = ""
	b.LastPassTime = 0
	b.LastFlickFromID = ""
	b.LastFlickTime = 0
	p.Charging = false
	p.LobCharging = false
	p.Charge = 0
	p.AimZ = 0
	p.ShotType = ""
	p.PickupCooldown = 0.25
	s.recordBallTouch(p.ID, p.Team)

	powerMult := 1.0
	if isOneTimer {
		powerMult *= 1.15
	}
	if p.OnFire {
		powerMult *= onFireShotMult
	}
	if !isLob && (t >= 0.82 || isOneTimer || (math.Abs(float64(curveDir)) >= 3 && t >= 0.65)) {
		b.Perfect = true
		b.WasPerfect = true
	}

	if isMega {
		p.Super = 0
		speed := cfgShot.MegaShotSpeed
		if useLookAim {
			p.Rot = p.AimYaw
			b.VY = shotPitchVY(t, pitchLift)
		} else {
			p.Rot = math.Atan2(dirX, dirZ)
			b.VY = 3.5
		}
		b.VX = dirX * speed
		b.VZ = dirZ * speed
		b.SpinDip = 2.0
		if curveDir != 0 {
			b.SpinY = curveSpinY(curveDir, cfgShot.CurveSpinStrength, t)
		}
		b.Mega = true
		b.Fire = true
		b.ShotType = protocol.ShotMega
		s.emit(protocol.EventMsg{
			Type:     protocol.TypeEvent,
			Event:    protocol.EventMegaShot,
			PlayerID: p.ID,
			ShotType: protocol.ShotMega,
			X:        b.X,
			Z:        b.Z,
		})
		return
	}

	var speed float64
	lobTargetedMate := false
	if isLob {
		shotType = protocol.ShotLob
		lobMinSpeed := minSpeed * 0.65
		lobMaxSpeed := cfgShot.MaxShotSpeed * cfgShot.LobSpeedMult
		speed = (lobMinSpeed + (lobMaxSpeed-lobMinSpeed)*t) * powerMult
		mate := s.findPassTarget(p, useLookAim, t < 0.35, dirX, dirZ)
		if mate != nil {
			lobTargetedMate = true
			tx := mate.X + mate.VX*0.35
			tz := mate.Z + mate.VZ*0.35
			mdx := tx - b.X
			mdz := tz - b.Z
			mdist := math.Hypot(mdx, mdz)
			if mdist > 1e-4 {
				dirX = mdx / mdist
				dirZ = mdz / mdist
			}
			if mdist > 18.0 && speed < cfgShot.PassSpeed*0.85 {
				speed = math.Min(cfgShot.PassSpeed*0.95, math.Max(speed, mdist*1.05))
			}
			b.LastPassFromID = p.ID
			b.LastPassTime = s.SimTime
			if !p.IsBot && mate.IsBot {
				s.requestControlSwitch(p.ID, mate.ID)
			}
		}
		b.VY = clampFloat(cfgShot.LobMinUpVel*(0.72+0.35*t)+math.Max(0, pitchLift)*7.0, 8.5, 16.5)
		b.SpinDip = -2.5
		if curveDir != 0 {
			b.SpinY = curveSpinY(curveDir, cfgShot.CurveSpinStrength, t)
		}
	} else if useLookAim {
		if shotType == protocol.ShotChip {
			speed = (minSpeed + (cfgShot.MaxShotSpeed-minSpeed)*curveT) * cfgShot.ChipSpeedMult * powerMult
			b.VY = clampFloat(cfgShot.ChipArcVel*(0.72+0.32*t)+math.Max(0, pitchLift)*7.0, 8.5, 16.5)
			b.SpinDip = -2.5
		} else {
			speed = (minSpeed + (cfgShot.MaxShotSpeed-minSpeed)*curveT) * powerMult
			b.VY = shotPitchVY(t, pitchLift)
			b.SpinDip = 3.5
		}
		if curveDir != 0 {
			b.SpinY = curveSpinY(curveDir, cfgShot.CurveSpinStrength, t)
			shotType = protocol.ShotCurler
			if b.SpinDip > 0 {
				b.SpinDip = 5.5
			}
		}
	} else {
		switch shotType {
		case protocol.ShotCurler:
			speed = (minSpeed + (cfgShot.MaxShotSpeed-minSpeed)*curveT) * 0.88 * powerMult
			b.VY = 3.2 + 4.0*t
			b.SpinDip = 6.5
			if !clearing {
				spinMag := cfgShot.CurlerSpin * (0.65 + 0.65*t)
				// Inside-foot curler starts wider outside the target post and bends back inward.
				bendDirZ := curlerBendDirZ(targetZ, p.Z)
				estT := clampFloat(dist/math.Max(1.0, speed), 0.08, 0.95)
				expectedAccel := spinMag * (speed / 40.0) * 0.93
				lead := clampFloat(0.5*expectedAccel*estT*estT, 0.0, 14.0)
				launchZ := targetZ - bendDirZ*lead
				ldx, ldz := goalX-b.X, launchZ-b.Z
				if lm := math.Hypot(ldx, ldz); lm > 1e-4 {
					dirX, dirZ = ldx/lm, ldz/lm
				}
				signX := 1.0
				if dirX < 0 {
					signX = -1.0
				}
				b.SpinY = bendDirZ * signX * spinMag
			}

		case protocol.ShotTrivela:
			speed = (minSpeed + (cfgShot.MaxShotSpeed-minSpeed)*curveT) * powerMult
			b.VY = 3.0 + 3.8*t
			b.SpinDip = 7.5
			if !clearing {
				spinMag := cfgShot.TrivelaSpin * (0.55 + 0.9*t)
				// Outside-foot trivela starts straight toward the keeper then whips outward late.
				bendDirZ := -curlerBendDirZ(targetZ, p.Z)
				estT := clampFloat(dist/math.Max(1.0, speed), 0.08, 0.95)
				baseAccel := spinMag * (speed / 40.0)
				t1 := math.Min(estT, trivelaRampTimeSec)
				t2 := math.Max(0, estT-trivelaRampTimeSec)
				a1 := 0.55 * baseAccel
				a2 := 1.45 * baseAccel
				v1 := a1 * t1
				disp := (0.5*a1*t1*t1 + v1*t2 + 0.5*a2*t2*t2) * 0.93
				lead := clampFloat(disp, 0.0, 14.0)
				launchZ := targetZ - bendDirZ*lead
				ldx, ldz := goalX-b.X, launchZ-b.Z
				if lm := math.Hypot(ldx, ldz); lm > 1e-4 {
					dirX, dirZ = ldx/lm, ldz/lm
				}
				signX := 1.0
				if dirX < 0 {
					signX = -1.0
				}
				b.SpinY = bendDirZ * signX * spinMag
			}

		case protocol.ShotChip:
			baseChipSpeed := (minSpeed + (cfgShot.MaxShotSpeed-minSpeed)*curveT) * cfgShot.ChipSpeedMult * powerMult
			vy := cfgShot.ChipArcVel * (0.72 + 0.32*t)
			if !clearing && dist < 14.0 {
				vy *= clampFloat(0.68+0.32*(dist/14.0), 0.72, 1.0)
			}
			gRise := math.Max(1.0, cfgShot.BallGravity-2.5)
			gFall := math.Max(1.0, cfgShot.BallGravity)
			targetArrivalY := clampFloat(s.Cfg.Goalie.CentralReachHeight+0.35, 2.0, math.Max(2.1, s.Cfg.Pitch.GoalHeight-0.75))
			if !clearing {
				minPeakY := math.Min(s.Cfg.Pitch.GoalHeight-s.Cfg.DribbleAndShot.BallRadius-0.18, targetArrivalY+0.55)
				if minPeakY > b.Y {
					minVY := math.Sqrt(2.0 * gRise * (minPeakY - b.Y))
					if vy < minVY {
						vy = minVY
					}
				}
			}
			tPeak := vy / gRise
			yPeak := b.Y + 0.5*vy*tPeak
			speed = baseChipSpeed
			if !clearing && yPeak > targetArrivalY {
				tFall := math.Sqrt(2.0 * (yPeak - targetArrivalY) / gFall)
				tTotal := tPeak + tFall
				if tTotal > 0.2 {
					fitSpeed := dist / tTotal
					if fitSpeed < speed {
						speed = math.Max(8.5, fitSpeed)
					}
				}
			}
			b.VY = vy
			b.SpinY = 0
			b.SpinDip = -2.5

		default: // ShotPower
			shotType = protocol.ShotPower
			speed = (minSpeed + (cfgShot.MaxShotSpeed-minSpeed)*curveT) * powerMult
			b.VY = 1.8 + 3.2*t
			b.SpinY = 0
			b.SpinDip = 3.5
		}
		if curveDir != 0 {
			b.SpinY = curveSpinY(curveDir, cfgShot.CurveSpinStrength, t)
			shotType = protocol.ShotCurler
		}
	}

	if useLookAim && !lobTargetedMate {
		p.Rot = p.AimYaw
	} else {
		p.Rot = math.Atan2(dirX, dirZ)
	}
	b.VX = dirX * speed
	b.VZ = dirZ * speed
	b.Mega = false
	b.Fire = p.OnFire
	b.ShotType = shotType

	s.emit(protocol.EventMsg{
		Type:     protocol.TypeEvent,
		Event:    protocol.EventKick,
		PlayerID: p.ID,
		ShotType: shotType,
		X:        b.X,
		Z:        b.Z,
	})
}

func (s *Sim) performPass(p *Player) {
	b := &s.Ball
	cfgShot := s.Cfg.DribbleAndShot

	useLookAim := p.LastInput.HasLookAim
	fx, fz := math.Sin(p.Rot), math.Cos(p.Rot)
	if useLookAim {
		fx, fz = math.Sin(p.AimYaw), math.Cos(p.AimYaw)
	}

	mate := s.findPassTarget(p, useLookAim, false, fx, fz)
	if mate == nil {
		// Fall back to closest teammate for the dedicated Pass key.
		bestDist := math.MaxFloat64
		for _, other := range s.Players {
			if other.Team != p.Team || other.ID == p.ID {
				continue
			}
			d := math.Hypot(other.X-p.X, other.Z-p.Z)
			if d < bestDist {
				bestDist = d
				mate = other
			}
		}
	}

	speed := cfgShot.PassSpeed
	vy := 4.5
	if mate != nil {
		tx := mate.X + mate.VX*0.35
		tz := mate.Z + mate.VZ*0.35
		dx := tx - b.X
		dz := tz - b.Z
		dist := math.Hypot(dx, dz)
		if dist > 1e-4 {
			fx, fz = dx/dist, dz/dist
			p.Rot = math.Atan2(fx, fz)
		}
	} else {
		// 1v1: chipped lob / bank-pass forward.
		speed *= 0.85
		vy = 8.5
	}

	b.Owner = ""
	b.VX = fx * speed
	b.VZ = fz * speed
	b.VY = vy
	b.Mega = false
	b.Fire = p.OnFire
	b.clearFlightState()
	b.clearShotMeta()
	b.LastPassFromID = p.ID
	b.LastPassTime = s.SimTime
	b.LastFlickFromID = ""
	b.LastFlickTime = 0
	p.Charging = false
	p.Charge = 0
	p.AimZ = 0
	p.ShotType = ""
	p.PickupCooldown = 0.25
	s.addSuper(p, cfgShot.SuperGainOnPass)
	s.recordBallTouch(p.ID, p.Team)

	s.emit(protocol.EventMsg{
		Type:     protocol.TypeEvent,
		Event:    protocol.EventPass,
		PlayerID: p.ID,
		X:        b.X,
		Z:        b.Z,
	})

	if !p.IsBot && mate != nil && mate.IsBot {
		s.requestControlSwitch(p.ID, mate.ID)
	}
}

func (s *Sim) findPassTarget(p *Player, useLookAim, isQuickLob bool, dirX, dirZ float64) *Player {
	var bestMate *Player
	if useLookAim {
		minCos := math.Cos(38.0 * math.Pi / 180.0)
		bestDist := math.MaxFloat64
		for _, other := range s.Players {
			if other.Team != p.Team || other.ID == p.ID {
				continue
			}
			tx := other.X + other.VX*0.35
			tz := other.Z + other.VZ*0.35
			mdx := tx - s.Ball.X
			mdz := tz - s.Ball.Z
			mdist := math.Hypot(mdx, mdz)
			if mdist < 1.5 || mdist > 90.0 {
				continue
			}
			dot := (mdx/mdist)*dirX + (mdz/mdist)*dirZ
			if dot >= minCos && mdist < bestDist {
				bestDist = mdist
				bestMate = other
			}
		}
		if bestMate != nil {
			return bestMate
		}
	}

	if isQuickLob {
		attackDir := 1.0
		if p.Team == 1 {
			attackDir = -1.0
		}
		bestDist := 65.0
		for _, other := range s.Players {
			if other.Team != p.Team || other.ID == p.ID {
				continue
			}
			if (other.X-p.X)*attackDir <= 0 {
				continue
			}
			d := math.Hypot(other.X-p.X, other.Z-p.Z)
			if d >= 1.5 && d <= bestDist {
				bestDist = d
				bestMate = other
			}
		}
	}
	return bestMate
}

func (s *Sim) tryManualSwitch(p *Player) {
	var bestBot *Player
	bestDist := math.MaxFloat64
	for _, other := range s.Players {
		if other.Team != p.Team || other.ID == p.ID || !other.IsBot {
			continue
		}
		d := math.Hypot(other.X-s.Ball.X, other.Z-s.Ball.Z)
		if d < bestDist {
			bestDist = d
			bestBot = other
		}
	}
	if bestBot != nil {
		s.requestControlSwitch(p.ID, bestBot.ID)
	}
}

func (s *Sim) requestControlSwitch(fromPlayerID, toBotID string) {
	if p, ok := s.playerByID[fromPlayerID]; ok {
		p.PendingSwitchTargetID = toBotID
	}
	if s.OnRequestControlSwitch != nil {
		s.OnRequestControlSwitch(fromPlayerID, toBotID)
	}
}

func (s *Sim) startBlitzDive(p *Player) {
	if !p.OnFire {
		p.Turbo = math.Max(0, p.Turbo-s.Cfg.Shove.DiveTurboCost)
		p.TurboRegenDelay = s.Cfg.Player.TurboRegenDelaySec
	}
	dirX, dirZ := math.Sin(p.Rot), math.Cos(p.Rot)
	if mag := math.Hypot(p.LastInput.DX, p.LastInput.DZ); mag > 0.1 {
		dirX = p.LastInput.DX / mag
		dirZ = p.LastInput.DZ / mag
		p.Rot = math.Atan2(dirX, dirZ)
	}
	p.State = protocol.StateDiving
	p.DiveDirX = dirX
	p.DiveDirZ = dirZ
	p.DiveTimer = s.Cfg.Shove.DiveDurationSec
	p.DiveHitSomething = false
	p.ShoveCooldown = s.Cfg.Shove.CooldownSec
}

func (s *Sim) checkDiveHits(attacker *Player) bool {
	aRad := s.playerRadius(attacker)
	kb := s.Cfg.Shove.DiveKnockbackSpeed * s.bossKnockbackMult(attacker)

	for _, victim := range s.Players {
		if !s.canHitPlayer(attacker, victim) {
			continue
		}
		dist := math.Hypot(victim.X-attacker.X, victim.Z-attacker.Z)
		if dist > aRad+s.playerRadius(victim)+0.25 {
			continue
		}
		s.applyPlayerHit(attacker, victim, attacker.DiveDirX, attacker.DiveDirZ, kb, s.Cfg.Shove.DiveStunDurationSec)
		return true
	}

	for _, g := range s.Goalies {
		if g == nil || g.Team == attacker.Team || g.State == protocol.GoalieRage {
			continue
		}
		dist := math.Hypot(g.X-attacker.X, g.Z-attacker.Z)
		if dist > aRad+s.Cfg.Goalie.Radius+0.25 {
			continue
		}
		s.addSuper(attacker, s.Cfg.DribbleAndShot.SuperGainOnShove)
		if s.Cfg.Goalie.DiveInstantStun {
			blastX := attacker.DiveDirX * 20.0
			blastZ := attacker.DiveDirZ * 10.0
			if g.Team == 0 && blastX > -12.0 {
				blastX = -18.0
			} else if g.Team == 1 && blastX < 12.0 {
				blastX = 18.0
			}
			s.applyGoalieStun(g, attacker.ID, attacker.Team, blastX, blastZ)
		} else {
			g.Stamina -= s.Cfg.Goalie.ShoveDamage
			if g.Stamina <= 0 {
				s.applyGoalieStun(g, attacker.ID, attacker.Team, attacker.DiveDirX*18.0, attacker.DiveDirZ*8.0)
			}
		}
		return true
	}

	return false
}

func (s *Sim) performQuickShove(attacker *Player) {
	fx, fz := math.Sin(attacker.Rot), math.Cos(attacker.Rot)
	attacker.VX = fx * s.Cfg.Shove.LungeSpeed
	attacker.VZ = fz * s.Cfg.Shove.LungeSpeed
	attacker.ShoveCooldown = s.Cfg.Shove.CooldownSec

	maxRange := s.Cfg.Shove.Range
	minCos := math.Cos(s.Cfg.Shove.ConeHalfAngleDeg * math.Pi / 180.0)
	kb := s.Cfg.Shove.KnockbackSpeed * s.bossKnockbackMult(attacker)

	for _, victim := range s.Players {
		if !s.canHitPlayer(attacker, victim) {
			continue
		}
		dx := victim.X - attacker.X
		dz := victim.Z - attacker.Z
		dist := math.Hypot(dx, dz)
		if dist > maxRange {
			continue
		}
		dirX, dirZ := fx, fz
		if dist > 1e-4 {
			nx, nz := dx/dist, dz/dist
			if nx*fx+nz*fz < minCos {
				continue
			}
			dirX, dirZ = nx, nz
		}
		s.applyPlayerHit(attacker, victim, dirX, dirZ, kb, s.Cfg.Shove.StunDurationSec)
	}

	for _, g := range s.Goalies {
		if g == nil || g.Team == attacker.Team || g.State == protocol.GoalieRage {
			continue
		}
		dx := g.X - attacker.X
		dz := g.Z - attacker.Z
		dist := math.Hypot(dx, dz)
		if dist > maxRange+0.4 {
			continue
		}
		dirX, dirZ := fx, fz
		if dist > 1e-4 {
			nx, nz := dx/dist, dz/dist
			if nx*fx+nz*fz < minCos {
				continue
			}
			dirX, dirZ = nx, nz
		}
		s.addSuper(attacker, s.Cfg.DribbleAndShot.SuperGainOnShove)
		g.Stamina -= s.Cfg.Goalie.ShoveDamage
		if g.Stamina <= 0 {
			blastX := dirX * 18.0
			blastZ := dirZ * 8.0
			if g.Team == 0 && blastX > -12.0 {
				blastX = -16.0
			} else if g.Team == 1 && blastX < 12.0 {
				blastX = 16.0
			}
			s.applyGoalieStun(g, attacker.ID, attacker.Team, blastX, blastZ)
		}
	}
}

func (s *Sim) applyPlayerHit(attacker, victim *Player, dirX, dirZ, knockbackSpeed, baseStunSec float64) {
	victim.VX = dirX * knockbackSpeed
	victim.VZ = dirZ * knockbackSpeed
	victim.State = protocol.StateStunned
	victim.Stun = baseStunSec * s.bossStunMult(victim)
	launchVY := 8.5
	spin := 14.0
	if knockbackSpeed >= s.Cfg.Shove.DiveKnockbackSpeed*0.95 {
		launchVY = 11.5
		spin = 19.0
	}
	s.launchPlayerRagdoll(victim, launchVY, spin)
	victim.Charging = false
	victim.LobCharging = false
	victim.Charge = 0
	victim.DiveTimer = 0
	victim.DiveHitSomething = false

	if s.Ball.Owner == victim.ID {
		s.popBallLoose(victim)
		if attacker.PickupCooldown < 0.18 {
			attacker.PickupCooldown = 0.18
		}
	}
	s.activatePlayerBowling(victim, attacker.ID)
	s.addSuper(attacker, s.Cfg.DribbleAndShot.SuperGainOnShove)

	if s.Phase != protocol.PhaseWarmup {
		attacker.Stats.ShovesLanded++
		victim.Stats.TimesFlattened++
	}

	if s.Phase == protocol.PhaseGoal && s.Cfg.Match.LateHitsEnabled {
		attacker.Stats.LateHits++
		banner := "LATE HIT!"
		if s.Tick%2 == 1 {
			banner = "UNNECESSARY ROUGHNESS!"
		}
		s.emit(protocol.EventMsg{
			Type:       protocol.TypeEvent,
			Event:      protocol.EventLateHit,
			AttackerID: attacker.ID,
			VictimID:   victim.ID,
			X:          victim.X,
			Z:          victim.Z,
			BannerText: banner,
		})
		return
	}

	s.emit(protocol.EventMsg{
		Type:       protocol.TypeEvent,
		Event:      protocol.EventShoveHit,
		AttackerID: attacker.ID,
		VictimID:   victim.ID,
		X:          victim.X,
		Z:          victim.Z,
	})
}

func (s *Sim) activatePlayerBowling(victim *Player, attackerID string) {
	if math.Hypot(victim.VX, victim.VZ) > s.Cfg.Shove.BowlingMinSpeed {
		victim.BowlingActive = true
		victim.BowlingAttackerID = attackerID
		clear(victim.BowlingHitIDs)
	} else {
		victim.BowlingActive = false
		victim.BowlingAttackerID = ""
		clear(victim.BowlingHitIDs)
	}
}

func (s *Sim) applyBowlingHitToPlayer(victim *Player, strikerID string, incomingVX, incomingVZ float64, inheritedHits map[string]bool, sourceID string) {
	ratio := s.Cfg.Shove.BowlingTransferRatio
	victim.VX = incomingVX * ratio
	victim.VZ = incomingVZ * ratio
	victim.State = protocol.StateStunned
	victim.Stun = s.Cfg.Shove.StunDurationSec * s.bossStunMult(victim)
	s.launchPlayerRagdoll(victim, 6.0, 11.5)
	victim.Charging = false
	victim.LobCharging = false
	victim.Charge = 0
	victim.DiveTimer = 0
	victim.DiveHitSomething = false

	if s.Ball.Owner == victim.ID {
		s.popBallLoose(victim)
	}

	if math.Hypot(victim.VX, victim.VZ) > s.Cfg.Shove.BowlingMinSpeed {
		victim.BowlingActive = true
		victim.BowlingAttackerID = strikerID
		clear(victim.BowlingHitIDs)
		for id := range inheritedHits {
			victim.BowlingHitIDs[id] = true
		}
		if sourceID != "" {
			victim.BowlingHitIDs[sourceID] = true
		}
		victim.BowlingHitIDs[victim.ID] = true
	} else {
		victim.BowlingActive = false
		victim.BowlingAttackerID = ""
		clear(victim.BowlingHitIDs)
	}

	if s.Phase != protocol.PhaseWarmup {
		if striker, ok := s.playerByID[strikerID]; ok {
			striker.Stats.BowlingStrikes++
		}
		victim.Stats.TimesFlattened++
	}

	s.emit(protocol.EventMsg{
		Type:       protocol.TypeEvent,
		Event:      protocol.EventBowlingStrike,
		StrikerID:  strikerID,
		VictimID:   victim.ID,
		X:          victim.X,
		Z:          victim.Z,
		BannerText: "STRIKE!",
	})
}

func (s *Sim) resolvePlayerPairCollisions() {
	n := len(s.Players)
	for i := 0; i < n; i++ {
		pi := s.Players[i]
		ri := s.playerRadius(pi)
		for j := i + 1; j < n; j++ {
			pj := s.Players[j]
			rj := s.playerRadius(pj)
			dx := pj.X - pi.X
			dz := pj.Z - pi.Z
			dist := math.Hypot(dx, dz)
			minDist := ri + rj

			// Human Bowling chain reaction checks.
			if dist < minDist {
				if pi.BowlingActive && math.Hypot(pi.VX, pi.VZ) > s.Cfg.Shove.BowlingMinSpeed &&
					pj.ID != pi.BowlingAttackerID && !pi.BowlingHitIDs[pj.ID] {
					pi.BowlingHitIDs[pj.ID] = true
					s.applyBowlingHitToPlayer(pj, pi.BowlingAttackerID, pi.VX, pi.VZ, pi.BowlingHitIDs, pi.ID)
				} else if pj.BowlingActive && math.Hypot(pj.VX, pj.VZ) > s.Cfg.Shove.BowlingMinSpeed &&
					pi.ID != pj.BowlingAttackerID && !pj.BowlingHitIDs[pi.ID] {
					pj.BowlingHitIDs[pi.ID] = true
					s.applyBowlingHitToPlayer(pi, pj.BowlingAttackerID, pj.VX, pj.VZ, pj.BowlingHitIDs, pj.ID)
				}
			}

			// Hurdling player leaps cleanly over sliding/diving defenders without solid bounce.
			hurdleOverLow := (pi.State == protocol.StateHurdling &&
				(pj.State == protocol.StateSliding || pj.State == protocol.StateDiving || pj.State == protocol.StateSlideRecover)) ||
				(pj.State == protocol.StateHurdling &&
					(pi.State == protocol.StateSliding || pi.State == protocol.StateDiving || pi.State == protocol.StateSlideRecover))
			if hurdleOverLow {
				continue
			}

			// Jockey counter-read beats Juke (completes rock-paper-scissors loop).
			if s.Ball.Active && s.Ball.Owner != "" && dist <= s.Cfg.Skills.JockeyInterceptRadius && pi.Team != pj.Team {
				var defender, carrier *Player
				if pi.State == protocol.StateJockey && pj.State == protocol.StateJuking && s.Ball.Owner == pj.ID && pi.PickupCooldown <= 0 {
					defender, carrier = pi, pj
				} else if pj.State == protocol.StateJockey && pi.State == protocol.StateJuking && s.Ball.Owner == pi.ID && pj.PickupCooldown <= 0 {
					defender, carrier = pj, pi
				}
				if defender != nil {
					s.transferBallOwnership(defender, carrier)
					carrier.State = protocol.StateNormal
					carrier.SkillTimer = 0
					defender.State = protocol.StateNormal
					s.addSuper(defender, s.Cfg.Skills.JockeySuperGain)
					s.emit(protocol.EventMsg{
						Type:       protocol.TypeEvent,
						Event:      protocol.EventIntercept,
						PlayerID:   defender.ID,
						VictimID:   carrier.ID,
						X:          defender.X,
						Z:          defender.Z,
						BannerText: "READ LIKE A BOOK!",
					})
				}
			}

			// Contact steal when steal immunity expires.
			if s.Ball.Active && s.Ball.Owner != "" && dist < minDist+0.15 && pi.Team != pj.Team {
				piCanSteal := pi.State == protocol.StateNormal || pi.State == protocol.StateJockey
				pjCanSteal := pj.State == protocol.StateNormal || pj.State == protocol.StateJockey
				if s.Ball.Owner == pi.ID && pjCanSteal && pi.StealImmunity <= 0 && pj.PickupCooldown <= 0 {
					s.transferBallOwnership(pj, pi)
				} else if s.Ball.Owner == pj.ID && piCanSteal && pj.StealImmunity <= 0 && pi.PickupCooldown <= 0 {
					s.transferBallOwnership(pi, pj)
				}
			}

			// Solid circle separation.
			if dist < minDist {
				var nx, nz float64
				if dist > 1e-4 {
					nx, nz = dx/dist, dz/dist
				} else {
					nx, nz = 1, 0
				}
				overlap := (minDist - dist) * 0.5
				pi.X -= nx * overlap
				pi.Z -= nz * overlap
				pj.X += nx * overlap
				pj.Z += nz * overlap
			}
		}

		// Bowling player vs goalie.
		if pi.BowlingActive && math.Hypot(pi.VX, pi.VZ) > s.Cfg.Shove.BowlingMinSpeed {
			gRad := s.Cfg.Goalie.Radius
			for _, g := range s.Goalies {
				if g == nil || g.State == protocol.GoalieRage {
					continue
				}
				gKey := fmt.Sprintf("__goalie_%d", g.Team)
				if pi.BowlingHitIDs[gKey] {
					continue
				}
				if math.Hypot(g.X-pi.X, g.Z-pi.Z) < ri+gRad {
					pi.BowlingHitIDs[gKey] = true
					ratio := s.Cfg.Shove.BowlingTransferRatio
					s.applyGoalieStun(g, pi.BowlingAttackerID, pi.Team, pi.VX*ratio, pi.VZ*ratio)
					if s.Phase != protocol.PhaseWarmup {
						if striker, ok := s.playerByID[pi.BowlingAttackerID]; ok {
							striker.Stats.BowlingStrikes++
						}
					}
					s.emit(protocol.EventMsg{
						Type:       protocol.TypeEvent,
						Event:      protocol.EventBowlingStrike,
						StrikerID:  pi.BowlingAttackerID,
						VictimID:   gKey,
						X:          g.X,
						Z:          g.Z,
						BannerText: "STRIKE!",
					})
				}
			}
		}
	}
}

func (s *Sim) transferBallOwnership(newOwner, prevOwner *Player) {
	s.Ball.Owner = newOwner.ID
	s.Ball.Mega = false
	s.Ball.Fire = newOwner.OnFire
	s.Ball.clearFlightState()
	s.Ball.clearShotMeta()
	s.Ball.LastPassFromID = ""
	s.Ball.LastPassTime = 0
	s.Ball.LastFlickFromID = ""
	s.Ball.LastFlickTime = 0
	newOwner.StealImmunity = s.Cfg.DribbleAndShot.StealImmunitySec
	prevOwner.PickupCooldown = 0.45
	prevOwner.Charging = false
	prevOwner.Charge = 0
	prevOwner.AimZ = 0
	prevOwner.ShotType = ""
	s.recordBallTouch(newOwner.ID, newOwner.Team)
}

func (s *Sim) popBallLoose(victim *Player) {
	if s.Ball.Owner != victim.ID {
		return
	}
	s.Ball.Owner = ""
	s.Ball.Mega = false
	s.Ball.Fire = false
	s.Ball.clearFlightState()
	s.Ball.clearShotMeta()
	s.Ball.LastPassFromID = ""
	s.Ball.LastPassTime = 0
	s.Ball.LastFlickFromID = ""
	s.Ball.LastFlickTime = 0
	s.Ball.VY = s.Cfg.Shove.BallPopUpVel
	s.Ball.VX = (s.Ball.X - victim.X) * 2.0
	s.Ball.VZ = (s.Ball.Z - victim.Z) * 2.0
	victim.PickupCooldown = 0.55
}

func (s *Sim) updateBall(dt float64) {
	b := &s.Ball
	if !b.Active {
		return
	}
	bRad := s.Cfg.DribbleAndShot.BallRadius

	if b.Owner != "" {
		owner, ok := s.playerByID[b.Owner]
		if !ok || (owner.State != protocol.StateNormal && owner.State != protocol.StateJuking) {
			b.Owner = ""
		} else {
			offset := s.Cfg.DribbleAndShot.DribbleOffset
			b.X = owner.X + math.Sin(owner.Rot)*offset
			b.Y = bRad
			b.Z = owner.Z + math.Cos(owner.Rot)*offset
			b.VX = owner.VX
			b.VY = 0
			b.VZ = owner.VZ
			b.Mega = false
			b.Fire = owner.OnFire
			b.clearFlightState()
			b.clearShotMeta()
			s.clampCarriedBall(b)
			b.PrevX = b.X
			b.PrevY = b.Y
			b.PrevZ = b.Z
			return
		}
	}

	b.PrevX = b.X
	b.PrevY = b.Y
	b.PrevZ = b.Z

	// Free ball 2.5D motion with Magnus curve, late-break Trivela swerve, and knuckleball flutter.
	b.FlightTime += dt
	hSpd := math.Hypot(b.VX, b.VZ)
	if hSpd > 4.0 {
		dirX, dirZ := b.VX/hSpd, b.VZ/hSpd
		perpX, perpZ := -dirZ, dirX
		if math.Abs(b.SpinY) > 1e-4 {
			curveMult := 1.0
			if b.ShotType == protocol.ShotTrivela {
				if b.FlightTime < trivelaRampTimeSec {
					curveMult = 0.55
				} else {
					curveMult = 1.45
				}
			}
			aMag := b.SpinY * (hSpd / 45.0) * curveMult
			b.VX += aMag * perpX * dt
			b.VZ += aMag * perpZ * dt
			if newSpd := math.Hypot(b.VX, b.VZ); newSpd > 1e-4 {
				scale := hSpd / newSpd
				b.VX *= scale
				b.VZ *= scale
			}
			b.SpinY *= math.Pow(0.96, dt*30.0)
		}
		if b.ShotType == protocol.ShotPower && b.Perfect && b.FlightTime > 0.08 && b.FlightTime < 0.65 {
			wobble := math.Sin(b.FlightTime*22.0) * 5.0
			b.VX += wobble * perpX * dt
			b.VZ += wobble * perpZ * dt
		}
	}

	b.X += b.VX * dt
	b.Z += b.VZ * dt
	dip := b.SpinDip
	if b.ShotType == protocol.ShotChip && b.VY <= 0 {
		dip = 0
	}
	b.VY -= (s.Cfg.DribbleAndShot.BallGravity + dip) * dt
	b.Y += b.VY * dt

	if b.Y < bRad {
		b.Y = bRad
		if b.VY < -0.5 {
			b.VY = -b.VY * s.Cfg.DribbleAndShot.BallGroundBounce
		} else {
			b.VY = 0
		}
		b.SpinY *= 0.5
		b.SpinDip = 0
		// Subtle rolling drag when on turf.
		drag := math.Pow(0.985, dt*30.0)
		b.VX *= drag
		b.VZ *= drag
		if math.Hypot(b.VX, b.VZ) < 10.0 {
			b.Perfect = false
		}
		if b.VY == 0 && math.Hypot(b.VX, b.VZ) < 1.5 {
			b.clearFlightState()
		}
	}

	s.resolveBallWalls(b)
	s.resolvePlayerBallAirCollisions(b)
	s.checkDribblePickup(b)
}

func (s *Sim) resolvePlayerBallAirCollisions(b *Ball) {
	if !b.Active || b.Owner != "" {
		return
	}
	bRad := s.Cfg.DribbleAndShot.BallRadius

	for _, p := range s.Players {
		pRad := s.playerRadius(p)
		dx := b.X - p.X
		dz := b.Z - p.Z
		distXZ := math.Hypot(dx, dz)

		// 1. Aerial Header (airborne upright player colliding with airborne ball near head).
		if p.Y > 0.35 && !p.Ragdoll && p.PickupCooldown <= 0 &&
			distXZ < pRad+bRad+0.65 && math.Abs(b.Y-(p.Y+1.55)) < 1.1 {
			yaw := p.Rot
			if p.LastInput.HasLookAim {
				yaw = p.AimYaw
				p.Rot = p.AimYaw
			}
			fx, fz := math.Sin(yaw), math.Cos(yaw)
			b.VX = fx * 28.0
			b.VZ = fz * 28.0
			b.VY = 5.5 + math.Max(0, p.AimPitch)*10.0
			b.SpinY = 0
			b.SpinDip = 2.0
			b.FlightTime = 0
			b.Mega = false
			b.Fire = p.OnFire
			b.ShotType = protocol.ShotPower
			b.Perfect = false
			b.ShotOriginX = b.X
			b.ShotOriginZ = b.Z
			p.PickupCooldown = 0.25
			s.recordBallTouch(p.ID, p.Team)

			s.emit(protocol.EventMsg{
				Type:       protocol.TypeEvent,
				Event:      protocol.EventHeader,
				PlayerID:   p.ID,
				X:          b.X,
				Z:          b.Z,
				BannerText: "HEADER!",
			})
			continue
		}

		// 2. Rocket Ball Ragdoll Impact (> 44 m/s shot knocks non-shooter into full ragdoll).
		// Skip same-team passes so crisp 38 m/s passes don't flatten the receiver.
		isTeammatePass := false
		if b.LastPassFromID != "" {
			if passer, ok := s.playerByID[b.LastPassFromID]; ok && passer.Team == p.Team {
				isTeammatePass = true
			}
		}
		hSpd := math.Hypot(b.VX, b.VZ)
		if !isTeammatePass && hSpd > 44.0 && b.FlightTime > 0.08 && p.ID != b.LastTouchID && !p.Ragdoll &&
			p.State != protocol.StateHurdling && p.State != protocol.StateJuking &&
			distXZ < pRad+bRad+0.1 && b.Y <= p.Y+1.9 {
			p.State = protocol.StateRagdoll
			p.Stun = 0.9 * s.bossStunMult(p)
			s.launchPlayerRagdoll(p, 5.0, 12.0)
			p.VX = b.VX * 0.45
			p.VZ = b.VZ * 0.45
			p.Charging = false
			p.LobCharging = false
			p.Charge = 0
			p.AimZ = 0
			p.ShotType = ""
			p.DiveTimer = 0
			p.DiveHitSomething = false
			p.SkillTimer = 0
			if s.Phase != protocol.PhaseWarmup {
				p.Stats.TimesFlattened++
			}
			b.VX *= -0.35
			b.VZ *= -0.35
			b.VY = math.Max(b.VY, 5.0)
			b.Mega = false
			b.Fire = false
			b.clearFlightState()
			b.clearShotMeta()
			s.recordBallTouch(p.ID, p.Team)

			s.emit(protocol.EventMsg{
				Type:     protocol.TypeEvent,
				Event:    protocol.EventRagdoll,
				PlayerID: p.ID,
				X:        p.X,
				Z:        p.Z,
			})
			continue
		}

		// 3. Ragdoll-vs-Ball Collision (diving/flopped bodies deflect the ball and claim touch).
		if p.Ragdoll && distXZ < pRad+bRad+0.35 && math.Abs(b.Y-(p.Y+0.6)) < 1.1 &&
			(b.LastTouchID != p.ID || b.FlightTime > 0.12) {
			b.VX = b.VX*0.4 + p.VX*0.85
			b.VZ = b.VZ*0.4 + p.VZ*0.85
			b.VY = math.Max(b.VY, 4.0)
			var nx, nz float64
			if distXZ > 1e-4 {
				nx, nz = dx/distXZ, dz/distXZ
			} else {
				nx, nz = math.Sin(p.Rot), math.Cos(p.Rot)
			}
			sep := pRad + bRad + 0.36
			b.X = p.X + nx*sep
			b.Z = p.Z + nz*sep
			s.recordBallTouch(p.ID, p.Team)
		}
	}
}

func (s *Sim) clampCarriedBall(b *Ball) {
	L := s.Cfg.Pitch.HalfLength
	W := s.Cfg.Pitch.HalfWidth
	GW := s.Cfg.Pitch.GoalHalfWidth
	r := s.Cfg.DribbleAndShot.BallRadius

	if b.Z > W-r {
		b.Z = W - r
	} else if b.Z < -W+r {
		b.Z = -W + r
	}
	// Allow carried ball to cross the goal line inside the mouth.
	if math.Abs(b.Z) >= GW {
		if b.X > L-r {
			b.X = L - r
		} else if b.X < -L+r {
			b.X = -L + r
		}
	}
	// Keep out of chamfered corner cutouts.
	if B := s.Cfg.Pitch.CornerBevel; B > 0 {
		limit := L + W - B
		for _, sx := range []float64{-1, 1} {
			for _, sz := range []float64{-1, 1} {
				d := (limit - (sx*b.X + sz*b.Z)) / math.Sqrt2
				if d < r {
					pen := r - d
					b.X += (-sx / math.Sqrt2) * pen
					b.Z += (-sz / math.Sqrt2) * pen
				}
			}
		}
	}
	s.resolveBallObstacles(b)
}

func (s *Sim) resolveBallWalls(b *Ball) {
	L := s.Cfg.Pitch.HalfLength
	W := s.Cfg.Pitch.HalfWidth
	B := s.Cfg.Pitch.CornerBevel
	GW := s.Cfg.Pitch.GoalHalfWidth
	GH := s.Cfg.Pitch.GoalHeight
	bounce := s.Cfg.Pitch.WallBounce
	r := s.Cfg.DribbleAndShot.BallRadius

	bounced := false
	// 1. Chamfered 45° corners.
	if B > 0 {
		limit := L + W - B
		for _, sx := range []float64{-1, 1} {
			for _, sz := range []float64{-1, 1} {
				nx := -sx / math.Sqrt2
				nz := -sz / math.Sqrt2
				d := (limit - (sx*b.X + sz*b.Z)) / math.Sqrt2
				if d < r {
					pen := r - d
					b.X += nx * pen
					b.Z += nz * pen
					vn := b.VX*nx + b.VZ*nz
					if vn < 0 {
						b.VX -= (1 + bounce) * vn * nx
						b.VZ -= (1 + bounce) * vn * nz
						bounced = true
					}
				}
			}
		}
	}

	// 2. Side walls (Z = ±W).
	if b.Z+r > W {
		b.Z = W - r
		if b.VZ > 0 {
			b.VZ = -b.VZ * bounce
			bounced = true
		}
	} else if b.Z-r < -W {
		b.Z = -W + r
		if b.VZ < 0 {
			b.VZ = -b.VZ * bounce
			bounced = true
		}
	}

	// 3. Goalposts at (±L, ±GW).
	posts := [4][2]float64{
		{-L, -GW}, {-L, GW},
		{L, -GW}, {L, GW},
	}
	if b.Y <= GH+r {
		minPostDist := r + goalPostRadius
		for _, post := range posts {
			dx := b.X - post[0]
			dz := b.Z - post[1]
			dist := math.Hypot(dx, dz)
			if dist < minPostDist && dist > 1e-6 {
				nx, nz := dx/dist, dz/dist
				b.X = post[0] + nx*minPostDist
				b.Z = post[1] + nz*minPostDist
				vn := b.VX*nx + b.VZ*nz
				if vn < 0 {
					incomingSpeed := math.Hypot(math.Hypot(b.VX, b.VZ), b.VY)
					b.VX -= (1 + bounce) * vn * nx
					b.VZ -= (1 + bounce) * vn * nz
					bounced = true
					if incomingSpeed > 8.0 {
						s.recordPostHit(b, post[0], post[1])
					}
				}
			}
		}
	}

	// 3b. Crossbar at X = ±L, |Z| < GW, Y ≈ GH.
	if math.Abs(b.Z) < GW && math.Abs(b.X)+r > L && math.Abs(b.X) < L+r &&
		b.Y >= GH-r-0.15 && b.Y <= GH+r+0.18 {
		signX := 1.0
		if b.X < 0 {
			signX = -1.0
		}
		incomingSpeed := math.Hypot(math.Hypot(b.VX, b.VZ), b.VY)
		if b.Y < GH {
			if b.VY > -3.0 || b.VX*signX > 0 {
				b.VY = -math.Abs(b.VY)*0.65 - 3.5
				b.Y = math.Min(b.Y, GH-r-0.16)
				bounced = true
				if incomingSpeed > 8.0 {
					s.recordPostHit(b, signX*L, b.Z)
				}
			}
		} else if b.VX*signX > 0 {
			b.VX = -b.VX * bounce
			b.X = signX * (L - r)
			if b.Y > GH+0.1 {
				b.VY = math.Abs(b.VY)*0.5 + 2.0
			}
			bounced = true
			if incomingSpeed > 8.0 {
				s.recordPostHit(b, signX*L, b.Z)
			}
		} else if b.VY < 0 {
			b.VY = -b.VY * bounce
			b.Y = GH + r + 0.19
			bounced = true
			if incomingSpeed > 8.0 {
				s.recordPostHit(b, signX*L, b.Z)
			}
		}
	}

	// 4. End walls (X = ±L) outside the goal mouth (or above the crossbar).
	inMouth := math.Abs(b.Z) < GW && b.Y < GH
	if !inMouth {
		if b.X+r > L {
			b.X = L - r
			if b.VX > 0 {
				b.VX = -b.VX * bounce
				bounced = true
			}
		} else if b.X-r < -L {
			b.X = -L + r
			if b.VX < 0 {
				b.VX = -b.VX * bounce
				bounced = true
			}
		}
	} else {
		// Inside goal box bounds.
		gd := s.goalDepth()
		if b.X > L+gd-r {
			b.X = L + gd - r
			if b.VX > 0 {
				b.VX = -b.VX * 0.3
				bounced = true
			}
		} else if b.X < -L-gd+r {
			b.X = -L - gd + r
			if b.VX < 0 {
				b.VX = -b.VX * 0.3
				bounced = true
			}
		}
		if math.Abs(b.X) > L {
			if b.Z+r > GW {
				b.Z = GW - r
				if b.VZ > 0 {
					b.VZ = -b.VZ * 0.5
					bounced = true
				}
			} else if b.Z-r < -GW {
				b.Z = -GW + r
				if b.VZ < 0 {
					b.VZ = -b.VZ * 0.5
					bounced = true
				}
			}
		}
	}
	if s.resolveBallObstacles(b) {
		bounced = true
	}
	if bounced {
		b.SpinY *= 0.5
		b.SpinDip *= 0.5
		if math.Hypot(b.VX, b.VZ) < 10.0 {
			b.Perfect = false
		}
	}
}

func (s *Sim) resolveBallObstacles(b *Ball) bool {
	if len(s.ActiveMap.Obstacles) == 0 {
		return false
	}
	bRad := s.Cfg.DribbleAndShot.BallRadius
	bounced := false
	for _, obs := range s.ActiveMap.Obstacles {
		if b.Y+bRad < obs.Y || b.Y-bRad > obs.Y+obs.Height {
			continue
		}
		bounce := obs.Bounce
		if bounce <= 0 {
			bounce = 0.8
		}
		if obs.Type == "box" {
			hx := obs.Width * 0.5
			hz := obs.Depth * 0.5
			cx := clampFloat(b.X, obs.X-hx, obs.X+hx)
			cz := clampFloat(b.Z, obs.Z-hz, obs.Z+hz)
			dx := b.X - cx
			dz := b.Z - cz
			dist := math.Hypot(dx, dz)
			if dist < bRad {
				var nx, nz, pen float64
				if dist > 1e-6 {
					nx, nz = dx/dist, dz/dist
					pen = bRad - dist
				} else {
					px := hx - math.Abs(b.X-obs.X)
					pz := hz - math.Abs(b.Z-obs.Z)
					if px < pz {
						nx = 1
						if b.X < obs.X {
							nx = -1
						}
						pen = px + bRad
					} else {
						nz = 1
						if b.Z < obs.Z {
							nz = -1
						}
						pen = pz + bRad
					}
				}
				b.X += nx * pen
				b.Z += nz * pen
				vn := b.VX*nx + b.VZ*nz
				if vn < 0 {
					b.VX -= (1 + bounce) * vn * nx
					b.VZ -= (1 + bounce) * vn * nz
					bounced = true
				}
			}
			continue
		}

		// "cylinder" | "bumper"
		dx := b.X - obs.X
		dz := b.Z - obs.Z
		dist := math.Hypot(dx, dz)
		minDist := obs.Radius + bRad
		if dist < minDist {
			var nx, nz float64
			if dist > 1e-6 {
				nx, nz = dx/dist, dz/dist
			} else {
				nx, nz = 1, 0
			}
			b.X = obs.X + nx*minDist
			b.Z = obs.Z + nz*minDist
			vn := b.VX*nx + b.VZ*nz
			if vn < 0 {
				b.VX -= (1 + bounce) * vn * nx
				b.VZ -= (1 + bounce) * vn * nz
				if obs.Type == "bumper" {
					outVn := b.VX*nx + b.VZ*nz
					if outVn < 14.0 {
						b.VX += (14.0 - outVn) * nx
						b.VZ += (14.0 - outVn) * nz
					}
				}
				bounced = true
			}
		}
	}
	return bounced
}

func (s *Sim) resolvePlayerObstacles(p *Player, stunned bool) {
	if len(s.ActiveMap.Obstacles) == 0 {
		return
	}
	pRad := s.playerRadius(p)
	for _, obs := range s.ActiveMap.Obstacles {
		if p.Y+1.8 < obs.Y || p.Y > obs.Y+obs.Height {
			continue
		}
		restitution := 0.0
		if obs.Type == "bumper" {
			restitution = obs.Bounce
		} else if stunned {
			restitution = 0.3
		}
		if obs.Type == "box" {
			hx := obs.Width * 0.5
			hz := obs.Depth * 0.5
			cx := clampFloat(p.X, obs.X-hx, obs.X+hx)
			cz := clampFloat(p.Z, obs.Z-hz, obs.Z+hz)
			dx := p.X - cx
			dz := p.Z - cz
			dist := math.Hypot(dx, dz)
			if dist < pRad {
				var nx, nz, pen float64
				if dist > 1e-6 {
					nx, nz = dx/dist, dz/dist
					pen = pRad - dist
				} else {
					px := hx - math.Abs(p.X-obs.X)
					pz := hz - math.Abs(p.Z-obs.Z)
					if px < pz {
						nx = 1
						if p.X < obs.X {
							nx = -1
						}
						pen = px + pRad
					} else {
						nz = 1
						if p.Z < obs.Z {
							nz = -1
						}
						pen = pz + pRad
					}
				}
				p.X += nx * pen
				p.Z += nz * pen
				vn := p.VX*nx + p.VZ*nz
				if vn < 0 {
					p.VX -= (1 + restitution) * vn * nx
					p.VZ -= (1 + restitution) * vn * nz
				}
			}
			continue
		}

		// "cylinder" | "bumper"
		dx := p.X - obs.X
		dz := p.Z - obs.Z
		dist := math.Hypot(dx, dz)
		minDist := obs.Radius + pRad
		if dist < minDist {
			var nx, nz float64
			if dist > 1e-6 {
				nx, nz = dx/dist, dz/dist
			} else {
				nx, nz = 1, 0
			}
			p.X = obs.X + nx*minDist
			p.Z = obs.Z + nz*minDist
			vn := p.VX*nx + p.VZ*nz
			if vn < 0 {
				p.VX -= (1 + restitution) * vn * nx
				p.VZ -= (1 + restitution) * vn * nz
			}
		}
	}
}

func (s *Sim) recordPostHit(b *Ball, x, z float64) {
	b.HitPostAt = s.SimTime
	if b.LastPostEventAt == 0 || s.SimTime-b.LastPostEventAt > 0.15 {
		b.LastPostEventAt = s.SimTime
		defTeam := 1
		if x < 0 {
			defTeam = 0
		}
		s.emit(protocol.EventMsg{
			Type:  protocol.TypeEvent,
			Event: protocol.EventPostHit,
			Team:  &defTeam,
			X:     x,
			Z:     z,
		})
	}
}

func (s *Sim) clampEntityWalls(p *Player, stunned bool) {
	L := s.Cfg.Pitch.HalfLength
	W := s.Cfg.Pitch.HalfWidth
	B := s.Cfg.Pitch.CornerBevel
	GW := s.Cfg.Pitch.GoalHalfWidth
	r := s.playerRadius(p)
	wallRestitution := 0.0
	if stunned {
		wallRestitution = 0.3
	}

	// Chamfered 45° corners.
	if B > 0 {
		limit := L + W - B
		for _, sx := range []float64{-1, 1} {
			for _, sz := range []float64{-1, 1} {
				nx := -sx / math.Sqrt2
				nz := -sz / math.Sqrt2
				d := (limit - (sx*p.X + sz*p.Z)) / math.Sqrt2
				if d < r {
					pen := r - d
					p.X += nx * pen
					p.Z += nz * pen
					vn := p.VX*nx + p.VZ*nz
					if vn < 0 {
						p.VX -= (1 + wallRestitution) * vn * nx
						p.VZ -= (1 + wallRestitution) * vn * nz
					}
				}
			}
		}
	}

	// Side walls.
	if p.Z+r > W {
		p.Z = W - r
		if p.VZ > 0 {
			p.VZ = -p.VZ * wallRestitution
		}
	} else if p.Z-r < -W {
		p.Z = -W + r
		if p.VZ < 0 {
			p.VZ = -p.VZ * wallRestitution
		}
	}

	// End walls (allow stepping slightly into the goal mouth).
	if math.Abs(p.Z) < GW-0.4 {
		maxX := L + 1.5 - r
		if p.X > maxX {
			p.X = maxX
			if p.VX > 0 {
				p.VX = -p.VX * wallRestitution
			}
		} else if p.X < -maxX {
			p.X = -maxX
			if p.VX < 0 {
				p.VX = -p.VX * wallRestitution
			}
		}
		if math.Abs(p.X) > L {
			limitZ := math.Max(0.1, GW-0.4)
			if p.Z > limitZ {
				p.Z = limitZ
				if p.VZ > 0 {
					p.VZ = -p.VZ * wallRestitution
				}
			} else if p.Z < -limitZ {
				p.Z = -limitZ
				if p.VZ < 0 {
					p.VZ = -p.VZ * wallRestitution
				}
			}
		}
	} else {
		if p.X+r > L {
			p.X = L - r
			if p.VX > 0 {
				p.VX = -p.VX * wallRestitution
			}
		} else if p.X-r < -L {
			p.X = -L + r
			if p.VX < 0 {
				p.VX = -p.VX * wallRestitution
			}
		}
	}
	s.resolvePlayerObstacles(p, stunned)
}

func (s *Sim) checkJockeyIntercept(b *Ball) bool {
	if b.Owner != "" || !b.Active || b.Y > 2.0 {
		return false
	}
	interceptR := s.Cfg.Skills.JockeyInterceptRadius
	var best *Player
	bestDist := interceptR
	for _, p := range s.Players {
		if p.State != protocol.StateJockey || p.PickupCooldown > 0 {
			continue
		}
		d := math.Hypot(b.X-p.X, b.Z-p.Z)
		if d <= bestDist {
			bestDist = d
			best = p
		}
	}
	if best == nil {
		return false
	}
	wasMovingFast := math.Hypot(b.VX, b.VZ) > 8.0
	b.Owner = best.ID
	b.Mega = false
	b.Fire = best.OnFire
	b.clearFlightState()
	b.clearShotMeta()
	b.LastPassFromID = ""
	b.LastPassTime = 0
	b.LastFlickFromID = ""
	b.LastFlickTime = 0
	best.StealImmunity = s.Cfg.DribbleAndShot.StealImmunitySec
	best.State = protocol.StateNormal
	s.recordBallTouch(best.ID, best.Team)
	s.addSuper(best, s.Cfg.Skills.JockeySuperGain)

	banner := ""
	if wasMovingFast {
		banner = "READ LIKE A BOOK!"
	}
	s.emit(protocol.EventMsg{
		Type:       protocol.TypeEvent,
		Event:      protocol.EventIntercept,
		PlayerID:   best.ID,
		X:          best.X,
		Z:          best.Z,
		BannerText: banner,
	})
	return true
}

func (s *Sim) checkDribblePickup(b *Ball) {
	if b.Owner != "" || !b.Active {
		return
	}
	if s.checkJockeyIntercept(b) {
		return
	}
	if b.Y > s.Cfg.DribbleAndShot.BallRadius+1.2 {
		return
	}
	snapR := s.Cfg.DribbleAndShot.DribbleSnapRadius
	var best *Player
	bestDist := snapR
	for _, p := range s.Players {
		if p.State != protocol.StateNormal || p.Ragdoll || p.PickupCooldown > 0 {
			continue
		}
		d := math.Hypot(b.X-p.X, b.Z-p.Z)
		if d <= bestDist {
			bestDist = d
			best = p
		}
	}
	if best == nil {
		return
	}
	b.Owner = best.ID
	b.Mega = false
	b.Fire = best.OnFire
	b.clearFlightState()
	b.clearShotMeta()
	if b.LastPassFromID != "" && b.LastPassFromID != best.ID && (s.SimTime-b.LastPassTime) <= 2.5 {
		if passer, ok := s.playerByID[b.LastPassFromID]; ok && passer.Team == best.Team {
			b.LastPassTime = s.SimTime
		} else {
			b.LastPassFromID = ""
			b.LastPassTime = 0
		}
	} else {
		b.LastPassFromID = ""
		b.LastPassTime = 0
	}
	if b.LastFlickFromID != best.ID || (s.SimTime-b.LastFlickTime) > selfFlickVolleyWindowSec {
		b.LastFlickFromID = ""
		b.LastFlickTime = 0
	}
	best.StealImmunity = s.Cfg.DribbleAndShot.StealImmunitySec
	s.recordBallTouch(best.ID, best.Team)
}

func (s *Sim) recordBallTouch(playerID string, team int) {
	if s.Ball.LastTouchID != "" && s.Ball.LastTouchID != playerID {
		s.Ball.PrevTouchID = s.Ball.LastTouchID
		s.Ball.PrevTouchTeam = s.Ball.LastTouchTeam
		s.Ball.PrevTouchTime = s.SimTime
	}
	s.Ball.LastTouchID = playerID
	s.Ball.LastTouchTeam = team
}

func (s *Sim) checkGoalScored() {
	if !s.Ball.Active {
		return
	}
	if s.Phase != protocol.PhaseWarmup && s.Phase != protocol.PhasePlaying && s.Phase != protocol.PhaseOvertime {
		return
	}
	L := s.Cfg.Pitch.HalfLength
	GW := s.Cfg.Pitch.GoalHalfWidth
	GH := s.Cfg.Pitch.GoalHeight

	b := &s.Ball
	if math.Abs(b.X) <= L || math.Abs(b.Z) >= GW-0.2 || b.Y >= GH {
		return
	}

	scoringTeam := 0
	goalX := L
	if b.X < -L {
		scoringTeam = 1
		goalX = -L
	}

	isOwnGoal := b.LastTouchID != "" && b.LastTouchTeam != -1 && b.LastTouchTeam != scoringTeam
	isMega := b.Mega
	scorerID := ""
	var scorer *Player
	if b.LastTouchID != "" {
		if p, ok := s.playerByID[b.LastTouchID]; ok {
			scorerID = p.ID
			scorer = p
		}
	}

	// Extinguish On Fire players on the conceded team.
	for _, p := range s.Players {
		if p.Team != scoringTeam {
			p.OnFire = false
		}
	}

	var isBanger bool
	var bangerTag string
	var shotDist float64
	shotType := b.ShotType
	banner := goalBanners[s.Tick%uint64(len(goalBanners))]
	if isOwnGoal {
		banner = "OWN GOAL?!"
		if scorer != nil && s.Phase != protocol.PhaseWarmup {
			scorer.Stats.OwnGoals++
		}
		s.StreakPlayerID = ""
		s.StreakTeam = -1
		s.StreakCount = 0
	} else {
		shotDist = math.Max(0, math.Round(math.Hypot(goalX-b.ShotOriginX, b.Z-b.ShotOriginZ)*10)/10)
		barDown := b.HitPostAt > 0 && (s.SimTime-b.HitPostAt) <= 1.25
		topBins := math.Abs(b.Z) >= s.Cfg.Pitch.GoalHalfWidth-1.55 && b.Y >= 1.9
		screamerDist := s.Cfg.Pitch.HalfLength * 0.58
		screamer := shotDist >= screamerDist && b.Owner == ""
		isChip := b.ShotType == protocol.ShotChip && b.Owner == ""
		isGreenCurve := b.WasPerfect && (b.ShotType == protocol.ShotCurler || b.ShotType == protocol.ShotTrivela)
		isBanger = isMega || barDown || topBins || screamer || isChip || isGreenCurve || b.ShotIsOneTimer || b.WasPerfect

		switch {
		case isMega:
			banner = "MEGA BANGER!!"
			bangerTag = "MEGA SHOT"
		case barDown:
			banner = "BAR DOWN!!"
			bangerTag = "BAR DOWN"
		case screamer && topBins:
			banner = "UNREAL SCREAMER!!"
			bangerTag = "TOP BINS SCREAMER"
		case topBins:
			banner = "TOP BINS!!"
			bangerTag = "UPPER 90"
		case screamer:
			banner = "FROM DOWNTOWN!!"
			bangerTag = "SCREAMER"
		case b.ShotIsOneTimer:
			banner = "ONE-TIMER ROCKET!!"
			bangerTag = "ONE-TIMER"
		case isChip:
			banner = "FILTHY CHIP!!"
			bangerTag = "CHIP"
		case b.WasPerfect && b.ShotType == protocol.ShotTrivela:
			banner = "FILTHY TRIVELA!!"
			bangerTag = "GREEN TRIVELA"
		case b.WasPerfect && b.ShotType == protocol.ShotCurler:
			banner = "BANANA BANGER!!"
			bangerTag = "GREEN CURLER"
		case b.WasPerfect:
			banner = "LASER BEAM!!"
			bangerTag = "GREEN ROCKET"
		}

		if scorer != nil {
			superGain := s.Cfg.DribbleAndShot.SuperGainOnGoal
			if isBanger {
				superGain += 15.0
			}
			s.addSuper(scorer, superGain)
			if s.Phase != protocol.PhaseWarmup {
				scorer.Stats.Goals++
				if b.PrevTouchID != "" && b.PrevTouchID != scorer.ID &&
					b.PrevTouchTeam == scoringTeam && (s.SimTime-b.PrevTouchTime) <= assistWindowSec {
					if assister, ok := s.playerByID[b.PrevTouchID]; ok {
						assister.Stats.Assists++
					}
				}
			}
			if s.StreakTeam == scoringTeam && s.StreakPlayerID == scorer.ID {
				s.StreakCount++
			} else {
				s.StreakTeam = scoringTeam
				s.StreakPlayerID = scorer.ID
				s.StreakCount = 1
			}
			if s.StreakCount >= s.Cfg.Match.OnFireStreakRequired {
				if !scorer.OnFire {
					scorer.OnFire = true
					s.emit(protocol.EventMsg{
						Type:       protocol.TypeEvent,
						Event:      protocol.EventOnFire,
						PlayerID:   scorer.ID,
						BannerText: "HE'S ON FIRE!",
					})
				}
				if !isBanger {
					banner = "HE'S ON FIRE!"
				}
			}
		} else {
			s.StreakPlayerID = ""
			s.StreakTeam = -1
			s.StreakCount = 0
		}
	}

	// Goal explosion shockwave launches nearby players away from the net.
	expRadius := goalExplosionRadius
	shockSpeed := goalShockwaveSpeed
	if isBanger {
		expRadius = bangerExplosionRadius
		shockSpeed = bangerShockwaveSpeed
	}
	for _, p := range s.Players {
		dx := p.X - goalX
		dz := p.Z
		dist := math.Hypot(dx, dz)
		if dist > expRadius {
			continue
		}
		var dirX, dirZ float64
		if dist > 1e-4 {
			dirX, dirZ = dx/dist, dz/dist
		} else if scoringTeam == 0 {
			dirX, dirZ = -1, 0
		} else {
			dirX, dirZ = 1, 0
		}
		speed := shockSpeed * (1.0 - 0.35*(dist/expRadius))
		p.VX = dirX * speed
		p.VZ = dirZ * speed
		p.State = protocol.StateStunned
		p.Stun = goalShockwaveStun * s.bossStunMult(p)
		s.launchPlayerRagdoll(p, 8.0, 12.0)
		p.Charging = false
		p.LobCharging = false
		p.Charge = 0
		p.DiveTimer = 0
		p.DiveHitSomething = false
		s.activatePlayerBowling(p, "")
	}

	b.Owner = ""
	b.Mega = false
	b.Fire = false
	b.clearFlightState()
	b.clearShotMeta()
	b.LastPassFromID = ""
	b.LastPassTime = 0
	b.LastFlickFromID = ""
	b.LastFlickTime = 0

	if s.Phase == protocol.PhaseWarmup {
		team := scoringTeam
		s.emit(protocol.EventMsg{
			Type:       protocol.TypeEvent,
			Event:      protocol.EventGoalScored,
			Team:       &team,
			ScorerID:   scorerID,
			IsOwnGoal:  isOwnGoal,
			IsMega:     isMega,
			IsBanger:   isBanger,
			BangerTag:  bangerTag,
			ShotType:   shotType,
			ShotDist:   shotDist,
			BannerText: banner,
			X:          goalX,
			Z:          0,
		})
		s.ResetBallToCenter()
		s.Ball.Y = s.Cfg.DribbleAndShot.BallRadius + 1.2
		return
	}

	s.Score[scoringTeam]++
	scoreCopy := s.Score
	team := scoringTeam
	s.emit(protocol.EventMsg{
		Type:       protocol.TypeEvent,
		Event:      protocol.EventGoalScored,
		Team:       &team,
		ScorerID:   scorerID,
		IsOwnGoal:  isOwnGoal,
		IsMega:     isMega,
		IsBanger:   isBanger,
		BangerTag:  bangerTag,
		ShotType:   shotType,
		ShotDist:   shotDist,
		BannerText: banner,
		X:          goalX,
		Z:          0,
		Score:      &scoreCopy,
	})

	b.Active = false
	wasOvertime := s.Phase == protocol.PhaseOvertime
	s.Phase = protocol.PhaseGoal
	s.PhaseTimer = s.Cfg.Match.GoalCelebrationSeconds
	s.PendingMatchEnd = wasOvertime || s.Clock <= 0
	s.notifyPhaseChange()
}

func (s *Sim) tryTaunt(p *Player) {
	if p.TauntCooldown > 0 || p.State != protocol.StateNormal {
		return
	}
	p.Taunt = 0.5
	p.TauntCooldown = 2.5
	if s.Phase == protocol.PhasePlaying || s.Phase == protocol.PhaseOvertime || s.Phase == protocol.PhaseGoal {
		p.Stats.Taunts++
	}

	isStomp := false
	for _, other := range s.Players {
		if other.Team == p.Team {
			continue
		}
		if other.State != protocol.StateStunned && other.State != protocol.StateBellyFlop {
			continue
		}
		if math.Hypot(other.X-p.X, other.Z-p.Z) <= 2.0 {
			isStomp = true
			break
		}
	}

	phrase := "STAY DOWN!"
	if !isStomp {
		phrases := s.Cfg.Style.TauntPhrases
		if len(phrases) > 0 {
			phrase = phrases[rand.IntN(len(phrases))]
		} else {
			phrase = "BONK!"
		}
	}

	s.emit(protocol.EventMsg{
		Type:     protocol.TypeEvent,
		Event:    protocol.EventTaunt,
		PlayerID: p.ID,
		Phrase:   phrase,
		IsStomp:  isStomp,
		X:        p.X,
		Z:        p.Z,
	})
}

func (s *Sim) canHitPlayer(attacker, victim *Player) bool {
	if attacker.ID == victim.ID {
		return false
	}
	if victim.State == protocol.StateJuking || victim.State == protocol.StateHurdling {
		return false
	}
	if attacker.Team != victim.Team {
		return true
	}
	if s.Phase == protocol.PhaseGoal && s.Cfg.Match.FriendlyFirePostGoal {
		return true
	}
	return s.Cfg.Match.FriendlyFireInPlay
}

func (s *Sim) playerRadius(p *Player) float64 {
	r := s.Cfg.Player.Radius
	if p.IsBoss {
		r *= math.Max(1.0, s.Cfg.BossMode.Scale*0.85)
	}
	return r
}

func (s *Sim) bossKnockbackMult(p *Player) float64 {
	if p.IsBoss {
		return s.Cfg.BossMode.ShoveKnockbackMultiplier
	}
	return 1.0
}

func (s *Sim) bossStunMult(p *Player) float64 {
	if p.IsBoss {
		return s.Cfg.BossMode.StunDurationMultiplier
	}
	return 1.0
}

func (s *Sim) addSuper(p *Player, delta float64) {
	if delta <= 0 {
		return
	}
	p.Super = math.Min(100.0, p.Super+delta)
}

func (s *Sim) emit(ev protocol.EventMsg) {
	if s.EmitEvent != nil {
		s.EmitEvent(ev)
	}
}

func (s *Sim) notifyPhaseChange() {
	if s.OnPhaseChange != nil {
		s.OnPhaseChange()
	}
}

func (b *Ball) clearFlightState() {
	b.SpinY = 0
	b.SpinDip = 0
	b.FlightTime = 0
	b.ShotType = ""
	b.Perfect = false
}

func (b *Ball) clearShotMeta() {
	b.ShotOriginX = 0
	b.ShotOriginZ = 0
	b.ShotIsOneTimer = false
	b.WasPerfect = false
	b.HitPostAt = 0
	b.LastPostEventAt = 0
}

func (s *Sim) targetGoalX(team int) float64 {
	if team == 0 {
		return s.Cfg.Pitch.HalfLength
	}
	return -s.Cfg.Pitch.HalfLength
}

func (s *Sim) isClearingShot(p *Player) bool {
	halfL := s.Cfg.Pitch.HalfLength
	if p.Team == 0 && p.X < -halfL*0.45 && p.LastInput.DX < -0.5 {
		return true
	}
	if p.Team == 1 && p.X > halfL*0.45 && p.LastInput.DX > 0.5 {
		return true
	}
	return false
}

func normalizeShotType(st string) string {
	switch st {
	case protocol.ShotPower, protocol.ShotCurler, protocol.ShotTrivela, protocol.ShotChip, protocol.ShotLob:
		return st
	default:
		return ""
	}
}

// curlerBendDirZ returns the lateral Z direction an inside-foot curler bends toward
// so it starts wide outside the target post and curls back inside the mouth.
func curlerBendDirZ(targetZ, playerZ float64) float64 {
	if targetZ > 0.25 {
		return -1.0
	}
	if targetZ < -0.25 {
		return 1.0
	}
	if playerZ > 0.25 {
		return -1.0
	}
	return 1.0
}

func shotPitchVY(t, pitchLift float64) float64 {
	if pitchLift < -0.05 {
		return clampFloat(1.8+1.8*t+pitchLift*4.5, 0.8, 3.8)
	}
	if pitchLift > 0 {
		return clampFloat(3.2+2.8*t+pitchLift*18.0, 1.0, 15.0)
	}
	return 3.2 + 2.8*t
}

func sanitizeFloat(v float64) float64 {
	if math.IsNaN(v) || math.IsInf(v, 0) {
		return 0
	}
	return v
}

func curveSpinY(curveDir int, strength, t float64) float64 {
	curveFrac := math.Abs(float64(curveDir)) / 5.0
	spinMag := strength * curveFrac * (0.45 + 0.65*t)
	sign := 1.0
	if curveDir < 0 {
		sign = -1.0
	}
	return sign * spinMag
}

func clampInt(v, minV, maxV int) int {
	if v < minV {
		return minV
	}
	if v > maxV {
		return maxV
	}
	return v
}

func clampFloat(v, minV, maxV float64) float64 {
	if v < minV {
		return minV
	}
	if v > maxV {
		return maxV
	}
	return v
}

func rotateToward(current, target, maxStep float64) float64 {
	diff := math.Mod(target-current+math.Pi, 2*math.Pi)
	if diff < 0 {
		diff += 2 * math.Pi
	}
	diff -= math.Pi
	if math.Abs(diff) <= maxStep {
		return target
	}
	if diff > 0 {
		return current + maxStep
	}
	return current - maxStep
}
