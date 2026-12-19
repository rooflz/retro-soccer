package game

import (
	"fmt"

	"cage-jam/internal/protocol"
)

// Award title constants matching SPECS.md Section 2.5.
const (
	AwardMVP             = "MVP / Match Boss"
	AwardMenace          = "Menace to Society"
	AwardGoalieBully     = "Goalie Bully"
	AwardLateHitMenace   = "After-The-Whistle Menace"
	AwardBellyFlopChamp  = "Belly-Flop Champion"
	AwardPinballWizard   = "Pinball Wizard"
	AwardHumanBowlingPin = "Human Bowling Pin"
	AwardOwnGoalLegend   = "Own-Goal Legend"
	AwardCardioKing      = "Cardio King"
	AwardCertifiedYapper = "Certified Yapper"
	AwardSundayLeague    = "Sunday League Legend"
)

// PlayerStats tracks per-match comedy and performance counters for post-match awards.
type PlayerStats struct {
	Goals            int
	Assists          int
	OwnGoals         int
	ShovesLanded     int
	TimesFlattened   int
	GoaliesFlattened int
	LateHits         int
	DiveWhiffs       int
	BowlingStrikes   int
	TurboTicks       int
	Taunts           int
	ShotBlunders     int
}

// AwardCandidate binds a player's identity to their match statistics.
type AwardCandidate struct {
	PlayerID   string
	PlayerName string
	Team       int
	Stats      PlayerStats
}

type awardSpec struct {
	title    string
	score    func(s PlayerStats) float64
	statLine func(s PlayerStats) string
}

var nonMVPAwards = []awardSpec{
	{
		title: AwardOwnGoalLegend,
		score: func(s PlayerStats) float64 {
			if s.OwnGoals <= 0 {
				return 0
			}
			return 10.0 * float64(s.OwnGoals)
		},
		statLine: func(s PlayerStats) string {
			return pluralize(s.OwnGoals, "own goal", "own goals")
		},
	},
	{
		title: AwardSundayLeague,
		score: func(s PlayerStats) float64 {
			if s.ShotBlunders <= 0 {
				return 0
			}
			if s.ShotBlunders >= 2 {
				return 6.2 * float64(s.ShotBlunders)
			}
			return 3.5 * float64(s.ShotBlunders)
		},
		statLine: func(s PlayerStats) string {
			return pluralize(s.ShotBlunders, "shot blunder", "shot blunders")
		},
	},
	{
		title: AwardGoalieBully,
		score: func(s PlayerStats) float64 {
			if s.GoaliesFlattened <= 0 {
				return 0
			}
			return 6.0 * float64(s.GoaliesFlattened)
		},
		statLine: func(s PlayerStats) string {
			return pluralize(s.GoaliesFlattened, "goalie flattened", "goalies flattened")
		},
	},
	{
		title: AwardLateHitMenace,
		score: func(s PlayerStats) float64 {
			if s.LateHits <= 0 {
				return 0
			}
			return 5.5 * float64(s.LateHits)
		},
		statLine: func(s PlayerStats) string {
			return pluralize(s.LateHits, "late hit", "late hits")
		},
	},
	{
		title: AwardPinballWizard,
		score: func(s PlayerStats) float64 {
			if s.BowlingStrikes <= 0 {
				return 0
			}
			return 5.5 * float64(s.BowlingStrikes)
		},
		statLine: func(s PlayerStats) string {
			return pluralize(s.BowlingStrikes, "bowling strike", "bowling strikes")
		},
	},
	{
		title: AwardBellyFlopChamp,
		score: func(s PlayerStats) float64 {
			if s.DiveWhiffs <= 0 {
				return 0
			}
			return 5.0 * float64(s.DiveWhiffs)
		},
		statLine: func(s PlayerStats) string {
			return pluralize(s.DiveWhiffs, "whiffed dive", "whiffed dives")
		},
	},
	{
		title: AwardMenace,
		score: func(s PlayerStats) float64 {
			if s.ShovesLanded <= 0 {
				return 0
			}
			return 3.0 * float64(s.ShovesLanded)
		},
		statLine: func(s PlayerStats) string {
			return pluralize(s.ShovesLanded, "shove landed", "shoves landed")
		},
	},
	{
		title: AwardHumanBowlingPin,
		score: func(s PlayerStats) float64 {
			if s.TimesFlattened <= 0 {
				return 0
			}
			return 3.0 * float64(s.TimesFlattened)
		},
		statLine: func(s PlayerStats) string {
			return pluralize(s.TimesFlattened, "time flattened", "times flattened")
		},
	},
	{
		title: AwardCertifiedYapper,
		score: func(s PlayerStats) float64 {
			if s.Taunts <= 0 {
				return 0
			}
			return 2.5 * float64(s.Taunts)
		},
		statLine: func(s PlayerStats) string {
			return pluralize(s.Taunts, "taunt", "taunts")
		},
	},
	{
		title: AwardCardioKing,
		score: func(s PlayerStats) float64 {
			if s.TurboTicks <= 0 {
				return 0
			}
			return (float64(s.TurboTicks) / 60.0) / float64(1+s.Goals*3)
		},
		statLine: func(s PlayerStats) string {
			return fmt.Sprintf("%.1fs turbo, %dG", float64(s.TurboTicks)/30.0, s.Goals)
		},
	},
}

