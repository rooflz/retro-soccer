package maps

import (
	"encoding/json"
	"fmt"
	"math"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"sync"
)

// MapPitch defines arena geometry, goals, and boundary restitution for a map.
type MapPitch struct {
	HalfLength    float64 `json:"halfLength"`
	HalfWidth     float64 `json:"halfWidth"`
	CornerBevel   float64 `json:"cornerBevel"`
	GoalHalfWidth float64 `json:"goalHalfWidth"`
	GoalHeight    float64 `json:"goalHeight"`
	GoalDepth     float64 `json:"goalDepth"`
	WallBounce    float64 `json:"wallBounce"`
	WallHeight    float64 `json:"wallHeight"`
	HasRoof       bool    `json:"hasRoof"`
}

// MapPhysics defines per-map multipliers layered on top of gameplay physics.
type MapPhysics struct {
	GravityMult    float64 `json:"gravityMult"`
	FrictionMult   float64 `json:"frictionMult"`
	BallBounceMult float64 `json:"ballBounceMult"`
}

// MapObstacle defines a static or bouncy obstacle inside the arena.
type MapObstacle struct {
	Type     string  `json:"type"` // "cylinder" | "box" | "bumper"
	X        float64 `json:"x"`
	Y        float64 `json:"y"`
	Z        float64 `json:"z"`
	Radius   float64 `json:"radius"`
	Width    float64 `json:"width"`
	Height   float64 `json:"height"`
	Depth    float64 `json:"depth"`
	Bounce   float64 `json:"bounce"`
	ColorHex string  `json:"colorHex"`
}

// MapSpawns defines per-team kickoff spawn coordinates [x, z].
type MapSpawns struct {
	Team0 [][2]float64 `json:"team0"`
	Team1 [][2]float64 `json:"team1"`
}

// MapVisuals defines sky, turf, lighting, and palette colors for client rendering.
type MapVisuals struct {
	SkyHex           string  `json:"skyHex"`
	FogHex           string  `json:"fogHex"`
	TurfHex          string  `json:"turfHex"`
	StripeHex        string  `json:"stripeHex"`
	ApronHex         string  `json:"apronHex"`
	RailHex          string  `json:"railHex"`
	AmbientIntensity float64 `json:"ambientIntensity"`
	SunColorHex      string  `json:"sunColorHex"`
	SunIntensity     float64 `json:"sunIntensity"`
}

// MapSummary provides lightweight metadata for map selection lists.
type MapSummary struct {
	ID          string `json:"id"`
	Name        string `json:"name"`
	Description string `json:"description"`
	Theme       string `json:"theme"`
}

// MapDef is a complete playable arena definition loaded from JSON.
type MapDef struct {
	ID          string        `json:"id"`
	Name        string        `json:"name"`
	Description string        `json:"description"`
	Theme       string        `json:"theme"`
	Pitch       MapPitch      `json:"pitch"`
	Physics     MapPhysics    `json:"physics"`
	Obstacles   []MapObstacle `json:"obstacles"`
	SpawnPoints MapSpawns     `json:"spawnPoints"`
	Visuals     MapVisuals    `json:"visuals"`
}

// DefaultStadium returns the canonical default map matching config/maps/stadium_classic.json.
func DefaultStadium() MapDef {
	return MapDef{
		ID:          "stadium_classic",
		Name:        "Classic Ragdoll Stadium",
		Description: "Expansive 180m x 112m open-air stadium with high rebound glass, floodlights, and grandstands.",
		Theme:       "stadium",
		Pitch: MapPitch{
			HalfLength:    90.0,
			HalfWidth:     56.0,
			CornerBevel:   5.0,
			GoalHalfWidth: 8.0,
			GoalHeight:    6.0,
			GoalDepth:     5.0,
			WallBounce:    0.78,
			WallHeight:    6.0,
			HasRoof:       false,
		},
		Physics: MapPhysics{
			GravityMult:    1.0,
			FrictionMult:   1.0,
			BallBounceMult: 1.0,
		},
		Obstacles: []MapObstacle{},
		SpawnPoints: MapSpawns{
			Team0: [][2]float64{{-18.0, 0.0}, {-36.0, -18.0}, {-36.0, 18.0}, {-56.0, 0.0}},
			Team1: [][2]float64{{18.0, 0.0}, {36.0, 18.0}, {36.0, -18.0}, {56.0, 0.0}},
		},
		Visuals: MapVisuals{
			SkyHex:           "#4fa8f5",
			FogHex:           "#7cc0fa",
			TurfHex:          "#2e964b",
			StripeHex:        "#268240",
			ApronHex:         "#1c2836",
			RailHex:          "#ffffff",
			AmbientIntensity: 0.95,
			SunColorHex:      "#fff6dc",
			SunIntensity:     1.15,
		},
	}
}

