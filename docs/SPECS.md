# Project Plan & Technical Spec: CAGE JAM (Low-Poly 3D Arcade Soccer)

## 1. Vision & Constraints
A fast, loud, laugh-out-loud browser 3D arcade soccer game (*NBA Jam* meets *NFL Blitz* meets *Sega Soccer Slam*) built to run at a locked 60 FPS on low-spec 4 GB school Chromebooks over school Wi-Fi.

- **Access Model:** 4-letter room codes, zero accounts, zero downloads, zero pointer lock.
- **Core Loop:** 90-second high-chaos matches -> hilarious post-match superlatives -> 1-click Rematch with optional Mutator Roulette.
- **Playable Lobby:** Players spawn directly onto the pitch in "Warmup Mode" as soon as they enter a room so nobody waits on a static menu screen.
- **Non-Goals for v1:** No accounts/OAuth, no matchmaking queues, no field bots (AI goalies only), no realistic soccer rules (zero fouls/offsides/throw-ins), no database.

---

## 2. Gameplay, Comedy & Addictive Mechanics

### 2.1 Match Formats & "BOSS MODE"
- **2 Players (1v1):** Standard head-to-head.
- **3 Players (2v1 — BOSS MODE):** The solo player automatically receives Boss Mode perks (toggleable in lobby): `1.35x` visual scale, floating crown prop, `+35%` turbo regen, `+25%` shove knockback, and `-30%` stun duration. Announcer triggers `"BOSS MODE!"` at kickoff.
- **4 Players (2v2):** Classic arcade team chaos—one player carries/shoots while the off-ball teammate runs interference or trucks the opposing goalie.
- **Match Length:** `90 seconds` default + Sudden Death Golden Goal on tie.

### 2.2 Controls (Chromebook Keyboard-Only)
All actions use simple, ergonomic keys (safe against Chromebook keyboard ghosting):
- `WASD` or `Arrow Keys`: Move (8-directional, smoothed turn rate)
- `Shift`: Turbo boost (drains/recharges stamina bar; emits trail sparks)
- `Space`:
  - **With ball:** Tap for quick shot; hold (up to `0.6s`) to charge power shot. Hold past `0.45s` when Super Meter is `100%` to fire a **MEGA SHOT**.
  - **Without ball (no `Shift`):** Quick upright Shove.
- `Shift + Space` (without ball, `turbo >= 25`): **Blitz Spear Dive** (horizontal flying tackle).
- `E`: Context Pass (aims toward teammate in 2v1/2v2 with slight lead; in 1v1 acts as a quick lob/bank-pass off the wall).
- `Q`: **Taunt / Emote** (`0.5s` spin/backflip animation + comic floating text bubble + horn/voice cue; `2.5s` cooldown). Triggering `Q` within `2.0m` of a stunned opponent performs a quick jump-stomp taunt (`"STAY DOWN!"`).
- `M`: Instant Audio Mute toggle (essential for school/library play).

### 2.3 Arcade Feel, *NBA Jam* & *NFL Blitz* Mechanics
- **Chamfered Walled Cage Pitch:** Rectangular pitch (`48m x 28m`) with `4m` 45-degree beveled corners so the ball ricochets cleanly back into play and never gets stuck. Side walls have subtle bounce boost (`restitution: 0.85`).
- **Magnetic Dribbling:** Ball softly locks to a front offset (`1.35m` ahead of ball-carrier) with simulated forward rolling spin. Brief `0.45s` steal immunity after picking up a loose ball or catching a pass prevents glitchy rapid-fire ping-pong steals.
- **Quick Shove vs. Blitz Spear Dive (Risk/Reward State Machine):**
  - **Quick Shove (`Space` without `Shift`):** Short forward burst, upright posture, hits targets in front cone (`range: 2.4m`, `halfAngle: 55°`). Low risk (`0.75s` cooldown, no self-stun on miss). On hit: `60ms` hit-stop + camera shake, launches victim (`STUNNED` for `0.85s`) with spinning cartoon stars, and pops the ball loose upward (`vy = 6.5`).
  - **Blitz Spear Dive (`Shift + Space` while `turbo >= 25`):** Consumes `25` turbo immediately; player rotates horizontally (`pitch = 90°`) and launches at `diveSpeed: 28.0` for `0.32s`.
    - *On Hit (Opponent or Opposing Goalie):* `70ms` hit-stop, heavy camera shake, target launches at `diveKnockbackSpeed: 30.0` (`stun: 1.15s`), attacker recovers cleanly on feet.
    - *On Miss (Whiff):* Attacker enters `BELLY_FLOP` stun for `0.55s` sliding helplessly along the turf with dust particles (`event: "dive_whiff"`).
