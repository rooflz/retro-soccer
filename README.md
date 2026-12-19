# CAGE JAM ⚽💥

[![Run on Fly.io](https://img.shields.io/badge/fly.io-deploy-purple?style=flat-square)](https://fly.io)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

**CAGE JAM** is a fast, loud, laugh-out-loud browser 3D arcade soccer game (*NBA Jam* meets *NFL Blitz* meets *Sega Soccer Slam*), built to run at a locked 60 FPS on low-spec Chromebooks over school Wi-Fi or LAN.

---

## 🎮 Controls Table

All actions use ergonomic keys designed to avoid Chromebook keyboard ghosting:

| Key | Action | Description |
| :--- | :--- | :--- |
| `WASD` / `Arrow Keys` | **Move / Corner Aim** | Smooth 8-directional movement; while holding any shot key, `W`/`S` (Up/Down) sweeps your aim between the top and bottom goalposts |
| `Shift` | **Turbo Boost** | Drains/recharges stamina bar; emits fiery trail sparks |
| `Space` (with ball) | **Power Shot** | Hold & release in the **GREEN** zone for a blistering knuckleball rocket; hold at 100% Super for **MEGA SHOT** |
| `Shift + Space` (with ball) | **Curler (Inside Foot)** | Whipped finesse shot that starts wide and bends inward around the keeper |
| `C` (with ball) | **Trivela (Outside Foot)** | Fast late-breaking outside-boot swerve that whips outward past a sliding keeper |
| `R` (with ball) | **Chip / Lob** | High delicate scoop that loops over a rushing keeper and drops under the crossbar |
| `F` (with ball) | **Quick Juke / Cut** | Explosive directional cut with `0.22s` dodge i-frames (`15` turbo) — dodging a Shove/Slide/Dive triggers **ANKLES BROKEN!** |
| `V` or `Shift + F` (with ball) | **Rainbow Flick / Hurdle** | Flicks ball over sliding/diving defenders while hurdling forward (`15` turbo) — sets up a One-Timer Volley! |
| `E` | **Context Pass** | Pass toward teammate (shooting immediately after catching a pass widens the **GREEN** window for a One-Timer!) |
| `Space` (without ball) | **Quick Shove** | Upright shove to flatten opponents and pop the ball loose |
| `Shift + Space` (without ball) | **Blitz Spear Dive** | Horizontal flying tackle (`25` turbo) to blast opponents or goalies |
| `C` (without ball) | **Slide Tackle** | Long low boots-first sweep (`15` turbo) — strips carriers, beats spins, and blocks low shots (**CLUTCH BLOCK!**) |
| `R` (without ball, hold) | **Jockey / Intercept** | Crisp defensive strafe facing the ball (`1.85m` intercept aura) — shuts down Jukes & passes (**READ LIKE A BOOK!**) |
| `Q` | **Taunt / Emote** | Backflip / spin animation + floating comic text + sound cue (Stand within `2.0m` of a stunned opponent for a jump-stomp taunt!) |
| `M` | **Audio Mute** | Instant toggle for master audio / sound effects |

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