// Clone returns a deep copy of MapDef with independent slice backing arrays.
func (m MapDef) Clone() MapDef {
	if m.Obstacles != nil {
		obs := make([]MapObstacle, len(m.Obstacles))
		copy(obs, m.Obstacles)
		m.Obstacles = obs
	}
	if m.SpawnPoints.Team0 != nil {
		t0 := make([][2]float64, len(m.SpawnPoints.Team0))
		copy(t0, m.SpawnPoints.Team0)
		m.SpawnPoints.Team0 = t0
	}
	if m.SpawnPoints.Team1 != nil {
		t1 := make([][2]float64, len(m.SpawnPoints.Team1))
		copy(t1, m.SpawnPoints.Team1)
		m.SpawnPoints.Team1 = t1
	}
	return m
}

// Summary returns the lightweight metadata summary of this map.
func (m MapDef) Summary() MapSummary {
	return MapSummary{
		ID:          m.ID,
		Name:        m.Name,
		Description: m.Description,
		Theme:       m.Theme,
	}
}

// ValidateAndClamp normalizes identifiers, clamps pitch/physics bounds, validates obstacles,
// and fills missing spawn points or visual defaults.
func (m *MapDef) ValidateAndClamp() {
	def := DefaultStadium()

	m.ID = strings.TrimSpace(m.ID)
	if m.ID == "" {
		m.ID = def.ID
	}
	m.Name = strings.TrimSpace(m.Name)
	if m.Name == "" {
		m.Name = m.ID
	}
	m.Description = strings.TrimSpace(m.Description)
	if m.Description == "" && m.ID == def.ID {
		m.Description = def.Description
	}
	m.Theme = strings.TrimSpace(m.Theme)
	if m.Theme == "" {
		m.Theme = def.Theme
	}

	// Pitch
	m.Pitch.HalfLength = positiveOrDefault(m.Pitch.HalfLength, def.Pitch.HalfLength)
	m.Pitch.HalfWidth = positiveOrDefault(m.Pitch.HalfWidth, def.Pitch.HalfWidth)
	if isInvalidFloat(m.Pitch.CornerBevel) || m.Pitch.CornerBevel < 0 {
		m.Pitch.CornerBevel = 0
	}
	maxBevel := math.Min(m.Pitch.HalfLength, m.Pitch.HalfWidth) * 0.5
	if m.Pitch.CornerBevel > maxBevel {
		m.Pitch.CornerBevel = maxBevel
	}
	m.Pitch.GoalHalfWidth = positiveOrDefault(m.Pitch.GoalHalfWidth, def.Pitch.GoalHalfWidth)
	maxGoalHalf := m.Pitch.HalfWidth - m.Pitch.CornerBevel
	if maxGoalHalf > 0 && m.Pitch.GoalHalfWidth > maxGoalHalf {
		m.Pitch.GoalHalfWidth = maxGoalHalf
	}
	m.Pitch.GoalHeight = positiveOrDefault(m.Pitch.GoalHeight, def.Pitch.GoalHeight)
	m.Pitch.GoalDepth = positiveOrDefault(m.Pitch.GoalDepth, def.Pitch.GoalDepth)
	if isInvalidFloat(m.Pitch.WallBounce) || m.Pitch.WallBounce <= 0 {
		m.Pitch.WallBounce = def.Pitch.WallBounce
	} else if m.Pitch.WallBounce > 2.0 {
		m.Pitch.WallBounce = 2.0
	}
	m.Pitch.WallHeight = positiveOrDefault(m.Pitch.WallHeight, def.Pitch.WallHeight)

	// Physics multipliers
	m.Physics.GravityMult = clampRange(m.Physics.GravityMult, 0.1, 5.0, def.Physics.GravityMult)
	m.Physics.FrictionMult = clampRange(m.Physics.FrictionMult, 0.1, 5.0, def.Physics.FrictionMult)
	m.Physics.BallBounceMult = clampRange(m.Physics.BallBounceMult, 0.1, 3.0, def.Physics.BallBounceMult)

	// Obstacles
	if m.Obstacles == nil {
		m.Obstacles = []MapObstacle{}
	}
	for i := range m.Obstacles {
		obs := &m.Obstacles[i]
		obs.Type = strings.ToLower(strings.TrimSpace(obs.Type))
		switch obs.Type {
		case "cylinder", "box", "bumper":
		default:
			obs.Type = "cylinder"
		}
		if isInvalidFloat(obs.X) {
			obs.X = 0
		}
		if isInvalidFloat(obs.Y) || obs.Y < 0 {
			obs.Y = 0
		}
		if isInvalidFloat(obs.Z) {
			obs.Z = 0
		}
		obs.X = clampCoord(obs.X, m.Pitch.HalfLength)
		obs.Z = clampCoord(obs.Z, m.Pitch.HalfWidth)

		if obs.Type == "box" {
			obs.Width = positiveOrDefault(obs.Width, 2.0)
			obs.Depth = positiveOrDefault(obs.Depth, 2.0)
			if isInvalidFloat(obs.Radius) || obs.Radius < 0 {
				obs.Radius = 0
			}
		} else {
			obs.Radius = positiveOrDefault(obs.Radius, 1.5)
			if isInvalidFloat(obs.Width) || obs.Width < 0 {
				obs.Width = 0
			}
			if isInvalidFloat(obs.Depth) || obs.Depth < 0 {
				obs.Depth = 0
			}
		}
		obs.Height = positiveOrDefault(obs.Height, 2.0)

		defaultBounce := 0.8
		if obs.Type == "bumper" {
			defaultBounce = 1.4
		}
		if isInvalidFloat(obs.Bounce) || obs.Bounce <= 0 {
			obs.Bounce = defaultBounce
		} else if obs.Bounce > 3.0 {
			obs.Bounce = 3.0
		}

		obs.ColorHex = strings.TrimSpace(obs.ColorHex)
		if obs.ColorHex == "" {
			obs.ColorHex = "#ffffff"
		}
	}

	// SpawnPoints
	if len(m.SpawnPoints.Team0) == 0 {
		m.SpawnPoints.Team0 = make([][2]float64, len(def.SpawnPoints.Team0))
		copy(m.SpawnPoints.Team0, def.SpawnPoints.Team0)
	}
	if len(m.SpawnPoints.Team1) == 0 {
		m.SpawnPoints.Team1 = make([][2]float64, len(def.SpawnPoints.Team1))
		copy(m.SpawnPoints.Team1, def.SpawnPoints.Team1)
	}
	clampSpawns(m.SpawnPoints.Team0, m.Pitch.HalfLength, m.Pitch.HalfWidth)
	clampSpawns(m.SpawnPoints.Team1, m.Pitch.HalfLength, m.Pitch.HalfWidth)

	// Visuals
	m.Visuals.SkyHex = nonEmptyOrDefault(m.Visuals.SkyHex, def.Visuals.SkyHex)
	m.Visuals.FogHex = nonEmptyOrDefault(m.Visuals.FogHex, def.Visuals.FogHex)
	m.Visuals.TurfHex = nonEmptyOrDefault(m.Visuals.TurfHex, def.Visuals.TurfHex)
	m.Visuals.StripeHex = nonEmptyOrDefault(m.Visuals.StripeHex, def.Visuals.StripeHex)
	m.Visuals.ApronHex = nonEmptyOrDefault(m.Visuals.ApronHex, def.Visuals.ApronHex)
	m.Visuals.RailHex = nonEmptyOrDefault(m.Visuals.RailHex, def.Visuals.RailHex)
	m.Visuals.SunColorHex = nonEmptyOrDefault(m.Visuals.SunColorHex, def.Visuals.SunColorHex)
	m.Visuals.AmbientIntensity = clampRange(m.Visuals.AmbientIntensity, 0.05, 5.0, def.Visuals.AmbientIntensity)
	m.Visuals.SunIntensity = clampRange(m.Visuals.SunIntensity, 0.05, 5.0, def.Visuals.SunIntensity)
}