- **Destructible AI Goalies & "Keeper Rage":**
  - Automated keepers track the ball laterally along the goal line and have a stamina bar (`100 -> 0`).
  - Hard shots drain stamina (`35` normal / `70` On Fire), Quick Shoves deal `60` stamina damage, and a **Blitz Spear Dive** or **MEGA SHOT** instantly flattens the keeper regardless of stamina (`stamina = 0`, `stun = 2.2s–2.5s`, blasted backward into the net).
  - **Keeper Rage (Anti-Camping Counter):** The instant a goalie exits `STUNNED`, they enter `RAGE` state for `3.5s`—turning bright red with steam particles, becoming immune to shoves/dives, and immediately counter-blasting any opposing player within `2.2m` (`knockbackSpeed: 32.0`, `stun: 1.1s`, `event: "keeper_revenge"`, `"KEEPER SAYS NO!"`).
- **Human Bowling (Chain-Reaction Knockback):**
  - Any player or goalie in `STUNNED` state moving faster than `12.0 m/s` horizontally has `bowlingActive = true`.
  - Colliding with any other player or goalie (either team, excluding the original attacker) knocks that entity into `STUNNED` (`0.85s`) with `75%` of the incoming velocity vector and emits `event: "bowling_strike"` (bowling pin SFX + `"STRIKE!"` banner).
- **Post-Goal "Late Hits" Window:**
  - During `phase == "GOAL"` (`2.8s` celebration before kickoff reset), goal scoring is disabled and the ball explodes, but movement, Turbo, Shoves, Spear Dives, and Taunts stay **100% live**.
  - Friendly fire is temporarily **enabled** during `phase == "GOAL"` only so players can body-slam opponents or teammates with zero match penalty (`stats.lateHits++`, `event: "late_hit"`, `"LATE HIT!"` / `"UNNECESSARY ROUGHNESS!"`).
- **Goal Explosions:** Every goal triggers a radial shockwave from the net that launches nearby players flying backward, bursts low-poly confetti cubes (`InstancedMesh`), and flashes a massive comic banner (`"BOOMSHAKALAKA!"`, `"COOKED!"`, `"OWN GOAL?!"`).
- **"On Fire!" Mode:** Scoring `2` consecutive unanswered goals ignites the player and ball with orange/yellow particle trails (`+20%` speed, infinite turbo, `+25%` shot power, goalie takes `2x` stamina damage) until the opposing team scores.
- **Super Meter & MEGA SHOT:** Individual meter (`0–100%`) fills via shoves/dives landed (`+25%`), passes (`+15%`), and goals (`+30%`). Firing a MEGA SHOT triggers a brief `0.3s` dramatic zoom/slow-mo cue, turns the ball into a flaming comet, and blasts the goalie through the net.

### 2.4 Mutator Roulette (Data-Driven Replayability)
Selectable in the lobby or auto-rolled via **"Chaos Roulette"** between matches. Implemented purely as runtime multiplier overrides on `gameplay.json`:
1. **Classic Cage:** Standard balanced chaos.
2. **Big Head Mode:** Client renders player heads at `2.6x` scale + higher-pitched SFX.
3. **Bumper Cars:** `2.2x` shove knockback, `0.5x` shove cooldown, `1.3x` stun duration.
4. **Moon Ball:** `0.45x` ball gravity, `1.2x` wall bounce, `1.5x` ball scale.
5. **Ice Rink:** Ultra-low ground friction (`0.97` velocity damping per tick) for hilarious drifting.
6. **Giant Beach Ball:** `2.4x` ball radius, `0.7x` ball speed, huge bounce.
7. **Blitz Chaos:** Friendly fire ON during live play, `2.0x` Spear Dive distance, `0.2x` shove/dive cooldown.

