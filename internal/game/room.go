package game

import (
	"crypto/rand"
	"encoding/json"
	"errors"
	"fmt"
	"math/big"
	"path/filepath"
	"strings"
	"sync"
	"time"
	"unicode"

	"cage-jam/internal/config"
	"cage-jam/internal/maps"
	"cage-jam/internal/protocol"
)

const (
	maxRooms          = 25
	maxPlayersPerRoom = 8
	maxNameLen        = 10
	roomCodeAlphabet  = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
	simTickInterval   = time.Second / 30
	simDt             = 1.0 / 30.0
	snapshotInterval  = 50 * time.Millisecond
)

var errRoomClosed = errors.New("room is closed")

// ClientSender delivers encoded JSON frames to a connected client.
type ClientSender interface {
	SendBytes(data []byte) bool
	Close()
}

var botPresetNames = []string{
	"BotMessi",
	"BotCarlos",
	"BotZidane",
	"BotR9",
	"BotMarta",
	"BotModric",
	"BotPele",
	"BotBeckham",
}

type joinReq struct {
	name     string
	hat      string
	teamPref int
	sender   ClientSender
	reply    chan joinResp
}

type joinResp struct {
	playerID string
	err      error
}

type actionReq struct {
	sessionID string
	msg       protocol.LobbyActionMsg
}

type inputReq struct {
	sessionID string
	msg       protocol.InputMsg
}

// RoomManager owns the lifecycle of all active game rooms.
type RoomManager struct {
	mu         sync.Mutex
	configPath string
	mapsDir    string
	mapReg     *maps.Registry
	baseCfg    config.GameplayConfig
	rooms      map[string]*Room
}

// NewRoomManager constructs a RoomManager backed by the tuning JSON file at configPath
// and the sibling maps directory at filepath.Join(filepath.Dir(configPath), "maps").
func NewRoomManager(configPath string) *RoomManager {
	cfg, err := config.Load(configPath)
	if err != nil {
		cfg = config.Default()
	}
	mapsDir := filepath.Join(filepath.Dir(configPath), "maps")
	mapReg, err := maps.LoadDir(mapsDir)
	if err != nil {
		mapReg, _ = maps.LoadDir("")
	}
	return &RoomManager{
		configPath: configPath,
		mapsDir:    mapsDir,
		mapReg:     mapReg,
		baseCfg:    cfg,
		rooms:      make(map[string]*Room, 4),
	}
}

// JoinOrCreate joins an existing room by code or creates a new 4-letter room when msg.Code is empty.
func (rm *RoomManager) JoinOrCreate(msg protocol.JoinMsg, sender ClientSender) (*Room, string, error) {
	code := strings.ToUpper(strings.TrimSpace(msg.Code))
	name := sanitizePlayerName(msg.Name)
	hat := msg.Hat
	if !protocol.IsValidHat(hat) {
		hat = "none"
	}
	teamPref := -1
	if msg.TeamPref == 0 || msg.TeamPref == 1 {
		teamPref = msg.TeamPref
	}

	if code == "" {
		rm.mu.Lock()
		if len(rm.rooms) >= maxRooms {
			rm.mu.Unlock()
			return nil, "", fmt.Errorf("server is full (%d rooms max)", maxRooms)
		}
		if loaded, err := config.Load(rm.configPath); err == nil {
			rm.baseCfg = loaded
		}
		_ = rm.mapReg.Reload()
		newCode, err := rm.generateUniqueCodeLocked()
		if err != nil {
			rm.mu.Unlock()
			return nil, "", err
		}
		room := newRoom(newCode, rm, rm.configPath, rm.baseCfg)
		rm.rooms[newCode] = room
		rm.mu.Unlock()

		go room.run()

		playerID, err := room.joinPlayer(name, hat, teamPref, sender)
		if err != nil {
			rm.removeRoom(newCode, room)
			room.stop()
			return nil, "", err
		}
		return room, playerID, nil
	}

	rm.mu.Lock()
	room, ok := rm.rooms[code]
	rm.mu.Unlock()
	if !ok {
		return nil, "", fmt.Errorf("room %q not found", code)
	}

	playerID, err := room.joinPlayer(name, hat, teamPref, sender)
	if err != nil {
		if errors.Is(err, errRoomClosed) {
			return nil, "", fmt.Errorf("room %q not found", code)
		}
		return nil, "", err
	}
	return room, playerID, nil
}

