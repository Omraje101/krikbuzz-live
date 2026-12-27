/*
 * The stadium behind the score, drawn on one canvas without a library.
 *
 *   1. project() turns a place in metres into a place on the screen, like a camera high in the stands.
 *   2. The ground, the stands and the crowd are painted ONCE on a hidden canvas (paint). That takes a few milliseconds.
 *   3. Every frame copies that picture and draws only what moves on top of it: the ball and the effects (frame).
 *
 * The RESULT of a ball (dot, four, six, wicket) is real. The DIRECTION of the shot is decoration: the match data has none.
 */
const SAFFRON = '#ffa62b', IVORY = '#efe8da', NIGHT = '#14121f', RED = '#ff5a4f', LAMP = '#ffe9c9', PITCH = '#cdb283';
const CROWD = ['#fbf8f1', RED, '#8d86a8', SAFFRON, '#4a4463'];

// The colours during the match. "at" is the time of day: 0 afternoon, 0.5 sunset, 1 night. In between they are mixed.
const DAY = [
  { at: 0, high: '#2251b0', middle: '#5287cd', low: '#dad4ca', grass: '#41944c', stripe: '#367e3e', seats: '#5e647e' },
  { at: 0.38, high: '#34469b', middle: '#8b74b4', low: '#ffbc79', grass: '#3e8a4a', stripe: '#33743c', seats: '#4a4565' },
  { at: 0.52, high: '#2f206a', middle: '#8e357a', low: '#ff8c43', grass: '#358248', stripe: '#2b6c3a', seats: '#352b50' },
  { at: 0.68, high: '#1d154f', middle: '#36277a', low: '#9a5376', grass: '#2d854f', stripe: '#246e41', seats: '#252248' },
  { at: 1, high: '#161040', middle: '#1a164f', low: '#574366', grass: '#298650', stripe: '#206f41', seats: '#1e1e41' },
];

// The stands go around the ground from one side of the camera to the other. Angles are in radians, 0 is straight ahead.
const FROM = -2.35, TO = 2.35, STEP = 0.05;
const CAMERA = { height: 36, back: 100, tilt: 0.215 };
const SIN = Math.sin(CAMERA.tilt), COS = Math.cos(CAMERA.tilt);
// Seconds from the bowler's hand to the bat, and from the bat to where the ball lands. Moment.jsx waits for the same times.
export const BOWLED = 0.42;
export const FLIGHT = { six: 0.75, four: 0.85, wicket: 0.25, run: 0.75 };
const TOO_CLOSE = 12;  // metres in front of the camera; nearer things would look wrong
const MARGIN = 0.06;   // the hidden picture is a bit larger than the screen, so it can move and zoom

const FIELDERS = [[0, 13], [-19, 17], [22, 10], [-24, -12], [25, -14], [-9, 30], [40, 34], [-46, 28], [-50, -16], [52, -8], [1.6, -14.5]];
const BATTERS = [[-0.8, 8.9], [2, -8.4]];
const UMPIRES = [[-3, -12.4], [16, 9]];

/** Always the same "random" numbers for the same seed, so the crowd does not jump when it is painted again. */
function randomFrom(seed) {
  let n = seed;
  return () => { n = (n * 16807) % 2147483647; return n / 2147483647; };
}
const parts = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
function mix(a, b, amount) {
  const to = parts(b);
  return `#${parts(a).map((v, i) => Math.round(v + (to[i] - v) * amount).toString(16).padStart(2, '0')).join('')}`;
}
const between = (value, low, high) => Math.min(high, Math.max(low, value));

function coloursAt(time) {
  const i = Math.max(0, DAY.findLastIndex((d) => d.at <= time));
  const from = DAY[i], to = DAY[Math.min(i + 1, DAY.length - 1)];
  const amount = to === from ? 0 : (time - from.at) / (to.at - from.at);
  return Object.fromEntries(Object.keys(from).filter((k) => k !== 'at').map((k) => [k, mix(from[k], to[k], amount)]));
}