// Registry stores validated MapDefs loaded from a directory.
type Registry struct {
	mu    sync.RWMutex
	dir   string
	maps  map[string]MapDef
	order []string
}

// LoadDir creates a Registry from all *.json map files in dir (sorted by filename).
// If dir is missing or contains no JSON map files, DefaultStadium() is registered cleanly.
func LoadDir(dir string) (*Registry, error) {
	r := &Registry{
		dir:  dir,
		maps: make(map[string]MapDef),
	}
	if err := r.Reload(); err != nil {
		return nil, err
	}
	return r, nil
}

// Reload rescans the configured directory and atomically replaces the loaded map set.
func (r *Registry) Reload() error {
	nextMaps := make(map[string]MapDef)
	var nextOrder []string

	dir := strings.TrimSpace(r.dir)
	if dir != "" {
		entries, err := os.ReadDir(dir)
		if err != nil {
			if !os.IsNotExist(err) {
				return fmt.Errorf("read maps dir %q: %w", dir, err)
			}
		} else {
			var files []string
			for _, entry := range entries {
				if entry.IsDir() {
					continue
				}
				if strings.EqualFold(filepath.Ext(entry.Name()), ".json") {
					files = append(files, entry.Name())
				}
			}
			sort.Strings(files)

			for _, name := range files {
				fullPath := filepath.Join(dir, name)
				raw, err := os.ReadFile(fullPath)
				if err != nil {
					return fmt.Errorf("read map %q: %w", fullPath, err)
				}
				m := DefaultStadium()
				// Clear obstacles & spawns before unmarshaling so custom maps don't inherit
				// default obstacles/spawns unless omitted (ValidateAndClamp restores empty spawns).
				m.Obstacles = nil
				m.SpawnPoints = MapSpawns{}
				if err := json.Unmarshal(raw, &m); err != nil {
					return fmt.Errorf("parse map %q: %w", fullPath, err)
				}
				if strings.TrimSpace(m.ID) == "" {
					m.ID = strings.TrimSuffix(name, filepath.Ext(name))
				}
				m.ValidateAndClamp()
				if _, exists := nextMaps[m.ID]; !exists {
					nextOrder = append(nextOrder, m.ID)
				}
				nextMaps[m.ID] = m
			}
		}
	}

	if len(nextMaps) == 0 {
		def := DefaultStadium()
		def.ValidateAndClamp()
		nextMaps[def.ID] = def
		nextOrder = []string{def.ID}
	}

	r.mu.Lock()
	r.maps = nextMaps
	r.order = nextOrder
	r.mu.Unlock()
	return nil
}

