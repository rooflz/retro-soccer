package game

import (
	"math"
	"testing"

	"cage-jam/internal/protocol"
)

func TestGoalieStaminaDrainAndDeflection(t *testing.T) {
	var events []protocol.EventMsg
	s := newTestSim(&events)
	p1 := s.AddPlayer("p1", "Red", 0, "none")
	p1.X, p1.Z = 0, 0
	g := s.Goalies[1]
	g.Z = 0

	// First normal hard shot: drains 35 stamina (34..48 m/s tier) and deflects outward.
	s.Ball = Ball{
		X: g.X - 1.4, Y: 0.6, Z: 0,
		VX: 40.0, VY: 0, VZ: 0,
		Active: true, LastTouchID: p1.ID, LastTouchTeam: 0, PrevTouchTeam: -1,
	}
	s.Step(testDt)

	if g.State != protocol.GoalieNormal {
		t.Fatalf("expected goalie NORMAL after 1 normal shot, got %s", g.State)
	}
	expectedStamina := s.Cfg.Goalie.MaxStamina - s.Cfg.Goalie.NormalShotDamage
	if math.Abs(g.Stamina-expectedStamina) > 1.0 {
		t.Fatalf("expected stamina ~%f, got %f", expectedStamina, g.Stamina)
	}
	if s.Ball.VX >= 0 {
		t.Fatalf("expected goalie to deflect ball back toward midfield (VX<0), got VX=%f", s.Ball.VX)
	}
	if _, ok := hasEvent(events, protocol.EventGoalieSave); !ok {
		t.Fatal("expected goalie_save event on clean deflection")
	}

	// On-fire shot deals 70 damage -> depletes remaining ~65 stamina and blasts goalie!
	s.Ball = Ball{
		X: g.X - 1.4, Y: 0.6, Z: g.Z,
		VX: 45.0, VY: 0, VZ: 0, Fire: true,
		Active: true, LastTouchID: p1.ID, LastTouchTeam: 0, PrevTouchTeam: -1,
	}
	s.Step(testDt)

	if g.State != protocol.GoalieStunned {
		t.Fatalf("expected goalie STUNNED after stamina depleted, got %s (stamina=%f)", g.State, g.Stamina)
	}
	if p1.Stats.GoaliesFlattened != 1 {
		t.Fatalf("expected GoaliesFlattened=1, got %d", p1.Stats.GoaliesFlattened)
	}
	if _, ok := hasEvent(events, protocol.EventGoalieBlasted); !ok {
		t.Fatal("expected goalie_blasted event")
	}
}

