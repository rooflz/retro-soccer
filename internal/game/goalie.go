package game

import (
	"math"

	"cage-jam/internal/config"
	"cage-jam/internal/protocol"
)

// Goalie holds the authoritative state of one team's AI goalkeeper.
type Goalie struct {
	Team              int
	X                 float64
	Z                 float64
	VX                float64
	VZ                float64
	State             string
	Stamina           float64
	Stun              float64
	RageTimer         float64
	ReactionTimer     float64
	PerceivedTargetZ  float64
	Diving            int
	DiveTimer         float64
	lastShotFlight    float64
	RageHitCooldowns  map[string]float64
	BowlingActive     bool
	BowlingAttackerID string
	BowlingHitIDs     map[string]bool
}

func newGoalie(team int, cfg config.GameplayConfig) *Goalie {
	g := &Goalie{
		Team:             team,
		State:            protocol.GoalieNormal,
		Stamina:          cfg.Goalie.MaxStamina,
		lastShotFlight:   -1,
		RageHitCooldowns: make(map[string]float64),
		BowlingHitIDs:    make(map[string]bool),
	}
	g.X = goalieHomeXFor(team, cfg)
	g.Z = 0
	return g
}

func goalieHomeXFor(team int, cfg config.GameplayConfig) float64 {
	if team == 0 {
		return -cfg.Pitch.HalfLength + 1.5
	}
	return cfg.Pitch.HalfLength - 1.5
}

func (s *Sim) goalieHomeX(team int) float64 {
	return goalieHomeXFor(team, s.Cfg)
}

func (s *Sim) resetGoalies() {
	for team := 0; team < 2; team++ {
		if s.Goalies[team] == nil {
			s.Goalies[team] = newGoalie(team, s.Cfg)
			continue
		}
		g := s.Goalies[team]
		g.Team = team
		g.X = s.goalieHomeX(team)
		g.Z = 0
		g.VX = 0
		g.VZ = 0
		g.State = protocol.GoalieNormal
		g.Stamina = s.Cfg.Goalie.MaxStamina
		g.Stun = 0
		g.RageTimer = 0
		g.ReactionTimer = 0
		g.PerceivedTargetZ = 0
		g.Diving = 0
		g.DiveTimer = 0
		g.lastShotFlight = -1
		clear(g.RageHitCooldowns)
		g.BowlingActive = false
		g.BowlingAttackerID = ""
		clear(g.BowlingHitIDs)
	}
}

func (s *Sim) updateGoalies(dt float64) {
	for _, g := range s.Goalies {
		if g == nil {
			continue
		}
		s.updateGoalie(g, dt)
	}
}

