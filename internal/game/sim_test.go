package game

import (
	"math"
	"testing"

	"cage-jam/internal/config"
	"cage-jam/internal/protocol"
)

const testDt = 1.0 / 30.0

func newTestSim(events *[]protocol.EventMsg) *Sim {
	cfg := config.Default()
	s := NewSim(cfg)
	s.Phase = protocol.PhasePlaying
	s.EmitEvent = func(ev protocol.EventMsg) {
		if events != nil {
			*events = append(*events, ev)
		}
	}
	return s
}

func hasEvent(events []protocol.EventMsg, kind string) (protocol.EventMsg, bool) {
	for _, ev := range events {
		if ev.Event == kind {
			return ev, true
		}
	}
	return protocol.EventMsg{}, false
}

func TestChamferCornerReflection(t *testing.T) {
	s := newTestSim(nil)
	s.AddPlayer("p1", "Red", 0, "none").X = -15
	// Drive ball squarely into the +X,+Z 45° beveled corner.
	L0 := s.Cfg.Pitch.HalfLength
	W0 := s.Cfg.Pitch.HalfWidth
	s.Ball = Ball{
		X: L0 - 2.5, Y: s.Cfg.DribbleAndShot.BallRadius, Z: W0 - 2.5,
		VX: 20.0, VY: 0, VZ: 20.0,
		Active: true, LastTouchTeam: -1, PrevTouchTeam: -1,
	}

	s.Step(testDt)

	L := s.Cfg.Pitch.HalfLength
	W := s.Cfg.Pitch.HalfWidth
	B := s.Cfg.Pitch.CornerBevel
	r := s.Cfg.DribbleAndShot.BallRadius
	limit := L + W - B

	// Ball center must stay strictly inside the beveled corner plane by at least r.
	distFromCorner := (limit - (s.Ball.X + s.Ball.Z)) / math.Sqrt2
	if distFromCorner < r-1e-6 {
		t.Fatalf("ball penetrated chamfer corner: dist=%f < r=%f (pos=%f,%f)", distFromCorner, r, s.Ball.X, s.Ball.Z)
	}
	// Velocity must reflect cleanly inward toward (-X, -Z).
	if s.Ball.VX >= 0 || s.Ball.VZ >= 0 {
		t.Fatalf("expected inward reflection from (+X,+Z) corner, got vel=(%f,%f)", s.Ball.VX, s.Ball.VZ)
	}
	expectedSpeed := 20.0 * s.Cfg.Pitch.WallBounce
	if math.Abs(s.Ball.VX+expectedSpeed) > 1.0 || math.Abs(s.Ball.VZ+expectedSpeed) > 1.0 {
		t.Fatalf("unexpected reflected speed: got (%f,%f), want ~(%f,%f)", s.Ball.VX, s.Ball.VZ, -expectedSpeed, -expectedSpeed)
	}
}

func TestGoalpostRicochet(t *testing.T) {
	s := newTestSim(nil)
	s.Goalies[1].X = 0 // move goalie out of the way
	s.Goalies[1].Z = 10
	L := s.Cfg.Pitch.HalfLength
	GW := s.Cfg.Pitch.GoalHalfWidth

	s.Ball = Ball{
		X: L - 0.9, Y: s.Cfg.DribbleAndShot.BallRadius, Z: GW,
		VX: 25.0, VY: 0, VZ: 0,
		Active: true, LastTouchTeam: -1, PrevTouchTeam: -1,
	}

	s.Step(testDt)

	if s.Ball.VX >= 0 {
		t.Fatalf("expected ball to ricochet off right goalpost, got VX=%f (pos=%f,%f)", s.Ball.VX, s.Ball.X, s.Ball.Z)
	}
	if s.Phase == protocol.PhaseGoal {
		t.Fatal("ball hitting goalpost must not score a goal")
	}
}

func TestDribbleStealImmunityAndContactSteal(t *testing.T) {
	s := newTestSim(nil)
	p1 := s.AddPlayer("p1", "Red", 0, "none")
	p2 := s.AddPlayer("p2", "Blue", 1, "none")
	p1.X, p1.Z, p1.Rot = 0, 0, math.Pi/2
	p2.X, p2.Z, p2.Rot = 1.2, 0, -math.Pi/2

	// Loose ball near p1 should snap to p1 and grant steal immunity.
	s.Ball = Ball{
		X: 0.5, Y: s.Cfg.DribbleAndShot.BallRadius, Z: 0,
		Active: true, LastTouchTeam: -1, PrevTouchTeam: -1,
	}
	s.Step(testDt)

	if s.Ball.Owner != "p1" {
		t.Fatalf("expected p1 to pick up ball, got owner=%q", s.Ball.Owner)
	}
	if p1.StealImmunity <= 0 {
		t.Fatalf("expected positive steal immunity after pickup, got %f", p1.StealImmunity)
	}

	// Keep p2 adjacent while p1 still has steal immunity: p2 must NOT steal.
	p2.X, p2.Z = p1.X+1.4, p1.Z
	s.Step(testDt)
	if s.Ball.Owner != "p1" {
		t.Fatalf("expected steal immunity to protect p1, but owner became %q", s.Ball.Owner)
	}

	// Step past the 0.45s immunity window and bring p2 into contact: p2 should steal.
	for i := 0; i < 16; i++ {
		p2.X, p2.Z = p1.X+1.4, p1.Z
		s.Step(testDt)
		if s.Ball.Owner == "p2" {
			break
		}
	}
	if s.Ball.Owner != "p2" {
		t.Fatalf("expected p2 to steal after immunity expired, got owner=%q (immunity=%f)", s.Ball.Owner, p1.StealImmunity)
	}
	if p2.StealImmunity <= 0 {
		t.Fatalf("expected new owner p2 to receive steal immunity, got %f", p2.StealImmunity)
	}
}

func TestChargedShotAndMegaShot(t *testing.T) {
	var events []protocol.EventMsg
	s := newTestSim(&events)
	p1 := s.AddPlayer("p1", "Red", 0, "none")
	p1.X, p1.Z, p1.Rot = 0, 0, math.Pi/2
	s.Ball.Owner = p1.ID

	// 1. Charged normal shot (hold 0.3s -> speed between min and max).
	s.SetInput(p1.ID, protocol.InputMsg{ShootPressed: true, ShootHeld: true})
	for i := 0; i < 9; i++ {
		s.Step(testDt)
		s.SetInput(p1.ID, protocol.InputMsg{ShootHeld: true})
	}
	s.SetInput(p1.ID, protocol.InputMsg{ShootReleased: true})
	s.Step(testDt)

	if s.Ball.Owner != "" {
		t.Fatal("expected ball to be released on shot")
	}
	if s.Ball.Mega {
		t.Fatal("normal charged shot must not be MEGA")
	}
	speed := math.Hypot(s.Ball.VX, s.Ball.VZ)
	if speed <= s.Cfg.DribbleAndShot.MinShotSpeed || speed >= s.Cfg.DribbleAndShot.MaxShotSpeed {
		t.Fatalf("expected charged shot speed between %f and %f, got %f",
			s.Cfg.DribbleAndShot.MinShotSpeed, s.Cfg.DribbleAndShot.MaxShotSpeed, speed)
	}
	if _, ok := hasEvent(events, protocol.EventKick); !ok {
		t.Fatal("expected kick event")
	}

	// 2. MEGA SHOT (Super == 100 and held >= 0.70 * ShotChargeTimeSec = 0.504s).
	events = nil
	p1.PickupCooldown = 0
	p1.Super = 100
	s.Ball.Owner = p1.ID
	s.SetInput(p1.ID, protocol.InputMsg{ShootPressed: true, ShootHeld: true})
	for i := 0; i < 16; i++ {
		s.Step(testDt)
		s.SetInput(p1.ID, protocol.InputMsg{ShootHeld: true})
	}
	s.SetInput(p1.ID, protocol.InputMsg{ShootReleased: true})
	s.Step(testDt)

	if !s.Ball.Mega || !s.Ball.Fire {
		t.Fatalf("expected MEGA and fire flags on ball, got mega=%v fire=%v", s.Ball.Mega, s.Ball.Fire)
	}
	if p1.Super != 0 {
		t.Fatalf("expected super reset to 0 after MEGA SHOT, got %f", p1.Super)
	}
	megaSpeed := math.Hypot(s.Ball.VX, s.Ball.VZ)
	if math.Abs(megaSpeed-s.Cfg.DribbleAndShot.MegaShotSpeed) > 0.5 {
		t.Fatalf("expected mega shot speed ~%f, got %f", s.Cfg.DribbleAndShot.MegaShotSpeed, megaSpeed)
	}
	if _, ok := hasEvent(events, protocol.EventMegaShot); !ok {
		t.Fatal("expected mega_shot event")
	}
}

func TestTeammatePass(t *testing.T) {
	var events []protocol.EventMsg
	s := newTestSim(&events)
	p1 := s.AddPlayer("p1", "Red1", 0, "none")
	p2 := s.AddPlayer("p2", "Red2", 0, "none")
	p1.X, p1.Z, p1.Rot = 0, 0, math.Pi/2
	p2.X, p2.Z = 2, 10
	s.Ball.Owner = p1.ID

	s.SetInput(p1.ID, protocol.InputMsg{PassPressed: true})
	s.Step(testDt)

	if s.Ball.Owner != "" {
		t.Fatal("expected ball released on pass")
	}
	if s.Ball.VZ <= 15.0 {
		t.Fatalf("expected pass aimed toward teammate at +Z, got vel=(%f,%f)", s.Ball.VX, s.Ball.VZ)
	}
	if p1.Super != s.Cfg.DribbleAndShot.SuperGainOnPass {
		t.Fatalf("expected super gain %f on pass, got %f", s.Cfg.DribbleAndShot.SuperGainOnPass, p1.Super)
	}
	if _, ok := hasEvent(events, protocol.EventPass); !ok {
		t.Fatal("expected pass event")
	}
}