### 2.5 Low-Poly Customization & Post-Match Awards
- **Lobby Customization (Zero External Assets):** Players pick a Nickname (max 10 alphanumeric chars, or click "Random Name" for presets like *TurboPickle*, *ShoveLord*, *LagWizard*), Team (Red/Blue), and a **Procedural Low-Poly Hat** built from 2–3 Three.js primitives:
  - `none`, `traffic_cone`, `crown`, `shark_fin`, `toaster`, `top_hat`, `rubber_duck`
- **End-of-Match Superlatives:** Server tracks lightweight per-match integers (`goals`, `ownGoals`, `shovesLanded`, `timesFlattened`, `goaliesFlattened`, `lateHits`, `diveWhiffs`, `bowlingStrikes`, `turboTicks`, `taunts`) and assigns a funny award badge to every player:
  - *Menace to Society* (most shoves/dives landed)
  - *Goalie Bully* (most goalie flattens)
  - *After-The-Whistle Menace* (most post-goal late hits)
  - *Belly-Flop Champion* (most whiffed Spear Dives)
  - *Pinball Wizard* (most Human Bowling chain hits)
  - *Human Bowling Pin* (most times flattened)
  - *Own-Goal Legend* (scored on own net)
  - *Cardio King* (most turbo used, fewest goals)
  - *Certified Yapper* (most taunts)
  - *MVP / Match Boss* (highest goals + assists)

---

## 3. Technical Architecture & 2.5D Physics Spec

### 3.1 Stack
- **Backend:** Go (`1.22+`), single static binary, `gorilla/websocket` (or `nhooyr.io/websocket`). In-memory rooms only (1 goroutine per active room, fixed `30 Hz` simulation tick, `20 Hz` snapshot broadcast).
- **Frontend:** Vanilla JavaScript (ES Modules) + Three.js (pinned local vendor copy, no React/Webpack bloat). Single-origin static files served directly by the Go server.
- **Protocol:** Standard WebSockets only (`ws://` on LAN dev, `wss://` on port 443 in production via Fly.io TLS termination).

### 3.2 2.5D Authoritative Physics (Server-Side Go)
Avoid full 3D rigid-body physics. Simulate crisp, deterministic **2.5D arcade math**:
- **Horizontal Plane (`X`, `Z`):**
  - Pitch bounds: `X ∈ [-24, 24]` (goals centered at `X = ±24`, mouth `Z ∈ [-3.8, 3.8]`, depth `2.5m`), `Z ∈ [-14, 14]`.
  - Four `4m` 45-degree corner wall segments connecting `(|X|=20, |Z|=14)` to `(|X|=24, |Z|=10)`.
  - Circle-vs-circle collisions for players/goalies/ball; circle-vs-segment reflection for cage walls.
- **Vertical Axis (`Y`):**
  - Ball has simple 1D parabolic height (`y`, `vy`, `gravity`) for chipped passes, shove pops, and bouncing off the turf (`y = ballRadius`, bounce damping `0.65`).
  - Goal scored when ball center crosses `|X| > 24.0`, `|Z| < 3.6`, and `y < 3.5`.
- **Client Rendering & Interpolation:**
  - Client sends inputs at `30 Hz` with monotonically increasing `seq`.
  - Client interpolates remote players & ball between the last two snapshots (`~65ms` render delay) and runs lightweight local movement prediction for the local player with gentle error reconciliation.

