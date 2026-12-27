// The stadium with a pretend canvas and a pretend clock. The tests can't see the picture; they check what is drawn and when.
import test from 'node:test';
import assert from 'node:assert/strict';
import { SWEEP_MS, SWEEP_WAIT_MS } from '../client/src/match.js';
import { BOWLED, createStadium, FLIGHT } from '../client/src/stadium.js';

/** A canvas that counts its calls and refuses numbers that a real one would refuse. */
function pretendCanvas(calls) {
  const context = new Proxy({}, {
    get(target, name) {
      if (name in target) return target[name];
      return (...values) => {
        assert.ok(values.flat().every((v) => typeof v !== 'number' || Number.isFinite(v)), `${name}(${values})`);
        calls[name] = (calls[name] ?? 0) + 1;
        if (name.startsWith('create')) return { addColorStop(_, colour) { assert.match(colour, /^#[0-9a-f]{6}([0-9a-f]{2})?$/); } };
      };
    },
  });
  return { getContext: () => context, getBoundingClientRect: () => ({ width: 360, height: 570 }) };
}

function setUp(options) {
  const world = { now: 1000, waiting: null, screen: {}, still: {}, see: null, resize: null, stillCanvas: null };
  world.canvas = pretendCanvas(world.screen);
  globalThis.document = { hidden: false, createElement: () => (world.stillCanvas = pretendCanvas(world.still)) };
  globalThis.ResizeObserver = class { constructor(run) { world.resize = run; } observe() { world.resize(); } disconnect() {} };
  globalThis.IntersectionObserver = class { constructor(run) { world.see = (yes) => run([{ isIntersecting: yes }]); } observe() {} disconnect() {} };
  globalThis.requestAnimationFrame = (run) => { world.waiting = run; return 1; };
  globalThis.cancelAnimationFrame = () => { world.waiting = null; };
  globalThis.devicePixelRatio = 2;
  performance.now = () => world.now;
  world.stadium = createStadium(world.canvas, options);
  world.run = (seconds, step = 16) => {
    let frames = 0;
    for (const end = world.now + seconds * 1000; world.now < end;) {
      world.now += step;
      const run = world.waiting;
      world.waiting = null;
      if (run) { run(world.now); frames++; }
    }
    return frames;
  };
  world.paints = () => world.still.clip ?? 0; // the grass is clipped once in every painting
  return world;
}
const realNow = performance.now;
test.afterEach(() => { performance.now = realNow; });

test('the still picture is painted again only when the over, the innings or the size changes', () => {
  const w = setUp();
  assert.equal(w.paints(), 1);
  w.stadium.set(0.1, 0); w.stadium.set(0.1, 0);
  assert.equal(w.paints(), 2);
  w.stadium.set(0.1, 1);
  assert.equal(w.paints(), 3);
  w.run(3);
  assert.equal(w.paints(), 3);
  w.resize();
  assert.equal(w.paints(), 4);
});

test('every kind of ball can be drawn at every time of the day', () => {
  const w = setUp();
  for (const time of [0, 0.3, 0.47, 0.52, 0.54, 0.8, 1]) {
    w.stadium.set(time, time > 0.53 ? 1 : 0);
    for (const kind of ['run', 'four', 'six', 'wicket']) for (let seed = 1; seed < 6; seed++) { w.stadium.play(kind, seed, seed); w.run(2.5); }
  }
  w.run(5);
});

test('off screen it rests, and a ball that nobody saw is not played later', () => {
  const w = setUp();
  w.run(0.5);
  w.see(false);
  w.run(0.1);
  assert.equal(w.run(1), 0);
  w.stadium.play('six', 6, 1);
  w.see(true);
  w.screen.arc = 0;
  assert.ok(w.run(3) > 100);
  assert.equal(w.screen.arc, 0); // no ball and no fireworks
});

test('a tab that was hidden during a six does not start the fireworks minutes later', () => {
  const w = setUp();
  w.stadium.play('six', 6, 1);
  w.run(0.3);
  w.now += 60_000;
  w.screen.arc = 0;
  w.run(3);
  assert.equal(w.screen.arc, 0);
});

test('below 30 frames a second: fewer pixels, and it rests between two balls', () => {
  const fast = setUp();
  fast.run(5, 33);
  assert.equal(fast.canvas.width, 360 * 1.75); // 30 a second is enough
  const w = setUp();
  w.run(5, 50);
  assert.equal(w.canvas.width, 360);
  assert.equal(w.run(2), 0);
  w.stadium.play('four', 4, 9);
  assert.ok(w.run(2.5) > 50); // the ball is still shown
  w.run(3);
  assert.equal(w.run(2), 0);
});

test('less motion: one still picture for each change, and no balls', () => {
  const w = setUp({ calm: true });
  assert.equal(w.run(2), 1);
  w.stadium.play('six', 6, 1);
  assert.equal(w.run(2), 0);
  w.stadium.set(0.6, 1);
  assert.equal(w.run(2), 1);
});

test('SIX and OUT start after the ball has landed and are over before the next ball', () => {
  for (const kind of ['six', 'wicket']) {
    assert.ok(SWEEP_WAIT_MS[kind] > (BOWLED + FLIGHT[kind]) * 1000);
    assert.ok(SWEEP_WAIT_MS[kind] + SWEEP_MS <= 2400);
  }
});

test('no canvas: it says so at once, and Stadium.jsx leaves the plain background', () => {
  assert.throws(() => createStadium({ getContext: () => null }), /canvas/);
});