func TestGoalieDiveInstantStunAndKeeperRageRevenge(t *testing.T) {
	var events []protocol.EventMsg
	s := newTestSim(&events)
	p1 := s.AddPlayer("p1", "Red", 0, "none")
	g := s.Goalies[1]
	p1.X, p1.Z, p1.Rot = g.X-3.5, 0, math.Pi/2
	s.Ball.Active = false

	// Blitz Spear Dive into full-stamina opposing goalie -> instant stun!
	s.SetInput(p1.ID, protocol.InputMsg{DX: 1, DZ: 0, Turbo: true, ShootPressed: true})
	for i := 0; i < 12; i++ {
		s.Step(testDt)
		if g.State == protocol.GoalieStunned {
			break
		}
	}
	if g.State != protocol.GoalieStunned {
		t.Fatalf("expected goalie instant-stunned by Blitz Spear Dive, got %s", g.State)
	}
	if _, ok := hasEvent(events, protocol.EventGoalieBlasted); !ok {
		t.Fatal("expected goalie_blasted event from dive")
	}

	// Step until goalie exits STUNNED and enters RAGE, placing p1 right beside the goalie.
	events = nil
	for i := 0; i < 100; i++ {
		if g.State == protocol.GoalieStunned && g.Stun < 0.2 {
			p1.State = protocol.StateNormal
			p1.Stun = 0
			p1.X, p1.Z = g.X-1.5, g.Z
		}
		s.Step(testDt)
		if g.State == protocol.GoalieRage {
			break
		}
	}
	if g.State != protocol.GoalieRage {
		t.Fatalf("expected goalie to enter RAGE after stun, got %s", g.State)
	}
	if p1.State != protocol.StateStunned {
		t.Fatalf("expected p1 counter-blasted into STUNNED by Keeper Rage, got %s", p1.State)
	}
	if p1.VX >= -10.0 {
		t.Fatalf("expected p1 blasted away from Blue goal (VX<0), got VX=%f", p1.VX)
	}
	ev, ok := hasEvent(events, protocol.EventKeeperRevenge)
	if !ok || ev.BannerText != "KEEPER SAYS NO!" {
		t.Fatalf("expected keeper_revenge event, got ok=%v banner=%q", ok, ev.BannerText)
	}

	// Shoving goalie while in RAGE must have zero effect (immune).
	p1.State = protocol.StateNormal
	p1.Stun = 0
	p1.ShoveCooldown = 0
	p1.X, p1.Z, p1.Rot = g.X-2.1, g.Z, math.Pi/2
	g.RageHitCooldowns[p1.ID] = 1.0
	s.SetInput(p1.ID, protocol.InputMsg{ShootPressed: true})
	s.Step(testDt)
	if g.State != protocol.GoalieRage || g.Stamina != s.Cfg.Goalie.MaxStamina {
		t.Fatalf("expected goalie in RAGE to be immune to shoves, got state=%s stamina=%f", g.State, g.Stamina)
	}
}

func TestMegaShotBlastsThroughGoalie(t *testing.T) {
	var events []protocol.EventMsg
	s := newTestSim(&events)
	p1 := s.AddPlayer("p1", "Red", 0, "none")
	p1.X, p1.Z = 0, 0
	g := s.Goalies[1]
	g.Z = 0

	s.Ball = Ball{
		X: g.X - 1.4, Y: 0.6, Z: 0,
		VX: s.Cfg.DribbleAndShot.MegaShotSpeed, VY: 0, VZ: 0,
		Mega: true, Fire: true, Active: true,
		LastTouchID: p1.ID, LastTouchTeam: 0, PrevTouchTeam: -1,
	}
	s.Step(testDt)

	if g.State != protocol.GoalieStunned {
		t.Fatalf("expected MEGA SHOT to instantly flatten goalie, got %s", g.State)
	}
	if s.Ball.VX <= 20.0 {
		t.Fatalf("expected MEGA SHOT to punch straight through goalie, got VX=%f", s.Ball.VX)
	}
	if _, ok := hasEvent(events, protocol.EventGoalieBlasted); !ok {
		t.Fatal("expected goalie_blasted event on MEGA SHOT")
	}
}

func TestGoalieRushOutOn1v1AndHoldWhenDefended(t *testing.T) {
	s := newTestSim(nil)
	L := s.Cfg.Pitch.HalfLength
	attacker := s.AddPlayer("att", "Red", 0, "none")
	attacker.X, attacker.Z, attacker.Rot = L-8.5, 0, math.Pi/2
	s.Ball.Owner = attacker.ID
	g := s.Goalies[1]
	homeX := g.X

	// 1v1 inside rushOutDist (8.5m < 14.0m): keeper advances off goal line.
	for i := 0; i < 18; i++ {
		attacker.X = L - 8.5
		s.Step(testDt)
	}
	if g.X >= homeX-1.5 {
		t.Fatalf("expected keeper to rush out off goal line (%f), got X=%f", homeX, g.X)
	}

	// Add a Blue defender closer to goal than attacker: keeper retreats back toward homeX.
	def := s.AddPlayer("def", "Blue", 1, "none")
	def.X, def.Z = L-4.5, 0
	for i := 0; i < 45; i++ {
		attacker.X = L - 8.5
		def.X = L - 4.5
		s.Step(testDt)
	}
	if math.Abs(g.X-homeX) > 0.5 {
		t.Fatalf("expected keeper to return to home line (%f) when defender is closer, got X=%f", homeX, g.X)
	}
}

