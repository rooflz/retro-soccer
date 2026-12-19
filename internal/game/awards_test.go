package game

import "testing"

func TestComputeAwardsStandoutsAndUniqueness4Players(t *testing.T) {
	candidates := []AwardCandidate{
		{
			PlayerID:   "p1",
			PlayerName: "TurboPickle",
			Team:       0,
			Stats:      PlayerStats{Goals: 3, Assists: 1, ShovesLanded: 2},
		},
		{
			PlayerID:   "p2",
			PlayerName: "GoalieSmasher",
			Team:       0,
			Stats:      PlayerStats{GoaliesFlattened: 4, ShovesLanded: 2},
		},
		{
			PlayerID:   "p3",
			PlayerName: "WhiffKing",
			Team:       1,
			Stats:      PlayerStats{DiveWhiffs: 5, TimesFlattened: 1},
		},
		{
			PlayerID:   "p4",
			PlayerName: "OopsAllNet",
			Team:       1,
			Stats:      PlayerStats{OwnGoals: 2},
		},
	}

	awards := ComputeAwards(candidates)
	if len(awards) != 4 {
		t.Fatalf("expected 4 awards, got %d", len(awards))
	}

	byID := make(map[string]string, 4)
	seenTitles := make(map[string]bool, 4)
	for _, a := range awards {
		if a.Title == "" || a.StatLine == "" {
			t.Errorf("award for %s has empty title/statLine: %+v", a.PlayerID, a)
		}
		if seenTitles[a.Title] {
			t.Errorf("duplicate award title assigned: %q", a.Title)
		}
		seenTitles[a.Title] = true
		byID[a.PlayerID] = a.Title
	}

	if byID["p1"] != AwardMVP {
		t.Errorf("p1 title = %q, want %q", byID["p1"], AwardMVP)
	}
	if byID["p2"] != AwardGoalieBully {
		t.Errorf("p2 title = %q, want %q", byID["p2"], AwardGoalieBully)
	}
	if byID["p3"] != AwardBellyFlopChamp {
		t.Errorf("p3 title = %q, want %q", byID["p3"], AwardBellyFlopChamp)
	}
	if byID["p4"] != AwardOwnGoalLegend {
		t.Errorf("p4 title = %q, want %q", byID["p4"], AwardOwnGoalLegend)
	}
}

func TestComputeAwardsPinballAndLateHitMenace(t *testing.T) {
	candidates := []AwardCandidate{
		{
			PlayerID:   "p1",
			PlayerName: "Striker",
			Team:       0,
			Stats:      PlayerStats{Goals: 2, Assists: 0},
		},
		{
			PlayerID:   "p2",
			PlayerName: "Pinball",
			Team:       0,
			Stats:      PlayerStats{BowlingStrikes: 4, ShovesLanded: 1},
		},
		{
			PlayerID:   "p3",
			PlayerName: "CheapShot",
			Team:       1,
			Stats:      PlayerStats{LateHits: 5},
		},
		{
			PlayerID:   "p4",
			PlayerName: "Sprinter",
			Team:       1,
			Stats:      PlayerStats{TurboTicks: 900, Goals: 0},
		},
	}

	awards := ComputeAwards(candidates)
	byID := make(map[string]string, 4)
	for _, a := range awards {
		byID[a.PlayerID] = a.Title
	}

	if byID["p1"] != AwardMVP {
		t.Errorf("p1 = %q, want %q", byID["p1"], AwardMVP)
	}
	if byID["p2"] != AwardPinballWizard {
		t.Errorf("p2 = %q, want %q", byID["p2"], AwardPinballWizard)
	}
	if byID["p3"] != AwardLateHitMenace {
		t.Errorf("p3 = %q, want %q", byID["p3"], AwardLateHitMenace)
	}
	if byID["p4"] != AwardCardioKing {
		t.Errorf("p4 = %q, want %q", byID["p4"], AwardCardioKing)
	}
}