// RoomCount returns the number of currently active rooms.
func (rm *RoomManager) RoomCount() int {
	rm.mu.Lock()
	defer rm.mu.Unlock()
	return len(rm.rooms)
}

// CloseAll shuts down all active rooms and waits for their goroutines to exit.
func (rm *RoomManager) CloseAll() {
	rm.mu.Lock()
	list := make([]*Room, 0, len(rm.rooms))
	for _, r := range rm.rooms {
		list = append(list, r)
	}
	rm.rooms = make(map[string]*Room)
	rm.mu.Unlock()

	for _, r := range list {
		r.stop()
	}
	for _, r := range list {
		<-r.done
	}
}

func (rm *RoomManager) removeRoom(code string, target *Room) {
	rm.mu.Lock()
	defer rm.mu.Unlock()
	if current, ok := rm.rooms[code]; ok && current == target {
		delete(rm.rooms, code)
	}
}

func (rm *RoomManager) generateUniqueCodeLocked() (string, error) {
	for attempt := 0; attempt < 64; attempt++ {
		code, err := generateRoomCode()
		if err != nil {
			return "", err
		}
		if _, exists := rm.rooms[code]; !exists {
			return code, nil
		}
	}
	return "", errors.New("failed to allocate unique room code")
}

func generateRoomCode() (string, error) {
	buf := make([]byte, 4)
	max := big.NewInt(int64(len(roomCodeAlphabet)))
	for i := range buf {
		n, err := rand.Int(rand.Reader, max)
		if err != nil {
			return "", err
		}
		buf[i] = roomCodeAlphabet[n.Int64()]
	}
	return string(buf), nil
}

func sanitizePlayerName(raw string) string {
	var b strings.Builder
	for _, r := range raw {
		if unicode.IsLetter(r) || unicode.IsDigit(r) || r == ' ' || r == '_' || r == '-' {
			if r < 128 {
				b.WriteRune(r)
			}
		}
	}
	clean := strings.TrimSpace(b.String())
	if len(clean) > maxNameLen {
		clean = strings.TrimSpace(clean[:maxNameLen])
	}
	if clean == "" {
		return "Player"
	}
	return clean
}

// Room executes a single game room on one dedicated goroutine.
type Room struct {
	code          string
	rm            *RoomManager
	configPath    string
	baseCfg       config.GameplayConfig
	mapID         string
	activeMap     maps.MapDef
	mutator       string
	bossEnabled   bool
	nextPlayerSeq int

	sim             *Sim
	senders         map[string]ClientSender
	sessionToPlayer map[string]string
	playerToSession map[string]string

	joinCh   chan joinReq
	removeCh chan string
	actionCh chan actionReq
	inputCh  chan inputReq
	stopCh   chan struct{}
	stopOnce sync.Once
	done     chan struct{}
}

func buildEffectiveConfig(baseCfg config.GameplayConfig, activeMap maps.MapDef, mutatorID string) config.GameplayConfig {
	cfg := baseCfg.Clone()

	// Merge activeMap.Pitch geometry into GameplayConfig.Pitch.
	cfg.Pitch.HalfLength = activeMap.Pitch.HalfLength
	cfg.Pitch.HalfWidth = activeMap.Pitch.HalfWidth
	cfg.Pitch.CornerBevel = activeMap.Pitch.CornerBevel
	cfg.Pitch.GoalHalfWidth = activeMap.Pitch.GoalHalfWidth
	cfg.Pitch.GoalHeight = activeMap.Pitch.GoalHeight
	cfg.Pitch.GoalDepth = activeMap.Pitch.GoalDepth
	cfg.Pitch.WallBounce = activeMap.Pitch.WallBounce

	// Apply per-map physics multipliers.
	gravMult := activeMap.Physics.GravityMult
	if gravMult <= 0 {
		gravMult = 1.0
	}
	fricMult := activeMap.Physics.FrictionMult
	if fricMult <= 0 {
		fricMult = 1.0
	}
	bounceMult := activeMap.Physics.BallBounceMult
	if bounceMult <= 0 {
		bounceMult = 1.0
	}
	cfg.Player.Gravity *= gravMult
	cfg.DribbleAndShot.BallGravity *= gravMult
	drag := (1.0 - cfg.Player.Friction) * fricMult
	cfg.Player.Friction = clampFloat(1.0-drag, 0.05, 0.99)
	cfg.DribbleAndShot.BallGroundBounce = clampFloat(cfg.DribbleAndShot.BallGroundBounce*bounceMult, 0.0, 0.99)
	cfg.Pitch.WallBounce = clampFloat(cfg.Pitch.WallBounce*bounceMult, 0.05, 2.0)

	// Apply map turf/stripe visuals into GameplayConfig.Style.
	if activeMap.Visuals.TurfHex != "" {
		cfg.Style.ArenaFloorHex = activeMap.Visuals.TurfHex
	}
	if activeMap.Visuals.StripeHex != "" {
		cfg.Style.ArenaStripeHex = activeMap.Visuals.StripeHex
	}

	return ApplyMutator(cfg, mutatorID)
}

