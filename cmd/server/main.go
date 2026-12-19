package main

import (
	"context"
	"encoding/json"
	"errors"
	"log"
	"net/http"
	"os"
	"os/signal"
	"path"
	"strings"
	"sync"
	"syscall"
	"time"

	"cage-jam/internal/auth"
	"cage-jam/internal/game"
	"cage-jam/internal/protocol"

	"github.com/gorilla/websocket"
)

const (
	maxMessageBytes = 1024
	pongWait        = 90 * time.Second
	pingPeriod      = 20 * time.Second
	writeWait       = 10 * time.Second
	sendQueueSize   = 64
)

type wsClient struct {
	conn *websocket.Conn
	send chan []byte

	mu     sync.Mutex
	closed bool
	done   chan struct{}
	once   sync.Once
}

var _ game.ClientSender = (*wsClient)(nil)

func newWSClient(conn *websocket.Conn) *wsClient {
	return &wsClient{
		conn: conn,
		send: make(chan []byte, sendQueueSize),
		done: make(chan struct{}),
	}
}

// SendBytes enqueues data without blocking and returns false if the client is closed or full.
func (c *wsClient) SendBytes(data []byte) bool {
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.closed {
		return false
	}
	select {
	case c.send <- data:
		return true
	default:
		return false
	}
}

// Close closes the client connection once and signals writePump to exit.
func (c *wsClient) Close() {
	c.once.Do(func() {
		c.mu.Lock()
		c.closed = true
		close(c.done)
		c.mu.Unlock()
		_ = c.conn.Close()
	})
}

func (c *wsClient) sendJSON(v any) bool {
	data, err := json.Marshal(v)
	if err != nil {
		return false
	}
	return c.SendBytes(data)
}

func (c *wsClient) sendError(msg string) {
	c.sendJSON(protocol.ErrorMsg{
		Type:    protocol.TypeError,
		Message: msg,
	})
}

func (c *wsClient) writePump() {
	ticker := time.NewTicker(pingPeriod)
	defer func() {
		ticker.Stop()
		c.Close()
	}()

	for {
		select {
		case <-c.done:
			_ = c.conn.SetWriteDeadline(time.Now().Add(writeWait))
			_ = c.conn.WriteMessage(websocket.CloseMessage, []byte{})
			return
		case msg := <-c.send:
			_ = c.conn.SetWriteDeadline(time.Now().Add(writeWait))
			if err := c.conn.WriteMessage(websocket.TextMessage, msg); err != nil {
				return
			}
		case <-ticker.C:
			_ = c.conn.SetWriteDeadline(time.Now().Add(writeWait))
			if err := c.conn.WriteMessage(websocket.PingMessage, nil); err != nil {
				return
			}
		}
	}
}

func (c *wsClient) readPump(rm *game.RoomManager, authMgr *auth.Manager, ip string) {
	var (
		room     *game.Room
		playerID string
	)
	defer func() {
		if room != nil && playerID != "" {
			room.RemovePlayer(playerID)
		}
		authMgr.ReleaseConn(ip)
		c.Close()
	}()

	c.conn.SetReadLimit(maxMessageBytes)
	_ = c.conn.SetReadDeadline(time.Now().Add(pongWait))
	c.conn.SetPongHandler(func(string) error {
		return c.conn.SetReadDeadline(time.Now().Add(pongWait))
	})

	for {
		msgType, data, err := c.conn.ReadMessage()
		if err != nil {
			if websocket.IsUnexpectedCloseError(err, websocket.CloseGoingAway, websocket.CloseNormalClosure, websocket.CloseNoStatusReceived) {
				log.Printf("ws read error (%s): %v", ip, err)
			}
			return
		}
		if msgType != websocket.TextMessage {
			continue
		}

		var env protocol.IncomingEnvelope
		if err := json.Unmarshal(data, &env); err != nil {
			c.sendError("Invalid message JSON")
			continue
		}

		if room == nil {
			if env.Type != protocol.TypeJoin {
				c.sendError("Must join a room first")
				continue
			}
			var joinMsg protocol.JoinMsg
			if err := json.Unmarshal(data, &joinMsg); err != nil {
				c.sendError("Invalid join message")
				continue
			}
			joinedRoom, assignedID, err := rm.JoinOrCreate(joinMsg, c)
			if err != nil {
				c.sendError(err.Error())
				continue
			}
			room = joinedRoom
			playerID = assignedID
			c.sendJSON(protocol.WelcomeMsg{
				Type:     protocol.TypeWelcome,
				PlayerID: playerID,
				RoomCode: room.Code(),
			})
			continue
		}

		switch env.Type {
		case protocol.TypeLobbyAction:
			var actionMsg protocol.LobbyActionMsg
			if err := json.Unmarshal(data, &actionMsg); err != nil {
				c.sendError("Invalid lobby action")
				continue
			}
			room.HandleLobbyAction(playerID, actionMsg)
		case protocol.TypeInput:
			var inputMsg protocol.InputMsg
			if err := json.Unmarshal(data, &inputMsg); err != nil {
				c.sendError("Invalid input message")
				continue
			}
			room.HandleInput(playerID, inputMsg)
		case protocol.TypeJoin:
			c.sendError("Already in a room")
		default:
			c.sendError("Unknown message type")
		}
	}
}