func TestQuickShoveHitAndBallPop(t *testing.T) {
	var events []protocol.EventMsg
	s := newTestSim(&events)
	p1 := s.AddPlayer("p1", "Red", 0, "none")
	p2 := s.AddPlayer("p2", "Blue", 1, "none")
	p1.X, p1.Z, p1.Rot = 0, 0, math.Pi/2
	p2.X, p2.Z, p2.Rot = 2.0, 0, -math.Pi/2
	s.Ball.Owner = p2.ID
	p2.StealImmunity = 0.4 // shove must still dislodge the ball

	s.SetInput(p1.ID, protocol.InputMsg{ShootPressed: true})
	s.Step(testDt)

	if p2.State != protocol.StateStunned {
		t.Fatalf("expected p2 STUNNED after quick shove, got %s", p2.State)
	}
	if s.Ball.Owner != "" || s.Ball.VY <= 0 {
		t.Fatalf("expected ball popped upward, got owner=%q vy=%f", s.Ball.Owner, s.Ball.VY)
	}
	if p1.Stats.ShovesLanded != 1 || p2.Stats.TimesFlattened != 1 {
		t.Fatalf("unexpected shove stats: p1.Shoves=%d p2.Flat=%d", p1.Stats.ShovesLanded, p2.Stats.TimesFlattened)
	}
	if p1.Super != s.Cfg.DribbleAndShot.SuperGainOnShove {
		t.Fatalf("expected super gain %f, got %f", s.Cfg.DribbleAndShot.SuperGainOnShove, p1.Super)
	}
	if _, ok := hasEvent(events, protocol.EventShoveHit); !ok {
		t.Fatal("expected shove_hit event")
	}
}

func TestBlitzSpearDiveHitAndWhiff(t *testing.T) {
	// 1. Successful Blitz Spear Dive.
	var events []protocol.EventMsg
	s := newTestSim(&events)
	p1 := s.AddPlayer("p1", "Red", 0, "none")
	p2 := s.AddPlayer("p2", "Blue", 1, "none")
	p1.X, p1.Z, p1.Rot = 0, 0, math.Pi/2
	p2.X, p2.Z = 4.0, 0

	s.SetInput(p1.ID, protocol.InputMsg{DX: 1, DZ: 0, Turbo: true, ShootPressed: true})
	s.Step(testDt)
	if p1.State != protocol.StateDiving {
		t.Fatalf("expected p1 DIVING, got %s", p1.State)
	}
	if p1.Turbo >= 100.0-s.Cfg.Shove.DiveTurboCost+0.1 {
		t.Fatalf("expected turbo cost deducted, got turbo=%f", p1.Turbo)
	}
	for i := 0; i < 12; i++ {
		s.Step(testDt)
	}
	if p2.State != protocol.StateStunned {
		t.Fatalf("expected p2 STUNNED by Blitz Spear Dive, got %s", p2.State)
	}
	if p1.State != protocol.StateNormal {
		t.Fatalf("expected attacker to recover cleanly to NORMAL on dive hit, got %s", p1.State)
	}
	if _, ok := hasEvent(events, protocol.EventShoveHit); !ok {
		t.Fatal("expected shove_hit event on dive hit")
	}

	// 2. Whiffed Blitz Spear Dive -> BELLY_FLOP + dive_whiff event.
	events = nil
	s2 := newTestSim(&events)
	a := s2.AddPlayer("p1", "Red", 0, "none")
	a.X, a.Z, a.Rot = 0, 0, math.Pi/2
	s2.SetInput(a.ID, protocol.InputMsg{DX: 1, DZ: 0, Turbo: true, ShootPressed: true})
	for i := 0; i < 15; i++ {
		s2.Step(testDt)
		if a.State == protocol.StateBellyFlop {
			break
		}
	}
	if a.State != protocol.StateBellyFlop {
		t.Fatalf("expected BELLY_FLOP after whiffed dive, got %s", a.State)
	}
	if a.Stats.DiveWhiffs != 1 {
		t.Fatalf("expected DiveWhiffs=1, got %d", a.Stats.DiveWhiffs)
	}
	if _, ok := hasEvent(events, protocol.EventDiveWhiff); !ok {
		t.Fatal("expected dive_whiff event")
	}
}

func TestHumanBowlingChainReaction(t *testing.T) {
	var events []protocol.EventMsg
	s := newTestSim(&events)
	p1 := s.AddPlayer("p1", "Red1", 0, "none")
	p2 := s.AddPlayer("p2", "Blue1", 1, "none")
	p3 := s.AddPlayer("p3", "Blue2", 1, "none")

	p1.X, p1.Z, p1.Rot = -2.0, 0, math.Pi/2
	p2.X, p2.Z = 0.0, 0
	p3.X, p3.Z = 2.6, 0

	// Shove p2 into p3.
	s.SetInput(p1.ID, protocol.InputMsg{ShootPressed: true})
	for i := 0; i < 12; i++ {
		s.Step(testDt)
		if p3.State == protocol.StateStunned {
			break
		}
	}

	if p3.State != protocol.StateStunned {
		t.Fatalf("expected p3 STUNNED by Human Bowling chain, got %s", p3.State)
	}
	if p1.Stats.BowlingStrikes < 1 {
		t.Fatalf("expected p1 BowlingStrikes >= 1, got %d", p1.Stats.BowlingStrikes)
	}
	ev, ok := hasEvent(events, protocol.EventBowlingStrike)
	if !ok {
		t.Fatal("expected bowling_strike event")
	}
	if ev.StrikerID != p1.ID || ev.VictimID != p3.ID {
		t.Fatalf("unexpected bowling_strike payload: striker=%q victim=%q", ev.StrikerID, ev.VictimID)
	}
}

func TestGoalOwnGoalOnFireAndLateHits(t *testing.T) {
	var events []protocol.EventMsg
	s := newTestSim(&events)
	p1 := s.AddPlayer("p1", "Red", 0, "none")
	p2 := s.AddPlayer("p2", "Blue", 1, "none")
	r1 := s.AddPlayer("r1", "RedMate", 0, "none")
	p1.X, p1.Z = -10, 0
	r1.X, r1.Z = -8, 0
	p2.X, p2.Z = 10, 0
	s.Goalies[0].Z = 10
	s.Goalies[1].Z = 10

	// Goal 1 by p1.
	s.Ball = Ball{
		X: s.Cfg.Pitch.HalfLength + 0.2, Y: 1.0, Z: 0,
		VX: 10, Active: true, LastTouchID: p1.ID, LastTouchTeam: 0, PrevTouchTeam: -1,
	}
	s.Step(testDt)
	if s.Phase != protocol.PhaseGoal || s.Score != [2]int{1, 0} {
		t.Fatalf("expected GOAL phase and score [1,0], got phase=%s score=%v", s.Phase, s.Score)
	}
	ev, ok := hasEvent(events, protocol.EventGoalScored)
	if !ok || ev.IsOwnGoal {
		t.Fatalf("expected normal goal_scored event, got ok=%v own=%v", ok, ev.IsOwnGoal)
	}

	// Test Post-Goal Late Hit with friendly fire enabled (p1 shoves teammate r1).
	events = nil
	p1.State = protocol.StateNormal
	p1.Stun = 0
	r1.State = protocol.StateNormal
	r1.Stun = 0
	p1.X, p1.Z, p1.Rot = 0, 0, math.Pi/2
	r1.X, r1.Z = 1.8, 0
	s.SetInput(p1.ID, protocol.InputMsg{ShootPressed: true})
	s.Step(testDt)
	if r1.State != protocol.StateStunned {
		t.Fatalf("expected teammate r1 STUNNED by friendly-fire late hit during GOAL phase, got %s", r1.State)
	}
	if p1.Stats.LateHits != 1 {
		t.Fatalf("expected LateHits=1, got %d", p1.Stats.LateHits)
	}
	if _, ok := hasEvent(events, protocol.EventLateHit); !ok {
		t.Fatal("expected late_hit event during GOAL phase")
	}

	// Advance through GOAL celebration + countdown to PLAYING, score Goal 2 by p1 -> On Fire!
	events = nil
	s.Phase = protocol.PhasePlaying
	s.Goalies[1].Z = 10
	s.Ball = Ball{
		X: s.Cfg.Pitch.HalfLength + 0.2, Y: 1.0, Z: 0,
		VX: 10, Active: true, LastTouchID: p1.ID, LastTouchTeam: 0, PrevTouchTeam: -1,
	}
	s.Step(testDt)
	if !p1.OnFire {
		t.Fatal("expected p1 On Fire after 2 consecutive unanswered goals")
	}
	if _, ok := hasEvent(events, protocol.EventOnFire); !ok {
		t.Fatal("expected on_fire event")
	}

	// Score an Own Goal by p1 into Red's own net (X < -halfLength).
	events = nil
	s.Phase = protocol.PhasePlaying
	s.Goalies[0].Z = 10
	s.Ball = Ball{
		X: -s.Cfg.Pitch.HalfLength - 0.2, Y: 1.0, Z: 0,
		VX: -10, Active: true, LastTouchID: p1.ID, LastTouchTeam: 0, PrevTouchTeam: -1,
	}
	s.Step(testDt)
	if s.Score != [2]int{2, 1} {
		t.Fatalf("expected score [2,1] after own goal, got %v", s.Score)
	}
	if p1.Stats.OwnGoals != 1 {
		t.Fatalf("expected p1 OwnGoals=1, got %d", p1.Stats.OwnGoals)
	}
	if p1.OnFire {
		t.Fatal("expected p1 On Fire extinguished when opposing team scored via own goal")
	}
	ogEv, ok := hasEvent(events, protocol.EventGoalScored)
	if !ok || !ogEv.IsOwnGoal || ogEv.BannerText != "OWN GOAL?!" {
		t.Fatalf("expected OWN GOAL?! event, got ok=%v own=%v banner=%q", ok, ogEv.IsOwnGoal, ogEv.BannerText)
	}
}

func TestTauntStompOnDownedOpponent(t *testing.T) {
	var events []protocol.EventMsg
	s := newTestSim(&events)
	p1 := s.AddPlayer("p1", "Red", 0, "none")
	p2 := s.AddPlayer("p2", "Blue", 1, "none")
	p1.X, p1.Z = 0, 0
	p2.X, p2.Z = 1.5, 0
	p2.State = protocol.StateStunned
	p2.Stun = 1.0

	s.SetInput(p1.ID, protocol.InputMsg{TauntPressed: true})
	s.Step(testDt)

	ev, ok := hasEvent(events, protocol.EventTaunt)
	if !ok {
		t.Fatal("expected taunt event")
	}
	if !ev.IsStomp || ev.Phrase != "STAY DOWN!" {
		t.Fatalf("expected stomp taunt STAY DOWN!, got isStomp=%v phrase=%q", ev.IsStomp, ev.Phrase)
	}
	if p1.Stats.Taunts != 1 {
		t.Fatalf("expected Taunts=1, got %d", p1.Stats.Taunts)
	}
}

