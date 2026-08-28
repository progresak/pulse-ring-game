# PULSE

One-button ring-timing browser game. Tap when the dot is inside the glowing zone — miss 3 times and the run is over.

**Play:** https://pulse-ring-game.netlify.app

## Features

- 30–90 s runs, one-tap restart, no login, zero dependencies
- Level mechanics: direction reversal, shrinking zones, red decoys, drifting zones
- Combos, perfect taps, near-miss forgiveness, synth SFX, haptics
- Lifetime XP → player levels → unlockable themes, 8 achievements
- Daily seeded challenge + shareable challenge links (`?c=seed&s=score` — friends play the identical run)
- PNG result card via Web Share API

## Development

Static site — open `index.html` or serve the folder.

```bash
node test.js   # pure-logic tests (angle math, PRNG, scoring, progression)
```

`window.__pulse` debug hook exposes `state() / tap() / step(dt) / render()` for deterministic gameplay simulation.

Deploy: `netlify deploy --prod --dir .`
