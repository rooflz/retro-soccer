package game

import (
	"crypto/rand"
	"encoding/json"
	"errors"
	"fmt"
	"math/big"
	"strings"
	"sync"
	"time"
	"unicode"

	"cage-jam/internal/config"
	"cage-jam/internal/protocol"
)

const (
	maxRooms          = 25
	maxPlayersPerRoom = 4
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
	playerID string
	msg      protocol.LobbyActionMsg
}

type inputReq struct {
	playerID string
	msg      protocol.InputMsg
}

// RoomManager owns the lifecycle of all active game rooms.
type RoomManager struct {
	mu         sync.Mutex
	configPath string
	baseCfg    config.GameplayConfig
	rooms      map[string]*Room
}

// NewRoomManager constructs a RoomManager backed by the tuning JSON file at configPath.
func NewRoomManager(configPath string) *RoomManager {
	cfg, err := config.Load(configPath)
	if err != nil {
		cfg = config.Default()
	}
	return &RoomManager{
		configPath: configPath,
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
	mutator       string
	bossEnabled   bool
	nextPlayerSeq int

	sim     *Sim
	senders map[string]ClientSender

	joinCh   chan joinReq
	removeCh chan string
	actionCh chan actionReq
	inputCh  chan inputReq
	stopCh   chan struct{}
	stopOnce sync.Once
	done     chan struct{}
}

func newRoom(code string, rm *RoomManager, configPath string, baseCfg config.GameplayConfig) *Room {
	effective := ApplyMutator(baseCfg, MutatorClassic)
	r := &Room{
		code:        code,
		rm:          rm,
		configPath:  configPath,
		baseCfg:     baseCfg.Clone(),
		mutator:     MutatorClassic,
		bossEnabled: baseCfg.Match.BossModeAutoEnable2v1,
		sim:         NewSim(effective),
		senders:     make(map[string]ClientSender, maxPlayersPerRoom),
		joinCh:      make(chan joinReq, 8),
		removeCh:    make(chan string, 16),
		actionCh:    make(chan actionReq, 32),
		inputCh:     make(chan inputReq, 128),
		stopCh:      make(chan struct{}),
		done:        make(chan struct{}),
	}
	r.sim.EmitEvent = func(ev protocol.EventMsg) {
		r.broadcastJSON(ev)
	}
	r.sim.OnPhaseChange = func() {
		r.broadcastRoomState()
	}
	return r
}

// Code returns the room's 4-letter join code.
func (r *Room) Code() string {
	return r.code
}

// HandleLobbyAction enqueues a lobby or rematch action without blocking.
func (r *Room) HandleLobbyAction(playerID string, msg protocol.LobbyActionMsg) {
	select {
	case r.actionCh <- actionReq{playerID: playerID, msg: msg}:
	case <-r.done:
	default:
	}
}

// HandleInput enqueues a client simulation input frame, dropping non-blockingly on overflow.
func (r *Room) HandleInput(playerID string, msg protocol.InputMsg) {
	select {
	case r.inputCh <- inputReq{playerID: playerID, msg: msg}:
	case <-r.done:
	default:
	}
}

// RemovePlayer schedules removal of playerID from the room.
func (r *Room) RemovePlayer(playerID string) {
	select {
	case r.removeCh <- playerID:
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

		case playerID := <-r.removeCh:
			if r.handleRemove(playerID) {
				return
			}

		case act := <-r.actionCh:
			r.handleAction(act.playerID, act.msg)

		case in := <-r.inputCh:
			r.sim.SetInput(in.playerID, in.msg)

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
			r.sim.SetInput(in.playerID, in.msg)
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
	team := r.pickJoinTeam(req.teamPref)

	p := r.sim.AddPlayer(playerID, req.name, team, req.hat)
	if len(r.sim.Players) == 1 {
		p.IsHost = true
	}
	r.senders[playerID] = req.sender
	r.recomputeBossFlags()

	req.reply <- joinResp{playerID: playerID}
	r.broadcastRoomState()
}

func (r *Room) handleRemove(playerID string) bool {
	sender, exists := r.senders[playerID]
	if !exists {
		return len(r.sim.Players) == 0
	}
	delete(r.senders, playerID)
	if sender != nil {
		sender.Close()
	}

	wasHost := false
	if p, ok := r.sim.playerByID[playerID]; ok {
		wasHost = p.IsHost
	}
	r.sim.RemovePlayer(playerID)

	if len(r.sim.Players) == 0 {
		return true
	}

	if wasHost {
		r.sim.Players[0].IsHost = true
	}
	r.recomputeBossFlags()
	r.broadcastRoomState()
	return false
}

func (r *Room) handleAction(playerID string, msg protocol.LobbyActionMsg) {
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
			r.sim.Cfg = ApplyMutator(r.baseCfg, r.mutator)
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
	}
}

func (r *Room) startMatch(roulette bool) {
	if loaded, err := config.Load(r.configPath); err == nil {
		r.baseCfg = loaded
	}
	if roulette {
		r.mutator = RandomMutator(r.mutator)
	}
	effectiveCfg := ApplyMutator(r.baseCfg, r.mutator)
	r.recomputeBossFlags()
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
		}
	}
	cfg := r.sim.Cfg
	if r.sim.Phase == protocol.PhaseWarmup {
		cfg = ApplyMutator(r.baseCfg, r.mutator)
	}
	msg := protocol.RoomStateMsg{
		Type:        protocol.TypeRoomState,
		Code:        r.code,
		Phase:       r.sim.Phase,
		Mutator:     r.mutator,
		BossEnabled: r.bossEnabled,
		Players:     players,
		Config:      cfg,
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