func (s *Sim) updateGoalie(g *Goalie, dt float64) {
	homeX := s.goalieHomeX(g.Team)
	maxLateral := math.Max(0.2, s.Cfg.Pitch.GoalHalfWidth-0.6)

	switch g.State {
	case protocol.GoalieStunned:
		friction := math.Max(0.92, s.Cfg.Player.Friction)
		damp := math.Pow(friction, dt*30.0)
		g.X += g.VX * dt
		g.Z += g.VZ * dt
		g.VX *= damp
		g.VZ *= damp

		s.clampGoalieBounds(g, true)
		s.checkGoalieBowling(g)

		if math.Hypot(g.VX, g.VZ) <= s.Cfg.Shove.BowlingMinSpeed {
			g.BowlingActive = false
		}

		g.Stun -= dt
		if g.Stun <= 0 {
			g.Stun = 0
			g.State = protocol.GoalieRage
			g.RageTimer = s.Cfg.Goalie.RageDurationSec
			g.Stamina = s.Cfg.Goalie.MaxStamina
			g.BowlingActive = false
			g.BowlingAttackerID = ""
			clear(g.BowlingHitIDs)
			clear(g.RageHitCooldowns)
			s.triggerGoalieRageBlasts(g)
		}

	case protocol.GoalieRage:
		for id, cd := range g.RageHitCooldowns {
			cd -= dt
			if cd <= 0 {
				delete(g.RageHitCooldowns, id)
			} else {
				g.RageHitCooldowns[id] = cd
			}
		}

		targetZ := 0.0
		if s.Ball.Active {
			targetZ = clampFloat(s.Ball.Z, -maxLateral, maxLateral)
		}
		s.moveGoalieToward(g, homeX, targetZ, s.Cfg.Goalie.MoveSpeed*1.25, dt)
		s.clampGoalieBounds(g, false)
		s.triggerGoalieRageBlasts(g)

		g.RageTimer -= dt
		if g.RageTimer <= 0 {
			g.RageTimer = 0
			g.State = protocol.GoalieNormal
			clear(g.RageHitCooldowns)
		}

	default: // GoalieNormal
		g.State = protocol.GoalieNormal
		g.Stamina = math.Min(s.Cfg.Goalie.MaxStamina, g.Stamina+s.Cfg.Goalie.StaminaRegenPerSec*dt)

		outX := 1.0
		goalLineX := -s.Cfg.Pitch.HalfLength
		if g.Team == 1 {
			outX = -1.0
			goalLineX = s.Cfg.Pitch.HalfLength
		}

		targetX := homeX
		targetZ := 0.0

		towardGoal := s.Ball.Active && s.Ball.Owner == "" &&
			((g.Team == 0 && s.Ball.VX < -6.0 && s.Ball.X > g.X) ||
				(g.Team == 1 && s.Ball.VX > 6.0 && s.Ball.X < g.X))

		chippedRushedOut := s.Ball.Active && s.Ball.Owner == "" && s.Ball.ShotType == protocol.ShotChip &&
			math.Abs(g.X-homeX) > 1.2 &&
			((g.Team == 0 && s.Ball.VX < -2.0) || (g.Team == 1 && s.Ball.VX > 2.0))

		if towardGoal {
			if chippedRushedOut {
				// Caught off their line by a chip lob — can't instantly backpedal onto the line.
				targetX = g.X
			}
			if g.lastShotFlight < 0 || s.Ball.FlightTime < g.lastShotFlight {
				delay := s.Cfg.Goalie.ReactionDelaySec
				if math.Abs(s.Ball.X-goalLineX) > 14.0 {
					delay *= 0.35
				}
				g.ReactionTimer = delay
				g.PerceivedTargetZ = clampFloat(g.Z, -maxLateral, maxLateral)
			}
			g.lastShotFlight = s.Ball.FlightTime
			if g.ReactionTimer > 0 {
				g.ReactionTimer = math.Max(0, g.ReactionTimer-dt)
				targetZ = g.PerceivedTargetZ
			} else {
				timeToReach := (g.X - s.Ball.X) / s.Ball.VX
				// Straight-line linear projection intentionally ignores Magnus SpinY curve.
				interceptZ := s.Ball.Z + s.Ball.VZ*timeToReach
				g.PerceivedTargetZ = clampFloat(interceptZ, -maxLateral, maxLateral)
				targetZ = g.PerceivedTargetZ

				hSpd := math.Hypot(s.Ball.VX, s.Ball.VZ)
				if g.DiveTimer <= 0 && math.Abs(targetZ-g.Z) > 1.4 && hSpd > 22.0 && timeToReach > 0 && timeToReach < 0.8 {
					if targetZ > g.Z {
						g.Diving = 1
					} else {
						g.Diving = -1
					}
					g.DiveTimer = s.Cfg.Goalie.DiveRecoverySec
				}
			}
		} else {
			g.lastShotFlight = -1
			g.ReactionTimer = 0
			rushing := false
			if s.Ball.Active && s.Ball.Owner != "" {
				if carrier, ok := s.playerByID[s.Ball.Owner]; ok && carrier.Team != g.Team {
					carrierDist := math.Hypot(carrier.X-goalLineX, carrier.Z)
					if carrierDist <= s.Cfg.Goalie.RushOutDist {
						hasCloserDef := false
						for _, other := range s.Players {
							if other.Team != g.Team {
								continue
							}
							if math.Hypot(other.X-goalLineX, other.Z) < carrierDist {
								hasCloserDef = true
								break
							}
						}
						if !hasCloserDef {
							rushing = true
							rushRatio := 1.0 - carrierDist/math.Max(0.1, s.Cfg.Goalie.RushOutDist)
							rushOffset := clampFloat(2.5+rushRatio*1.0, 2.5, 3.5)
							targetX = homeX + outX*rushOffset
							targetZ = clampFloat(carrier.Z*0.55, -maxLateral, maxLateral)
						}
					}
				}
			}
			if !rushing && s.Ball.Active {
				targetZ = clampFloat(s.Ball.Z, -maxLateral, maxLateral)
			}
			if chippedRushedOut {
				targetX = g.X
			}
		}

		if g.DiveTimer > 0 {
			g.DiveTimer -= dt
			recoveryCutoff := s.Cfg.Goalie.DiveRecoverySec * 0.35
			if g.DiveTimer > recoveryCutoff {
				g.VZ = float64(g.Diving) * s.Cfg.Goalie.DiveSpeed
			} else {
				g.VZ *= math.Pow(0.8, dt*30.0)
			}
			dx := targetX - g.X
			g.VX = clampFloat(dx/math.Max(dt, 1e-4), -s.Cfg.Goalie.MoveSpeed, s.Cfg.Goalie.MoveSpeed)
			g.X += g.VX * dt
			g.Z += g.VZ * dt
			diveLimit := maxLateral + 0.4
			if g.Diving > 0 && g.Z > diveLimit {
				g.Z = diveLimit
				g.VZ = 0
			} else if g.Diving < 0 && g.Z < -diveLimit {
				g.Z = -diveLimit
				g.VZ = 0
			}
			if g.DiveTimer <= 0 {
				g.DiveTimer = 0
				g.Diving = 0
			}
		} else {
			s.moveGoalieTowardAccel(g, targetX, targetZ, s.Cfg.Goalie.MoveSpeed, s.Cfg.Goalie.Accel, dt)
		}
		s.clampGoalieBounds(g, false)
	}
}

