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
	// Drive ball squarely into the +X,+Z 45° beveled corner connecting (20,14) to (24,10).
	s.Ball = Ball{
		X: 21.5, Y: s.Cfg.DribbleAndShot.BallRadius, Z: 11.5,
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

	// 2. MEGA SHOT (Super == 100 and held >= 0.45s).
	events = nil
	p1.PickupCooldown = 0
	p1.Super = 100
	s.Ball.Owner = p1.ID
	s.SetInput(p1.ID, protocol.InputMsg{ShootPressed: true, ShootHeld: true})
	for i := 0; i < 15; i++ {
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
	p1 := s.AddPlayer("p1", "Red", 0, "none")
	p1.X, p1.Z, p1.Rot = 10, 0, math.Pi/2

	// Bottom post (+1.0).
	chargeAndShoot(s, p1, 16, protocol.ShotPower, 1.0, true)
	if s.Ball.VZ <= 3.0 {
		t.Fatalf("expected AimZ=+1.0 shot angled toward +Z post, got vel=(%f,%f)", s.Ball.VX, s.Ball.VZ)
	}
	posZCross := 0.0
	for i := 0; i < 40; i++ {
		s.Step(testDt)
		if s.Ball.X >= s.Cfg.Pitch.HalfLength {
			posZCross = s.Ball.Z
			break
		}
	}

	// Top post (-1.0).
	s2 := newTestSim(nil)
	s2.Goalies[1] = nil // open net to isolate aiming geometry
	p2 := s2.AddPlayer("p2", "Red", 0, "none")
	p2.X, p2.Z, p2.Rot = 10, 0, math.Pi/2
	chargeAndShoot(s2, p2, 16, protocol.ShotPower, -1.0, true)
	if s2.Ball.VZ >= -3.0 {
		t.Fatalf("expected AimZ=-1.0 shot angled toward -Z post, got vel=(%f,%f)", s2.Ball.VX, s2.Ball.VZ)
	}
	negZCross := 0.0
	for i := 0; i < 40; i++ {
		s2.Step(testDt)
		if s2.Ball.X >= s2.Cfg.Pitch.HalfLength {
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

func TestGreenTimingBonusAndOvercharge(t *testing.T) {
	// Early shot: 7 ticks = 0.233s -> norm ~0.32
	var earlyEvents []protocol.EventMsg
	sEarly := newTestSim(&earlyEvents)
	pE := sEarly.AddPlayer("p1", "Red", 0, "none")
	pE.X, pE.Z, pE.Rot = 4, 0, math.Pi/2
	chargeAndShoot(sEarly, pE, 7, protocol.ShotPower, 0, true)
	earlySpeed := math.Hypot(sEarly.Ball.VX, sEarly.Ball.VZ)
	if sEarly.Ball.Perfect {
		t.Fatal("early shot must not be marked Perfect")
	}
	if _, ok := hasEvent(earlyEvents, protocol.EventPerfectShot); ok {
		t.Fatal("early shot must not emit perfect_shot")
	}
	if ev, ok := hasEvent(earlyEvents, protocol.EventKick); !ok || ev.Quality != protocol.QualityEarly {
		t.Fatalf("expected early kick event, got ok=%v quality=%q", ok, ev.Quality)
	}

	// Green shot: 16 ticks = 0.533s -> norm ~0.74 (inside [0.68, 0.86])
	var greenEvents []protocol.EventMsg
	sGreen := newTestSim(&greenEvents)
	pG := sGreen.AddPlayer("p1", "Red", 0, "none")
	pG.X, pG.Z, pG.Rot = 4, 0, math.Pi/2
	chargeAndShoot(sGreen, pG, 16, protocol.ShotPower, 0, true)
	greenSpeed := math.Hypot(sGreen.Ball.VX, sGreen.Ball.VZ)
	if !sGreen.Ball.Perfect {
		t.Fatal("green-timed shot must set Ball.Perfect=true")
	}
	if _, ok := hasEvent(greenEvents, protocol.EventPerfectShot); !ok {
		t.Fatal("expected perfect_shot event on green release")
	}
	if ev, ok := hasEvent(greenEvents, protocol.EventKick); !ok || ev.Quality != protocol.QualityGreen {
		t.Fatalf("expected green kick event, got ok=%v quality=%q", ok, ev.Quality)
	}

	// Auto-release overcharge: hold past 1.05 * ShotChargeTimeSec (24 ticks = 0.80s > 0.756s)
	var lateEvents []protocol.EventMsg
	sLate := newTestSim(&lateEvents)
	pL := sLate.AddPlayer("p1", "Red", 0, "none")
	pL.X, pL.Z, pL.Rot = 4, 0, math.Pi/2
	sLate.Ball.Owner = pL.ID
	for i := 0; i < 26; i++ {
		sLate.SetInput(pL.ID, protocol.InputMsg{
			ShootPressed: i == 0,
			ShootHeld:    true,
			ShotType:     protocol.ShotPower,
			AimZ:         0,
			HasAim:       true,
		})
		sLate.Step(testDt)
		if sLate.Ball.Owner == "" {
			break
		}
	}
	if sLate.Ball.Owner != "" {
		t.Fatal("expected overcharged shot to auto-release")
	}
	lateSpeed := math.Hypot(sLate.Ball.VX, sLate.Ball.VZ)
	if sLate.Ball.Perfect {
		t.Fatal("overcharged shot must not be marked Perfect")
	}
	if ev, ok := hasEvent(lateEvents, protocol.EventShotBlunder); !ok || ev.Quality != protocol.QualityLate || ev.BlunderType == "" {
		t.Fatalf("expected late shot_blunder event on overcharge, got ok=%v quality=%q blunderType=%q", ok, ev.Quality, ev.BlunderType)
	}

	if !(greenSpeed > earlySpeed && greenSpeed > lateSpeed) {
		t.Fatalf("expected greenSpeed (%f) > earlySpeed (%f) and lateSpeed (%f)", greenSpeed, earlySpeed, lateSpeed)
	}
}

func TestOneTimerVolleyWidensGreenWindow(t *testing.T) {
	var events []protocol.EventMsg
	s := newTestSim(&events)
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

	// Shoot at norm ~0.63 (13.6 ticks -> set exact Charge=0.4536 on release),
	// which is below normal 0.68 green start but inside one-timer widened window [0.60, 0.94]!
	p2.Charging = true
	p2.Charge = 0.63 * s.Cfg.DribbleAndShot.ShotChargeTimeSec
	p2.ShotType = protocol.ShotPower
	s.SetInput(p2.ID, protocol.InputMsg{ShootReleased: true, ShotType: protocol.ShotPower, HasAim: true, AimZ: 0})
	s.Step(testDt)

	if !s.Ball.Perfect {
		t.Fatal("expected one-timer shot at 0.63 normCharge to hit widened green window")
	}
	if _, ok := hasEvent(events, protocol.EventPerfectShot); !ok {
		t.Fatal("expected perfect_shot event on one-timer volley")
	}
}

func TestCurlerInwardAndTrivelaOutwardLateBreak(t *testing.T) {
	// 1. Inside-foot Curler from (10, 0) aiming bottom corner (+1.0):
	// starts wider (+Z) than straight line and curves inward (-Z) with negative SpinY.
	sCurl := newTestSim(nil)
	sCurl.Goalies[1] = nil
	pC := sCurl.AddPlayer("p1", "Red", 0, "none")
	pC.X, pC.Z, pC.Rot = 10, 0, math.Pi/2
	chargeAndShoot(sCurl, pC, 16, protocol.ShotCurler, 1.0, true)

	if sCurl.Ball.ShotType != protocol.ShotCurler {
		t.Fatalf("expected ShotType=curler, got %q", sCurl.Ball.ShotType)
	}
	if sCurl.Ball.SpinY >= -10.0 {
		t.Fatalf("expected negative SpinY (bending inward -Z) for bottom-corner curler, got %f", sCurl.Ball.SpinY)
	}
	startVZ := sCurl.Ball.VZ
	straightVZ := sCurl.Ball.VX * (4.15 / 14.0)
	if startVZ <= straightVZ {
		t.Fatalf("expected curler to launch wider (+Z) than straight line (%f), got VZ=%f", straightVZ, startVZ)
	}
	for i := 0; i < 6; i++ {
		sCurl.Step(testDt)
	}
	if sCurl.Ball.VZ >= startVZ-1.5 {
		t.Fatalf("expected curler VZ to bend inward (-Z) during flight: startVZ=%f now=%f", startVZ, sCurl.Ball.VZ)
	}

	// 2. Outside-foot Trivela from (0, 0) aiming bottom corner (+1.0):
	// starts inside (smaller +Z than straight line) and whips sharply outward (+Z) after 0.14s.
	sTriv := newTestSim(nil)
	sTriv.Goalies[1] = nil
	pT := sTriv.AddPlayer("p1", "Red", 0, "none")
	pT.X, pT.Z, pT.Rot = 0, 0, math.Pi/2
	chargeAndShoot(sTriv, pT, 16, protocol.ShotTrivela, 1.0, true)

	if sTriv.Ball.ShotType != protocol.ShotTrivela {
		t.Fatalf("expected ShotType=trivela, got %q", sTriv.Ball.ShotType)
	}
	if sTriv.Ball.SpinY <= 10.0 {
		t.Fatalf("expected positive SpinY (bending outward +Z) for bottom-corner trivela, got %f", sTriv.Ball.SpinY)
	}
	trivStartVZ := sTriv.Ball.VZ
	trivStraightVZ := sTriv.Ball.VX * (4.15 / 24.0)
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
	p1.X, p1.Z, p1.Rot = 14, 0, math.Pi/2
	g := s.Goalies[1]
	g.Z = 0

	// Green chip from 10m out against standing keeper at center.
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
		X: L - 0.5, Y: GH - 0.25, Z: 0,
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

	// 2. End-to-end charged green curler from >17.5m keeps WasPerfect/ShotOrigin and scores a banger.
	var curlEvents []protocol.EventMsg
	s2 := newTestSim(&curlEvents)
	s2.Goalies[1] = nil
	p2 := s2.AddPlayer("p1", "Red", 0, "none")
	p2.X, p2.Z, p2.Rot = 4.0, 0, math.Pi/2
	chargeAndShoot(s2, p2, 16, protocol.ShotCurler, 0.7, true)
	for i := 0; i < 45 && s2.Phase == protocol.PhasePlaying; i++ {
		s2.Step(testDt)
	}
	curlEv, ok := hasEvent(curlEvents, protocol.EventGoalScored)
	if !ok {
		t.Fatalf("expected long-range green curler to score, phase=%s ball=(%f,%f,%f)", s2.Phase, s2.Ball.X, s2.Ball.Y, s2.Ball.Z)
	}
	if !curlEv.IsBanger || curlEv.ShotDist < 17.5 || curlEv.BangerTag == "" {
		t.Fatalf("expected banger on long-range green curler, got isBanger=%v dist=%f tag=%q",
			curlEv.IsBanger, curlEv.ShotDist, curlEv.BangerTag)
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
	d2.X, d2.Z, d2.Rot = 12.0, 2.0, math.Pi // facing -Z toward the shot path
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

func TestAwfulEarlyAndLateTriggerComedyBlunders(t *testing.T) {
	// 1. Awful Early (< 0.24) triggers both trickle and whiff blunders and increments ShotBlunders.
	seenEarlyTypes := map[string]bool{}
	for attempt := 0; attempt < 2; attempt++ {
		var events []protocol.EventMsg
		s := newTestSim(&events)
		s.Goalies[1] = nil
		s.Tick = uint64(attempt) // vary pick = (Tick + len(ID) + ShotBlunders) % 2
		p := s.AddPlayer("p1", "Red", 0, "none")
		p.X, p.Z, p.Rot = 8, 0, math.Pi/2
		s.Ball.Owner = p.ID
		p.Charging = true
		p.Charge = 0.10 * s.Cfg.DribbleAndShot.ShotChargeTimeSec
		p.ShotType = protocol.ShotPower
		s.SetInput(p.ID, protocol.InputMsg{ShootReleased: true, ShotType: protocol.ShotPower, HasAim: true, AimZ: 0})
		s.Step(testDt)

		ev, ok := hasEvent(events, protocol.EventShotBlunder)
		if !ok {
			t.Fatalf("attempt %d: expected shot_blunder event for awful early shot", attempt)
		}
		if ev.Quality != protocol.QualityAwfulEarly {
			t.Fatalf("attempt %d: quality = %q, want %q", attempt, ev.Quality, protocol.QualityAwfulEarly)
		}
		if p.Stats.ShotBlunders != 1 {
			t.Fatalf("attempt %d: expected ShotBlunders=1, got %d", attempt, p.Stats.ShotBlunders)
		}
		if _, kicked := hasEvent(events, protocol.EventKick); kicked {
			t.Fatalf("attempt %d: awful early blunder must not emit EventKick", attempt)
		}
		if s.Ball.Owner != "" || p.PickupCooldown < 0.50 {
			t.Fatalf("attempt %d: expected ball released with pickup cooldown >= 0.50, owner=%q cd=%.2f", attempt, s.Ball.Owner, p.PickupCooldown)
		}
		spd := math.Hypot(s.Ball.VX, s.Ball.VZ)
		switch ev.BlunderType {
		case protocol.BlunderTrickle:
			if p.State != protocol.StateSlideRecover || spd > 6.0 {
				t.Fatalf("early trickle unexpected state=%s spd=%.2f", p.State, spd)
			}
		case protocol.BlunderWhiff:
			if p.State != protocol.StateBellyFlop || spd > 3.5 {
				t.Fatalf("early whiff unexpected state=%s spd=%.2f", p.State, spd)
			}
		default:
			t.Fatalf("unexpected early blunderType %q", ev.BlunderType)
		}
		seenEarlyTypes[ev.BlunderType] = true
	}
	if !seenEarlyTypes[protocol.BlunderTrickle] || !seenEarlyTypes[protocol.BlunderWhiff] {
		t.Fatalf("expected both trickle and whiff early blunders, got %+v", seenEarlyTypes)
	}

	// Warmup blunders must not increment ShotBlunders.
	var warmEvents []protocol.EventMsg
	sWarm := newTestSim(&warmEvents)
	sWarm.Phase = protocol.PhaseWarmup
	pWarm := sWarm.AddPlayer("p1", "Red", 0, "none")
	pWarm.X, pWarm.Z, pWarm.Rot = 8, 0, math.Pi/2
	sWarm.Ball.Owner = pWarm.ID
	pWarm.Charging = true
	pWarm.Charge = 0.08 * sWarm.Cfg.DribbleAndShot.ShotChargeTimeSec
	pWarm.ShotType = protocol.ShotPower
	sWarm.SetInput(pWarm.ID, protocol.InputMsg{ShootReleased: true, ShotType: protocol.ShotPower, HasAim: true, AimZ: 0})
	sWarm.Step(testDt)
	if pWarm.Stats.ShotBlunders != 0 {
		t.Fatalf("expected ShotBlunders=0 in WARMUP, got %d", pWarm.Stats.ShotBlunders)
	}

	// 2. Awful Late (>= 0.94) triggers whiff, shank, and trickle comedy fails.
	seenLateTypes := map[string]bool{}
	for attempt := 0; attempt < 3; attempt++ {
		var events []protocol.EventMsg
		s := newTestSim(&events)
		s.Goalies[1] = nil
		s.Tick = uint64(attempt) // vary pick = (Tick + len(ID) + ShotBlunders) % 3
		p := s.AddPlayer("p1", "Red", 0, "none")
		p.X, p.Z, p.Rot = 8, 0, math.Pi/2
		s.Ball.Owner = p.ID
		p.Charging = true
		p.Charge = 0.98 * s.Cfg.DribbleAndShot.ShotChargeTimeSec
		p.ShotType = protocol.ShotPower
		s.SetInput(p.ID, protocol.InputMsg{ShootReleased: true, ShotType: protocol.ShotPower, HasAim: true, AimZ: 0})
		s.Step(testDt)

		ev, ok := hasEvent(events, protocol.EventShotBlunder)
		if !ok {
			t.Fatalf("attempt %d: expected shot_blunder event for awful late shot", attempt)
		}
		if ev.Quality != protocol.QualityLate {
			t.Fatalf("attempt %d: quality = %q, want %q", attempt, ev.Quality, protocol.QualityLate)
		}
		if p.Stats.ShotBlunders != 1 {
			t.Fatalf("attempt %d: expected ShotBlunders=1, got %d", attempt, p.Stats.ShotBlunders)
		}
		spd := math.Hypot(s.Ball.VX, s.Ball.VZ)
		switch ev.BlunderType {
		case protocol.BlunderWhiff:
			if p.State != protocol.StateBellyFlop || spd > 3.0 {
				t.Fatalf("late whiff unexpected state=%s spd=%.2f", p.State, spd)
			}
		case protocol.BlunderShank:
			if p.State != protocol.StateSlideRecover || p.VX >= 0 {
				t.Fatalf("late shank expected backward recoil in SLIDE_RECOVER, got state=%s vx=%.2f", p.State, p.VX)
			}
			// Ball must fly ~42 deg off-target and rocket upward (VY ~ 19.5 before 1 tick of gravity).
			angleDeg := math.Abs(math.Atan2(s.Ball.VZ, s.Ball.VX) * 180.0 / math.Pi)
			if angleDeg < 35.0 || s.Ball.VY < 17.0 || spd < 18.0 || spd > 21.0 {
				t.Fatalf("late shank trajectory wrong: angleDeg=%.1f spd=%.2f vy=%.2f", angleDeg, spd, s.Ball.VY)
			}
		case protocol.BlunderTrickle:
			if p.State != protocol.StateSlideRecover || spd > 5.5 {
				t.Fatalf("late trickle unexpected state=%s spd=%.2f", p.State, spd)
			}
		default:
			t.Fatalf("unexpected late blunderType %q", ev.BlunderType)
		}
		seenLateTypes[ev.BlunderType] = true
	}
	if !seenLateTypes[protocol.BlunderWhiff] || !seenLateTypes[protocol.BlunderShank] || !seenLateTypes[protocol.BlunderTrickle] {
		t.Fatalf("expected all 3 late blunder types (whiff, shank, trickle), got %+v", seenLateTypes)
	}

	// 3. Mega Shot still fires in [0.60, 0.96] (even at 0.95 >= overchargeThreshold 0.94),
	// whereas holding past 0.96 (0.98) blunders without wasting Super.
	var megaEvents []protocol.EventMsg
	sMega := newTestSim(&megaEvents)
	pM := sMega.AddPlayer("p1", "Red", 0, "none")
	pM.X, pM.Z, pM.Rot = 4, 0, math.Pi/2
	pM.Super = 100.0
	sMega.Ball.Owner = pM.ID
	pM.Charging = true
	pM.Charge = 0.95 * sMega.Cfg.DribbleAndShot.ShotChargeTimeSec
	pM.ShotType = protocol.ShotPower
	sMega.SetInput(pM.ID, protocol.InputMsg{ShootReleased: true, ShotType: protocol.ShotPower, HasAim: true, AimZ: 0})
	sMega.Step(testDt)
	if _, ok := hasEvent(megaEvents, protocol.EventMegaShot); !ok || !sMega.Ball.Mega || pM.Super != 0 {
		t.Fatalf("expected Mega Shot to fire at normCharge=0.95, mega=%v super=%.1f", sMega.Ball.Mega, pM.Super)
	}

	var lateMegaEvents []protocol.EventMsg
	sLateMega := newTestSim(&lateMegaEvents)
	pLM := sLateMega.AddPlayer("p1", "Red", 0, "none")
	pLM.X, pLM.Z, pLM.Rot = 4, 0, math.Pi/2
	pLM.Super = 100.0
	sLateMega.Ball.Owner = pLM.ID
	pLM.Charging = true
	pLM.Charge = 0.98 * sLateMega.Cfg.DribbleAndShot.ShotChargeTimeSec
	pLM.ShotType = protocol.ShotPower
	sLateMega.SetInput(pLM.ID, protocol.InputMsg{ShootReleased: true, ShotType: protocol.ShotPower, HasAim: true, AimZ: 0})
	sLateMega.Step(testDt)
	if _, ok := hasEvent(lateMegaEvents, protocol.EventShotBlunder); !ok || pLM.Super != 100.0 {
		t.Fatalf("expected overcooked shot (>0.96) to blunder without wasting Super, super=%.1f", pLM.Super)
	}
}

func TestYellowTimingHasLowerPowerCurveAndScatter(t *testing.T) {
	shootAtNorm := func(norm float64, shotType string, aimZ float64) (*Sim, []protocol.EventMsg) {
		var events []protocol.EventMsg
		s := newTestSim(&events)
		s.Goalies[1] = nil
		s.Tick = 10
		p := s.AddPlayer("p1", "Red", 0, "none")
		p.X, p.Z, p.Rot = 0, 0, math.Pi/2
		s.Ball.Owner = p.ID
		p.Charging = true
		p.Charge = norm * s.Cfg.DribbleAndShot.ShotChargeTimeSec
		p.ShotType = shotType
		s.SetInput(p.ID, protocol.InputMsg{ShootReleased: true, ShotType: shotType, HasAim: true, AimZ: aimZ})
		s.Step(testDt)
		return s, events
	}

	// Power shots: compare Early Yellow (0.45), Green (0.75), Late Yellow (0.91).
	sEarly, evEarly := shootAtNorm(0.45, protocol.ShotPower, 0.0)
	sGreen, evGreen := shootAtNorm(0.75, protocol.ShotPower, 0.0)
	sLateY, evLateY := shootAtNorm(0.91, protocol.ShotPower, 0.0)

	if ev, ok := hasEvent(evEarly, protocol.EventKick); !ok || ev.Quality != protocol.QualityEarly {
		t.Fatalf("expected EventKick(early) at 0.45, got ok=%v quality=%q", ok, ev.Quality)
	}
	if ev, ok := hasEvent(evGreen, protocol.EventKick); !ok || ev.Quality != protocol.QualityGreen {
		t.Fatalf("expected EventKick(green) at 0.75, got ok=%v quality=%q", ok, ev.Quality)
	}
	if ev, ok := hasEvent(evLateY, protocol.EventKick); !ok || ev.Quality != protocol.QualityLateYellow {
		t.Fatalf("expected EventKick(late_yellow) at 0.91, got ok=%v quality=%q", ok, ev.Quality)
	}

	earlySpd := math.Hypot(sEarly.Ball.VX, sEarly.Ball.VZ)
	greenSpd := math.Hypot(sGreen.Ball.VX, sGreen.Ball.VZ)
	lateYSpd := math.Hypot(sLateY.Ball.VX, sLateY.Ball.VZ)
	if !(earlySpd < greenSpd && lateYSpd < greenSpd) {
		t.Fatalf("expected yellow speeds (early=%.2f lateY=%.2f) < greenSpeed (%.2f)", earlySpd, lateYSpd, greenSpd)
	}

	// Green straight shot (aimZ=0) has pinpoint zero scatter; yellow shots scatter laterally.
	if math.Abs(sGreen.Ball.VZ) > 0.05 {
		t.Fatalf("expected pinpoint green power shot (VZ ~ 0), got VZ=%.3f", sGreen.Ball.VZ)
	}
	if math.Abs(sEarly.Ball.VZ) < 0.35 {
		t.Fatalf("expected nonzero scatter on early yellow power shot, got VZ=%.3f", sEarly.Ball.VZ)
	}
	if math.Abs(sLateY.Ball.VZ) < 0.35 {
		t.Fatalf("expected nonzero scatter on late yellow power shot, got VZ=%.3f", sLateY.Ball.VZ)
	}

	// Curler spin: Yellow (0.45 and 0.91) has lower SpinY magnitude than Green (0.75).
	sCurlE, _ := shootAtNorm(0.45, protocol.ShotCurler, 0.8)
	sCurlG, _ := shootAtNorm(0.75, protocol.ShotCurler, 0.8)
	sCurlL, _ := shootAtNorm(0.91, protocol.ShotCurler, 0.8)
	if !(math.Abs(sCurlE.Ball.SpinY) < math.Abs(sCurlG.Ball.SpinY) && math.Abs(sCurlL.Ball.SpinY) < math.Abs(sCurlG.Ball.SpinY)) {
		t.Fatalf("expected yellow curler spin (early=%.2f lateY=%.2f) < green (%.2f)",
			math.Abs(sCurlE.Ball.SpinY), math.Abs(sCurlL.Ball.SpinY), math.Abs(sCurlG.Ball.SpinY))
	}

	// Chip arc: Yellow chip launches shallower (lower VY) than Green chip.
	sChipE, _ := shootAtNorm(0.45, protocol.ShotChip, 0.0)
	sChipG, _ := shootAtNorm(0.75, protocol.ShotChip, 0.0)
	if sChipE.Ball.VY >= sChipG.Ball.VY {
		t.Fatalf("expected yellow chip VY (%.2f) < green chip VY (%.2f)", sChipE.Ball.VY, sChipG.Ball.VY)
	}
}
