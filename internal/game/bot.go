package game

import (
	"math"
	"math/rand/v2"

	"cage-jam/internal/protocol"
)

func (s *Sim) updateBots(dt float64) {
	if s.Phase != protocol.PhaseWarmup &&
		s.Phase != protocol.PhasePlaying &&
		s.Phase != protocol.PhaseOvertime &&
		s.Phase != protocol.PhaseGoal {
		return
	}

	var carrier *Player
	if s.Ball.Active && s.Ball.Owner != "" {
		carrier = s.playerByID[s.Ball.Owner]
	}

	closestBotToBall := [2]string{}
	closestBotDist := [2]float64{math.MaxFloat64, math.MaxFloat64}
	botIndexOnTeam := make(map[string]int, len(s.Players))
	botCountOnTeam := [2]int{}

	for _, p := range s.Players {
		if !p.IsBot {
			continue
		}
		if p.BotActionCooldown > 0 {
			p.BotActionCooldown = math.Max(0, p.BotActionCooldown-dt)
		}
		botIndexOnTeam[p.ID] = botCountOnTeam[p.Team]
		botCountOnTeam[p.Team]++
		if s.Ball.Active {
			d := math.Hypot(s.Ball.X-p.X, s.Ball.Z-p.Z)
			if d < closestBotDist[p.Team] {
				closestBotDist[p.Team] = d
				closestBotToBall[p.Team] = p.ID
			}
		}
	}

	for _, p := range s.Players {
		if !p.IsBot {
			continue
		}
		if p.State != protocol.StateNormal && p.State != protocol.StateJockey {
			s.SetInput(p.ID, protocol.InputMsg{})
			continue
		}

		var in protocol.InputMsg
		if s.Phase == protocol.PhaseGoal {
			in = s.computeBotCelebrationInput(p)
		} else if carrier != nil && carrier.ID == p.ID {
			in = s.computeBotWithBallInput(p)
		} else if carrier != nil && carrier.Team == p.Team {
			in = s.computeBotSupportInput(p, carrier)
		} else if carrier != nil {
			in = s.computeBotDefenseInput(p, carrier, closestBotToBall[p.Team] == p.ID, botIndexOnTeam[p.ID])
		} else {
			in = s.computeBotLooseBallInput(p, closestBotToBall[p.Team] == p.ID, botIndexOnTeam[p.ID])
		}

		s.SetInput(p.ID, in)
	}
}

func (s *Sim) computeBotCelebrationInput(p *Player) protocol.InputMsg {
	var target *Player
	bestDist := math.MaxFloat64
	for _, other := range s.Players {
		if other.ID == p.ID {
			continue
		}
		d := math.Hypot(other.X-p.X, other.Z-p.Z)
		if other.Team != p.Team {
			d -= 10.0 // Prefer chasing opponents first.
		}
		if d < bestDist {
			bestDist = d
			target = other
		}
	}
	if target == nil {
		return protocol.InputMsg{}
	}

	dx, dz, dist := unitToward(p.X, p.Z, target.X, target.Z)
	aimYaw := math.Atan2(dx, dz)
	in := protocol.InputMsg{
		DX:         dx,
		DZ:         dz,
		Turbo:      dist > 2.2,
		HasLookAim: true,
		AimYaw:     aimYaw,
		AimPitch:   0.05,
	}

	if dist <= s.Cfg.Shove.Range-0.1 && p.ShoveCooldown <= 0 && p.BotActionCooldown <= 0 {
		in.Turbo = false
		in.ShootPressed = true
		p.BotActionCooldown = 0.65
	} else if dist >= 4.0 && dist <= 7.0 && p.SlideCooldown <= 0 && p.BotActionCooldown <= 0 &&
		s.canAffordTurbo(p, s.Cfg.Skills.SlideTurboCost) && rand.Float64() < 0.08 {
		in.SlidePressed = true
		p.BotActionCooldown = 0.9
	} else if dist < 6.0 && p.TauntCooldown <= 0 && rand.Float64() < 0.04 {
		in.TauntPressed = true
	}
	return in
}