func (s *Sim) moveGoalieTowardAccel(g *Goalie, tx, tz, maxSpeed, accel, dt float64) {
	dx := tx - g.X
	dz := tz - g.Z
	dist := math.Hypot(dx, dz)
	var dvx, dvz float64
	if dist > 1e-4 {
		desiredSpd := maxSpeed
		if stopSpd := dist / math.Max(dt, 1e-4); stopSpd < desiredSpd {
			desiredSpd = stopSpd
		}
		dvx = (dx / dist) * desiredSpd
		dvz = (dz / dist) * desiredSpd
	}
	diffX := dvx - g.VX
	diffZ := dvz - g.VZ
	diffMag := math.Hypot(diffX, diffZ)
	maxDelta := accel * dt
	if diffMag <= maxDelta || diffMag < 1e-6 {
		g.VX = dvx
		g.VZ = dvz
	} else {
		g.VX += (diffX / diffMag) * maxDelta
		g.VZ += (diffZ / diffMag) * maxDelta
	}
	g.X += g.VX * dt
	g.Z += g.VZ * dt
	// Snap cleanly onto tiny remaining offset when settling.
	if dist < 0.02 && math.Hypot(g.VX, g.VZ) < 0.2 {
		g.X = tx
		g.Z = tz
		g.VX = 0
		g.VZ = 0
	}
}

func (s *Sim) moveGoalieToward(g *Goalie, tx, tz, speed, dt float64) {
	dx := tx - g.X
	dz := tz - g.Z
	dist := math.Hypot(dx, dz)
	if dist < 1e-4 {
		g.VX = 0
		g.VZ = 0
		return
	}
	maxStep := speed * dt
	if dist <= maxStep {
		g.VX = dx / dt
		g.VZ = dz / dt
		g.X = tx
		g.Z = tz
		return
	}
	inv := 1.0 / dist
	g.VX = dx * inv * speed
	g.VZ = dz * inv * speed
	g.X += g.VX * dt
	g.Z += g.VZ * dt
}