func chargeAndShoot(s *Sim, p *Player, ticks int, shotType string, aimZ float64, hasAim bool) {
	s.Ball.Owner = p.ID
	p.PickupCooldown = 0
	p.Charging = false
	p.Charge = 0
	p.AimZ = 0
	p.ShotType = ""
	for i := 0; i < ticks; i++ {
		s.SetInput(p.ID, protocol.InputMsg{
			ShootPressed: i == 0,
			ShootHeld:    true,
			ShotType:     shotType,
			AimZ:         aimZ,
			HasAim:       hasAim,
		})
		s.Step(testDt)
	}
	s.SetInput(p.ID, protocol.InputMsg{
		ShootReleased: true,
		ShotType:      shotType,
		AimZ:          aimZ,
		HasAim:        hasAim,
	})
	s.Step(testDt)
}

func TestGoalAnchoredCornerAiming(t *testing.T) {
	s := newTestSim(nil)
	s.Goalies[1] = nil // open net to isolate aiming geometry
	L := s.Cfg.Pitch.HalfLength
	p1 := s.AddPlayer("p1", "Red", 0, "none")
	p1.X, p1.Z, p1.Rot = L-14.0, 0, math.Pi/2

	// Bottom post (+1.0).
	chargeAndShoot(s, p1, 16, protocol.ShotPower, 1.0, true)
	if s.Ball.VZ <= 3.0 {
		t.Fatalf("expected AimZ=+1.0 shot angled toward +Z post, got vel=(%f,%f)", s.Ball.VX, s.Ball.VZ)
	}
	posZCross := 0.0
	for i := 0; i < 40; i++ {
		s.Step(testDt)
		if s.Ball.X >= L {
			posZCross = s.Ball.Z
			break
		}
	}

	// Top post (-1.0).
	s2 := newTestSim(nil)
	s2.Goalies[1] = nil // open net to isolate aiming geometry
	p2 := s2.AddPlayer("p2", "Red", 0, "none")
	p2.X, p2.Z, p2.Rot = L-14.0, 0, math.Pi/2
	chargeAndShoot(s2, p2, 16, protocol.ShotPower, -1.0, true)
	if s2.Ball.VZ >= -3.0 {
		t.Fatalf("expected AimZ=-1.0 shot angled toward -Z post, got vel=(%f,%f)", s2.Ball.VX, s2.Ball.VZ)
	}
	negZCross := 0.0
	for i := 0; i < 40; i++ {
		s2.Step(testDt)
		if s2.Ball.X >= L {
			negZCross = s2.Ball.Z
			break
		}
	}

	if posZCross <= 2.5 || negZCross >= -2.5 {
		t.Fatalf("expected distinct corner trajectories, got posZCross=%f negZCross=%f", posZCross, negZCross)
	}

	// Verify keyboard sweep fallback integrates AimZ when HasAim is false.
	s3 := newTestSim(nil)
	p3 := s3.AddPlayer("p3", "Red", 0, "none")
	p3.X, p3.Z, p3.Rot = 10, 0, math.Pi/2
	s3.Ball.Owner = p3.ID
	for i := 0; i < 6; i++ {
		s3.SetInput(p3.ID, protocol.InputMsg{
			DZ:           1.0,
			ShootPressed: i == 0,
			ShootHeld:    true,
			HasAim:       false,
		})
		s3.Step(testDt)
	}
	if p3.AimZ <= 0.3 {
		t.Fatalf("expected keyboard sweep to integrate AimZ > 0.3, got %f", p3.AimZ)
	}
}

func TestMonotonicPowerScalingAndHoldAtMax(t *testing.T) {
	shootAtNorm := func(norm float64) (*Sim, []protocol.EventMsg) {
		var events []protocol.EventMsg
		s := newTestSim(&events)
		s.Goalies[1] = nil
		p := s.AddPlayer("p1", "Red", 0, "none")
		p.X, p.Z, p.Rot = 4, 0, math.Pi/2
		s.Ball.Owner = p.ID
		p.Charging = true
		p.Charge = norm * s.Cfg.DribbleAndShot.ShotChargeTimeSec
		s.SetInput(p.ID, protocol.InputMsg{
			HasLookAim:    true,
			AimYaw:        math.Pi / 2,
			AimPitch:      0,
			ShootReleased: true,
		})
		s.Step(testDt)
		return s, events
	}

	sLow, evLow := shootAtNorm(0.1)
	sMid, evMid := shootAtNorm(0.5)
	sMax, evMax := shootAtNorm(1.0)

	lowSpeed := math.Hypot(sLow.Ball.VX, sLow.Ball.VZ)
	midSpeed := math.Hypot(sMid.Ball.VX, sMid.Ball.VZ)
	maxSpeed := math.Hypot(sMax.Ball.VX, sMax.Ball.VZ)

	if !(lowSpeed < midSpeed && midSpeed < maxSpeed) {
		t.Fatalf("expected strictly monotonic shot speeds: t=0.1 (%.2f) < t=0.5 (%.2f) < t=1.0 (%.2f)",
			lowSpeed, midSpeed, maxSpeed)
	}

	// Pinpoint accuracy: zero lateral scatter at every charge level when aiming straight along +X.
	for name, sim := range map[string]*Sim{"t=0.1": sLow, "t=0.5": sMid, "t=1.0": sMax} {
		if math.Abs(sim.Ball.VZ) > 1e-6 {
			t.Fatalf("expected zero lateral scatter for %s straight shot, got VZ=%.6f", name, sim.Ball.VZ)
		}
	}

	// No blunder or perfect_shot popup events emitted; clean EventKick emitted for all tiers.
	for name, evs := range map[string][]protocol.EventMsg{"t=0.1": evLow, "t=0.5": evMid, "t=1.0": evMax} {
		if _, ok := hasEvent(evs, protocol.EventShotBlunder); ok {
			t.Fatalf("did not expect shot_blunder for %s", name)
		}
		if _, ok := hasEvent(evs, protocol.EventPerfectShot); ok {
			t.Fatalf("did not expect perfect_shot for %s", name)
		}
		if _, ok := hasEvent(evs, protocol.EventKick); !ok {
			t.Fatalf("expected kick event for %s", name)
		}
	}
	if !sMax.Ball.Perfect || !sMax.Ball.WasPerfect {
		t.Fatalf("expected full-power shot (t=1.0) to set Perfect/WasPerfect for flair & banger goals")
	}
	if sLow.Ball.Perfect || sMid.Ball.Perfect {
		t.Fatalf("did not expect partial shots to set Perfect: low=%v mid=%v", sLow.Ball.Perfect, sMid.Ball.Perfect)
	}

	// Holding well past ShotChargeTimeSec clamps cleanly at 100% without auto-releasing or blundering.
	var holdEvents []protocol.EventMsg
	sHold := newTestSim(&holdEvents)
	pH := sHold.AddPlayer("p1", "Red", 0, "none")
	pH.X, pH.Z, pH.Rot = 4, 0, math.Pi/2
	sHold.Ball.Owner = pH.ID
	for i := 0; i < 40; i++ {
		sHold.SetInput(pH.ID, protocol.InputMsg{
			HasLookAim:   true,
			AimYaw:       math.Pi / 2,
			AimPitch:     0,
			ShootPressed: i == 0,
			ShootHeld:    true,
		})
		sHold.Step(testDt)
	}
	if sHold.Ball.Owner != pH.ID {
		t.Fatalf("expected ball to remain held cleanly at 100%% charge without auto-releasing, owner=%q", sHold.Ball.Owner)
	}
	if math.Abs(pH.Charge-sHold.Cfg.DribbleAndShot.ShotChargeTimeSec) > 1e-6 {
		t.Fatalf("expected charge clamped at ShotChargeTimeSec (%.3f), got %.6f", sHold.Cfg.DribbleAndShot.ShotChargeTimeSec, pH.Charge)
	}
	if _, ok := hasEvent(holdEvents, protocol.EventShotBlunder); ok {
		t.Fatal("did not expect shot_blunder while holding at 100%% charge")
	}

	// Releasing after holding past max fires cleanly at full MaxShotSpeed with zero scatter.
	sHold.SetInput(pH.ID, protocol.InputMsg{
		HasLookAim:    true,
		AimYaw:        math.Pi / 2,
		AimPitch:      0,
		ShootReleased: true,
	})
	sHold.Step(testDt)
	heldMaxSpeed := math.Hypot(sHold.Ball.VX, sHold.Ball.VZ)
	if math.Abs(heldMaxSpeed-sHold.Cfg.DribbleAndShot.MaxShotSpeed) > 0.25 {
		t.Fatalf("expected max-hold release speed ~%.2f, got %.2f", sHold.Cfg.DribbleAndShot.MaxShotSpeed, heldMaxSpeed)
	}
	if math.Abs(sHold.Ball.VZ) > 1e-6 {
		t.Fatalf("expected zero lateral scatter after max hold release, got VZ=%.6f", sHold.Ball.VZ)
	}
	if _, ok := hasEvent(holdEvents, protocol.EventShotBlunder); ok {
		t.Fatal("did not expect shot_blunder on release after max hold")
	}
}