func TestGoalieReactionDelayAndDive(t *testing.T) {
	s := newTestSim(nil)
	p1 := s.AddPlayer("p1", "Red", 0, "none")
	p1.X, p1.Z, p1.Rot = 0, 0, math.Pi/2
	g := s.Goalies[1]
	g.Z = 0

	// Fire a fast corner shot from within 14m toward bottom post (+Z).
	s.Ball = Ball{
		X: s.Cfg.Pitch.HalfLength - 12.0, Y: 1.0, Z: 0,
		VX: 28.0, VY: 2.0, VZ: 6.8,
		Active: true, ShotType: protocol.ShotPower,
		LastTouchID: p1.ID, LastTouchTeam: 0, PrevTouchTeam: -1,
	}

	// During the first 0.067s (< 0.14s reactionDelaySec), keeper hasn't started diving yet.
	s.Step(testDt)
	s.Step(testDt)
	if g.ReactionTimer <= 0 || g.Diving != 0 {
		t.Fatalf("expected keeper still in reaction window, got ReactionTimer=%f Diving=%d", g.ReactionTimer, g.Diving)
	}

	// Step past the 0.14s reaction window -> keeper commits to dive (+1).
	dived := false
	for i := 0; i < 8; i++ {
		s.Step(testDt)
		if g.Diving == 1 {
			dived = true
			snap := s.Snapshot()
			if snap.Goalies[1].Diving != 1 {
				t.Fatalf("expected GoalieSnap.Diving=1, got %d", snap.Goalies[1].Diving)
			}
			break
		}
	}
	if !dived {
		t.Fatalf("expected keeper to dive toward +Z corner after reaction window, got Z=%f Diving=%d PerceivedTargetZ=%f",
			g.Z, g.Diving, g.PerceivedTargetZ)
	}
}

func TestGoaliePowerShotStaminaDamage(t *testing.T) {
	s := newTestSim(nil)
	p1 := s.AddPlayer("p1", "Red", 0, "none")
	g := s.Goalies[1]
	g.Z = 0

	// Weak/half-power shot (< 34 m/s) deals 20 stamina damage.
	s.Ball = Ball{
		X: g.X - 1.2, Y: 1.0, Z: 0,
		VX: 30.0, VY: 0, VZ: 0,
		Active: true, ShotType: protocol.ShotPower, Perfect: false,
		LastTouchID: p1.ID, LastTouchTeam: 0, PrevTouchTeam: -1,
	}
	s.Step(testDt)
	if math.Abs(g.Stamina-80.0) > 1.0 {
		t.Fatalf("expected weak power shot to leave ~80 stamina (20 dmg), got %f", g.Stamina)
	}

	// Mid power shot (34..48 m/s) deals 35 stamina damage.
	g.Stamina = s.Cfg.Goalie.MaxStamina
	s.Ball = Ball{
		X: g.X - 1.2, Y: 1.0, Z: 0,
		VX: 42.0, VY: 0, VZ: 0,
		Active: true, ShotType: protocol.ShotPower, Perfect: false,
		LastTouchID: p1.ID, LastTouchTeam: 0, PrevTouchTeam: -1,
	}
	s.Step(testDt)
	if math.Abs(g.Stamina-65.0) > 1.0 {
		t.Fatalf("expected mid power shot to leave ~65 stamina (35 dmg), got %f", g.Stamina)
	}

	// Fast shot (>= 48 m/s) deals 55 stamina damage regardless of Perfect flag.
	g.Stamina = s.Cfg.Goalie.MaxStamina
	s.Ball = Ball{
		X: g.X - 1.2, Y: 1.0, Z: 0,
		VX: 54.0, VY: 0, VZ: 0,
		Active: true, ShotType: protocol.ShotPower, Perfect: false,
		LastTouchID: p1.ID, LastTouchTeam: 0, PrevTouchTeam: -1,
	}
	s.Step(testDt)
	if math.Abs(g.Stamina-45.0) > 1.0 {
		t.Fatalf("expected fast shot to leave ~45 stamina (55 dmg), got %f", g.Stamina)
	}

	// Fast shot (>= 48 m/s, Perfect) also deals clean speed-scaled 55 stamina damage.
	g.Stamina = s.Cfg.Goalie.MaxStamina
	s.Ball = Ball{
		X: g.X - 1.2, Y: 1.0, Z: 0,
		VX: 54.0, VY: 0, VZ: 0,
		Active: true, ShotType: protocol.ShotPower, Perfect: true,
		LastTouchID: p1.ID, LastTouchTeam: 0, PrevTouchTeam: -1,
	}
	s.Step(testDt)
	if math.Abs(g.Stamina-45.0) > 1.0 {
		t.Fatalf("expected fast full-power shot to leave ~45 stamina (55 dmg), got %f", g.Stamina)
	}

	// On-fire shot deals 70 stamina damage.
	g.Stamina = s.Cfg.Goalie.MaxStamina
	s.Ball = Ball{
		X: g.X - 1.2, Y: 1.0, Z: 0,
		VX: 54.0, VY: 0, VZ: 0, Fire: true,
		Active: true, ShotType: protocol.ShotPower, Perfect: true,
		LastTouchID: p1.ID, LastTouchTeam: 0, PrevTouchTeam: -1,
	}
	s.Step(testDt)
	if math.Abs(g.Stamina-30.0) > 1.0 {
		t.Fatalf("expected on-fire shot to leave ~30 stamina (70 dmg), got %f", g.Stamina)
	}
}

