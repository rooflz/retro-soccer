# CAGE JAM ⚽💥

[![Run on Fly.io](https://img.shields.io/badge/fly.io-deploy-purple?style=flat-square)](https://fly.io)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

**CAGE JAM** is a fast, loud, laugh-out-loud browser **3D Ragdoll Physics Soccer** game (inspired by Roblox *Ragdoll Soccer* × *NBA Jam* × *Sega Soccer Slam*), built to run at a locked 60 FPS on low-spec Chromebooks over school Wi-Fi or LAN, supporting up to **8 players (4v4, human or AI bots)** on a massive `180m × 112m` stadium pitch.

---

## 🎮 Controls Table

| Input | Action | Description |
| :--- | :--- | :--- |
| **Mouse Move** | **Pan Camera & Aim** | Click the pitch for 360° Pointer Lock (`ESC` to unlock); **Right-Click Drag** and **Arrow Keys** also pan without pointer lock; **Scroll Wheel** zooms |
| `WASD` | **Camera-Relative Move** | `W` runs where you're looking; `A`/`D` strafe; `S` backpedals |
| `Shift` | **Sprint / Turbo** | Drains/recharges stamina bar; emits trail sparks |
| `Space` | **Jump / Aerial Header** | Full 3D jump for mid-air headers, diving blocks, and aerial volleys |
| `Left Click (LMB)` | **Shoot (Where You Look)** | Hold for more power (`0–100%`) and release to shoot exactly where your crosshair points (`+15%` One-Timer volley boost; `70%+` at full Super fires **MEGA SHOT**); strikes carried or loose/airborne balls within `2.8m` |
| `Q` / `E` | **Dial Curve Left (`Q`) / Right (`E`) (1–5)** | Tap (or briefly hold) to step spin from `-5` to `+5` — stays latched until you strike the ball (or cancel with `R`), previewed on the 5-chevron crosshair and 3D curve arc! |
| `Right Click (RMB)` / `2` | **Lob / Chip / Pass** | High lofted pass or chip where you're looking (also curves with `Q`/`E`). Passing to an **AI teammate** automatically switches you onto them (*NBA Jam* style!); passing to a human teammate keeps them in control |
| `Z` / `1` | **Switch to AI Teammate** | Manually take control of the AI teammate closest to the ball (great on defense!) |
| `X` or `C` | **Ragdoll Slide Tackle** | Controlled boots-first turf slide — strips carriers, flattens non-Raging keepers, and blocks shots (**CLUTCH BLOCK!**) |
| `F` | **Quick Juke / Poke-Shove** | On-ball: directional cut with dodge i-frames (**ANKLES BROKEN!**); off-ball: quick upright poke/shove |
| `G` | **Manual Ragdoll Flop!** | Throw yourself full-ragdoll anytime for diving saves, belly-flop goals, or post-goal comedy |
| `R` | **Cancel Shot / Jockey** | While charging: cancels shot cleanly; off-ball hold: defensive Jockey intercept stance (**READ LIKE A BOOK!**) |
| `T` | **Taunt / Emote** | Backflip / spin + floating comic bubble (near a downed player triggers jump-stomp `"STAY DOWN!"`) |
| `M` | **Audio Mute** | Instant toggle for master audio / sound effects |
| `Tab` | **Lobby Drawer** | Toggle the Warmup Lobby (team, hat, mutator, map selector) |

---

## 🗺️ Adding New Maps

Maps are data-driven and auto-discovered from `config/maps/*.json` (and hot-reloaded on Rematch!):
1. Copy `config/maps/stadium_classic.json` to `config/maps/my_arena.json` and change its `id`, `name`, `pitch` dimensions, `physics` multipliers, `visuals`, `spawnPoints`, and optional `obstacles` (`cylinder`, `bumper`, or `box`).
2. Restart or click **Rematch** — your new map automatically appears in the lobby **Map** dropdown and renders in 3D via `web/src/maps/registry.js` (or register a custom visual theme in `web/src/maps/`!).

---

## 🚀 Running Locally (LAN / Home)

1. Ensure Go (`1.22+`) is installed.
2. Start the server (authentication is disabled by default on local runs):
   ```bash
   go run ./cmd/server
   ```
3. Open your browser and navigate to `http://localhost:8080` (or `http://<PC-LAN-IP>:8080` from other devices on your home network like Chromebooks or phones).
4. Enter a room code (or click **Create Room**) and start playing immediately in the Warmup lobby!

---

## 🔧 Tuning Gameplay Live (No Server Restart!)

Want to tweak player speed, ball gravity, turbo drain, or shove knockback instantly?

1. Open `config/gameplay.json` in any text editor.
2. Adjust any numerical tuning parameter (e.g., `player.runSpeed`, `dribbleAndShot.ballGravity`, `shove.knockbackSpeed`).
3. Click **Rematch** in the game lobby or post-match screen. The server automatically hot-reloads `config/gameplay.json` and applies your new rules instantly for the next match!

---

## 🎙️ Adding Custom Voice Callouts & SFX

You can easily drop in your own custom `.mp3` voice callouts and sound effects without touching any code:

1. Place custom `.mp3` files into `web/sfx/`.
2. Map them in `web/sfx/sounds.json` or name them to match the event keys (e.g., `goal.mp3`, `shove.mp3`, `boom.mp3`, `taunt.mp3`).
3. The game will automatically load your `.mp3` overrides with Web Audio synthesis fallback.

---

## 📶 Wi-Fi Interpolation Tuning

Playing over laggy school Wi-Fi? You can tune the snapshot interpolation delay live by adding the `interp` query parameter to your URL:
- `http://<server-ip>:8080/?interp=80` (sets interpolation buffer to `80ms` for extra smoothness on jittery connections).

---

## 🚢 Deploying to Fly.io

Deploy your own private CAGE JAM server to the cloud in minutes:

1. Install the [Fly CLI (`flyctl`)](https://fly.io/docs/hands-on/install-flyctl/) and log in:
   ```bash
   fly auth login
   ```
2. Launch and configure your app (uses the included `Dockerfile` and `fly.toml`):
   ```bash
   fly launch --copy-config --name cage-jam
   ```
3. Set production secrets (passphrase and allowed origin):
   ```bash
   fly secrets set GAME_PASSPHRASE="your-secret-passphrase" ALLOWED_ORIGIN="https://cage-jam.fly.dev"
   ```
4. Deploy to the cloud:
   ```bash
   fly deploy
   ```
5. Play anywhere at `https://cage-jam.fly.dev`!