func TestOneTimerVolleyPowerBoost(t *testing.T) {
	// Normal shot at t=1.0 without a preceding pass.
	sBase := newTestSim(nil)
	sBase.Goalies[1] = nil
	pb := sBase.AddPlayer("p1", "Red", 0, "none")
	pb.X, pb.Z, pb.Rot = 6, 0, math.Pi/2
	sBase.Ball.Owner = pb.ID
	pb.Charging = true
	pb.Charge = sBase.Cfg.DribbleAndShot.ShotChargeTimeSec
	sBase.SetInput(pb.ID, protocol.InputMsg{
		HasLookAim:    true,
		AimYaw:        math.Pi / 2,
		AimPitch:      0,
		ShootReleased: true,
	})
	sBase.Step(testDt)
	baseSpeed := math.Hypot(sBase.Ball.VX, sBase.Ball.VZ)

	// One-Timer shot right after receiving a teammate pass gets +15% power boost.
	var events []protocol.EventMsg
	s := newTestSim(&events)
	s.Goalies[1] = nil
	p1 := s.AddPlayer("p1", "Red1", 0, "none")
	p2 := s.AddPlayer("p2", "Red2", 0, "none")
	p1.X, p1.Z, p1.Rot = 2, 5, math.Pi/2
	p2.X, p2.Z, p2.Rot = 6, 0, math.Pi/2
	s.Ball.Owner = p1.ID

	s.SetInput(p1.ID, protocol.InputMsg{PassPressed: true})
	s.Step(testDt)
	for i := 0; i < 15 && s.Ball.Owner != p2.ID; i++ {
		s.Step(testDt)
	}
	if s.Ball.Owner != p2.ID {
		t.Fatalf("expected p2 to receive pass, owner=%q", s.Ball.Owner)
	}

	p2.Charging = true
	p2.Charge = s.Cfg.DribbleAndShot.ShotChargeTimeSec
	s.SetInput(p2.ID, protocol.InputMsg{
		HasLookAim:    true,
		AimYaw:        math.Pi / 2,
		AimPitch:      0,
		ShootReleased: true,
	})
	s.Step(testDt)

	oneTimerSpeed := math.Hypot(s.Ball.VX, s.Ball.VZ)
	wantRatio := 1.15
	gotRatio := oneTimerSpeed / baseSpeed
	if math.Abs(gotRatio-wantRatio) > 0.02 {
		t.Fatalf("expected one-timer speed boost ~%.2fx (base=%.2f oneTimer=%.2f), got %.3fx",
			wantRatio, baseSpeed, oneTimerSpeed, gotRatio)
	}
	if !s.Ball.ShotIsOneTimer || !s.Ball.Perfect || !s.Ball.WasPerfect {
		t.Fatalf("expected one-timer metadata and Perfect/WasPerfect flags, isOneTimer=%v perfect=%v wasPerfect=%v",
			s.Ball.ShotIsOneTimer, s.Ball.Perfect, s.Ball.WasPerfect)
	}
	if _, ok := hasEvent(events, protocol.EventPerfectShot); ok {
		t.Fatal("did not expect EventPerfectShot popup on one-timer volley")
	}
}

func TestCurlerInwardAndTrivelaOutwardLateBreak(t *testing.T) {
	// 1. Inside-foot Curler from 14m out aiming bottom corner (+1.0):
	// starts wider (+Z) than straight line and curves inward (-Z) with negative SpinY.
	sCurl := newTestSim(nil)
	sCurl.Goalies[1] = nil
	L := sCurl.Cfg.Pitch.HalfLength
	targetPostZ := sCurl.Cfg.Pitch.GoalHalfWidth - (sCurl.Cfg.DribbleAndShot.BallRadius + goalPostRadius + 0.07)
	pC := sCurl.AddPlayer("p1", "Red", 0, "none")
	pC.X, pC.Z, pC.Rot = L-14.0, 0, math.Pi/2
	chargeAndShoot(sCurl, pC, 16, protocol.ShotCurler, 1.0, true)

	if sCurl.Ball.ShotType != protocol.ShotCurler {
		t.Fatalf("expected ShotType=curler, got %q", sCurl.Ball.ShotType)
	}
	if sCurl.Ball.SpinY >= -10.0 {
		t.Fatalf("expected negative SpinY (bending inward -Z) for bottom-corner curler, got %f", sCurl.Ball.SpinY)
	}
	startVZ := sCurl.Ball.VZ
	straightVZ := sCurl.Ball.VX * (targetPostZ / 14.0)
	if startVZ <= straightVZ {
		t.Fatalf("expected curler to launch wider (+Z) than straight line (%f), got VZ=%f", straightVZ, startVZ)
	}
	for i := 0; i < 6; i++ {
		sCurl.Step(testDt)
	}
	if sCurl.Ball.VZ >= startVZ-1.5 {
		t.Fatalf("expected curler VZ to bend inward (-Z) during flight: startVZ=%f now=%f", startVZ, sCurl.Ball.VZ)
	}

	// 2. Outside-foot Trivela from 24m out aiming bottom corner (+1.0):
	// starts inside (smaller +Z than straight line) and whips sharply outward (+Z) after 0.14s.
	sTriv := newTestSim(nil)
	sTriv.Goalies[1] = nil
	pT := sTriv.AddPlayer("p1", "Red", 0, "none")
	pT.X, pT.Z, pT.Rot = L-24.0, 0, math.Pi/2
	chargeAndShoot(sTriv, pT, 16, protocol.ShotTrivela, 1.0, true)

	if sTriv.Ball.ShotType != protocol.ShotTrivela {
		t.Fatalf("expected ShotType=trivela, got %q", sTriv.Ball.ShotType)
	}
	if sTriv.Ball.SpinY <= 10.0 {
		t.Fatalf("expected positive SpinY (bending outward +Z) for bottom-corner trivela, got %f", sTriv.Ball.SpinY)
	}
	trivStartVZ := sTriv.Ball.VZ
	trivStraightVZ := sTriv.Ball.VX * (targetPostZ / 24.0)
	if trivStartVZ >= trivStraightVZ {
		t.Fatalf("expected trivela to launch inside straight line (%f), got VZ=%f", trivStraightVZ, trivStartVZ)
	}

	// Measure early delta-VZ over 3 ticks (t < 0.14s) vs late delta-VZ over 3 ticks (t >= 0.14s).
	prevVZ := sTriv.Ball.VZ
	for i := 0; i < 3; i++ {
		sTriv.Step(testDt)
	}
	earlyDeltaVZ := sTriv.Ball.VZ - prevVZ

	// Advance past 0.14s ramp threshold.
	sTriv.Step(testDt) // t = 0.133s
	sTriv.Step(testDt) // t = 0.167s
	midVZ := sTriv.Ball.VZ
	for i := 0; i < 3; i++ {
		sTriv.Step(testDt)
	}
	lateDeltaVZ := sTriv.Ball.VZ - midVZ

	if lateDeltaVZ <= earlyDeltaVZ*1.8 {
		t.Fatalf("expected late-breaking trivela swerve: lateDeltaVZ=%f should far exceed earlyDeltaVZ=%f", lateDeltaVZ, earlyDeltaVZ)
	}
}

func TestChipArcsOverStandingKeeperAndScores(t *testing.T) {
	var events []protocol.EventMsg
	s := newTestSim(&events)
	p1 := s.AddPlayer("p1", "Red", 0, "none")
	p1.X, p1.Z, p1.Rot = s.Cfg.Pitch.HalfLength-14.0, 0, math.Pi/2
	g := s.Goalies[1]
	g.Z = 0

	// Green chip from 14m out against standing keeper at center.
	chargeAndShoot(s, p1, 16, protocol.ShotChip, 0, true)
	if s.Ball.ShotType != protocol.ShotChip {
		t.Fatalf("expected ShotType=chip, got %q", s.Ball.ShotType)
	}

	clearedKeeper := false
	maxY := s.Ball.Y
	for i := 0; i < 60 && s.Phase == protocol.PhasePlaying; i++ {
		prevX := s.Ball.X
		s.Step(testDt)
		if s.Ball.Y > maxY {
			maxY = s.Ball.Y
		}
		if prevX <= g.X && s.Ball.X >= g.X && s.Ball.Y > s.Cfg.Goalie.ReachHeight {
			clearedKeeper = true
		}
	}
	if !clearedKeeper {
		t.Fatalf("expected chip to clear keeper reachHeight (%f), maxY=%f keeperX=%f ballX=%f ballY=%f",
			s.Cfg.Goalie.ReachHeight, maxY, g.X, s.Ball.X, s.Ball.Y)
	}
	if s.Phase != protocol.PhaseGoal || s.Score[0] != 1 {
		t.Fatalf("expected chip to drop under crossbar (%f) and score, got phase=%s score=%v ball=(%f,%f,%f)",
			s.Cfg.Pitch.GoalHeight, s.Phase, s.Score, s.Ball.X, s.Ball.Y, s.Ball.Z)
	}
}

func TestPostHitEmitsEventAndBarDownBanger(t *testing.T) {
	// 1. Side goalpost ricochet emits post_hit with defending team and coordinates.
	var postEvents []protocol.EventMsg
	sPost := newTestSim(&postEvents)
	sPost.Goalies[1] = nil
	L := sPost.Cfg.Pitch.HalfLength
	GW := sPost.Cfg.Pitch.GoalHalfWidth
	GH := sPost.Cfg.Pitch.GoalHeight

	sPost.Ball = Ball{
		X: L - 0.9, Y: sPost.Cfg.DribbleAndShot.BallRadius, Z: GW,
		VX: 25.0, VY: 0, VZ: 0,
		Active: true, LastTouchTeam: -1, PrevTouchTeam: -1,
	}
	sPost.Step(testDt)

	postEv, ok := hasEvent(postEvents, protocol.EventPostHit)
	if !ok {
		t.Fatal("expected post_hit event on goalpost ricochet")
	}
	if postEv.Team == nil || *postEv.Team != 1 {
		t.Fatalf("expected defending team 1 on +X goalpost hit, got %v", postEv.Team)
	}
	if math.Abs(postEv.X-L) > 1e-6 || math.Abs(postEv.Z-GW) > 1e-6 {
		t.Fatalf("expected post_hit at (%f,%f), got (%f,%f)", L, GW, postEv.X, postEv.Z)
	}

	// 2. Crossbar underside ricochet emits post_hit, bounces downward, and scores BAR DOWN banger.
	var events []protocol.EventMsg
	s := newTestSim(&events)
	s.Goalies[1] = nil
	p1 := s.AddPlayer("p1", "Red", 0, "none")
	p1.X, p1.Z = 16.0, 0
	s.Ball = Ball{
		X: L - 0.75, Y: GH - 0.25, Z: 0,
		VX: 28.0, VY: 2.0, VZ: 0,
		ShotOriginX: 16.0, ShotOriginZ: 0,
		Active: true, LastTouchID: p1.ID, LastTouchTeam: 0, PrevTouchTeam: -1,
	}

	for i := 0; i < 6 && s.Phase == protocol.PhasePlaying; i++ {
		s.Step(testDt)
	}

	if _, ok := hasEvent(events, protocol.EventPostHit); !ok {
		t.Fatal("expected post_hit event on crossbar bar-down ricochet")
	}
	if s.Ball.VY >= 0 {
		t.Fatalf("expected downward VY after underside crossbar clip, got %f", s.Ball.VY)
	}
	goalEv, ok := hasEvent(events, protocol.EventGoalScored)
	if !ok {
		t.Fatalf("expected goal_scored event after bar-down bounce, phase=%s ball=(%f,%f,%f)", s.Phase, s.Ball.X, s.Ball.Y, s.Ball.Z)
	}
	if !goalEv.IsBanger || goalEv.BangerTag != "BAR DOWN" || goalEv.BannerText != "BAR DOWN!!" {
		t.Fatalf("expected BAR DOWN banger goal, got isBanger=%v tag=%q banner=%q", goalEv.IsBanger, goalEv.BangerTag, goalEv.BannerText)
	}
	wantSuper := s.Cfg.DribbleAndShot.SuperGainOnGoal + 15.0
	if math.Abs(p1.Super-wantSuper) > 1e-6 {
		t.Fatalf("expected scorer super=%f (+15 banger bonus), got %f", wantSuper, p1.Super)
	}
}