func (s *Sim) computeBotWithBallInput(p *Player) protocol.InputMsg {
	attackDir := 1.0
	if p.Team == 1 {
		attackDir = -1.0
	}
	goalX := s.targetGoalX(p.Team)
	distToGoal := math.Hypot(goalX-p.X, -p.Z)
	oppGoalie := s.Goalies[1-p.Team]
	targetZ := s.botOpenCornerZ(oppGoalie)
	aimYaw := math.Atan2(goalX-p.X, targetZ-p.Z)

	// Continue charging an in-progress shot and release cleanly in the Yellow/Green window.
	if p.Charging {
		if p.BotChargeTarget <= 0 {
			p.BotChargeTarget = 0.58 + rand.Float64()*0.26
		}
		chargeTime := s.Cfg.DribbleAndShot.ShotChargeTimeSec
		if chargeTime <= 0 {
			chargeTime = 0.72
		}
		aimPitch := clampFloat(0.10+0.12*(distToGoal/math.Max(1.0, s.Cfg.Pitch.HalfLength*0.58)), 0.10, 0.22)
		in := protocol.InputMsg{
			DX:         attackDir * 0.6,
			DZ:         clampFloat((targetZ-p.Z)*0.05, -0.5, 0.5),
			HasLookAim: true,
			AimYaw:     aimYaw,
			AimPitch:   aimPitch,
			CurveDir:   p.CurveDir,
			ShootHeld:  true,
		}
		if p.Charge >= p.BotChargeTarget*chargeTime {
			in.ShootHeld = false
			in.ShootReleased = true
			p.BotChargeTarget = 0
			p.BotActionCooldown = 0.35
		}
		return in
	}

	// Safety release if a lob charge lingered.
	if p.LobCharging {
		return protocol.InputMsg{
			HasLookAim:  true,
			AimYaw:      aimYaw,
			AimPitch:    0.14,
			LobReleased: true,
		}
	}

	// 1. Dodge/juke nearby defender directly in front.
	if p.JukeCooldown <= 0 && p.BotActionCooldown <= 0 && s.canAffordTurbo(p, s.Cfg.Skills.JukeTurboCost) {
		for _, other := range s.Players {
			if other.Team == p.Team {
				continue
			}
			ddx := other.X - p.X
			ddz := other.Z - p.Z
			ddist := math.Hypot(ddx, ddz)
			if ddist < 3.5 && ddx*attackDir > 0.3 {
				jukeZ := 1.0
				if other.Z > p.Z {
					jukeZ = -1.0
				}
				jukeX := attackDir * 0.45
				mag := math.Hypot(jukeX, jukeZ)
				p.BotActionCooldown = 0.45
				return protocol.InputMsg{
					DX:          jukeX / mag,
					DZ:          jukeZ / mag,
					HasLookAim:  true,
					AimYaw:      aimYaw,
					AimPitch:    0.12,
					JukePressed: true,
				}
			}
		}
	}

	// 2. Occasionally lob-pass to an open human teammate further ahead.
	if p.BotActionCooldown <= 0 && distToGoal > 18.0 && rand.Float64() < 0.025 {
		var bestHuman *Player
		bestDist := math.MaxFloat64
		for _, other := range s.Players {
			if other.Team != p.Team || other.ID == p.ID || other.IsBot {
				continue
			}
			if (other.X-p.X)*attackDir <= 2.0 {
				continue
			}
			d := math.Hypot(other.X-p.X, other.Z-p.Z)
			if d >= 10.0 && d <= 42.0 && d < bestDist {
				bestDist = d
				bestHuman = other
			}
		}
		if bestHuman != nil {
			tx := bestHuman.X + bestHuman.VX*0.35
			tz := bestHuman.Z + bestHuman.VZ*0.35
			passYaw := math.Atan2(tx-p.X, tz-p.Z)
			p.BotActionCooldown = 1.2
			return protocol.InputMsg{
				DX:          math.Sin(passYaw),
				DZ:          math.Cos(passYaw),
				HasLookAim:  true,
				AimYaw:      passYaw,
				AimPitch:    0.14,
				LobPressed:  true,
				LobHeld:     true,
				LobReleased: true,
			}
		}
	}

	// 3. Shoot when within attacking range toward the open corner away from the keeper.
	if distToGoal < s.Cfg.Pitch.HalfLength*0.58 && p.BotActionCooldown <= 0 {
		aimPitch := 0.10 + rand.Float64()*0.12
		curveDir := 0
		if rand.Float64() < 0.45 {
			if targetZ > 0 {
				if attackDir > 0 {
					curveDir = 3
				} else {
					curveDir = -3
				}
			} else {
				if attackDir > 0 {
					curveDir = -3
				} else {
					curveDir = 3
				}
			}
		}
		p.BotChargeTarget = 0.58 + rand.Float64()*0.26
		return protocol.InputMsg{
			DX:           attackDir * 0.65,
			DZ:           clampFloat((targetZ-p.Z)*0.04, -0.4, 0.4),
			HasLookAim:   true,
			AimYaw:       aimYaw,
			AimPitch:     aimPitch,
			CurveDir:     curveDir,
			ShootPressed: true,
			ShootHeld:    true,
		}
	}

	// 4. Dribble hard toward the opposing goal while bending away from close defenders.
	steerX := goalX - attackDir*10.0
	steerZ := targetZ * 0.4
	for _, other := range s.Players {
		if other.Team == p.Team {
			continue
		}
		ddx := other.X - p.X
		ddz := other.Z - p.Z
		ddist := math.Hypot(ddx, ddz)
		if ddist < 9.0 && ddx*attackDir > 0 {
			if ddz >= 0 {
				steerZ -= (9.0 - ddist) * 1.4
			} else {
				steerZ += (9.0 - ddist) * 1.4
			}
		}
	}
	steerZ = clampFloat(steerZ, -s.Cfg.Pitch.HalfWidth+6.0, s.Cfg.Pitch.HalfWidth-6.0)
	dx, dz, _ := unitToward(p.X, p.Z, steerX, steerZ)
	return protocol.InputMsg{
		DX:         dx,
		DZ:         dz,
		Turbo:      p.Turbo > 22.0,
		HasLookAim: true,
		AimYaw:     math.Atan2(dx, dz),
		AimPitch:   0.10,
	}
}