func newRoom(code string, rm *RoomManager, configPath string, baseCfg config.GameplayConfig) *Room {
	activeMap := rm.mapReg.Default()
	effective := buildEffectiveConfig(baseCfg, activeMap, MutatorClassic)
	sim := NewSim(effective)
	sim.SetMap(activeMap)
	r := &Room{
		code:        code,
		rm:          rm,
		configPath:  configPath,
		baseCfg:     baseCfg.Clone(),
		mapID:       activeMap.ID,
		activeMap:   activeMap,
		mutator:     MutatorClassic,
		bossEnabled: baseCfg.Match.BossModeAutoEnable2v1,
		sim:             sim,
		senders:         make(map[string]ClientSender, maxPlayersPerRoom),
		sessionToPlayer: make(map[string]string, maxPlayersPerRoom),
		playerToSession: make(map[string]string, maxPlayersPerRoom),
		joinCh:          make(chan joinReq, 8),
		removeCh:        make(chan string, 16),
		actionCh:        make(chan actionReq, 32),
		inputCh:         make(chan inputReq, 128),
		stopCh:          make(chan struct{}),
		done:            make(chan struct{}),
	}
	r.sim.EmitEvent = func(ev protocol.EventMsg) {
		r.broadcastJSON(ev)
	}
	r.sim.OnPhaseChange = func() {
		r.broadcastRoomState()
	}
	r.sim.OnRequestControlSwitch = func(fromPlayerID, toBotID string) {
		r.swapControl(fromPlayerID, toBotID)
	}
	return r
}

// Code returns the room's 4-letter join code.
func (r *Room) Code() string {
	return r.code
}

// HandleLobbyAction enqueues a lobby or rematch action without blocking.
func (r *Room) HandleLobbyAction(sessionID string, msg protocol.LobbyActionMsg) {
	select {
	case r.actionCh <- actionReq{sessionID: sessionID, msg: msg}:
	case <-r.done:
	default:
	}
}

// HandleInput enqueues a client simulation input frame, dropping non-blockingly on overflow.
func (r *Room) HandleInput(sessionID string, msg protocol.InputMsg) {
	select {
	case r.inputCh <- inputReq{sessionID: sessionID, msg: msg}:
	case <-r.done:
	default:
	}
}

// RemovePlayer schedules removal of the client session (and its currently controlled player) from the room.
func (r *Room) RemovePlayer(sessionID string) {
	select {
	case r.removeCh <- sessionID:
	case <-r.done:
	}
}

func (r *Room) joinPlayer(name, hat string, teamPref int, sender ClientSender) (string, error) {
	req := joinReq{
		name:     name,
		hat:      hat,
		teamPref: teamPref,
		sender:   sender,
		reply:    make(chan joinResp, 1),
	}
	select {
	case r.joinCh <- req:
	case <-r.done:
		return "", errRoomClosed
	}
	select {
	case resp := <-req.reply:
		return resp.playerID, resp.err
	case <-r.done:
		return "", errRoomClosed
	}
}

func (r *Room) stop() {
	r.stopOnce.Do(func() {
		close(r.stopCh)
	})
}

func (r *Room) run() {
	defer close(r.done)
	defer r.rm.removeRoom(r.code, r)
	defer r.closeAllSenders()

	simTicker := time.NewTicker(simTickInterval)
	snapTicker := time.NewTicker(snapshotInterval)
	defer simTicker.Stop()
	defer snapTicker.Stop()

	for {
		select {
		case <-r.stopCh:
			return

		case req := <-r.joinCh:
			r.handleJoin(req)

		case sessionID := <-r.removeCh:
			if r.handleRemove(sessionID) {
				return
			}

		case act := <-r.actionCh:
			r.handleAction(act.sessionID, act.msg)

		case in := <-r.inputCh:
			if playerID, ok := r.sessionToPlayer[in.sessionID]; ok {
				r.sim.SetInput(playerID, in.msg)
			}

		case <-simTicker.C:
			r.drainInputs()
			r.sim.Step(simDt)

		case <-snapTicker.C:
			r.broadcastSnapshot()
		}
	}
}