func TestGoalieVerticalReachLetsHighBallPass(t *testing.T) {
	var events []protocol.EventMsg
	s := newTestSim(&events)
	p1 := s.AddPlayer("p1", "Red", 0, "none")
	g := s.Goalies[1]
	g.Z = 0
	g.Diving = 1 // even at diveReachHeight=4.0, y=4.5 (bottom-adj=4.33) sails over!

	s.Ball = Ball{
		X: g.X - 0.8, Y: 4.5, Z: 0,
		VX: 20.0, VY: 0, VZ: 0,
		Active: true, ShotType: protocol.ShotChip,
		LastTouchID: p1.ID, LastTouchTeam: 0, PrevTouchTeam: -1,
	}
	s.Step(testDt)

	if s.Ball.VX <= 0 {
		t.Fatalf("expected high ball above reach height to sail past keeper, got VX=%f", s.Ball.VX)
	}
	if _, ok := hasEvent(events, protocol.EventGoalieSave); ok {
		t.Fatal("did not expect goalie_save for ball sailing above reach height")
	}
}

func TestGoalieSavesMidfieldHalfPowerStraightShot(t *testing.T) {
	cases := []struct {
		name     string
		y        float64
		z        float64
		vx       float64
		vy       float64
		shotType string
	}{
		{name: "ground_power", y: 0.6, z: 0.0, vx: 26.0, vy: 0.0, shotType: protocol.ShotPower},
		{name: "chest_power", y: 1.8, z: 0.2, vx: 28.0, vy: 2.5, shotType: protocol.ShotPower},
		{name: "head_central_power", y: 2.9, z: -0.3, vx: 27.0, vy: 0.8, shotType: protocol.ShotPower},
		{name: "straight_default", y: 1.4, z: 0.0, vx: 24.0, vy: 1.5, shotType: ""},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			var events []protocol.EventMsg
			s := newTestSim(&events)
			p1 := s.AddPlayer("p1", "Red", 0, "none")
			p1.X, p1.Z = -2.0, 0.0
			g := s.Goalies[1]
			g.Z = 0

			s.Ball = Ball{
				X: s.Cfg.Pitch.HalfLength - 24.0, Y: tc.y, Z: tc.z,
				VX: tc.vx, VY: tc.vy, VZ: 0.0,
				Active: true, ShotType: tc.shotType,
				LastTouchID: p1.ID, LastTouchTeam: 0, PrevTouchTeam: -1,
			}

			saved := false
			for i := 0; i < 60 && s.Phase == protocol.PhasePlaying; i++ {
				s.Step(testDt)
				if _, ok := hasEvent(events, protocol.EventGoalieSave); ok {
					saved = true
					break
				}
			}

			if !saved {
				t.Fatalf("expected keeper to save midfield half-power shot %s (phase=%s score=%v ball=(%.2f,%.2f,%.2f) g=(%.2f,%.2f))",
					tc.name, s.Phase, s.Score, s.Ball.X, s.Ball.Y, s.Ball.Z, g.X, g.Z)
			}
			if g.State != protocol.GoalieNormal {
				t.Fatalf("expected keeper to stay NORMAL (not flattened) on half-power shot %s, got %s (stamina=%.1f)",
					tc.name, g.State, g.Stamina)
			}
			if s.Score[0] != 0 {
				t.Fatalf("expected no goal on midfield half-power shot %s", tc.name)
			}
		})
	}
}