func (s *Sim) computeBotSupportInput(p, carrier *Player) protocol.InputMsg {
	attackDir := 1.0
	if p.Team == 1 {
		attackDir = -1.0
	}
	flankZ := math.Max(14.0, math.Min(s.Cfg.Pitch.HalfWidth*0.45, 24.0))
	targetZ := flankZ
	if carrier.Z >= 0 {
		targetZ = -flankZ
	}
	targetX := clampFloat(carrier.X+attackDir*22.0, -s.Cfg.Pitch.HalfLength+14.0, s.Cfg.Pitch.HalfLength-14.0)
	targetZ = clampFloat(targetZ, -s.Cfg.Pitch.HalfWidth+8.0, s.Cfg.Pitch.HalfWidth-8.0)

	dx, dz, dist := unitToward(p.X, p.Z, targetX, targetZ)
	lookYaw := math.Atan2(carrier.X-p.X, carrier.Z-p.Z)
	if dist < 2.0 {
		dx, dz = 0, 0
	}
	return protocol.InputMsg{
		DX:         dx,
		DZ:         dz,
		Turbo:      dist > 6.0 && p.Turbo > 20.0,
		HasLookAim: true,
		AimYaw:     lookYaw,
		AimPitch:   0.05,
	}
}

func (s *Sim) computeBotDefenseInput(p, carrier *Player, isPrimary bool, botIdx int) protocol.InputMsg {
	if isPrimary {
		tx := carrier.X + carrier.VX*0.18
		tz := carrier.Z + carrier.VZ*0.18
		dx, dz, _ := unitToward(p.X, p.Z, tx, tz)
		rawDist := math.Hypot(carrier.X-p.X, carrier.Z-p.Z)
		fwdX, fwdZ := math.Sin(p.Rot), math.Cos(p.Rot)
		aligned := dx*fwdX + dz*fwdZ

		in := protocol.InputMsg{
			DX:         dx,
			DZ:         dz,
			Turbo:      p.Turbo > 15.0,
			HasLookAim: true,
			AimYaw:     math.Atan2(dx, dz),
			AimPitch:   0.0,
		}
		if rawDist >= 4.5 && rawDist <= 7.5 && aligned > 0.72 &&
			p.SlideCooldown <= 0 && p.BotActionCooldown <= 0 &&
			s.canAffordTurbo(p, s.Cfg.Skills.SlideTurboCost) {
			in.SlidePressed = true
			p.BotActionCooldown = 0.55
		} else if rawDist < 2.6 && p.ShoveCooldown <= 0 && p.BotActionCooldown <= 0 {
			in.Turbo = false
			in.ShootPressed = true
			p.BotActionCooldown = 0.45
		}
		return in
	}

	// Secondary defender patrols the midfield lane between the ball and own goal.
	ownGoalX := -s.targetGoalX(p.Team)
	laneOffset := 0.0
	if botIdx%2 == 1 {
		laneOffset = 9.0
	} else if botIdx > 0 {
		laneOffset = -9.0
	}
	targetX := ownGoalX + (carrier.X-ownGoalX)*0.48
	targetZ := clampFloat(carrier.Z*0.55+laneOffset, -s.Cfg.Pitch.HalfWidth+10.0, s.Cfg.Pitch.HalfWidth-10.0)
	dx, dz, dist := unitToward(p.X, p.Z, targetX, targetZ)
	if dist < 2.0 {
		dx, dz = 0, 0
	}
	return protocol.InputMsg{
		DX:         dx,
		DZ:         dz,
		Turbo:      dist > 8.0 && p.Turbo > 25.0,
		HasLookAim: true,
		AimYaw:     math.Atan2(carrier.X-p.X, carrier.Z-p.Z),
		AimPitch:   0.0,
	}
}