func TestScreamerAndTopBinsBangerDetection(t *testing.T) {
	// 1. Long-range upper-90 shot triggers TOP BINS SCREAMER.
	var events []protocol.EventMsg
	s := newTestSim(&events)
	s.Goalies[1] = nil
	p1 := s.AddPlayer("p1", "Red", 0, "none")
	p1.X, p1.Z = 4.0, 0
	L := s.Cfg.Pitch.HalfLength
	GW := s.Cfg.Pitch.GoalHalfWidth

	s.Ball = Ball{
		X: L - 0.6, Y: 2.35, Z: GW - 1.0,
		VX: 34.0, VY: 0, VZ: 0,
		ShotOriginX: 4.0, ShotOriginZ: 0.0,
		ShotType: protocol.ShotPower, WasPerfect: true, Perfect: true,
		Active: true, LastTouchID: p1.ID, LastTouchTeam: 0, PrevTouchTeam: -1,
	}
	for i := 0; i < 4 && s.Phase == protocol.PhasePlaying; i++ {
		s.Step(testDt)
	}

	ev, ok := hasEvent(events, protocol.EventGoalScored)
	if !ok {
		t.Fatalf("expected goal_scored event, phase=%s ball=(%f,%f,%f)", s.Phase, s.Ball.X, s.Ball.Y, s.Ball.Z)
	}
	if !ev.IsBanger || ev.ShotDist < 17.5 || ev.BangerTag != "TOP BINS SCREAMER" {
		t.Fatalf("expected TOP BINS SCREAMER banger (dist>=17.5), got isBanger=%v dist=%f tag=%q banner=%q",
			ev.IsBanger, ev.ShotDist, ev.BangerTag, ev.BannerText)
	}

	// 2. End-to-end charged green curler from >52.2m (0.58 * HalfLength) keeps WasPerfect/ShotOrigin and scores a banger.
	var curlEvents []protocol.EventMsg
	s2 := newTestSim(&curlEvents)
	s2.Goalies[1] = nil
	p2 := s2.AddPlayer("p1", "Red", 0, "none")
	p2.X, p2.Z, p2.Rot = L-55.0, 0, math.Pi/2
	chargeAndShoot(s2, p2, 16, protocol.ShotCurler, 0.7, true)
	for i := 0; i < 100 && s2.Phase == protocol.PhasePlaying; i++ {
		s2.Step(testDt)
	}
	curlEv, ok := hasEvent(curlEvents, protocol.EventGoalScored)
	if !ok {
		t.Fatalf("expected long-range green curler to score, phase=%s ball=(%f,%f,%f)", s2.Phase, s2.Ball.X, s2.Ball.Y, s2.Ball.Z)
	}
	screamerDist := s2.Cfg.Pitch.HalfLength * 0.58
	if !curlEv.IsBanger || curlEv.ShotDist < screamerDist || curlEv.BangerTag == "" {
		t.Fatalf("expected banger on long-range green curler, got isBanger=%v dist=%f want>=%f tag=%q",
			curlEv.IsBanger, curlEv.ShotDist, screamerDist, curlEv.BangerTag)
	}
}

func TestQuickJukeIFramesAndAnkleBreaker(t *testing.T) {
	var events []protocol.EventMsg
	s := newTestSim(&events)
	carrier := s.AddPlayer("p1", "Red", 0, "none")
	def := s.AddPlayer("p2", "Blue", 1, "none")
	carrier.X, carrier.Z, carrier.Rot = 0, 0, math.Pi/2
	def.X, def.Z, def.Rot = 2.0, 0, -math.Pi/2
	s.Ball.Owner = carrier.ID

	// Carrier starts a quick juke perpendicularly while defender throws a shove.
	s.SetInput(carrier.ID, protocol.InputMsg{JukePressed: true, DX: 0, DZ: -1})
	s.SetInput(def.ID, protocol.InputMsg{ShootPressed: true})
	s.Step(testDt)

	if carrier.State != protocol.StateJuking {
		t.Fatalf("expected carrier StateJuking, got %s", carrier.State)
	}
	if s.Ball.Owner != carrier.ID {
		t.Fatalf("expected carrier to keep ball through shove via juke i-frames, got owner=%q", s.Ball.Owner)
	}
	if carrier.Turbo > s.Cfg.Player.TurboMax-s.Cfg.Skills.JukeTurboCost+0.01 {
		t.Fatalf("expected juke turbo cost deducted, got turbo=%.2f", carrier.Turbo)
	}
	if _, ok := hasEvent(events, protocol.EventJuke); !ok {
		t.Fatal("expected juke event")
	}

	// Next tick checks Ankle Breaker against the whiffed defender.
	s.Step(testDt)
	ev, ok := hasEvent(events, protocol.EventAnkleBreaker)
	if !ok {
		t.Fatalf("expected ankle_breaker event against whiffed shove, def.State=%s def.ShoveCD=%.2f dist=%.2f",
			def.State, def.ShoveCooldown, math.Hypot(def.X-carrier.X, def.Z-carrier.Z))
	}
	if ev.AttackerID != carrier.ID || ev.VictimID != def.ID || ev.BannerText != "ANKLES BROKEN!" {
		t.Fatalf("unexpected ankle_breaker payload: %+v", ev)
	}
	if carrier.Super < s.Cfg.Skills.AnkleBreakerSuperGain {
		t.Fatalf("expected carrier Super >= %.1f, got %.1f", s.Cfg.Skills.AnkleBreakerSuperGain, carrier.Super)
	}
	if def.State != protocol.StateSlideRecover || def.Stun <= 0 {
		t.Fatalf("expected whiffed defender in SLIDE_RECOVER with stun, got state=%s stun=%.2f", def.State, def.Stun)
	}

	// Also verify juke i-frames dodge an incoming slide tackle cleanly.
	events = nil
	s2 := newTestSim(&events)
	c2 := s2.AddPlayer("p1", "Red", 0, "none")
	d2 := s2.AddPlayer("p2", "Blue", 1, "none")
	c2.X, c2.Z, c2.Rot = 0, 0, math.Pi/2
	d2.X, d2.Z, d2.Rot = 2.2, 0, -math.Pi/2
	s2.Ball.Owner = c2.ID
	s2.SetInput(c2.ID, protocol.InputMsg{JukePressed: true, DX: 0, DZ: 1})
	s2.SetInput(d2.ID, protocol.InputMsg{SlidePressed: true, DX: -1, DZ: 0})
	s2.Step(testDt)
	s2.Step(testDt)
	if c2.State == protocol.StateStunned || s2.Ball.Owner != c2.ID {
		t.Fatalf("expected juke i-frames to dodge slide tackle, c2.State=%s owner=%q", c2.State, s2.Ball.Owner)
	}
	if _, ok := hasEvent(events, protocol.EventAnkleBreaker); !ok {
		t.Fatal("expected ankle_breaker event when dodging a slide tackle")
	}
}

func TestRainbowFlickHurdlesOverSlideTackle(t *testing.T) {
	var events []protocol.EventMsg
	s := newTestSim(&events)
	carrier := s.AddPlayer("p1", "Red", 0, "none")
	def := s.AddPlayer("p2", "Blue", 1, "none")
	carrier.X, carrier.Z, carrier.Rot = 0, 0, math.Pi/2
	def.X, def.Z, def.Rot = 2.4, 0, -math.Pi/2
	s.Ball.Owner = carrier.ID

	// Carrier triggers Rainbow Flick while defender launches a Slide Tackle straight at them.
	s.SetInput(carrier.ID, protocol.InputMsg{FlickPressed: true, DX: 1, DZ: 0})
	s.SetInput(def.ID, protocol.InputMsg{SlidePressed: true, DX: -1, DZ: 0})
	s.Step(testDt)

	if carrier.State != protocol.StateHurdling {
		t.Fatalf("expected carrier StateHurdling, got %s", carrier.State)
	}
	if s.Ball.Owner != "" || s.Ball.VY <= 8.0 {
		t.Fatalf("expected ball launched upward cleanly, got owner=%q vy=%.2f", s.Ball.Owner, s.Ball.VY)
	}
	ev, ok := hasEvent(events, protocol.EventRainbowFlick)
	if !ok || ev.BannerText != "RAINBOW FLICK!" {
		t.Fatalf("expected RAINBOW FLICK! event, got ok=%v banner=%q", ok, ev.BannerText)
	}

	// Step through the hurdle while slider passes underneath.
	maxBallY := s.Ball.Y
	for i := 0; i < 10; i++ {
		s.Step(testDt)
		if s.Ball.Y > maxBallY {
			maxBallY = s.Ball.Y
		}
		if carrier.State == protocol.StateStunned {
			t.Fatalf("hurdling carrier must be immune to slide tackle, stunned on tick %d", i+2)
		}
	}
	if maxBallY < 2.8 {
		t.Fatalf("expected flicked ball to arc ~3.0m+ high, got maxY=%.2f", maxBallY)
	}
	if _, ok := hasEvent(events, protocol.EventAnkleBreaker); !ok {
		t.Fatal("expected ankle_breaker event when hurdling over a sliding defender")
	}
}