func (r *Room) drainInputs() {
	for {
		select {
		case in := <-r.inputCh:
			if playerID, ok := r.sessionToPlayer[in.sessionID]; ok {
				r.sim.SetInput(playerID, in.msg)
			}
		default:
			return
		}
	}
}

func (r *Room) handleJoin(req joinReq) {
	if len(r.sim.Players) >= maxPlayersPerRoom {
		req.reply <- joinResp{err: fmt.Errorf("room %q is full", r.code)}
		return
	}

	r.nextPlayerSeq++
	playerID := fmt.Sprintf("p%d", r.nextPlayerSeq)
	sessionID := playerID
	team := r.pickJoinTeam(req.teamPref)

	p := r.sim.AddPlayer(playerID, req.name, team, req.hat)
	p.IsBot = false
	if len(r.senders) == 0 {
		p.IsHost = true
	}
	r.senders[sessionID] = req.sender
	r.sessionToPlayer[sessionID] = playerID
	r.playerToSession[playerID] = sessionID
	r.recomputeBossFlags()

	req.reply <- joinResp{playerID: sessionID}
	r.broadcastRoomState()
}

func (r *Room) handleRemove(sessionID string) bool {
	sender, exists := r.senders[sessionID]
	if !exists {
		return len(r.senders) == 0
	}
	delete(r.senders, sessionID)
	if sender != nil {
		sender.Close()
	}

	playerID, hasPlayer := r.sessionToPlayer[sessionID]
	delete(r.sessionToPlayer, sessionID)

	wasHost := false
	if hasPlayer {
		delete(r.playerToSession, playerID)
		if p, ok := r.sim.playerByID[playerID]; ok {
			wasHost = p.IsHost
		}
		r.sim.RemovePlayer(playerID)
	}

	if len(r.senders) == 0 {
		return true
	}

	if wasHost {
		for _, p := range r.sim.Players {
			if !p.IsBot {
				p.IsHost = true
				break
			}
		}
	}
	r.recomputeBossFlags()
	r.broadcastRoomState()
	return false
}

func (r *Room) swapControl(fromPlayerID, toBotID string) {
	sessionID, ok := r.playerToSession[fromPlayerID]
	if !ok {
		return
	}
	fromPlayer, ok1 := r.sim.playerByID[fromPlayerID]
	toBot, ok2 := r.sim.playerByID[toBotID]
	if !ok1 || !ok2 || fromPlayerID == toBotID {
		return
	}
	if fromPlayer.IsBot || !toBot.IsBot || toBot.Team != fromPlayer.Team {
		return
	}

	fromPlayer.IsBot = true
	fromPlayer.BotActionCooldown = 0.35
	fromPlayer.BotChargeTarget = 0
	fromPlayer.Charging = false
	fromPlayer.LobCharging = false
	fromPlayer.Charge = 0
	fromPlayer.LastInput = protocol.InputMsg{}
	fromPlayer.HasPendingSwitchPressed = false
	fromPlayer.HasPendingShootPressed = false
	fromPlayer.HasPendingShootReleased = false
	fromPlayer.HasPendingLobPressed = false
	fromPlayer.HasPendingLobReleased = false
	fromPlayer.HasPendingPassPressed = false

	toBot.IsBot = false
	toBot.BotChargeTarget = 0
	toBot.Charging = false
	toBot.LobCharging = false
	toBot.Charge = 0
	toBot.LastInput = protocol.InputMsg{}
	toBot.HasPendingSwitchPressed = false
	toBot.HasPendingShootPressed = false
	toBot.HasPendingShootReleased = false
	toBot.HasPendingLobPressed = false
	toBot.HasPendingLobReleased = false
	toBot.HasPendingPassPressed = false

	r.sessionToPlayer[sessionID] = toBotID
	delete(r.playerToSession, fromPlayerID)
	r.playerToSession[toBotID] = sessionID

	if fromPlayer.IsHost {
		fromPlayer.IsHost = false
		toBot.IsHost = true
	}

	if sender, ok := r.senders[sessionID]; ok && sender != nil {
		ev := protocol.EventMsg{
			Type:       protocol.TypeEvent,
			Event:      protocol.EventControlSwitch,
			PlayerID:   toBotID,
			VictimID:   fromPlayerID,
			BannerText: "SWITCHED!",
		}
		if data, err := json.Marshal(ev); err == nil {
			sender.SendBytes(data)
		}
	}

	r.broadcastRoomState()
}