func (s *Sim) clampGoalieBounds(g *Goalie, allowNet bool) {
	L := s.Cfg.Pitch.HalfLength
	W := s.Cfg.Pitch.HalfWidth
	GW := s.Cfg.Pitch.GoalHalfWidth
	r := s.Cfg.Goalie.Radius

	if allowNet && math.Abs(g.Z) < GW-0.25 {
		maxX := L + 1.5
		if g.X > maxX {
			g.X = maxX
			if g.VX > 0 {
				g.VX = 0
			}
		} else if g.X < -maxX {
			g.X = -maxX
			if g.VX < 0 {
				g.VX = 0
			}
		}
		if math.Abs(g.X) > L {
			limitZ := math.Max(0.1, GW-0.3)
			if g.Z > limitZ {
				g.Z = limitZ
				if g.VZ > 0 {
					g.VZ = 0
				}
			} else if g.Z < -limitZ {
				g.Z = -limitZ
				if g.VZ < 0 {
					g.VZ = 0
				}
			}
		}
		return
	}

	if g.X > L-r {
		g.X = L - r
		if g.VX > 0 {
			g.VX = 0
		}
	} else if g.X < -L+r {
		g.X = -L + r
		if g.VX < 0 {
			g.VX = 0
		}
	}
	if g.Z > W-r {
		g.Z = W - r
		if g.VZ > 0 {
			g.VZ = 0
		}
	} else if g.Z < -W+r {
		g.Z = -W + r
		if g.VZ < 0 {
			g.VZ = 0
		}
	}
}

func (s *Sim) triggerGoalieRageBlasts(g *Goalie) {
	triggerR := s.Cfg.Goalie.RageTriggerRadius
	for _, p := range s.Players {
		if p.Team == g.Team {
			continue
		}
		if g.RageHitCooldowns[p.ID] > 0 {
			continue
		}
		dx := p.X - g.X
		dz := p.Z - g.Z
		dist := math.Hypot(dx, dz)
		if dist > triggerR {
			continue
		}

		// Push victim outward away from the defended goal.
		outX := 1.0
		if g.Team == 1 {
			outX = -1.0
		}
		var dirX, dirZ float64
		if dist > 1e-4 {
			nx, nz := dx/dist, dz/dist
			dirX = nx*0.65 + outX*0.35
			dirZ = nz * 0.65
			mag := math.Hypot(dirX, dirZ)
			if mag > 1e-4 {
				dirX /= mag
				dirZ /= mag
			} else {
				dirX, dirZ = outX, 0
			}
		} else {
			dirX, dirZ = outX, 0
		}

		kb := s.Cfg.Goalie.RageKnockbackSpeed
		p.VX = dirX * kb
		p.VZ = dirZ * kb
		p.State = protocol.StateStunned
		p.Stun = 1.1 * s.bossStunMult(p)
		p.Charging = false
		p.Charge = 0
		p.DiveTimer = 0
		p.DiveHitSomething = false
		if s.Ball.Owner == p.ID {
			s.popBallLoose(p)
		}
		s.activatePlayerBowling(p, "")
		p.Stats.TimesFlattened++
		g.RageHitCooldowns[p.ID] = 0.6

		team := g.Team
		s.emit(protocol.EventMsg{
			Type:       protocol.TypeEvent,
			Event:      protocol.EventKeeperRevenge,
			Team:       &team,
			VictimID:   p.ID,
			X:          g.X,
			Z:          g.Z,
			BannerText: "KEEPER SAYS NO!",
		})
	}
}