### 3.3 Directory Structure
```text
cage-jam/
├── cmd/server/main.go          # Entrypoint, HTTP static server, WS upgrade, auth middleware
├── internal/
│   ├── auth/auth.go            # Passphrase check, HMAC tokens, origin check, IP rate limits
│   ├── config/
│   │   └── gameplay.go         # Loads & validates config/gameplay.json (reloads each match)
│   ├── game/
│   │   ├── room.go             # Room lifecycle, 4-letter codes, lobby/warmup/match states
│   │   ├── sim.go              # 30 Hz fixed-timestep loop, 2.5D physics, dribble, Blitz dives/bowling
│   │   ├── goalie.go           # AI goalie tracking, stamina, stun, Keeper Rage logic
│   │   ├── mutators.go         # Runtime config override presets
│   │   └── awards.go           # End-of-match superlative calculator
│   └── protocol/messages.go    # JSON structs for C->S and S->C messages
├── config/
│   └── gameplay.json           # THE SON'S TUNING FILE (hot-reloaded every match)
├── web/
│   ├── index.html              # Viewport, minimal HUD overlay, noindex meta tag
│   ├── style.css               # Crisp arcade UI, scoreboard, lobby drawer
│   ├── vendor/three.module.js  # Bundled Three.js (zero external network dependency)
│   ├── sfx/                    # Optional drop-in custom .mp3 voice clips (overrides synth)
│   │   └── sounds.json         # Event-to-filename map + synth fallback parameters
│   └── src/
│       ├── main.js             # App bootstrap, auth flow, WebSocket client
│       ├── net.js              # Input sender, snapshot buffer, interpolation
│       ├── scene.js            # Three.js renderer, cage arena, lights, fake shadows
│       ├── entities.js         # Low-poly players, hats, AI goalies, ball, trails, particles
│       ├── hud.js              # Score, clock, turbo/super bars, banners, awards modal
│       ├── audio.js            # Web Audio synth SFX + auto-loading /sfx/*.mp3 overrides
│       └── input.js            # Keyboard listeners, charge timer, mute toggle
├── Dockerfile                  # Multi-stage Go build + static web assets (~20 MB image)
└── fly.toml                    # Fly.io deployment config (iad region, single machine)
```

---

## 4. Separation of Concerns: The Editable Tuning File (`config/gameplay.json`)
The Go server reads `config/gameplay.json` on startup and reloads it at the start of every new match, sending the effective config (with any active mutator applied) to clients on match start. Your son can edit any value here and immediately feel the change on Rematch without recompiling.

```json
{
  "match": {
    "durationSeconds": 90,
    "goalCelebrationSeconds": 2.8,
    "kickoffCountdownSeconds": 2.0,
    "suddenDeathEnabled": true,
    "onFireStreakRequired": 2,
    "bossModeAutoEnable2v1": true,
    "lateHitsEnabled": true,
    "friendlyFireInPlay": false,
    "friendlyFirePostGoal": true
  },
  "pitch": {
    "halfLength": 24.0,
    "halfWidth": 14.0,
    "cornerBevel": 4.0,
    "goalHalfWidth": 3.8,
    "goalHeight": 3.5,
    "wallBounce": 0.85
  },
  "player": {
    "radius": 0.85,
    "runSpeed": 12.5,
    "turboSpeed": 19.0,
    "accel": 75.0,
    "friction": 0.84,
    "turboMax": 100.0,
    "turboDrainPerSec": 42.0,
    "turboRegenPerSec": 26.0,
    "turboRegenDelaySec": 0.45
  },
  "bossMode": {
    "scale": 1.35,
    "turboRegenMultiplier": 1.35,
    "shoveKnockbackMultiplier": 1.25,
    "stunDurationMultiplier": 0.7
  },
  "dribbleAndShot": {
    "ballRadius": 0.6,
    "ballGravity": 24.0,
    "ballGroundBounce": 0.65,
    "dribbleSnapRadius": 1.75,
    "dribbleOffset": 1.35,
    "stealImmunitySec": 0.45,
    "minShotSpeed": 22.0,
    "maxShotSpeed": 38.0,
    "shotChargeTimeSec": 0.6,
    "passSpeed": 25.0,
    "megaShotSpeed": 52.0,
    "superGainOnShove": 25.0,
    "superGainOnPass": 15.0,
    "superGainOnGoal": 30.0
  },
  "shove": {
    "range": 2.4,
    "coneHalfAngleDeg": 55.0,
    "lungeSpeed": 21.0,
    "knockbackSpeed": 22.0,
    "stunDurationSec": 0.85,
    "cooldownSec": 0.75,
    "ballPopUpVel": 6.5,
    "diveTurboCost": 25.0,
    "diveSpeed": 28.0,
    "diveDurationSec": 0.32,
    "diveKnockbackSpeed": 30.0,
    "diveStunDurationSec": 1.15,
    "diveWhiffRecoverySec": 0.55,
    "bowlingMinSpeed": 12.0,
    "bowlingTransferRatio": 0.75
  },
  "goalie": {
    "radius": 1.0,
    "moveSpeed": 9.5,
    "maxStamina": 100.0,
    "staminaRegenPerSec": 8.0,
    "normalShotDamage": 35.0,
    "onFireShotDamage": 70.0,
    "shoveDamage": 60.0,
    "diveInstantStun": true,
    "stunDurationSec": 2.5,
    "rageDurationSec": 3.5,
    "rageTriggerRadius": 2.2,
    "rageKnockbackSpeed": 32.0
  },
  "style": {
    "arenaFloorHex": "#2e8b57",
    "arenaStripeHex": "#267849",
    "teamRedHex": "#ff3b30",
    "teamBlueHex": "#007aff",
    "tauntPhrases": ["COOKED!", "BONK!", "TOO EASY!", "MY BAD!", "YEET!", "STAY DOWN!"]
  }
}
```