var fallbackOrder = []struct {
	title    string
	statLine func(s PlayerStats) string
}{
	{
		title: AwardCardioKing,
		statLine: func(s PlayerStats) string {
			if s.TurboTicks > 0 {
				return fmt.Sprintf("%.1fs turbo, %dG", float64(s.TurboTicks)/30.0, s.Goals)
			}
			return "All cardio, zero chill"
		},
	},
	{
		title: AwardCertifiedYapper,
		statLine: func(s PlayerStats) string {
			if s.Taunts > 0 {
				return pluralize(s.Taunts, "taunt", "taunts")
			}
			return "Pure emotional support"
		},
	},
	{
		title: AwardMVP,
		statLine: func(s PlayerStats) string {
			return fmt.Sprintf("%dG %dA — Moral Victory", s.Goals, s.Assists)
		},
	},
	{
		title: AwardHumanBowlingPin,
		statLine: func(s PlayerStats) string {
			return pluralize(s.TimesFlattened, "time flattened", "times flattened")
		},
	},
	{
		title: AwardMenace,
		statLine: func(s PlayerStats) string {
			return pluralize(s.ShovesLanded, "shove landed", "shoves landed")
		},
	},
	{
		title: AwardBellyFlopChamp,
		statLine: func(s PlayerStats) string {
			return pluralize(s.DiveWhiffs, "whiffed dive", "whiffed dives")
		},
	},
	{
		title: AwardPinballWizard,
		statLine: func(s PlayerStats) string {
			return pluralize(s.BowlingStrikes, "bowling strike", "bowling strikes")
		},
	},
	{
		title: AwardLateHitMenace,
		statLine: func(s PlayerStats) string {
			return pluralize(s.LateHits, "late hit", "late hits")
		},
	},
	{
		title: AwardGoalieBully,
		statLine: func(s PlayerStats) string {
			return pluralize(s.GoaliesFlattened, "goalie flattened", "goalies flattened")
		},
	},
	{
		title: AwardOwnGoalLegend,
		statLine: func(s PlayerStats) string {
			return pluralize(s.OwnGoals, "own goal", "own goals")
		},
	},
	{
		title: AwardSundayLeague,
		statLine: func(s PlayerStats) string {
			return pluralize(s.ShotBlunders, "shot blunder", "shot blunders")
		},
	},
}

// ComputeAwards assigns a distinct superlative award to every candidate,
// prioritizing standout comedy and match stats and providing witty fallbacks.
func ComputeAwards(candidates []AwardCandidate) []protocol.Award {
	if len(candidates) == 0 {
		return []protocol.Award{}
	}

	awards := make([]protocol.Award, len(candidates))
	assigned := make([]bool, len(candidates))
	usedTitles := make(map[string]bool, len(candidates))

	// 1. Award MVP / Match Boss to the top net scorer/playmaker if any player contributed positively.
	mvpIdx := -1
	bestMVPScore := 0
	for i, c := range candidates {
		impact := c.Stats.Goals + c.Stats.Assists
		if impact <= 0 || impact <= c.Stats.OwnGoals {
			continue
		}
		mvpScore := c.Stats.Goals*100 + c.Stats.Assists*60 - c.Stats.OwnGoals*40 + c.Stats.ShovesLanded
		if mvpIdx == -1 || mvpScore > bestMVPScore {
			mvpIdx = i
			bestMVPScore = mvpScore
		}
	}
	if mvpIdx >= 0 {
		c := candidates[mvpIdx]
		awards[mvpIdx] = protocol.Award{
			PlayerID:   c.PlayerID,
			PlayerName: c.PlayerName,
			Team:       c.Team,
			Title:      AwardMVP,
			StatLine:   fmt.Sprintf("%dG %dA", c.Stats.Goals, c.Stats.Assists),
		}
		assigned[mvpIdx] = true
		usedTitles[AwardMVP] = true
	}

	// 2. Greedily match remaining unassigned players to unused comedy/stat awards by highest score.
	for {
		bestCand := -1
		bestSpecIdx := -1
		bestScore := 0.0

		for ci, c := range candidates {
			if assigned[ci] {
				continue
			}
			for si, spec := range nonMVPAwards {
				if usedTitles[spec.title] {
					continue
				}
				sc := spec.score(c.Stats)
				if sc > bestScore {
					bestScore = sc
					bestCand = ci
					bestSpecIdx = si
				}
			}
		}

		if bestCand == -1 {
			break
		}

		c := candidates[bestCand]
		spec := nonMVPAwards[bestSpecIdx]
		awards[bestCand] = protocol.Award{
			PlayerID:   c.PlayerID,
			PlayerName: c.PlayerName,
			Team:       c.Team,
			Title:      spec.title,
			StatLine:   spec.statLine(c.Stats),
		}
		assigned[bestCand] = true
		usedTitles[spec.title] = true
	}

	// 3. Assign witty fallback badges to any remaining candidates (e.g. 0-stat players).
	for ci, c := range candidates {
		if assigned[ci] {
			continue
		}
		chosen := fallbackOrder[ci%len(fallbackOrder)]
		for _, fb := range fallbackOrder {
			if !usedTitles[fb.title] {
				chosen = fb
				break
			}
		}
		awards[ci] = protocol.Award{
			PlayerID:   c.PlayerID,
			PlayerName: c.PlayerName,
			Team:       c.Team,
			Title:      chosen.title,
			StatLine:   chosen.statLine(c.Stats),
		}
		assigned[ci] = true
		usedTitles[chosen.title] = true
	}

	return awards
}

func pluralize(n int, singular, plural string) string {
	if n == 1 {
		return fmt.Sprintf("1 %s", singular)
	}
	return fmt.Sprintf("%d %s", n, plural)
}