func (s *Sim) computeBotLooseBallInput(p *Player, isPrimary bool, botIdx int) protocol.InputMsg {
	if isPrimary {
		tx := s.Ball.X + s.Ball.VX*0.15
		tz := s.Ball.Z + s.Ball.VZ*0.15
		dx, dz, dist := unitToward(p.X, p.Z, tx, tz)
		ballDist := math.Hypot(s.Ball.X-p.X, s.Ball.Z-p.Z)
		in := protocol.InputMsg{
			DX:         dx,
			DZ:         dz,
			Turbo:      dist > 2.5 && p.Turbo > 12.0,
			HasLookAim: true,
			AimYaw:     math.Atan2(dx, dz),
			AimPitch:   0.08,
		}
		if ballDist < 3.2 && s.Ball.Y >= 1.5 && s.Ball.Y <= 3.5 && p.Y <= 0.05 && p.BotActionCooldown <= 0 {
			in.JumpPressed = true
			p.BotActionCooldown = 0.4
		}
		return in
	}

	ownGoalX := -s.targetGoalX(p.Team)
	side := 12.0
	if botIdx%2 == 1 {
		side = -12.0
	}
	targetX := ownGoalX + (s.Ball.X-ownGoalX)*0.55
	targetZ := clampFloat(s.Ball.Z*0.5+side, -s.Cfg.Pitch.HalfWidth+10.0, s.Cfg.Pitch.HalfWidth-10.0)
	dx, dz, dist := unitToward(p.X, p.Z, targetX, targetZ)
	if dist < 2.5 {
		dx, dz = 0, 0
	}
	return protocol.InputMsg{
		DX:         dx,
		DZ:         dz,
		Turbo:      dist > 10.0 && p.Turbo > 25.0,
		HasLookAim: true,
		AimYaw:     math.Atan2(s.Ball.X-p.X, s.Ball.Z-p.Z),
		AimPitch:   0.0,
	}
}

func (s *Sim) botOpenCornerZ(oppGoalie *Goalie) float64 {
	corner := math.Max(1.0, s.Cfg.Pitch.GoalHalfWidth*0.62)
	if oppGoalie != nil && oppGoalie.Z >= 0 {
		return -corner
	}
	return corner
}

func unitToward(fx, fz, tx, tz float64) (dx, dz, dist float64) {
	rx := tx - fx
	rz := tz - fz
	dist = math.Hypot(rx, rz)
	if dist < 1e-4 {
		return 0, 0, 0
	}
	return rx / dist, rz / dist, dist
}