---

## 5. Client–Server WebSocket Contract (JSON)

### Client -> Server (`type` field)
- `join`: `{ code, name, hat, teamPref }` (empty `code` creates a new 4-letter room excluding confusing chars `O/0/I/1`)
- `lobby_action`: `{ action: "team" | "hat" | "ready" | "mutator" | "boss_toggle" | "start" | "rematch", value }`
- `input`: `{ seq, dx, dz, turbo, shootHeld, shootReleased, chargeTime, passPressed, tauntPressed }`

### Server -> Client (`type` field)
- `room_state`: `{ code, phase: "WARMUP" | "COUNTDOWN" | "PLAYING" | "GOAL" | "OVERTIME" | "POSTMATCH", mutator, bossEnabled, players: [{ id, name, team, hat, ready, isBoss }], config }`
- `snapshot` (`20 Hz`):
```json
{
  "t": 1842,
  "clock": 74.2,
  "score": [2, 1],
  "ball": { "x": 1.2, "y": 0.6, "z": -3.1, "vx": 8.0, "vy": 0.0, "vz": 1.2, "owner": "p1", "mega": false, "fire": true },
  "players": [
    { "id": "p1", "x": 0.0, "z": -3.1, "rot": 0.1, "state": "NORMAL", "turbo": 82, "super": 65, "stun": 0, "fire": true, "charge": 0.3, "taunt": 0 }
  ],
  "goalies": [
    { "team": 0, "x": -22.5, "z": -1.4, "state": "NORMAL", "stamina": 65, "stun": 0 },
    { "team": 1, "x": 22.5, "z": 0.8, "state": "RAGE", "stamina": 100, "stun": 0 }
  ]
}
```
  - `players[].state`: `"NORMAL" | "DIVING" | "STUNNED" | "BELLY_FLOP"`
  - `goalies[].state`: `"NORMAL" | "STUNNED" | "RAGE"`
- `event` (discrete reliable triggers for VFX/SFX):
  - `shove_hit` (`attackerId`, `victimId`, `x`, `z`) -> hit-stop + camera shake + cartoon *BONK*
  - `dive_whiff` (`playerId`) -> slide whistle / cartoon thud SFX + dust puff
  - `bowling_strike` (`strikerId`, `victimId`) -> bowling pin crash SFX + `"STRIKE!"` banner
  - `goal_scored` (`team`, `scorerId`, `isOwnGoal`, `isMega`, `bannerText`) -> goal explosion + confetti + horn
  - `late_hit` (`attackerId`, `victimId`) -> referee whistle SFX + `"LATE HIT!"` / `"UNNECESSARY ROUGHNESS!"` banner
  - `goalie_blasted` (`team`, `attackerId`) -> goalie spinout + crash SFX
  - `keeper_revenge` (`team`, `victimId`) -> `"KEEPER SAYS NO!"` banner + heavy crash SFX
  - `on_fire` (`playerId`) -> flame trail + `"HE'S ON FIRE!"` callout
  - `mega_shot` (`playerId`) -> brief `0.3s` slow-mo zoom + thunder crack
  - `taunt` (`playerId`, `phrase`, `isStomp`) -> spin or jump-stomp animation + floating comic label + horn
  - `match_end` (`winnerTeam`, `awards: [{ playerId, title, statLine }]`)

---

## 6. Chromebook Performance & Security Guardrails