func TestGoalieSweptCollisionPreventsFastTunneling(t *testing.T) {
	var events []protocol.EventMsg
	s := newTestSim(&events)
	p1 := s.AddPlayer("p1", "Red", 0, "none")
	p1.X, p1.Z = 0, 0
	g := s.Goalies[1]
	g.Z = 0

	// Fire a 48 m/s central shot from right in front of the keeper.
	// Also test an extreme single-tick jump that starts before g.X and would land past g.X without swept collision.
	s.Ball = Ball{
		X: g.X - 1.9, Y: 1.5, Z: 0,
		VX: 48.0, VY: 0, VZ: 0,
		Active: true, ShotType: protocol.ShotPower,
		LastTouchID: p1.ID, LastTouchTeam: 0, PrevTouchTeam: -1,
	}

	saved := false
	for i := 0; i < 6 && s.Phase == protocol.PhasePlaying; i++ {
		s.Step(testDt)
		if _, ok := hasEvent(events, protocol.EventGoalieSave); ok {
			saved = true
			break
		}
	}
	if !saved || s.Phase != protocol.PhasePlaying || s.Score[0] != 0 {
		t.Fatalf("expected swept save on 48 m/s central shot, got saved=%v phase=%s score=%v ball=(%.2f,%.2f,%.2f)",
			saved, s.Phase, s.Score, s.Ball.X, s.Ball.Y, s.Ball.Z)
	}
	if s.Ball.VX >= 0 {
		t.Fatalf("expected ball deflected outward (VX<0), got VX=%.2f", s.Ball.VX)
	}

	// Extreme single-step tunnel check (150 m/s moves 5.0m in 1 tick, jumping cleanly over the keeper circle).
	events = nil
	g.Stamina = s.Cfg.Goalie.MaxStamina
	s.Ball = Ball{
		X: g.X - 2.5, Y: 1.5, Z: 0,
		VX: 150.0, VY: 0, VZ: 0,
		Active: true, ShotType: protocol.ShotPower,
		LastTouchID: p1.ID, LastTouchTeam: 0, PrevTouchTeam: -1,
	}
	s.Step(testDt)
	if _, ok := hasEvent(events, protocol.EventGoalieSave); !ok {
		t.Fatalf("expected swept segment collision to catch extreme single-tick jump, phase=%s ball=(%.2f,%.2f,%.2f)",
			s.Phase, s.Ball.X, s.Ball.Y, s.Ball.Z)
	}
	if s.Ball.VX >= 0 || s.Score[0] != 0 {
		t.Fatalf("expected extreme shot deflected outward without scoring, VX=%.2f score=%v", s.Ball.VX, s.Score)
	}
}
