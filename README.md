# Life of Golf

**[lifeofgolf.win](https://lifeofgolf.win/)**

<p align="center">
  <img src="docs/gameplay.gif" width="100%" alt="Life of Golf gameplay: an isometric 3D golf hole floating over a calm ivory backdrop, playing through a 4-stroke Championship hole with drive, chip, and putt cards to sink Par.">
</p>

An infinite isometric 3D golf puzzle card game played on small floating model courses, with a quiet, typographic interface, powered by a tiny on-device neural network (**`CaddieNet-v2`**, 4,258 parameters, 27 KB) running **100% locally in your browser** with zero servers and zero data collection.

---

## Features

- **Infinite BFS-Verified Holes:** Every procedurally generated course is verified solvable by an exact breadth-first solver with optimal par, shareable `?seed=...` URLs, and a shared **Daily Course** (`?daily=YYYY-MM-DD`, always the Classic course so everyone plays the same hole).
- **4 Difficulty Presets + Custom Course Builder:** Play **Relaxed** (`5×5`), **Classic** (`6×6`), **Tour** (`7×7`), or **Championship** (`8×8`, 3-tier peaks) — or customize board size, elevation tiers, hand size, and toggle individual terrains.
- **10 Terrains & Mechanics:**
  - **Fairway & 3-Tier Cliffs** with natural **Grassy Banks** (climb uphill, gain momentum downhill)
  - **Sand Bunkers** (stop rolling balls; escape with a Chip/Lob card)
  - **Water Hazards & Floating Island Cliffs**
  - **Frictionless Ice** (slide continuously until off ice or blocked)
  - **Sticky Mud / Deep Rough** (drains extra roll momentum)
  - **Stone Hedge Walls** (bank-shot rebounds!)
  - **Directional Boost / Wind Strips**
  - **Coral Spring Pads** (launch 2 tiles over hedges and water, clearing one level, and chain into whatever they land on)
  - **Twin Warp Portals** (lids open for the ball and shut behind it, roll momentum carries across the island, and the shot preview links the two rings and sets a ghost ball where the trip ends)
- **5 Shot Card Types:** Putt/Roll (`1–4`), Chip (`1–3`), Pitch (`1+1`, `2+1`, `1+2`), Backspin (`2↩`, `3↩`), and Super Lob (`2↑`).
- **One Height Rule:** Every flight clears what is up to one level above the ball (two for a Lob) along its *whole* path, not just where it lands. A hedge counts as one level.
- **Mobile-First, Keyboard & Gamepad Controls:** The course fills the screen and the interface floats over it. Tap a card, then **swipe anywhere**, **tap a chevron**, **tap the tile the shot lands on**, or use the **diagonal pad** (one button per isometric direction). Every direction previews its dotted flight path and landing ring. Landscape phones get the hand as a side rail. Full keyboard support (`1–7`, Arrows/WASD, `Z` undo, `R` reset, `N` skip, `Q/E` rotate 90°, `H` AI Caddie) and **Web Gamepad API** controller support (`Left Stick / D-Pad` aim & navigate menus, `LB/RB` cycle shot cards, `A` swing / confirm, `B` undo / back, `X` reset hole, `Y` toggle AI Caddie, `LT/RT` or `Right Stick` rotate camera 90°, `Start` Course menu / next hole).
- **Fair Play Rules:** A hole counts toward your streak once, however often you replay it; skipping an unsolved hole resets the streak. The game never lets slip that a shot was a bad one: Undo lights up only once every card is spent. A putt from a bunker is refused rather than wasting the card.
- **Two Kinds of Help:** The **caddie** gives a guess, which can be wrong. The **exact hint** runs the solver and shows the next shot on the shortest line, or says the cup is out of reach. Neither speaks unless asked.
- **🧠 CaddieNet-v2 (On-Device Edge AI):** A compact `32 → 64 → 32 → 2` Policy+Value MLP trained to rank every move in BFS-solved positions, with one shot of look-ahead in its inputs (`scripts/train_caddie.mjs`). Runs real `Float32Array` forward passes in a millisecond or so per board to display live move softmax probabilities, raw logits (`z`), predicted strokes-to-cup `V(s)`, and 32 hidden-layer ReLU activations.
- **Quiet and Rich:** The course is a softly lit model: flat confident colour, real soft shadows, one calm backdrop, nothing filtered. The ball, cup, pin and flag are physically shaded (a glossy dimpled ball, a fibreglass stick, a cloth flag that waves) so they read as real objects on it. The interface is ivory, deep green and hairline gold, set in Playfair Display and EB Garamond with room to breathe. Two moods: **Ivory** (daylight) and **Evergreen** (the model under a lamp in a dark green room). Render density steps down by itself on slow devices (`?fx=low` or `?fx=high` forces it). Self-hosted fonts (SIL OFL, `src/fonts/`), inline SVG icons, soft synthesized club sounds with distant birdsong, and light haptics.

---

## Local Development & Testing

```bash
node --test tests/*.test.mjs             # Run physics, BFS generator, CaddieNet & UI wiring tests
node scripts/train_caddie.mjs            # Retrain CaddieNet-v2 weights (models/caddie_net.json)
python3 -m http.server 8765              # Serve locally at http://127.0.0.1:8765
```