func (r *Room) handleAction(sessionID string, msg protocol.LobbyActionMsg) {
	playerID, ok := r.sessionToPlayer[sessionID]
	if !ok {
		return
	}
	p, ok := r.sim.playerByID[playerID]
	if !ok {
		return
	}

	switch msg.Action {
	case protocol.ActionTeam:
		if r.sim.Phase != protocol.PhaseWarmup && r.sim.Phase != protocol.PhasePostmatch {
			return
		}
		team, ok := msg.ValueInt()
		if !ok || (team != 0 && team != 1) {
			return
		}
		p.Team = team
		r.recomputeBossFlags()
		r.broadcastRoomState()

	case protocol.ActionHat:
		hat, ok := msg.ValueString()
		if !ok || !protocol.IsValidHat(hat) {
			return
		}
		p.Hat = hat
		r.broadcastRoomState()

	case protocol.ActionReady:
		if val, ok := msg.ValueBool(); ok {
			p.Ready = val
		} else {
			p.Ready = !p.Ready
		}
		r.broadcastRoomState()

	case protocol.ActionMutator:
		mutatorID, ok := msg.ValueString()
		if !ok || !IsValidMutator(mutatorID) {
			return
		}
		r.mutator = mutatorID
		if r.sim.Phase == protocol.PhaseWarmup {
			r.sim.Cfg = buildEffectiveConfig(r.baseCfg, r.activeMap, r.mutator)
		}
		r.broadcastRoomState()

	case protocol.ActionMap:
		if r.sim.Phase != protocol.PhaseWarmup && r.sim.Phase != protocol.PhasePostmatch {
			return
		}
		mapID, ok := msg.ValueString()
		if !ok {
			return
		}
		m, exists := r.rm.mapReg.Get(mapID)
		if !exists {
			return
		}
		r.mapID = m.ID
		r.activeMap = m
		if r.sim.Phase == protocol.PhaseWarmup {
			r.sim.Cfg = buildEffectiveConfig(r.baseCfg, r.activeMap, r.mutator)
			r.sim.SetMap(r.activeMap)
			r.sim.resetGoalies()
		}
		r.broadcastRoomState()

	case protocol.ActionBossToggle:
		if val, ok := msg.ValueBool(); ok {
			r.bossEnabled = val
		} else {
			r.bossEnabled = !r.bossEnabled
		}
		r.recomputeBossFlags()
		r.broadcastRoomState()

	case protocol.ActionStart:
		if r.sim.Phase != protocol.PhaseWarmup && r.sim.Phase != protocol.PhasePostmatch {
			return
		}
		r.startMatch(false)

	case protocol.ActionRematch:
		if r.sim.Phase != protocol.PhaseWarmup && r.sim.Phase != protocol.PhasePostmatch {
			return
		}
		r.startMatch(false)

	case protocol.ActionRouletteRematch:
		if r.sim.Phase != protocol.PhaseWarmup && r.sim.Phase != protocol.PhasePostmatch {
			return
		}
		r.startMatch(true)

	case protocol.ActionAddBot:
		if len(r.sim.Players) >= maxPlayersPerRoom {
			return
		}
		teamPref := -1
		if v, ok := msg.ValueInt(); ok && (v == 0 || v == 1) {
			teamPref = v
		}
		team := r.pickJoinTeam(teamPref)
		r.nextPlayerSeq++
		botID := fmt.Sprintf("bot%d", r.nextPlayerSeq)
		name := r.pickBotName()
		hat := randomValidHat()
		bot := r.sim.AddPlayer(botID, name, team, hat)
		bot.IsBot = true
		bot.Ready = true
		r.recomputeBossFlags()
		r.broadcastRoomState()

	case protocol.ActionRemoveBot:
		removed := false
		if botID, ok := msg.ValueString(); ok && botID != "" {
			if target, exists := r.sim.playerByID[botID]; exists && target.IsBot {
				r.sim.RemovePlayer(botID)
				removed = true
			}
		} else {
			for i := len(r.sim.Players) - 1; i >= 0; i-- {
				if r.sim.Players[i].IsBot {
					r.sim.RemovePlayer(r.sim.Players[i].ID)
					removed = true
					break
				}
			}
		}
		if removed {
			r.recomputeBossFlags()
			r.broadcastRoomState()
		}
	}
}