/** canvas: covers the top of the page. calm: the fan asked for less motion, so only still pictures are shown. */
export function createStadium(canvas, { calm = false } = {}) {
  const screen = canvas.getContext('2d');
  if (!screen) throw new Error('This browser cannot draw on a canvas');
  const still = document.createElement('canvas'), pen = still.getContext('2d');
  let width = 0, height = 0, density = 1, zoom = 1, centreX = 0, centreY = 0;
  let time = 0, batting = 0;          // batting: 0 Pune, 1 Chennai
  let shot = null, sparks = [];
  let visible = true, request = 0, lastFrame = 0, slowFrames = 0, slow = false;

  // ---------- the camera ----------

  /** x: right, y: up, z: away from us, in metres from the middle. Gives { x, y, size, far }: size is one metre in pixels. */
  function project(x, y, z) {
    const up = y - CAMERA.height, ahead = z + CAMERA.back;
    const far = ahead * COS - up * SIN;
    return { x: centreX + (zoom * x) / far, y: centreY - (zoom * (up * COS + ahead * SIN)) / far, size: zoom / far, far };
  }
  const around = (radius, y, angle) => project(radius * Math.sin(angle), y, radius * Math.cos(angle));

  // ---------- small drawing helpers. c: the canvas to draw on ----------

  function shape(c, points, colour) {
    if (points.some((p) => p.far <= TOO_CLOSE)) return;
    c.beginPath();
    points.forEach((p, i) => (i ? c.lineTo(p.x, p.y) : c.moveTo(p.x, p.y)));
    c.closePath();
    c.fillStyle = colour;
    c.fill();
  }
  function glow(c, x, y, radius, colour, strength) {
    const light = c.createRadialGradient(x, y, 0, x, y, radius);
    light.addColorStop(0, colour);
    light.addColorStop(1, `${colour}00`);
    c.globalAlpha = strength;
    c.fillStyle = light;
    c.fillRect(x - radius, y - radius, 2 * radius, 2 * radius);
    c.globalAlpha = 1;
  }
  /** A piece of a ring around the ground, from (radius, height) to (radius2, height2). */
  const piece = (c, r1, h1, r2, h2, angle, colour, wide = STEP + 0.004) =>
    shape(c, [around(r1, h1, angle), around(r1, h1, angle + wide), around(r2, h2, angle + wide), around(r2, h2, angle)], colour);

  // ---------- the still picture ----------

  function paint() {
    const w = width * (1 + 2 * MARGIN), h = height * (1 + 2 * MARGIN);
    still.width = w * density;
    still.height = h * density;
    pen.setTransform(density, 0, 0, density, width * MARGIN * density, height * MARGIN * density);
    const area = { left: -width * MARGIN, top: -height * MARGIN, w, h };
    const colours = coloursAt(time);
    const night = between((time - 0.44) / 0.2, 0, 1); // 0 by day, 1 when the lights are fully on
    paintSky(area, colours, night);
    paintStands(area, colours);
    paintCrowd(area, night);
    paintRoof(colours, night);
    paintGrass(area, colours, night);
    paintPitch(night);
    paintPlayers(night);
    paintBoards();
    paintShade(area);
  }

  function paintSky({ left, top, w, h }, { high, middle, low }, night) {
    const random = randomFrom(11), horizon = project(0, 34, 125).y;
    const sky = pen.createLinearGradient(0, top, 0, horizon + 20);
    sky.addColorStop(0, high); sky.addColorStop(0.6, middle); sky.addColorStop(1, low);
    pen.fillStyle = sky;
    pen.fillRect(left, top, w, h);

    pen.fillStyle = '#ffffff';
    for (let i = 0; i < 150 && night > 0; i++) {
      const size = 0.5 + random() * 1.2;
      pen.globalAlpha = night * random() * 0.9;
      pen.fillRect(left + random() * w, top + random() * (horizon - top), size, size);
    }
    if (night < 1) {
      const down = Math.min(1, time / 0.56); // 1 when the sun has reached the horizon
      const x = width * (0.3 + 0.06 * down), y = top + (horizon - top) * (0.25 + 0.75 * down * down);
      glow(pen, x, y, height * 0.55, down > 0.6 ? '#ff8a3c' : '#fff2c0', (down > 0.6 ? 0.55 : 0.32) * (1 - night));
      pen.globalAlpha = 1 - night;
      pen.fillStyle = mix('#fffbe6', '#ffb057', down);
      pen.beginPath(); pen.arc(x, y, height * 0.035, 0, 7); pen.fill();
    }
    pen.globalAlpha = 1;
    for (let i = 0; i < 7; i++) { // clouds: wide, flat glows
      pen.save();
      pen.translate(random() * width, top + (horizon - top) * (0.25 + random() * 0.55));
      pen.scale(3.4, 0.32);
      glow(pen, 0, 0, height * (0.12 + random() * 0.16), night > 0.6 ? '#4a4f9c' : time > 0.35 ? '#ffb3a0' : '#ffffff', night > 0.6 ? 0.2 : 0.26);
      pen.restore();
    }
  }

  const angles = [];
  for (let a = FROM; a < TO; a += STEP) angles.push(a);
  angles.sort((a, b) => Math.abs(a) - Math.abs(b)); // far pieces first, so near ones cover them

  function paintStands({ left, w }, { seats }) {
    pen.fillStyle = mix(seats, '#05060f', 0.6);
    pen.fillRect(left, project(0, 0, 60).y, w, height * 2);
    for (const a of angles) {
      const side = Math.abs(a) / 2.6; // darker towards the sides
      const aisle = Math.round(a / STEP) % 4 === 0 ? 0.12 : 0;
      piece(pen, 126, 20, 128, 40, a, mix(seats, '#000000', 0.35));                       // back wall
      piece(pen, 100, 17, 126, 33, a, mix(seats, '#05060f', 0.25 + 0.25 * side + aisle)); // upper stand
      piece(pen, 97, 12.5, 100, 17, a, mix(seats, '#000000', 0.45));                      // the band between them
      piece(pen, 76, 3, 97, 12.5, a, mix(seats, '#05060f', 0.12 + 0.22 * side + aisle));  // lower stand
      piece(pen, 74.5, 0, 76, 3, a, mix(seats, '#000000', 0.55));                         // wall behind the boundary
    }
  }

  function paintCrowd(area, night) {
    const random = randomFrom(23);
    const [left, right] = batting === 0 ? [SAFFRON, IVORY] : [IVORY, SAFFRON]; // fans of the batting team wear saffron
    const stand = (r1, h1, r2, h2, rows, gap) => {
      for (let row = rows - 1; row >= 0; row--) {
        const part = (row + 0.5) / rows, radius = r1 + (r2 - r1) * part, y = h1 + (h2 - h1) * part + 0.7;
        for (let a = FROM; a < TO; a += gap / radius) {
          const inAisle = Math.abs(((a + 4) / STEP) % 4) < 0.32;
          if (random() < 0.13 || inAisle) continue;
          const p = around(radius, y, a + random() * 0.004);
          if (p.far < TOO_CLOSE || p.x < area.left || p.x > area.left + area.w) continue;
          const leftSide = 1 / (1 + Math.exp(a * 3.2)); // near 1 on the left, near 0 on the right
          const pick = random();
          pen.fillStyle = pick < 0.12 + 0.42 * leftSide ? left : pick > 0.88 - 0.5 * (1 - leftSide) ? right : CROWD[Math.floor(random() * CROWD.length)];
          pen.globalAlpha = (0.72 + random() * 0.28) * (1 - 0.08 * night);
          const size = Math.max(0.9, p.size * 0.62);
          pen.fillRect(p.x, p.y - size, size, size * 1.25);
        }
      }
    };
    stand(101, 17.6, 125, 32.4, 17, 1.3);
    stand(77, 3.6, 96.5, 12.2, 15, 1.2);
    pen.globalAlpha = 1;
  }

  function paintRoof({ middle, seats }, night) {
    for (const a of angles) {
      piece(pen, 128, 40, 108, 43.5, a, mix(mix('#e9edf8', middle, 0.35), mix(seats, '#000000', 0.4), 0.25 + 0.5 * night));
      piece(pen, 108, 43.5, 108, 41.6, a, mix('#c5cce6', seats, night));
    }
    pen.globalCompositeOperation = 'lighter'; // light adds up
    for (let a = FROM; a < TO; a += 0.052) {
      const p = around(107.8, 42.4, a);
      if (p.far < TOO_CLOSE) continue;
      if (night > 0) glow(pen, p.x, p.y, p.size * 9, LAMP, 0.27 * night);
      pen.globalAlpha = 0.35 + 0.65 * night;
      pen.fillStyle = night > 0 ? '#ffffff' : '#dfe6f5';
      pen.fillRect(p.x - p.size * 0.95, p.y - p.size * 0.6, p.size * 1.9, p.size * 1.2);
    }
    pen.globalAlpha = 1;
    pen.globalCompositeOperation = 'source-over';
  }

  function paintGrass({ left, top, w, h }, { grass, stripe }, night) {
    pen.save();
    pen.beginPath();
    for (let a = 0; a < 6.3; a += 0.04) {
      const p = project(72 * Math.sin(a), 0, Math.max(72 * Math.cos(a), -66));
      if (a === 0) pen.moveTo(p.x, p.y); else pen.lineTo(p.x, p.y);
    }
    pen.clip(); // nothing below is drawn outside the ground
    pen.fillStyle = grass;
    pen.fillRect(left, top, w, h);
    const strip = (x1, x2, z1, z2, colour) => shape(pen, [project(x1, 0, z1), project(x2, 0, z1), project(x2, 0, z2), project(x1, 0, z2)], colour);
    for (let z = -58.4; z < 72; z += 15.2) strip(-90, 90, z, z + 7.6, stripe); // mown stripes across
    pen.globalAlpha = 0.05;
    for (let x = -63; x < 72; x += 18) strip(x, x + 9, -66, 72, '#ffffff');    // and faint ones along
    pen.globalAlpha = 1;
    const middle = project(0, 0, 2);
    pen.globalCompositeOperation = 'lighter';
    pen.translate(middle.x, middle.y);
    pen.scale(2.6, 1);
    glow(pen, 0, 0, zoom * 0.3, night > 0.5 ? '#bfe6ff' : '#ffe9a8', 0.2 + 0.12 * night);
    pen.restore();

    const circle = (radius, colour, lineWidth, dash = []) => {
      pen.beginPath();
      let started = false;
      for (let a = -3.14; a < 3.15; a += 0.03) {
        const z = radius * Math.cos(a);
        if (z < -62) { started = false; continue; }
        const p = project(radius * Math.sin(a), 0, z);
        if (started) pen.lineTo(p.x, p.y); else pen.moveTo(p.x, p.y);
        started = true;
      }
      pen.strokeStyle = colour;
      pen.lineWidth = lineWidth;
      pen.setLineDash(dash);
      pen.stroke();
      pen.setLineDash([]);
    };
    circle(67, '#ffffffd0', Math.max(1.2, zoom * 0.0032));                              // boundary rope
    circle(27, '#ffffff80', Math.max(1, zoom * 0.0016), [zoom * 0.008, zoom * 0.008]); // inner circle
  }

  function paintPitch(night) {
    const strip = (half, z1, z2, colour) => shape(pen, [project(-half, 0, z1), project(half, 0, z1), project(half, 0, z2), project(-half, 0, z2)], colour);
    strip(1.7, -11.5, 11.5, mix(PITCH, '#a98f68', night));
    for (const z of [-8.8, 8.8]) strip(1.8, z, z + 0.22, '#ffffff');
    for (const z of [10.1, -10.1]) {
      for (const x of [-0.13, 0, 0.13]) {
        const foot = project(x, 0, z), top = project(x, 0.95, z);
        pen.strokeStyle = '#fff6dc';
        pen.lineWidth = Math.max(1, foot.size * 0.06);
        pen.beginPath(); pen.moveTo(foot.x, foot.y); pen.lineTo(top.x, top.y); pen.stroke();
      }
    }
  }

  function paintPlayers(night) {
    const everyone = [
      ...FIELDERS.map(([x, z]) => ({ x, z, colour: IVORY })),
      ...BATTERS.map(([x, z]) => ({ x, z, colour: SAFFRON, bat: true })),
      ...UMPIRES.map(([x, z]) => ({ x, z, colour: '#8d86a8' })),
    ].sort((a, b) => b.z - a.z); // far players first
    for (const { x, z, colour, bat } of everyone) {
      const { x: px, y: py, size } = project(x, 0, z);
      const m = Math.max(size, 3.4) * 1.12; // one metre in pixels, but never too small to see
      pen.globalAlpha = 0.3;
      pen.fillStyle = '#04140a';
      for (const side of night > 0.5 ? [-1, 1] : [1.4]) { // floodlights from both sides make two shadows
        pen.beginPath(); pen.ellipse(px + side * m * 0.55, py, m * 0.75, m * 0.13, 0, 0, 7); pen.fill();
      }
      pen.globalAlpha = 1;
      pen.fillStyle = mix(colour, '#000000', 0.38);
      pen.fillRect(px - m * 0.26, py - m * 0.9, m * 0.2, m * 0.9);
      pen.fillRect(px + m * 0.06, py - m * 0.9, m * 0.2, m * 0.9);
      pen.fillStyle = colour;
      pen.beginPath(); pen.roundRect(px - m * 0.34, py - m * 1.52, m * 0.68, m * 0.75, m * 0.16); pen.fill();
      pen.fillStyle = bat ? mix(colour, '#000000', 0.3) : '#b87f57'; // a helmet, or a face
      pen.beginPath(); pen.arc(px, py - m * 1.72, m * 0.21, 0, 7); pen.fill();
      if (!bat) continue;
      pen.strokeStyle = '#f0d9a4';
      pen.lineWidth = m * 0.15;
      pen.beginPath(); pen.moveTo(px + m * 0.3, py - m * 1.05); pen.lineTo(px + m * 0.55, py - m * 0.1); pen.stroke();
    }
  }

  function paintBoards() {
    for (let a = FROM; a < TO; a += 0.1) piece(pen, 73, 0, 73, 1.7, a, Math.round(a / 0.1) % 2 ? SAFFRON : '#f6f4ec', 0.095);
  }

  /** Darker at the top and the bottom, so the text over the picture is easy to read. */
  function paintShade({ left, top, w }) {
    const bottom = pen.createLinearGradient(0, height * 0.42, 0, height);
    bottom.addColorStop(0, `${NIGHT}00`); bottom.addColorStop(0.3, `${NIGHT}8c`); bottom.addColorStop(0.6, `${NIGHT}dd`); bottom.addColorStop(1, NIGHT);
    pen.fillStyle = bottom;
    pen.fillRect(left, height * 0.42, w, height);
    const above = pen.createLinearGradient(0, top, 0, top + height * 0.26);
    above.addColorStop(0, `${NIGHT}d9`); above.addColorStop(0.45, `${NIGHT}b8`); above.addColorStop(1, `${NIGHT}00`);
    pen.fillStyle = above;
    pen.fillRect(left, top, w, height * 0.27);
  }

  // ---------- what moves ----------


  /** Where the ball is, this many seconds after it left the bowler's hand. */
  function ballAt(seconds) {
    if (seconds < BOWLED) {
      const part = seconds / BOWLED;
      const y = part < 0.7 ? 2.1 - 2.05 * (part / 0.7) : 0.05 + (0.75 * (part - 0.7)) / 0.3; // down to the bounce, then up
      return project(0, y, -10 + 18.6 * part);
    }
    const part = Math.min(1, (seconds - BOWLED) / shot.seconds);
    const six = shot.kind === 'six';
    const distance = shot.distance * (six ? part : 1 - (1 - part) ** 2); // along the ground it slows down
    const y = six ? 0.8 + 104 * part * (1 - part) + 18 * part : 0.12 + Math.max(0, 1.4 * Math.sin(part * 9) * (1 - part));
    return project(distance * Math.sin(shot.angle), y, 8.6 + distance * Math.cos(shot.angle));
  }

  function drawBall(seconds) {
    if (seconds > BOWLED + shot.seconds + 0.15) return;
    for (let i = 16; i >= 0; i--) { // a tail of 16 older places, thinner and weaker
      const p = seconds >= i * 0.018 ? ballAt(seconds - i * 0.018) : null;
      if (!p || p.far < TOO_CLOSE) continue;
      screen.globalAlpha = (1 - i / 17) * 0.75;
      screen.fillStyle = i ? SAFFRON : '#ffffff';
      screen.beginPath(); screen.arc(p.x, p.y, Math.max(1.7, p.size * 0.3) * (1 - i / 24), 0, 7); screen.fill();
    }
    const p = ballAt(seconds);
    if (p.far > TOO_CLOSE) glow(screen, p.x, p.y, Math.max(16, p.size * 4), SAFFRON, 0.55);
  }

  /** After a four or six the fans near the ball jump up, and that goes around the ground like a wave. */
  function drawWave(since) {
    if (since < 0 || since > 1.5) return;
    const rows = shot.kind === 'six' ? 9 : 5; // a four only wakes up the lower stand
    for (let a = FROM; a < TO; a += 0.024) {
      const strength = Math.exp(-((Math.abs(a - shot.angle) - since * 1.7) ** 2) * 26) * (1 - since / 1.5);
      if (strength < 0.05) continue;
      for (let row = 0; row < rows; row++) {
        const jump = strength * 1.6;
        const p = row < 5 ? around(78 + row * 4, 4.2 + row * 1.9 + jump, a) : around(102 + (row - 5) * 5.5, 18.6 + (row - 5) * 3.6 + jump, a);
        if (p.far < TOO_CLOSE) continue;
        const size = p.size * 0.95;
        screen.globalAlpha = strength * 0.8;
        screen.fillStyle = (row + Math.round(a * 40)) % 2 ? '#ffffff' : SAFFRON;
        screen.fillRect(p.x, p.y - size, size, size);
      }
    }
    screen.globalAlpha = 1;
  }

  function drawWicketLights(since) {
    if (since < 0 || since > 1.6) return;
    screen.globalAlpha = 0.8 * (1 - since / 1.6); // fades once, it never blinks
    for (let a = FROM; a < TO; a += STEP) piece(screen, 97, 12.7, 100, 16.8, a, RED, 0.045);
    screen.globalAlpha = 1;
  }

  function addFireworks() {
    [-0.55, -0.2, 0.16, 0.52].forEach((a, n) => {
      const from = around(118, 64, a);
      for (let i = 0; i < 44; i++) {
        const angle = (i / 44) * 2 * Math.PI, speed = zoom * (0.05 + 0.09 * Math.random());
        sparks.push({
          x: from.x, y: Math.max(height * 0.12, from.y), vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed,
          life: 1.1 + Math.random() * 0.5, wait: Math.abs(a) * 0.7, fall: zoom * 0.05, colour: [SAFFRON, '#ffffff', RED, SAFFRON][n],
        });
      }
    });
  }
  function breakStumps() {
    const from = project(0, 0.9, 10);
    for (let i = 0; i < 26; i++) {
      sparks.push({
        x: from.x, y: from.y, vx: (Math.random() - 0.5) * zoom * 0.22, vy: -Math.random() * zoom * 0.2,
        life: 0.8, wait: 0, fall: zoom * 0.45, colour: i % 2 ? '#fff6dc' : RED,
      });
    }
  }
  function drawSparks(passed) {
    for (const s of sparks) {
      if (s.wait > 0) { s.wait -= passed; continue; }
      s.life -= passed;
      s.x += s.vx * passed; s.y += s.vy * passed;
      s.vx *= 0.985; s.vy = s.vy * 0.985 + s.fall * passed;
      if (s.life <= 0) continue;
      screen.globalAlpha = Math.min(1, s.life);
      screen.fillStyle = s.colour;
      screen.beginPath(); screen.arc(s.x, s.y, Math.max(1.3, zoom * 0.0028), 0, 7); screen.fill();
    }
    sparks = sparks.filter((s) => s.life > 0);
    screen.globalAlpha = 1;
  }

  function drawCameraFlash() { // someone in the crowd takes a photo
    const a = FROM + Math.random() * (TO - FROM);
    const p = Math.random() < 0.5 ? around(80 + Math.random() * 16, 6 + Math.random() * 6, a) : around(104 + Math.random() * 18, 20 + Math.random() * 12, a);
    if (p.far > TOO_CLOSE) glow(screen, p.x, p.y, p.size * 3, '#ffffff', 0.6);
  }

  function frame(now) {
    request = 0;
    if (!visible || !width) return;
    if (now - lastFrame > 1000) { shot = null; sparks = []; } // the tab was hidden: don't finish an old shot now
    const passed = between((now - lastFrame) / 1000, 0, 0.05);
    measure(now - lastFrame);
    lastFrame = now;
    const seconds = shot ? (now - shot.start) / 1000 : 0;

    // The camera moves a little from side to side, and closer for a wicket.
    let closer = 1.02;
    if (shot) closer += { wicket: 0.13, six: 0, four: 0.035, run: 0.035 }[shot.kind] * Math.min(1, seconds / 0.4) * between((2.3 - seconds) / 0.5, 0, 1);
    const drift = calm || slow ? 0 : Math.sin(now / 7000) * width * 0.012;
    const focusY = project(0, 0, 4).y;
    screen.setTransform(density, 0, 0, density, 0, 0);
    screen.translate(centreX + drift, focusY);
    screen.scale(closer, closer);
    screen.translate(-centreX, -focusY);
    screen.drawImage(still, -width * MARGIN, -height * MARGIN, width * (1 + 2 * MARGIN), height * (1 + 2 * MARGIN));
    if (calm) return; // one still picture is enough

    screen.globalCompositeOperation = 'lighter';
    if (shot) {
      drawBall(seconds);
      const landed = seconds - BOWLED - shot.seconds;
      if (shot.kind === 'six' || shot.kind === 'four') drawWave(landed);
      if (shot.kind === 'six' && landed > 0 && !shot.done) { shot.done = true; addFireworks(); }
      if (shot.kind === 'wicket') drawWicketLights(seconds - BOWLED);
      if (shot.kind === 'wicket' && seconds > BOWLED && !shot.done) { shot.done = true; breakStumps(); }
      if (seconds > 4 && sparks.length === 0) shot = null;
    }
    drawSparks(passed);
    if (time > 0.55 && !slow && Math.random() < 0.08) drawCameraFlash();
    screen.globalCompositeOperation = 'source-over';
    // On a slow phone nothing moves between two balls, so there is nothing to draw either.
    if (!slow || shot || sparks.length > 0) wake();
  }

  /** Below 30 frames a second for a while (36 ms, because 30 a second is not always exactly 33): fewer pixels and no moving camera. */
  function measure(milliseconds) {
    if (slow || milliseconds > 500) return; // a long pause is a hidden tab, not a slow phone
    slowFrames = milliseconds > 36 ? slowFrames + 1 : Math.max(0, slowFrames - 1);
    if (slowFrames > 45) { slow = true; resize(); }
  }

  function wake() {
    if (!request && visible) request = requestAnimationFrame(frame);
  }
  function resize() {
    const box = canvas.getBoundingClientRect();
    if (!box.width) return;
    width = box.width; height = box.height;
    density = slow ? 1 : Math.min(devicePixelRatio || 1, 1.75);
    canvas.width = width * density; canvas.height = height * density;
    zoom = Math.max(height * 0.86, width * 0.5);
    centreX = width / 2;
    centreY = height * (width < 700 ? 0.37 : 0.43);
    paint();
    wake();
  }
  const sizes = new ResizeObserver(resize);
  sizes.observe(canvas);
  const views = new IntersectionObserver((entries) => { visible = entries.at(-1).isIntersecting; wake(); }); // rests while it is off screen
  views.observe(canvas);

  return {
    /** The picture is painted again only when one of these has changed. */
    set(nextTime, nextBatting) {
      if (nextTime === time && nextBatting === batting) return;
      time = nextTime; batting = nextBatting;
      if (width) { paint(); wake(); }
    },
    /** kind: run, four, six or wicket. seed: the ball's number, so every fan sees the same shot. */
    play(kind, runs, seed) {
      if (calm || !visible || document.hidden) return; // nobody would see it
      const random = randomFrom(seed * 7919 + 3);
      random();
      const angle = (random() * 2 - 1) * ({ six: 0.62, four: 1.05 }[kind] ?? 1.9);
      const distance = { six: 112, four: 62, wicket: 1.6 }[kind] ?? [7, 30, 44, 54][Math.min(3, runs)];
      shot = { kind, angle, distance, seconds: FLIGHT[kind], start: performance.now(), done: false };
      if (!request) lastFrame = shot.start; // it was resting, so the time since the last frame means nothing
      wake();
    },
    destroy() {
      cancelAnimationFrame(request);
      request = 0; visible = false;
      sizes.disconnect();
      views.disconnect();
    },
  };
}