func (s *Sim) applyGoalieStun(g *Goalie, attackerID string, attackerTeam int, vx, vz float64) {
	g.Stamina = 0
	g.State = protocol.GoalieStunned
	g.Stun = s.Cfg.Goalie.StunDurationSec
	g.VX = vx
	g.VZ = vz
	g.ReactionTimer = 0
	g.Diving = 0
	g.DiveTimer = 0
	g.lastShotFlight = -1
	clear(g.RageHitCooldowns)

	if math.Hypot(vx, vz) > s.Cfg.Shove.BowlingMinSpeed {
		g.BowlingActive = true
		g.BowlingAttackerID = attackerID
		clear(g.BowlingHitIDs)
	} else {
		g.BowlingActive = false
		g.BowlingAttackerID = ""
		clear(g.BowlingHitIDs)
	}

	if attackerID != "" && attackerTeam != g.Team {
		if attacker, ok := s.playerByID[attackerID]; ok {
			attacker.Stats.GoaliesFlattened++
		}
	}

	team := g.Team
	s.emit(protocol.EventMsg{
		Type:       protocol.TypeEvent,
		Event:      protocol.EventGoalieBlasted,
		Team:       &team,
		AttackerID: attackerID,
		X:          g.X,
		Z:          g.Z,
		BannerText: "GOALIE BLASTED!",
	})
}

func (s *Sim) checkGoalieBowling(g *Goalie) {
	if !g.BowlingActive {
		return
	}
	speed := math.Hypot(g.VX, g.VZ)
	if speed <= s.Cfg.Shove.BowlingMinSpeed {
		return
	}
	gRad := s.Cfg.Goalie.Radius
	for _, p := range s.Players {
		if p.ID == g.BowlingAttackerID || g.BowlingHitIDs[p.ID] {
			continue
		}
		dist := math.Hypot(p.X-g.X, p.Z-g.Z)
		if dist >= gRad+s.playerRadius(p) {
			continue
		}
		g.BowlingHitIDs[p.ID] = true
		s.applyBowlingHitToPlayer(p, g.BowlingAttackerID, g.VX, g.VZ, g.BowlingHitIDs, "")
	}
}

