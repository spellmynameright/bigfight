# BIG FIGHT

A bright, chunky, Smash-Bros-style platform fighter that runs in your browser — designed by
**Ryder (age 9)** and built with his dad.

**Play it: [playbigfight.com](https://playbigfight.com/)**
(On iPhone: open in Safari, turn sideways, then use *Add to Home Screen* for the full-screen app.)

## The game
- **12-level campaign** across 6 themed stages, with bosses at levels 4, 8, and 12 — the
  Skeleton King, the Giant Ghost (shoot down his lasers!), and the Giant Eagle
- **9 unlockable fighters** — robots, ninjas, monsters, and gun heroes, each with their own
  look, stats, and combo
- **Smash-style combat** — damage % builds up, knockback grows, launch enemies off the stage
- **Craft 12 weapons** from materials dropped by beaten enemies; every melee weapon has a
  weapon effect (slash waves, lightning shockwaves, rolling flames, a black hole that
  traps enemies…)
- **Sidekicks** that fight beside you, **powerups** including a true Smash-style giant hammer
  rampage, and a **market** between levels

## Controls
| | Touch (phone) | Mouse + keyboard | Keyboard only |
|---|---|---|---|
| Move | left-side floating stick | A/D | A/D or arrow keys |
| Jump / double-jump | JUMP | Space or W | Space, W or Up |
| Attack combo | ATK | left click | J (Z with arrows) |
| Weapon | WPN | right click or E (Q also works) | K (X with arrows) |
| Drop through platform | stick down + JUMP | S + Space | S + Space |
| Fast fall | stick down in the air | S | S or Down |
| Pause | II | Esc or P | Esc or P |

With the mouse, attacks and weapons fire toward the pointer: a click on the other side of
your fighter turns around and hits that way, even in the air.

Aim up or down as you attack, even on the first tap. On a keyboard, press W or S
together with attack. W alone jumps. After launching a rival, jump and attack up
to chase them. Aim down on the ground to duck and strike low. In the air, hit
early to drive a rival down. A late hit knocks them away instead.

## Tech
Three.js + TypeScript + Vite. **100% procedural** — every model, animation, stage, sound
effect, and music track is generated in code; the repo contains zero asset files.

`playbigfight.com` is the canonical browser game and online room server. One self-hosted
machine serves the game and handles room discovery, WebRTC signaling, and fallback relay
traffic; live matches use direct peer-to-peer data channels whenever the players' routers
allow them. GitHub Pages only redirects old links to the canonical domain. Pushing `main`
releases the combined client/server: the host looks for a new commit every five minutes,
waits for the `validate` workflow to pass on it, then builds `server/Dockerfile` from that
commit and swaps it in.
`https://playbigfight.com/version.json` reports the commit being served.

Before production, run the full local gate:

```sh
npm run check
npm run server:test
npm run net:unit
npm run net:test
npm run net:lobby-test
npm run net:ui-test
node scripts/replay-ci.mjs
```

`scripts/deploy-server.mjs` deploys to Fly and is kept for a separate staging app only.
Production no longer runs there, so always name the app:

```sh
FLY_APP=bigfight-staging node scripts/deploy-server.mjs
```

Built by a father-son team with help from Claude and Codex.
Lead designer and QA department: Ryder.