### Performance (Target: 60 FPS on 4 GB Celeron Chromebook)
- **Renderer:** `antialias: false` if `devicePixelRatio >= 1.5`, cap pixel ratio with `Math.min(window.devicePixelRatio, 1.5)`. `powerPreference: "high-performance"`.
- **Lighting & Shadows:** 1 `HemisphereLight` + 1 `DirectionalLight`. Zero real-time shadow maps (`renderer.shadowMap.enabled = false`). Use flat dark translucent `CircleGeometry` decals under every player, goalie, and the ball (scaling smaller/fainter as ball `y` increases).
- **Materials & Batching:** `MeshToonMaterial` or `MeshLambertMaterial` only. Reuse shared geometries across players/hats. Use `InstancedMesh` for pitch barrier posts, stadium lights, fire particles, and goal confetti. Keep total draw calls under `80`.
- **Audio:** Lazy-init `AudioContext` on first user interaction; cap concurrent SFX nodes to prevent audio crackling on low-end CPUs.

### Security & Lockdown
- `AUTH_ENABLED` env var (`false` on LAN dev, `true` in production).
- `POST /auth` verifies `GAME_PASSPHRASE` via `crypto/subtle.ConstantTimeCompare` and sets an `HttpOnly; SameSite=Strict; Secure` HMAC-SHA256 signed session cookie (or returns a short-lived signed token for WS query/header).
- WebSocket upgrade validates token AND exact `Origin` header match against `ALLOWED_ORIGIN` when `AUTH_ENABLED=true`.
- Hard limits enforced in Go: `maxRooms=25`, `maxPlayersPerRoom=4`, `maxConnsPerIP=6`, `maxMessageBytes=1024`, read deadline `90s` (with `20s` ping/pong keepalive). Empty rooms terminate their goroutine immediately.
- Frontend includes `<meta name="robots" content="noindex, nofollow">`.

---

## 7. Phased Build Order (With Acceptance Gates)

### Phase 0 — LAN Smoke Test & Audio/Input Check
- **Build:** Go static + WS server (`0.0.0.0:8080`), minimal Three.js pitch floor, 2 colored boxes moving via `WASD` + bouncing ball, FPS counter HUD, `M` mute toggle.
- **Verify:** Connect Chromebook to PC LAN IP; confirm steady `55–60 FPS`, sub-`30ms` input feel, and smooth ball sync. *(Fallback if school Chrome blocks private LAN IPs: deploy Phase 0 container to Fly.io `iad` immediately.)*

### Phase 1 — Playable 1v1 Core + Warmup Lobby + Goalie Smashing
- **Build:** 4-letter room creation/join UI, nickname + hat picker, playable Warmup pitch, chamfered cage walls, `config/gameplay.json` hot-reloader, magnetic dribbling, charged shooting, quick shove/stun/knockback with hit-stop, destructible AI goalies with stamina/stun + **Keeper Rage**, goal explosion + **Post-Goal Late Hits**, kickoff reset, and 90-second timer + sudden death.
- **Verify:** Play a full 1v1 match Dad vs. Son; confirm editing `gameplay.json` and clicking Rematch changes physics immediately without restarting the server.

### Phase 2 — 2v1/2v2 Chaos, *NBA Jam* & *NFL Blitz* Juice Layer
- **Build:** Team switcher, automatic 2v1 **BOSS MODE**, `E` teammate passing, **Blitz Spear Dive** (`Shift + Space`) + **Belly-Flop Whiff**, **Human Bowling** chain collisions, **On Fire!** trails, Super Meter + **MEGA SHOT** slow-mo/goalie-blast, `Q` Taunts (including downed-player stomp), Mutator Roulette (all 7 presets including `Blitz Chaos`), End-of-Match Superlatives screen, Web Audio synth SFX + `/web/sfx/` drop-in `.mp3` override loader.
- **Verify:** Test 2v1 Boss Mode, Human Bowling chains, and all 7 mutators; drop 2 custom recorded `.mp3` callouts into `/web/sfx/` and verify they play live in-game.

### Phase 3 — Production Hardening & Fly.io Deploy
- **Build:** Enable `AUTH_ENABLED=true`, passphrase login gate UI, Origin check, IP/room caps, idle timeouts, `Dockerfile`, and `fly.toml` (`iad` region, custom domain optional).
- **Verify:** Confirm unauthenticated WS upgrades reject (`401`/`403`), wrong passphrases fail cleanly, and idle rooms clean up memory.

### Phase 4 — School Wi-Fi Field Test
- **Build:** Tune snapshot interpolation buffer (`65ms–90ms`) if school Wi-Fi has jitter.
- **Verify:** Run a 4-player stress test on school Chromebooks over campus Wi-Fi before sharing the passphrase with friends.