func TestSlideTackleDispossessesAndBlocksShot(t *testing.T) {
	// 1. Dispossess ball carrier cleanly with lighter knockback and +20 Super.
	var events []protocol.EventMsg
	s := newTestSim(&events)
	carrier := s.AddPlayer("p1", "Red", 0, "none")
	def := s.AddPlayer("p2", "Blue", 1, "none")
	carrier.X, carrier.Z, carrier.Rot = 0, 0, math.Pi/2
	def.X, def.Z, def.Rot = 2.6, 0, -math.Pi/2
	s.Ball.Owner = carrier.ID

	s.SetInput(def.ID, protocol.InputMsg{SlidePressed: true, DX: -1, DZ: 0})
	s.Step(testDt)
	if _, ok := hasEvent(events, protocol.EventSlideTackle); !ok {
		t.Fatal("expected slide_tackle event")
	}
	for i := 0; i < 6 && carrier.State != protocol.StateStunned; i++ {
		s.Step(testDt)
	}
	if carrier.State != protocol.StateStunned {
		t.Fatalf("expected carrier stunned by slide tackle, got %s", carrier.State)
	}
	if s.Ball.Owner != "" || s.Ball.VX >= -5.0 {
		t.Fatalf("expected ball popped loose along slide direction (-X), got owner=%q vx=%.2f", s.Ball.Owner, s.Ball.VX)
	}
	if def.State != protocol.StateNormal {
		t.Fatalf("expected defender to exit cleanly to NORMAL on slide hit, got %s", def.State)
	}
	if def.Super != 20.0 {
		t.Fatalf("expected defender +20 Super on slide dispossession, got %.1f", def.Super)
	}
	if _, ok := hasEvent(events, protocol.EventShoveHit); !ok {
		t.Fatal("expected shove_hit event on slide tackle dispossession")
	}

	// 2. Block a low shot with CLUTCH BLOCK!
	events = nil
	s2 := newTestSim(&events)
	d2 := s2.AddPlayer("p2", "Blue", 1, "none")
	d2.X, d2.Z, d2.Rot = 12.0, 1.8, math.Pi // facing -Z toward the shot path
	s2.Ball = Ball{
		X: 12.0, Y: 0.9, Z: 0.0,
		VX: 28.0, VY: 0.0, VZ: 0.0,
		ShotType: protocol.ShotPower, Active: true,
		LastTouchTeam: 0, PrevTouchTeam: -1,
	}
	s2.SetInput(d2.ID, protocol.InputMsg{SlidePressed: true, DX: 0, DZ: -1})
	for i := 0; i < 4; i++ {
		s2.Step(testDt)
		if _, ok := hasEvent(events, protocol.EventClutchBlock); ok {
			break
		}
	}
	cbEv, ok := hasEvent(events, protocol.EventClutchBlock)
	if !ok || cbEv.BannerText != "CLUTCH BLOCK!" {
		t.Fatalf("expected CLUTCH BLOCK! event, got ok=%v banner=%q ball=(%.2f,%.2f,%.2f)",
			ok, cbEv.BannerText, s2.Ball.X, s2.Ball.Y, s2.Ball.Z)
	}
	if s2.Ball.VX >= 0 || s2.Ball.VY <= 0 {
		t.Fatalf("expected blocked shot deflected outward (-X) and popped up, got vel=(%.2f,%.2f,%.2f)",
			s2.Ball.VX, s2.Ball.VY, s2.Ball.VZ)
	}
	if d2.Super != 20.0 {
		t.Fatalf("expected defender +20 Super on clutch block, got %.1f", d2.Super)
	}
}

func TestJockeyBeatsJukeAndInterceptsPass(t *testing.T) {
	// 1. Jockeying defender cleanly beats a juking carrier (completes RPS loop).
	var events []protocol.EventMsg
	s := newTestSim(&events)
	carrier := s.AddPlayer("p1", "Red", 0, "none")
	def := s.AddPlayer("p2", "Blue", 1, "none")
	carrier.X, carrier.Z, carrier.Rot = 0, 0, math.Pi/2
	def.X, def.Z, def.Rot = 2.0, 0, -math.Pi/2
	s.Ball.Owner = carrier.ID

	s.SetInput(carrier.ID, protocol.InputMsg{JukePressed: true, DX: 1, DZ: 0})
	s.SetInput(def.ID, protocol.InputMsg{JockeyHeld: true, ShootPressed: true}) // must NOT shove while jockeying
	s.Step(testDt) // enters JUKING / JOCKEY at dist=2.0m
	s.Step(testDt) // carrier dashes within JockeyInterceptRadius (1.85m)

	if s.Ball.Owner != def.ID {
		t.Fatalf("expected jockeying defender to beat juke and steal ball, got owner=%q carrier=%s def=%s",
			s.Ball.Owner, carrier.State, def.State)
	}
	if carrier.State != protocol.StateNormal {
		t.Fatalf("expected attacker's juke canceled to NORMAL, got %s", carrier.State)
	}
	if def.Super < s.Cfg.Skills.JockeySuperGain {
		t.Fatalf("expected defender Super >= %.1f, got %.1f", s.Cfg.Skills.JockeySuperGain, def.Super)
	}
	ev, ok := hasEvent(events, protocol.EventIntercept)
	if !ok || ev.BannerText != "READ LIKE A BOOK!" || ev.PlayerID != def.ID || ev.VictimID != carrier.ID {
		t.Fatalf("expected READ LIKE A BOOK! intercept event, got ok=%v ev=%+v", ok, ev)
	}
	if _, shoved := hasEvent(events, protocol.EventShoveHit); shoved {
		t.Fatal("must not trigger quick shove when holding Jockey")
	}

	// 2. Jockeying defender auto-intercepts a fast incoming pass within 1.85m.
	events = nil
	s2 := newTestSim(&events)
	d2 := s2.AddPlayer("p2", "Blue", 1, "none")
	d2.X, d2.Z = 6.0, 0.0
	s2.Ball = Ball{
		X: 4.0, Y: 1.2, Z: 0.0,
		VX: 20.0, VY: 0.0, VZ: 0.0,
		Active: true, LastTouchTeam: 0, PrevTouchTeam: -1,
	}
	s2.SetInput(d2.ID, protocol.InputMsg{JockeyHeld: true})
	for i := 0; i < 6 && s2.Ball.Owner != d2.ID; i++ {
		s2.Step(testDt)
	}
	if s2.Ball.Owner != d2.ID {
		t.Fatalf("expected jockeying defender to snag incoming pass, got owner=%q ball=(%.2f,%.2f,%.2f)",
			s2.Ball.Owner, s2.Ball.X, s2.Ball.Y, s2.Ball.Z)
	}
	if d2.Super < s2.Cfg.Skills.JockeySuperGain {
		t.Fatalf("expected defender Super >= %.1f on pass intercept, got %.1f", s2.Cfg.Skills.JockeySuperGain, d2.Super)
	}
	pEv, ok := hasEvent(events, protocol.EventIntercept)
	if !ok || pEv.BannerText != "READ LIKE A BOOK!" {
		t.Fatalf("expected READ LIKE A BOOK! intercept event on fast pass, got ok=%v ev=%+v", ok, pEv)
	}
}

func TestLookToAimPitchControlsElevation(t *testing.T) {
	shootAtPitch := func(pitch, norm float64) *Sim {
		s := newTestSim(nil)
		s.Goalies[1] = nil
		p := s.AddPlayer("p1", "Red", 0, "none")
		p.X, p.Z, p.Rot = 0, 0, math.Pi/2
		s.Ball.Owner = p.ID
		p.Charging = true
		p.Charge = norm * s.Cfg.DribbleAndShot.ShotChargeTimeSec
		s.SetInput(p.ID, protocol.InputMsg{
			HasLookAim:    true,
			AimYaw:        math.Pi / 2,
			AimPitch:      pitch,
			ShootReleased: true,
		})
		s.Step(testDt)
		return s
	}

	// Note: 1 tick of gravity + SpinDip=3.5 pulls VY down by (24.0 + 3.5)/30 = 0.917 m/s on launch tick.
	sLow := shootAtPitch(-0.25, 0.6)
	sLevel := shootAtPitch(0.0, 0.6)
	sHigh := shootAtPitch(0.40, 0.6)

	if sLow.Ball.VY >= 2.2 {
		t.Fatalf("expected low driven ground shot looking down, got VY=%.2f", sLow.Ball.VY)
	}
	if sLevel.Ball.VY < 3.5 || sLevel.Ball.VY > 5.2 {
		t.Fatalf("expected mid-height shot looking level, got VY=%.2f", sLevel.Ball.VY)
	}
	if sHigh.Ball.VY < 9.5 || sHigh.Ball.VY > 15.0 {
		t.Fatalf("expected high lofted shot looking up, got VY=%.2f", sHigh.Ball.VY)
	}
	if !(sLow.Ball.VY < sLevel.Ball.VY && sLevel.Ball.VY < sHigh.Ball.VY) {
		t.Fatalf("expected elevation ordering low (%.2f) < level (%.2f) < high (%.2f)",
			sLow.Ball.VY, sLevel.Ball.VY, sHigh.Ball.VY)
	}
}