// Get returns a cloned MapDef by ID and whether it exists in the registry.
func (r *Registry) Get(id string) (MapDef, bool) {
	r.mu.RLock()
	defer r.mu.RUnlock()

	m, ok := r.maps[id]
	if !ok {
		return MapDef{}, false
	}
	return m.Clone(), true
}

// Default returns the classic stadium map if registered, otherwise the first loaded map,
// or DefaultStadium() if empty.
func (r *Registry) Default() MapDef {
	r.mu.RLock()
	defer r.mu.RUnlock()

	if m, ok := r.maps["stadium_classic"]; ok {
		return m.Clone()
	}
	if len(r.order) > 0 {
		if m, ok := r.maps[r.order[0]]; ok {
			return m.Clone()
		}
	}
	return DefaultStadium()
}

// ListSummaries returns summaries for all registered maps in deterministic load order.
func (r *Registry) ListSummaries() []MapSummary {
	r.mu.RLock()
	defer r.mu.RUnlock()

	out := make([]MapSummary, 0, len(r.order))
	for _, id := range r.order {
		if m, ok := r.maps[id]; ok {
			out = append(out, m.Summary())
		}
	}
	return out
}

// Has reports whether a map with the given ID exists in the registry.
func (r *Registry) Has(id string) bool {
	r.mu.RLock()
	defer r.mu.RUnlock()

	_, ok := r.maps[id]
	return ok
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

func clampRange(v, minVal, maxVal, fallback float64) float64 {
	if isInvalidFloat(v) || v <= 0 {
		return fallback
	}
	if v < minVal {
		return minVal
	}
	if v > maxVal {
		return maxVal
	}
	return v
}

func clampCoord(v, halfBound float64) float64 {
	if isInvalidFloat(v) {
		return 0
	}
	limit := math.Max(1.0, halfBound-0.5)
	if v < -limit {
		return -limit
	}
	if v > limit {
		return limit
	}
	return v
}

func clampSpawns(spawns [][2]float64, halfLength, halfWidth float64) {
	for i := range spawns {
		spawns[i][0] = clampCoord(spawns[i][0], halfLength)
		spawns[i][1] = clampCoord(spawns[i][1], halfWidth)
	}
}

func nonEmptyOrDefault(s, fallback string) string {
	trimmed := strings.TrimSpace(s)
	if trimmed == "" {
		return fallback
	}
	return trimmed
}