func TestComputeAwardsSoloAndZeroStatsFallback(t *testing.T) {
	// Solo scorer -> MVP
	soloScorer := ComputeAwards([]AwardCandidate{
		{PlayerID: "p1", PlayerName: "Solo", Team: 0, Stats: PlayerStats{Goals: 4}},
	})
	if len(soloScorer) != 1 || soloScorer[0].Title != AwardMVP {
		t.Fatalf("solo scorer = %+v, want %q", soloScorer, AwardMVP)
	}

	// Solo 0-stat player -> witty fallback
	soloZero := ComputeAwards([]AwardCandidate{
		{PlayerID: "p1", PlayerName: "Zero", Team: 0, Stats: PlayerStats{}},
	})
	if len(soloZero) != 1 {
		t.Fatalf("expected 1 award, got %d", len(soloZero))
	}
	if soloZero[0].Title == "" || soloZero[0].StatLine == "" {
		t.Fatalf("zero-stat solo player got empty award: %+v", soloZero[0])
	}

	// 4 players all with zero stats -> still distinct titles for all 4
	allZero := ComputeAwards([]AwardCandidate{
		{PlayerID: "p1", PlayerName: "A", Team: 0},
		{PlayerID: "p2", PlayerName: "B", Team: 0},
		{PlayerID: "p3", PlayerName: "C", Team: 1},
		{PlayerID: "p4", PlayerName: "D", Team: 1},
	})
	if len(allZero) != 4 {
		t.Fatalf("expected 4 awards, got %d", len(allZero))
	}
	seen := make(map[string]bool, 4)
	for _, a := range allZero {
		if a.Title == "" || a.StatLine == "" {
			t.Errorf("zero-stat player %s got empty award: %+v", a.PlayerID, a)
		}
		if seen[a.Title] {
			t.Errorf("duplicate fallback title %q across 4 zero-stat players", a.Title)
		}
		seen[a.Title] = true
	}

	// Empty input -> empty slice
	if got := ComputeAwards(nil); len(got) != 0 {
		t.Fatalf("expected 0 awards for nil input, got %d", len(got))
	}
}

func TestSundayLeagueLegendAward(t *testing.T) {
	candidates := []AwardCandidate{
		{
			PlayerID:   "p1",
			PlayerName: "BangerMan",
			Team:       0,
			Stats:      PlayerStats{Goals: 3},
		},
		{
			PlayerID:   "p2",
			PlayerName: "RowZ",
			Team:       1,
			Stats:      PlayerStats{ShotBlunders: 2, DiveWhiffs: 2},
		},
		{
			PlayerID:   "p3",
			PlayerName: "Flopper",
			Team:       1,
			Stats:      PlayerStats{DiveWhiffs: 2},
		},
	}

	awards := ComputeAwards(candidates)
	awardByID := make(map[string]struct{ title, stat string }, 3)
	for _, a := range awards {
		awardByID[a.PlayerID] = struct{ title, stat string }{a.Title, a.StatLine}
	}

	if awardByID["p1"].title != AwardMVP {
		t.Errorf("p1 = %q, want %q", awardByID["p1"].title, AwardMVP)
	}
	if awardByID["p2"].title != AwardSundayLeague || awardByID["p2"].stat != "2 shot blunders" {
		t.Errorf("p2 = %+v, want %q / %q", awardByID["p2"], AwardSundayLeague, "2 shot blunders")
	}
	if awardByID["p3"].title != AwardBellyFlopChamp {
		t.Errorf("p3 = %q, want %q", awardByID["p3"].title, AwardBellyFlopChamp)
	}

	// Single blunder also qualifies when uncontested.
	single := ComputeAwards([]AwardCandidate{
		{PlayerID: "p1", PlayerName: "Oops", Team: 0, Stats: PlayerStats{ShotBlunders: 1}},
	})
	if len(single) != 1 || single[0].Title != AwardSundayLeague || single[0].StatLine != "1 shot blunder" {
		t.Fatalf("single blunder award = %+v, want %q / %q", single, AwardSundayLeague, "1 shot blunder")
	}
}