func (r *Room) pickBotName() string {
	used := make(map[string]bool, len(r.sim.Players))
	for _, p := range r.sim.Players {
		used[p.Name] = true
	}
	for _, candidate := range botPresetNames {
		if !used[candidate] {
			return candidate
		}
	}
	return fmt.Sprintf("Bot%d", r.nextPlayerSeq)
}

func randomValidHat() string {
	hats := protocol.ValidHats()
	if len(hats) == 0 {
		return "none"
	}
	n, err := rand.Int(rand.Reader, big.NewInt(int64(len(hats))))
	if err != nil {
		return hats[0]
	}
	return hats[n.Int64()]
}

func (r *Room) startMatch(roulette bool) {
	if loaded, err := config.Load(r.configPath); err == nil {
		r.baseCfg = loaded
	}
	_ = r.rm.mapReg.Reload()
	if refreshed, ok := r.rm.mapReg.Get(r.mapID); ok {
		r.activeMap = refreshed
	} else {
		r.activeMap = r.rm.mapReg.Default()
		r.mapID = r.activeMap.ID
	}
	if roulette {
		r.mutator = RandomMutator(r.mutator)
	}
	effectiveCfg := buildEffectiveConfig(r.baseCfg, r.activeMap, r.mutator)
	r.recomputeBossFlags()
	r.sim.SetMap(r.activeMap)
	r.sim.ResetMatch(effectiveCfg)
	r.broadcastRoomState()

	for _, p := range r.sim.Players {
		if p.IsBoss {
			r.broadcastJSON(protocol.EventMsg{
				Type:       protocol.TypeEvent,
				Event:      protocol.EventBossMode,
				PlayerID:   p.ID,
				BannerText: "BOSS MODE!",
			})
			break
		}
	}
}

func (r *Room) pickJoinTeam(teamPref int) int {
	if teamPref == 0 || teamPref == 1 {
		return teamPref
	}
	var counts [2]int
	for _, p := range r.sim.Players {
		counts[p.Team]++
	}
	if counts[1] < counts[0] {
		return 1
	}
	return 0
}

func (r *Room) recomputeBossFlags() {
	var counts [2]int
	for _, p := range r.sim.Players {
		p.IsBoss = false
		counts[p.Team]++
	}
	if !r.bossEnabled {
		return
	}
	soloTeam := -1
	if counts[0] == 1 && counts[1] == 2 {
		soloTeam = 0
	} else if counts[0] == 2 && counts[1] == 1 {
		soloTeam = 1
	}
	if soloTeam == -1 {
		return
	}
	for _, p := range r.sim.Players {
		if p.Team == soloTeam {
			p.IsBoss = true
			break
		}
	}
}

func (r *Room) broadcastRoomState() {
	players := make([]protocol.RoomPlayerInfo, len(r.sim.Players))
	for i, p := range r.sim.Players {
		players[i] = protocol.RoomPlayerInfo{
			ID:     p.ID,
			Name:   p.Name,
			Team:   p.Team,
			Hat:    p.Hat,
			Ready:  p.Ready,
			IsBoss: p.IsBoss,
			IsHost: p.IsHost,
			IsBot:  p.IsBot,
		}
	}
	cfg := r.sim.Cfg
	if r.sim.Phase == protocol.PhaseWarmup {
		cfg = buildEffectiveConfig(r.baseCfg, r.activeMap, r.mutator)
	}
	msg := protocol.RoomStateMsg{
		Type:        protocol.TypeRoomState,
		Code:        r.code,
		Phase:       r.sim.Phase,
		Mutator:     r.mutator,
		BossEnabled: r.bossEnabled,
		Players:     players,
		Config:      cfg,
		MapID:       r.mapID,
		Map:         r.activeMap.Clone(),
		Maps:        r.rm.mapReg.ListSummaries(),
	}
	r.broadcastJSON(msg)
}

func (r *Room) broadcastSnapshot() {
	if len(r.senders) == 0 {
		return
	}
	r.broadcastJSON(r.sim.Snapshot())
}

func (r *Room) broadcastJSON(v any) {
	if len(r.senders) == 0 {
		return
	}
	data, err := json.Marshal(v)
	if err != nil {
		return
	}
	for _, sender := range r.senders {
		if sender != nil {
			sender.SendBytes(data)
		}
	}
}

func (r *Room) closeAllSenders() {
	for id, sender := range r.senders {
		if sender != nil {
			sender.Close()
		}
		delete(r.senders, id)
	}
}