func TestLookToAimShootingAndQECurveSpin(t *testing.T) {
	shootLook := func(yaw, pitch float64, curveDir int, normCharge float64) (*Sim, []protocol.EventMsg) {
		var events []protocol.EventMsg
		s := newTestSim(&events)
		s.Goalies[1] = nil
		p := s.AddPlayer("p1", "Red", 0, "none")
		p.X, p.Z, p.Rot = 0, 0, yaw
		p.AimYaw, p.AimPitch = yaw, pitch
		s.Ball.Owner = p.ID
		p.Charging = true
		p.Charge = normCharge * s.Cfg.DribbleAndShot.ShotChargeTimeSec
		s.SetInput(p.ID, protocol.InputMsg{
			HasLookAim:    true,
			AimYaw:        yaw,
			AimPitch:      pitch,
			CurveDir:      curveDir,
			ShootReleased: true,
		})
		s.Step(testDt)
		return s, events
	}

	// 1. AimYaw launches directly along (sin(yaw), cos(yaw)) regardless of goal direction.
	yaw := math.Pi/2 + 0.35
	sYaw, _ := shootLook(yaw, 0.0, 0, 0.75)
	gotYaw := math.Atan2(sYaw.Ball.VX, sYaw.Ball.VZ)
	if math.Abs(gotYaw-yaw) > 0.05 {
		t.Fatalf("expected shot direction yaw=%.3f, got %.3f (vx=%.2f vz=%.2f)", yaw, gotYaw, sYaw.Ball.VX, sYaw.Ball.VZ)
	}

	// 2. AimPitch controls vertical loft: looking down (-0.2) < level (0.0) < looking up (+0.35).
	sDown, _ := shootLook(math.Pi/2, -0.2, 0, 0.75)
	sFlat, _ := shootLook(math.Pi/2, 0.0, 0, 0.75)
	sUp, _ := shootLook(math.Pi/2, 0.35, 0, 0.75)
	if !(sDown.Ball.VY < sFlat.Ball.VY && sFlat.Ball.VY < sUp.Ball.VY) {
		t.Fatalf("expected pitch loft ordering down (%.2f) < flat (%.2f) < up (%.2f)",
			sDown.Ball.VY, sFlat.Ball.VY, sUp.Ball.VY)
	}

	// 3. Q (CurveDir=-3) bends LEFT (-Z when attacking +X) and E (CurveDir=+3) bends RIGHT (+Z when attacking +X).
	sLeft, _ := shootLook(math.Pi/2, 0.05, -3, 0.75)
	if sLeft.Ball.SpinY >= 0 || sLeft.Ball.ShotType != protocol.ShotCurler {
		t.Fatalf("expected negative SpinY and ShotCurler for Q curve left, got spinY=%.2f type=%q", sLeft.Ball.SpinY, sLeft.Ball.ShotType)
	}
	for i := 0; i < 8; i++ {
		sLeft.Step(testDt)
	}
	if sLeft.Ball.VZ >= -1.0 || sLeft.Ball.Z >= -0.2 {
		t.Fatalf("expected Q curve shot to bend LEFT (-Z), got z=%.2f vz=%.2f", sLeft.Ball.Z, sLeft.Ball.VZ)
	}

	sRight, _ := shootLook(math.Pi/2, 0.05, 3, 0.75)
	if sRight.Ball.SpinY <= 0 || sRight.Ball.ShotType != protocol.ShotCurler {
		t.Fatalf("expected positive SpinY and ShotCurler for E curve right, got spinY=%.2f type=%q", sRight.Ball.SpinY, sRight.Ball.ShotType)
	}
	for i := 0; i < 8; i++ {
		sRight.Step(testDt)
	}
	if sRight.Ball.VZ <= 1.0 || sRight.Ball.Z <= 0.2 {
		t.Fatalf("expected E curve shot to bend RIGHT (+Z), got z=%.2f vz=%.2f", sRight.Ball.Z, sRight.Ball.VZ)
	}

	// 4. RMB quick-tap Lob lifts smoothly with clamp(LobMinUpVel*(0.72+0.35*t) + max(0, pitchLift)*7.0, 8.5, 16.5)
	// and lightly leads an aligned teammate without any blunder.
	var lobEvents []protocol.EventMsg
	sLob := newTestSim(&lobEvents)
	p1 := sLob.AddPlayer("p1", "Red1", 0, "none")
	mate := sLob.AddPlayer("p2", "Red2", 0, "none")
	p1.X, p1.Z = 0, 0
	mate.X, mate.Z = 14, 3.0 // within ±25° of +X
	sLob.Ball.Owner = p1.ID
	sLob.SetInput(p1.ID, protocol.InputMsg{
		HasLookAim:  true,
		AimYaw:      math.Pi / 2,
		AimPitch:    0.1,
		LobPressed:  true,
		LobHeld:     true,
		LobReleased: true,
	})
	sLob.Step(testDt)
	if sLob.Ball.ShotType != protocol.ShotLob {
		t.Fatalf("expected ShotLob, got %q", sLob.Ball.ShotType)
	}
	if sLob.Ball.VY < 7.8 || sLob.Ball.VY > 16.5 {
		t.Fatalf("expected quick-tap lob VY in [7.8, 16.5] after 1 tick gravity, got %.2f", sLob.Ball.VY)
	}
	if sLob.Ball.VZ <= 0.5 {
		t.Fatalf("expected quick-tap lob to lightly lead aligned teammate at +Z, got vz=%.2f", sLob.Ball.VZ)
	}
	if _, bl := hasEvent(lobEvents, protocol.EventShotBlunder); bl {
		t.Fatal("quick-tap RMB lob must not trigger awful_early blunder")
	}

	// 5. R cancels charge with zero blunder.
	var cancelEvents []protocol.EventMsg
	sCancel := newTestSim(&cancelEvents)
	pc := sCancel.AddPlayer("p1", "Red", 0, "none")
	sCancel.Ball.Owner = pc.ID
	pc.Charging = true
	pc.Charge = 0.5
	sCancel.SetInput(pc.ID, protocol.InputMsg{CancelPressed: true, ShootReleased: true})
	sCancel.Step(testDt)
	if pc.Charging || pc.Charge != 0 || sCancel.Ball.Owner != pc.ID {
		t.Fatalf("expected R to cancel charge cleanly while keeping ball, charging=%v charge=%.2f owner=%q",
			pc.Charging, pc.Charge, sCancel.Ball.Owner)
	}
	if _, bl := hasEvent(cancelEvents, protocol.EventShotBlunder); bl {
		t.Fatal("cancel charge must not emit blunder")
	}
}

func TestJumpAerialHeaderAndFreeBallVolley(t *testing.T) {
	// 1. Space launches player upward and mid-air collision emits EventHeader along AimYaw.
	var events []protocol.EventMsg
	s := newTestSim(&events)
	s.Goalies[1] = nil
	p := s.AddPlayer("p1", "Red", 0, "none")
	p.X, p.Z, p.Rot = 0, 0, math.Pi/2
	s.Ball = Ball{
		X: 25, Y: 5.0, Z: 25, Active: true, LastTouchTeam: -1, PrevTouchTeam: -1,
	}

	s.SetInput(p.ID, protocol.InputMsg{JumpPressed: true, HasLookAim: true, AimYaw: math.Pi / 2, AimPitch: 0.2})
	s.Step(testDt)
	if p.Y <= 0.1 || p.VY <= 0 {
		t.Fatalf("expected jump to lift player off ground, got Y=%.2f VY=%.2f", p.Y, p.VY)
	}
	snap := s.Snapshot()
	if snap.Players[0].Y != p.Y || snap.Players[0].VY != p.VY {
		t.Fatalf("expected Snapshot to include player Y/VY, got (%f,%f)", snap.Players[0].Y, snap.Players[0].VY)
	}

	// Bring airborne ball right to player's head height.
	p.Y = 0.9
	p.VY = 1.0
	s.Ball = Ball{
		X: p.X + 0.5, Y: p.Y + 1.55, Z: p.Z,
		VX: -6.0, VY: 0.5, VZ: 0.0,
		Active: true, LastTouchTeam: 1, PrevTouchTeam: -1,
	}
	s.Step(testDt)
	hEv, ok := hasEvent(events, protocol.EventHeader)
	if !ok || hEv.PlayerID != p.ID || hEv.BannerText != "HEADER!" {
		t.Fatalf("expected EventHeader with HEADER!, got ok=%v ev=%+v", ok, hEv)
	}
	if s.Ball.VX < 24.0 || s.Ball.VY < 5.0 {
		t.Fatalf("expected aerial header redirected along +X at ~28 m/s with loft, got vel=(%.2f,%.2f,%.2f)",
			s.Ball.VX, s.Ball.VY, s.Ball.VZ)
	}

	// 2. Option A Free-Ball Volley Reach: can charge and kick free ball within 2.6m, cannot beyond 2.6m.
	var vEvents []protocol.EventMsg
	sv := newTestSim(&vEvents)
	sv.Goalies[1] = nil
	pv := sv.AddPlayer("p1", "Red", 0, "none")
	pv.X, pv.Z = 0, 0
	sv.Ball = Ball{
		X: 2.3, Y: 1.9, Z: 0, // outside dribbleSnap (1.65m) and above magnet height, inside KickReachRadius (2.6m)
		Active: true, LastTouchTeam: -1, PrevTouchTeam: -1,
	}
	for i := 0; i < 16; i++ {
		sv.SetInput(pv.ID, protocol.InputMsg{
			HasLookAim:   true,
			AimYaw:       math.Pi / 2,
			AimPitch:     0.1,
			ShootPressed: i == 0,
			ShootHeld:    true,
		})
		sv.Step(testDt)
	}
	sv.SetInput(pv.ID, protocol.InputMsg{
		HasLookAim:    true,
		AimYaw:        math.Pi / 2,
		AimPitch:      0.1,
		ShootReleased: true,
	})
	sv.Step(testDt)
	if _, ok := hasEvent(vEvents, protocol.EventKick); !ok {
		t.Fatalf("expected free-ball volley kick within 2.6m, ball=(%.2f,%.2f) vel=(%.2f,%.2f)",
			sv.Ball.X, sv.Ball.Y, sv.Ball.VX, sv.Ball.VZ)
	}
	if sv.Ball.VX < 25.0 {
		t.Fatalf("expected strong free-ball volley velocity along +X, got vx=%.2f", sv.Ball.VX)
	}
}

func TestManualRagdollFlopAndBallDeflection(t *testing.T) {
	var events []protocol.EventMsg
	s := newTestSim(&events)
	p := s.AddPlayer("p1", "Red", 0, "none")
	p.X, p.Z, p.Rot = 0, 0, math.Pi/2
	s.Ball = Ball{
		X: 2.4, Y: 0.48, Z: 0,
		VX: -8.0, VY: 0, VZ: 0,
		Active: true, LastTouchID: "other", LastTouchTeam: 1, PrevTouchTeam: -1,
	}

	s.SetInput(p.ID, protocol.InputMsg{RagdollPressed: true, HasLookAim: true, AimYaw: math.Pi / 2})
	s.Step(testDt)

	if p.State != protocol.StateRagdoll || !p.Ragdoll || p.RagdollSpin <= 0 {
		t.Fatalf("expected StateRagdoll with Ragdoll=true and spin, got state=%s ragdoll=%v spin=%.2f",
			p.State, p.Ragdoll, p.RagdollSpin)
	}
	if p.Y <= 0.05 || p.VX < 9.0 {
		t.Fatalf("expected upward launch and forward dive burst on G flop, got Y=%.2f VX=%.2f", p.Y, p.VX)
	}
	if _, ok := hasEvent(events, protocol.EventRagdoll); !ok {
		t.Fatal("expected EventRagdoll on manual ragdoll flop")
	}

	// Step through flop and verify body deflects the incoming ball + claims touch,
	// then cleanly resets Ragdoll on recovery to StateNormal.
	deflected := false
	for i := 0; i < 65; i++ {
		s.Step(testDt)
		if s.Ball.LastTouchID == p.ID && s.Ball.VX > 0 {
			deflected = true
		}
		if p.State == protocol.StateNormal {
			break
		}
	}
	if !deflected {
		t.Fatalf("expected ragdoll body to deflect incoming ball and record touch, lastTouch=%q vx=%.2f",
			s.Ball.LastTouchID, s.Ball.VX)
	}
	if p.State != protocol.StateNormal || p.Ragdoll || p.RagdollSpin != 0 {
		t.Fatalf("expected clean recovery from ragdoll, got state=%s ragdoll=%v spin=%.2f",
			p.State, p.Ragdoll, p.RagdollSpin)
	}

	// Rocket Ball (> 44 m/s) hitting a non-shooter knocks them into StateRagdoll.
	var rEvents []protocol.EventMsg
	sr := newTestSim(&rEvents)
	shooter := sr.AddPlayer("sh", "Red", 0, "none")
	target := sr.AddPlayer("tg", "Blue", 1, "none")
	shooter.X, shooter.Z = -10, 0
	target.X, target.Z = 6, 0
	sr.Ball = Ball{
		X: 4.5, Y: 1.0, Z: 0,
		VX: 46.0, VY: 0, VZ: 0,
		FlightTime: 0.2, Active: true,
		LastTouchID: shooter.ID, LastTouchTeam: 0, PrevTouchTeam: -1,
	}
	sr.Step(testDt)
	if target.State != protocol.StateRagdoll || !target.Ragdoll {
		t.Fatalf("expected rocket ball impact to trigger StateRagdoll, got state=%s ragdoll=%v", target.State, target.Ragdoll)
	}
	if _, ok := hasEvent(rEvents, protocol.EventRagdoll); !ok {
		t.Fatal("expected EventRagdoll on rocket ball impact")
	}
}

