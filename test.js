/* node test.js — checks for pure game logic */
'use strict';
const assert = require('assert');
const G = require('./game.js');
const { TAU } = G;

// norm
assert.strictEqual(G.norm(0), 0);
assert.ok(Math.abs(G.norm(-0.1) - (TAU - 0.1)) < 1e-9);
assert.ok(Math.abs(G.norm(TAU + 1) - 1) < 1e-9);

// angDiff: smallest signed difference
assert.ok(Math.abs(G.angDiff(0.1, TAU - 0.1) - 0.2) < 1e-9);
assert.ok(Math.abs(G.angDiff(TAU - 0.1, 0.1) - -0.2) < 1e-9);
assert.ok(Math.abs(G.angDiff(1, 1)) < 1e-9);

// travelDist both directions
assert.ok(Math.abs(G.travelDist(0, 1, 1) - 1) < 1e-9);
assert.ok(Math.abs(G.travelDist(0, 1, -1) - (TAU - 1)) < 1e-9);
assert.ok(Math.abs(G.travelDist(1, 0.5, -1) - 0.5) < 1e-9);

// mulberry32: deterministic, in [0,1)
const r1 = G.mulberry32(42), r2 = G.mulberry32(42);
for (let i = 0; i < 100; i++) {
  const a = r1(), b = r2();
  assert.strictEqual(a, b);
  assert.ok(a >= 0 && a < 1);
}
assert.notStrictEqual(G.mulberry32(1)(), G.mulberry32(2)());

// hashSeed: stable uint32
assert.strictEqual(G.hashSeed('pulse-2026-07-10'), G.hashSeed('pulse-2026-07-10'));
assert.ok(G.hashSeed('a') !== G.hashSeed('b'));
assert.ok(G.hashSeed('x') >= 0);

// classifyTap
const half = 0.4, near = G.nearMarginFor(half);
assert.strictEqual(G.classifyTap(1.0, 1.0, half, near), 'perfect');
assert.strictEqual(G.classifyTap(1.0 + half * 0.34, 1.0, half, near), 'perfect');
assert.strictEqual(G.classifyTap(1.0 + half * 0.9, 1.0, half, near), 'hit');
assert.strictEqual(G.classifyTap(1.0 + half + near * 0.5, 1.0, half, near), 'near');
assert.strictEqual(G.classifyTap(1.0 + half + near + 0.2, 1.0, half, near), 'miss');
// works across the 0/TAU wrap
assert.strictEqual(G.classifyTap(TAU - 0.05, 0.05, half, near), 'perfect');

// passedZone: wrap detection
assert.strictEqual(G.passedZone(0.1, TAU - 0.5), true);
assert.strictEqual(G.passedZone(1.5, 1.2), false);   // normal approach
assert.strictEqual(G.passedZone(Infinity, 3), false); // fresh spawn
assert.strictEqual(G.passedZone(0.1, 0.05), false);

// progression math
assert.strictEqual(G.levelForHits(0), 1);
assert.strictEqual(G.levelForHits(7), 1);
assert.strictEqual(G.levelForHits(8), 2);
assert.strictEqual(G.levelForHits(40), 6);

assert.strictEqual(G.multiplierFor(0), 1);
assert.strictEqual(G.multiplierFor(4), 2);
assert.strictEqual(G.multiplierFor(100), 9); // capped

assert.strictEqual(G.pointsFor(1, 1, false), 10);
assert.strictEqual(G.pointsFor(1, 1, true), 20);
assert.strictEqual(G.pointsFor(3, 2, false), 40);

// zone shrinks with level but has a floor
assert.ok(G.zoneHalfWidth(1) > G.zoneHalfWidth(5));
assert.ok(G.zoneHalfWidth(50) >= 0.13);

// speed ramps and caps
assert.ok(G.speedFor(0, 1) < G.speedFor(20, 3));
assert.ok(G.speedFor(500, 20) <= 4.8);

// player level monotonic, thresholds consistent
assert.strictEqual(G.playerLevel(0), 1);
assert.strictEqual(G.playerLevel(G.xpForLevel(3)), 3);
assert.ok(G.playerLevel(G.xpForLevel(3) - 1) === 2);
let prev = 0;
for (let l = 1; l <= 10; l++) { const x = G.xpForLevel(l); assert.ok(x >= prev); prev = x; }

console.log('all tests passed');