// NewServer constructs the full HTTP handler for auth endpoints, WebSockets, and static files.
func NewServer(authMgr *auth.Manager, rm *game.RoomManager, webDir string) http.Handler {
	mux := http.NewServeMux()

	mux.HandleFunc("GET /api/auth/status", authMgr.HandleStatus)
	mux.HandleFunc("POST /auth", authMgr.HandleLogin)

	upgrader := websocket.Upgrader{
		ReadBufferSize:  1024,
		WriteBufferSize: 4096,
		CheckOrigin: func(r *http.Request) bool {
			// Exact Origin check is enforced by authMgr.ValidateWebSocket prior to Upgrade.
			return true
		},
	}

	mux.HandleFunc("GET /ws", func(w http.ResponseWriter, r *http.Request) {
		if status, err := authMgr.ValidateWebSocket(r); err != nil {
			http.Error(w, err.Error(), status)
			return
		}

		ip := auth.ClientIP(r)
		if !authMgr.AcquireConn(ip) {
			http.Error(w, "too many connections from IP", http.StatusTooManyRequests)
			return
		}

		conn, err := upgrader.Upgrade(w, r, nil)
		if err != nil {
			authMgr.ReleaseConn(ip)
			log.Printf("ws upgrade failed (%s): %v", ip, err)
			return
		}

		client := newWSClient(conn)
		go client.writePump()
		go client.readPump(rm, authMgr, ip)
	})

	fileServer := http.FileServer(http.Dir(webDir))
	mux.HandleFunc("GET /", func(w http.ResponseWriter, r *http.Request) {
		cleanPath := path.Clean(r.URL.Path)
		if strings.HasPrefix(cleanPath, "/vendor/") {
			w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
		} else {
			ext := strings.ToLower(path.Ext(cleanPath))
			if cleanPath == "/" || ext == ".html" || ext == ".css" || ext == ".js" || ext == ".json" {
				w.Header().Set("Cache-Control", "no-cache")
			}
		}
		fileServer.ServeHTTP(w, r)
	})

	return mux
}

func envOrDefault(key, fallback string) string {
	if v := strings.TrimSpace(os.Getenv(key)); v != "" {
		return v
	}
	return fallback
}

func main() {
	port := envOrDefault("PORT", "8080")
	configPath := envOrDefault("CONFIG_PATH", "config/gameplay.json")
	webDir := envOrDefault("WEB_DIR", "web")

	authCfg := auth.ConfigFromEnv()
	authMgr := auth.NewManager(authCfg)
	rm := game.NewRoomManager(configPath)

	srv := &http.Server{
		Addr:              ":" + port,
		Handler:           NewServer(authMgr, rm, webDir),
		ReadHeaderTimeout: 10 * time.Second,
		IdleTimeout:       120 * time.Second,
	}

	log.Printf("CAGE JAM listening on :%s (authEnabled=%v, config=%s, web=%s)",
		port, authCfg.Enabled, configPath, webDir)
	if authCfg.Enabled && authCfg.Passphrase == "" {
		log.Printf("WARNING: AUTH_ENABLED=true but GAME_PASSPHRASE is empty; all logins will be rejected")
	}

	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	errCh := make(chan error, 1)
	go func() {
		if err := srv.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
			errCh <- err
		}
	}()

	select {
	case err := <-errCh:
		rm.CloseAll()
		log.Fatalf("server error: %v", err)
	case <-ctx.Done():
		log.Printf("shutting down (active rooms: %d)", rm.RoomCount())
		shutdownCtx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		rm.CloseAll()
		if err := srv.Shutdown(shutdownCtx); err != nil {
			log.Printf("server shutdown error: %v", err)
		}
	}
}