func (s *Sim) resolveGoalieBallCollisions() {
	if !s.Ball.Active || s.Ball.Owner != "" {
		return
	}
	if s.Ball.Y > s.Cfg.Pitch.GoalHeight && s.Ball.PrevY > s.Cfg.Pitch.GoalHeight {
		return
	}
	b := &s.Ball
	gRad := s.Cfg.Goalie.Radius
	bRad := s.Cfg.DribbleAndShot.BallRadius
	minDist := gRad + bRad + 0.1
	segX := b.X - b.PrevX
	segZ := b.Z - b.PrevZ
	segLenSq := segX*segX + segZ*segZ

	for _, g := range s.Goalies {
		if g == nil || g.State == protocol.GoalieStunned {
			continue
		}
		// Swept segment-vs-circle test prevents fast shots from tunneling through the keeper.
		t := 0.0
		if segLenSq > 1e-12 {
			t = ((g.X-b.PrevX)*segX + (g.Z-b.PrevZ)*segZ) / segLenSq
			t = clampFloat(t, 0.0, 1.0)
		}
		closestX := b.PrevX + segX*t
		closestZ := b.PrevZ + segZ*t
		hitY := b.PrevY + (b.Y-b.PrevY)*t
		dx := closestX - g.X
		dz := closestZ - g.Z
		dist := math.Hypot(dx, dz)
		if dist >= minDist || hitY > s.Cfg.Pitch.GoalHeight {
			continue
		}

		// Smart vertical reach: a set keeper on their line owns central torso/head shots,
		// while chips over a rushed-out keeper and top-bins corners still beat them cleanly.
		homeX := s.goalieHomeX(g.Team)
		latOff := math.Abs(closestZ - g.Z)
		isRushedOut := math.Abs(g.X-homeX) > 1.2
		maxReachY := s.Cfg.Goalie.ReachHeight
		if !isRushedOut && latOff < 1.2 && g.Diving == 0 {
			maxReachY = s.Cfg.Goalie.CentralReachHeight
		} else if g.Diving != 0 {
			maxReachY = s.Cfg.Goalie.DiveReachHeight
		}
		if hitY-bRad*0.5 > maxReachY {
			continue
		}

		blastDirX := -1.0
		outX := 1.0
		if g.Team == 1 {
			blastDirX = 1.0
			outX = -1.0
		}

		attackerID := ""
		attackerTeam := -1
		if b.LastTouchID != "" && b.LastTouchTeam != g.Team {
			attackerID = b.LastTouchID
			attackerTeam = b.LastTouchTeam
		}

		if b.Mega {
			s.applyGoalieStun(g, attackerID, attackerTeam, blastDirX*18.0, b.VZ*0.25)
			continue
		}

		towardGoal := (g.Team == 0 && b.VX < -8.0) || (g.Team == 1 && b.VX > 8.0)
		if towardGoal {
			hSpd := math.Hypot(b.VX, b.VZ)
			dmg := s.Cfg.Goalie.NormalShotDamage
			if b.Fire {
				dmg = s.Cfg.Goalie.OnFireShotDamage
				if b.ShotType == protocol.ShotPower && b.Perfect {
					dmg = 80.0
				}
			} else if b.ShotType == protocol.ShotPower {
				if hSpd < 29.0 {
					dmg = 22.0
				} else if hSpd < 37.0 {
					dmg = 38.0
				} else if b.Perfect {
					dmg = 75.0
				} else {
					dmg = 55.0
				}
			} else if hSpd < 26.0 {
				dmg = 20.0
			}
			g.Stamina -= dmg
			if g.Stamina <= 0 {
				s.applyGoalieStun(g, attackerID, attackerTeam, blastDirX*15.0, b.VZ*0.2)
				b.VX *= 0.65
				b.VZ *= 0.65
				continue
			}
		}

		// Clean block/deflection outward toward midfield.
		var nx, nz float64
		if dist > 1e-4 {
			nx, nz = dx/dist, dz/dist
		} else {
			nx, nz = outX, 0
		}
		if towardGoal && nx*outX < 0 {
			nx = outX
			if mag := math.Hypot(nx, nz); mag > 1e-4 {
				nx /= mag
				nz /= mag
			}
		}
		b.X = g.X + nx*(minDist+0.05)
		b.Z = g.Z + nz*(minDist+0.05)

		vn := b.VX*nx + b.VZ*nz
		if vn < 0 {
			b.VX -= 1.85 * vn * nx
			b.VZ -= 1.85 * vn * nz
		}
		if g.Team == 0 && b.VX < 10.0 {
			b.VX = 10.0
		} else if g.Team == 1 && b.VX > -10.0 {
			b.VX = -10.0
		}
		b.Mega = false
		b.Fire = false
		b.clearFlightState()
		b.clearShotMeta()

		team := g.Team
		s.emit(protocol.EventMsg{
			Type:  protocol.TypeEvent,
			Event: protocol.EventGoalieSave,
			Team:  &team,
			X:     g.X,
			Z:     g.Z,
		})
	}
}

func (s *Sim) resolveGoaliePlayerCollisions() {
	gRad := s.Cfg.Goalie.Radius
	for _, g := range s.Goalies {
		if g == nil || g.State == protocol.GoalieStunned {
			continue
		}
		for _, p := range s.Players {
			pRad := s.playerRadius(p)
			dx := p.X - g.X
			dz := p.Z - g.Z
			dist := math.Hypot(dx, dz)
			minDist := gRad + pRad
			if dist >= minDist {
				continue
			}
			var nx, nz float64
			if dist > 1e-4 {
				nx, nz = dx/dist, dz/dist
			} else if g.Team == 0 {
				nx, nz = 1, 0
			} else {
				nx, nz = -1, 0
			}
			overlap := minDist - dist
			p.X += nx * overlap
			p.Z += nz * overlap
			vn := p.VX*nx + p.VZ*nz
			if vn < 0 {
				p.VX -= vn * nx
				p.VZ -= vn * nz
			}
		}
	}
}