func TestSlideTackleFlattensOpposingGoalie(t *testing.T) {
	// 1. Sliding into a normal opposing keeper blasts/stuns them into the net and awards +25 Super.
	var events []protocol.EventMsg
	s := newTestSim(&events)
	attacker := s.AddPlayer("p1", "Red", 0, "none")
	g := s.Goalies[1]
	attacker.X, attacker.Z, attacker.Rot = g.X-3.2, g.Z, math.Pi/2
	s.Ball.Active = false

	s.SetInput(attacker.ID, protocol.InputMsg{SlidePressed: true, DX: 1, DZ: 0})
	for i := 0; i < 8 && g.State != protocol.GoalieStunned; i++ {
		s.Step(testDt)
	}
	if g.State != protocol.GoalieStunned {
		t.Fatalf("expected opposing goalie STUNNED after slide tackle, got %s (dist=%.2f)",
			g.State, math.Hypot(g.X-attacker.X, g.Z-attacker.Z))
	}
	if g.VX <= 10.0 {
		t.Fatalf("expected goalie blasted toward Blue net (VX>10), got VX=%.2f", g.VX)
	}
	if attacker.State != protocol.StateNormal || !attacker.SlideHitSomething {
		t.Fatalf("expected attacker to exit slide cleanly, state=%s hit=%v", attacker.State, attacker.SlideHitSomething)
	}
	if attacker.Super != s.Cfg.DribbleAndShot.SuperGainOnShove {
		t.Fatalf("expected attacker super=%f, got %f", s.Cfg.DribbleAndShot.SuperGainOnShove, attacker.Super)
	}
	if _, ok := hasEvent(events, protocol.EventGoalieBlasted); !ok {
		t.Fatal("expected goalie_blasted event from slide tackle")
	}

	// 2. Keeper in GoalieRage stays immune to slide tackles.
	events = nil
	s2 := newTestSim(&events)
	att2 := s2.AddPlayer("p1", "Red", 0, "none")
	g2 := s2.Goalies[1]
	g2.State = protocol.GoalieRage
	g2.RageTimer = 3.0
	g2.Stamina = s2.Cfg.Goalie.MaxStamina
	g2.RageHitCooldowns[att2.ID] = 1.0
	att2.X, att2.Z, att2.Rot = g2.X-3.0, g2.Z, math.Pi/2
	s2.Ball.Active = false

	s2.SetInput(att2.ID, protocol.InputMsg{SlidePressed: true, DX: 1, DZ: 0})
	for i := 0; i < 8; i++ {
		s2.Step(testDt)
	}
	if g2.State != protocol.GoalieRage || g2.Stamina != s2.Cfg.Goalie.MaxStamina {
		t.Fatalf("expected GoalieRage to stay immune to slide tackle, got state=%s stamina=%.1f", g2.State, g2.Stamina)
	}
	if _, ok := hasEvent(events, protocol.EventGoalieBlasted); ok {
		t.Fatal("did not expect goalie_blasted event while keeper is in GoalieRage")
	}
}

func TestBotAISteersAndShoots(t *testing.T) {
	var events []protocol.EventMsg
	s := newTestSim(&events)
	bot := s.AddPlayer("bot1", "BotMessi", 0, "crown")
	bot.IsBot = true
	bot.X, bot.Z, bot.Rot = 25.0, 0.0, math.Pi/2
	s.Ball.Owner = bot.ID
	s.Ball.X, s.Ball.Z = bot.X+1.2, bot.Z

	kicked := false
	startX := bot.X
	for i := 0; i < 150; i++ {
		s.Step(testDt)
		if _, ok := hasEvent(events, protocol.EventKick); ok {
			kicked = true
			break
		}
	}
	if bot.X <= startX+5.0 {
		t.Fatalf("expected bot to dribble forward toward goal, startX=%.2f endX=%.2f", startX, bot.X)
	}
	if !kicked {
		t.Fatalf("expected bot to automatically charge and fire a shot, bot=(%.2f,%.2f) charging=%v owner=%q",
			bot.X, bot.Z, bot.Charging, s.Ball.Owner)
	}
	if s.Ball.VX <= 15.0 {
		t.Fatalf("expected bot shot launched toward opposing goal (+X), got vel=(%.2f,%.2f)", s.Ball.VX, s.Ball.VZ)
	}
}

func TestCurveDialLevelsIncreaseBendProportionally(t *testing.T) {
	shootWithCurve := func(curveDir int, normCharge float64) (spinY, zAfter, vzAfter float64, clampedDir int, perfect bool) {
		s := newTestSim(nil)
		s.Goalies[1] = nil
		p := s.AddPlayer("p1", "Red", 0, "none")
		p.X, p.Z, p.Rot = -20.0, 0.0, math.Pi/2
		s.Ball.Owner = p.ID
		p.Charging = true
		p.Charge = normCharge * s.Cfg.DribbleAndShot.ShotChargeTimeSec
		s.SetInput(p.ID, protocol.InputMsg{
			HasLookAim:    true,
			AimYaw:        math.Pi / 2,
			AimPitch:      0.08,
			CurveDir:      curveDir,
			ShootReleased: true,
		})
		clampedDir = p.CurveDir
		s.Step(testDt)
		spinY = s.Ball.SpinY
		perfect = s.Ball.Perfect && s.Ball.WasPerfect
		for i := 0; i < 12; i++ {
			s.Step(testDt)
		}
		return spinY, s.Ball.Z, s.Ball.VZ, clampedDir, perfect
	}

	// Out-of-range values clamp cleanly to [-5, +5].
	_, _, _, minClamp, _ := shootWithCurve(-9, 0.70)
	_, _, _, maxClamp, _ := shootWithCurve(9, 0.70)
	if minClamp != -5 || maxClamp != 5 {
		t.Fatalf("expected CurveDir clamped to [-5, 5], got (%d, %d)", minClamp, maxClamp)
	}

	// Leftward curve dial: -1, -3, -5 produce strictly increasing leftward (-Z) bend.
	spinL1, zL1, vzL1, _, perfL1 := shootWithCurve(-1, 0.70)
	spinL3, zL3, vzL3, _, perfL3 := shootWithCurve(-3, 0.70)
	spinL5, zL5, vzL5, _, perfL5 := shootWithCurve(-5, 0.70)

	if !(spinL5 < spinL3 && spinL3 < spinL1 && spinL1 < 0) {
		t.Fatalf("expected strictly more negative SpinY for -1/-3/-5, got %.2f / %.2f / %.2f", spinL1, spinL3, spinL5)
	}
	if !(zL5 < zL3 && zL3 < zL1 && zL1 < 0) {
		t.Fatalf("expected strictly increasing leftward (-Z) displacement for -1/-3/-5, got %.3f / %.3f / %.3f", zL1, zL3, zL5)
	}
	if !(vzL5 < vzL3 && vzL3 < vzL1 && vzL1 < 0) {
		t.Fatalf("expected strictly increasing leftward (-Z) velocity for -1/-3/-5, got %.3f / %.3f / %.3f", vzL1, vzL3, vzL5)
	}
	if perfL1 || !perfL3 || !perfL5 {
		t.Fatalf("expected Perfect only for strong curve (>=3) at t=0.70, got -1:%v -3:%v -5:%v", perfL1, perfL3, perfL5)
	}

	// Rightward curve dial: +1, +3, +5 produce strictly increasing rightward (+Z) bend.
	spinR1, zR1, vzR1, _, perfR1 := shootWithCurve(1, 0.70)
	spinR3, zR3, vzR3, _, perfR3 := shootWithCurve(3, 0.70)
	spinR5, zR5, vzR5, _, perfR5 := shootWithCurve(5, 0.70)

	if !(0 < spinR1 && spinR1 < spinR3 && spinR3 < spinR5) {
		t.Fatalf("expected strictly more positive SpinY for +1/+3/+5, got %.2f / %.2f / %.2f", spinR1, spinR3, spinR5)
	}
	if !(0 < zR1 && zR1 < zR3 && zR3 < zR5) {
		t.Fatalf("expected strictly increasing rightward (+Z) displacement for +1/+3/+5, got %.3f / %.3f / %.3f", zR1, zR3, zR5)
	}
	if !(0 < vzR1 && vzR1 < vzR3 && vzR3 < vzR5) {
		t.Fatalf("expected strictly increasing rightward (+Z) velocity for +1/+3/+5, got %.3f / %.3f / %.3f", vzR1, vzR3, vzR5)
	}
	if perfR1 || !perfR3 || !perfR5 {
		t.Fatalf("expected Perfect only for strong curve (>=3) at t=0.70, got +1:%v +3:%v +5:%v", perfR1, perfR3, perfR5)
	}

	// Exact symmetry between left and right dial steps.
	if math.Abs(zL5+zR5) > 1e-6 || math.Abs(zL3+zR3) > 1e-6 || math.Abs(zL1+zR1) > 1e-6 {
		t.Fatalf("expected symmetric left/right bend, got L=(%.3f,%.3f,%.3f) R=(%.3f,%.3f,%.3f)",
			zL1, zL3, zL5, zR1, zR3, zR5)
	}
}
