// Mad Hornet: port gry "Szerszen" (Godot 2, 2017) do przegladarki.
// Logika, pozycje, skale i ksztalty kolizji przeniesione 1:1 ze scen .tscn i skryptow .gd.
"use strict";

const W = 1024, H = 600;          // domyslne okno Godot 2
const STEP = 1 / 60;              // _fixed_process w Godot 2 = 60 Hz
const GAME_ACCELERATION = 0.1;
const SEICENTOS_TIMEOUT = 3;
const SPREYS_TIMEOUT = 2;
const ANIM_FPS = 5;               // SpriteFrames speed = 5
const STICK_TRESHOLD = 0.1;
// kamizelka kuloodporna (nowosc wzgledem oryginalu)
const VEST_DURATION = 10;          // sekundy odpornosci na dezodorant i gaz
const VEST_FIRST_MIN = 3, VEST_FIRST_MAX = 5;   // pierwsza kamizelka: po 3-5 s gry
const VEST_SPAWN_MIN = 10, VEST_SPAWN_MAX = 15; // kolejne: co 10-15 s
const VEST_PICKUP_RADIUS = 34;

const canvas = document.getElementById("game");
const ctx = canvas.getContext("2d");

// ---------- assety ----------
const IMG_NAMES = ["widok2.jpg", "szerszen4.png", "szerszen3.png", "seicento_male.png",
  "seicento_duze.png", "dezodorant.png", "psikpsik.png", "gameover.png"];
const img = {};
function loadAssets() {
  return Promise.all(IMG_NAMES.map(n => new Promise((ok, fail) => {
    const i = new Image();
    i.onload = () => { img[n.split(".")[0]] = i; ok(); };
    i.onerror = () => fail(new Error("Nie mozna wczytac assets/" + n));
    i.src = "assets/" + n;
  })));
}

// ---------- geometria (ksztalty kolizji z .tscn) ----------
const SEICENTO_SHAPES = [
  [[-126.148, -239.888], [329.852, -239.888], [383.852, -129.888], [397.852, 98.1125], [-524.148, 102.112], [-306.148, -111.888]],
  [[-484.148, -59.8875], [-306.148, -111.888], [-524.148, 102.112], [-530.148, -21.8875]],
];
const GAS_SHAPE = [[157.748, -3.75198], [-32.252, 142.248], [-162.252, 64.248], [-146.252, -71.752], [-52.252, -145.752]];
const SPRAY_SHAPE = [[-30, -100], [30, -100], [30, 100], [-30, 100]];
const HORNET_RADIUS = 150;

function transform(points, x, y, scale, rot) {
  const c = Math.cos(rot), s = Math.sin(rot);
  return points.map(([px, py]) => {
    px *= scale; py *= scale;
    return [x + px * c - py * s, y + px * s + py * c];
  });
}

// kolo vs wielokat wypukly (SAT)
function circleHitsPoly(cx, cy, r, poly) {
  let pos = 0, neg = 0;
  for (let i = 0; i < poly.length; i++) {
    const [ax, ay] = poly[i], [bx, by] = poly[(i + 1) % poly.length];
    const ex = bx - ax, ey = by - ay;
    const t = Math.max(0, Math.min(1, ((cx - ax) * ex + (cy - ay) * ey) / (ex * ex + ey * ey)));
    const dx = cx - (ax + ex * t), dy = cy - (ay + ey * t);
    if (dx * dx + dy * dy <= r * r) return true;
    // znak iloczynu wektorowego: srodek kola wewnatrz, gdy jest po tej samej stronie kazdej krawedzi
    const cross = ex * (cy - ay) - ey * (cx - ax);
    if (cross > 0) pos++; else neg++;
  }
  return pos === 0 || neg === 0;
}

// ---------- wejscie ----------
const keys = new Set();
addEventListener("keydown", e => {
  keys.add(e.code);
  if (["Space", "KeyW", "KeyA", "KeyS", "KeyD", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(e.code)) e.preventDefault();
  if (e.code === "Escape") togglePause();
  if (e.code === "Space" && state === "over" && !e.repeat) restartRequested = true;
  if (e.code === "KeyF") toggleFullscreen();
});
addEventListener("keyup", e => keys.delete(e.code));
addEventListener("blur", () => { keys.clear(); if (state === "play") paused = true; });

function toggleFullscreen() {
  if (document.fullscreenElement) document.exitFullscreen();
  else document.documentElement.requestFullscreen?.().catch(() => {});
}

// dotyk: wirtualna galka (przeciagnij palcem), drugi palec = turbo, tap na ekranie konca = restart
const touch = { id: null, sx: 0, sy: 0, x: 0, y: 0, count: 0 };
function toGame(t) {
  const r = canvas.getBoundingClientRect();
  return [(t.clientX - r.left) * W / r.width, (t.clientY - r.top) * H / r.height];
}
canvas.addEventListener("touchstart", e => {
  e.preventDefault();
  touch.count = e.touches.length;
  if (state === "over") { restartRequested = true; return; }
  if (paused) { paused = false; return; }
  if (touch.id === null) {
    const t = e.changedTouches[0];
    touch.id = t.identifier;
    [touch.sx, touch.sy] = toGame(t);
    [touch.x, touch.y] = [touch.sx, touch.sy];
  }
}, { passive: false });
canvas.addEventListener("touchmove", e => {
  e.preventDefault();
  for (const t of e.changedTouches) if (t.identifier === touch.id) [touch.x, touch.y] = toGame(t);
}, { passive: false });
function touchEnd(e) {
  e.preventDefault();
  touch.count = e.touches.length;
  for (const t of e.changedTouches) if (t.identifier === touch.id) touch.id = null;
}
canvas.addEventListener("touchend", touchEnd, { passive: false });
canvas.addEventListener("touchcancel", touchEnd, { passive: false });
canvas.addEventListener("mousedown", () => {
  if (state === "over") restartRequested = true;
  else if (paused) paused = false;
});

function gamepad() {
  const pads = navigator.getGamepads ? navigator.getGamepads() : [];
  for (const p of pads) if (p && p.connected) return p;
  return null;
}
const pressed = (p, i) => !!(p && p.buttons[i] && p.buttons[i].pressed);
// standardowe mapowanie: 0 = krzyzyk/A, 1 = kolko/B, 2 = kwadrat/X

// ---------- stan gry ----------
let state = "play";
let paused = false;
let restartRequested = false;
let gameSpeed, seicentosTimer, spreyTimer, timer, animTime, finalTime;
let hornet, seicentos, sprays, gases, vests, vestTimer, armorTime;
let prevPadCircle = false;

function newGame() {
  gameSpeed = 1; seicentosTimer = 0; spreyTimer = 0; timer = 0; animTime = 0;
  hornet = { x: 308, y: 280, scale: 0.3, velocity: 100 };
  seicentos = []; sprays = []; gases = []; vests = [];
  vestTimer = VEST_FIRST_MIN + Math.random() * (VEST_FIRST_MAX - VEST_FIRST_MIN); armorTime = 0;
  state = "play"; paused = false; restartRequested = false;
}

function randomVestDelay() { return VEST_SPAWN_MIN + Math.random() * (VEST_SPAWN_MAX - VEST_SPAWN_MIN); }

function togglePause() { if (state === "play") paused = !paused; }

function update(dt) {
  const pad = gamepad();
  const circle = pressed(pad, 1);
  if (circle && !prevPadCircle) togglePause();
  prevPadCircle = circle;

  if (state === "over") {
    if (pressed(pad, 0) || restartRequested) newGame();
    return;
  }
  if (paused) return;

  // game.gd
  gameSpeed += GAME_ACCELERATION * dt;
  timer += dt;
  animTime += dt;
  hornet.velocity = gameSpeed * 450;

  if (seicentosTimer <= 0) {
    seicentosTimer = SEICENTOS_TIMEOUT;
    seicentos.push({ x: 1214, y: 504 + (Math.random() - 0.5) * 200, scale: 0.3, velocity: gameSpeed * 300 });
  } else seicentosTimer -= gameSpeed * dt;

  if (spreyTimer <= 0) {
    spreyTimer = SPREYS_TIMEOUT;
    sprays.push({
      x: 1154, y: 170 + (Math.random() - 0.5) * 300, scale: 0.5,
      rot: (Math.random() - 0.5) * 60 * Math.PI / 180,
      velocity: gameSpeed * 350, timer: 1 / gameSpeed, canShoot: true,
    });
  } else spreyTimer -= gameSpeed * dt;

  // kamizelka: pojawia sie co jakis czas (czas rzeczywisty, nie przyspiesza z gra)
  vestTimer -= dt;
  if (vestTimer <= 0) {
    vestTimer = randomVestDelay();
    vests.push({ x: 1080, y: 70 + Math.random() * 380, velocity: gameSpeed * 250, phase: Math.random() * 6 });
  }
  if (armorTime > 0) armorTime = Math.max(0, armorTime - dt);

  // hornet.gd
  let dx = 0, dy = 0, speed = hornet.velocity * dt;
  if (keys.has("KeyW") || keys.has("ArrowUp")) dy = -1;
  if (keys.has("KeyS") || keys.has("ArrowDown")) dy = 1;
  if (keys.has("KeyA") || keys.has("ArrowLeft")) dx = -1;
  if (keys.has("KeyD") || keys.has("ArrowRight")) dx = 1;
  if (keys.has("Space") || keys.has("ShiftLeft")) speed *= 2;
  if (pad) {
    const ax = pad.axes[0] || 0, ay = pad.axes[1] || 0;
    if (Math.hypot(ax, ay) >= STICK_TRESHOLD) { dx = ax; dy = ay; }
    if (pressed(pad, 2)) speed *= 2;
  }
  if (touch.id !== null) {
    const tx = touch.x - touch.sx, ty = touch.y - touch.sy, len = Math.hypot(tx, ty);
    if (len > 12) { const k = Math.min(1, len / 80); dx = tx / len * k; dy = ty / len * k; }
    if (touch.count >= 2) speed *= 2;
  }
  hornet.x += dx * speed;
  hornet.y += dy * speed;
  // niewidzialne sciany "bounds" z game.tscn
  const r = HORNET_RADIUS * hornet.scale;
  hornet.x = Math.max(-2 + r, Math.min(1028 - r, hornet.x));
  hornet.y = Math.max(-4 + r, Math.min(602 - r, hornet.y));

  // seicento.gd / spray.gd / gas.gd
  for (const s of seicentos) s.x -= s.velocity * dt;
  for (const g of gases) g.x -= g.velocity * dt;
  for (const s of sprays) {
    s.x -= s.velocity * dt;
    if (s.timer <= 0 && s.canShoot) {
      s.canShoot = false;
      gases.push({ x: s.x - 19, y: s.y - 50, scale: 0.3, velocity: s.velocity * 2 });
    } else s.timer -= dt;
  }
  // oryginal usuwal obiekty przy x < -100, co dawalo widoczne "znikanie"; tu znikaja dopiero za ekranem
  seicentos = seicentos.filter(s => s.x > -200);
  sprays = sprays.filter(s => s.x > -100);
  gases = gases.filter(g => g.x > -100);
  for (const v of vests) v.x -= v.velocity * dt;
  vests = vests.filter(v => {
    if (Math.hypot(v.x - hornet.x, v.y - hornet.y) < r + VEST_PICKUP_RADIUS) { armorTime = VEST_DURATION; return false; }
    return v.x > -100;
  });

  // kolizje: dotkniecie czegokolwiek poza scianami = koniec gry
  const hit = poly => circleHitsPoly(hornet.x, hornet.y, r, poly);
  const armored = armorTime > 0;
  const dead =
    seicentos.some(s => SEICENTO_SHAPES.some(sh => hit(transform(sh, s.x, s.y, s.scale, 0)))) ||
    !armored && sprays.some(s => hit(transform(SPRAY_SHAPE, s.x, s.y, s.scale, s.rot))) ||
    !armored && gases.some(g => hit(transform(GAS_SHAPE, g.x, g.y, g.scale, 0)));
  if (dead) {
    state = "over";
    finalTime = Math.ceil(timer);
  }
}

// ---------- rysowanie ----------
function drawSprite(image, x, y, sx, sy = sx, rot = 0) {
  ctx.save();
  ctx.translate(x, y);
  if (rot) ctx.rotate(rot);
  ctx.scale(sx, sy);
  ctx.drawImage(image, -image.width / 2, -image.height / 2);
  ctx.restore();
}

let blackGameOver = null;
function gameOverImage() {
  // modulate = Color(0,0,0,1): napis GAME OVER na czarno
  if (!blackGameOver) {
    const src = img.gameover, c = document.createElement("canvas");
    c.width = src.width; c.height = src.height;
    const g = c.getContext("2d");
    g.drawImage(src, 0, 0);
    g.globalCompositeOperation = "source-in";
    g.fillStyle = "#000";
    g.fillRect(0, 0, c.width, c.height);
    blackGameOver = c;
  }
  return blackGameOver;
}

// kamizelka rysowana w kodzie, w stylu grafik z gry (gruby czarny kontur).
// Wspolrzedne sa w ukladzie sprite'a szerszenia (385x400), wiec kamizelka
// rysowana z ta sama transformacja co szerszen lezy dokladnie na jego torsie.
const VEST_PATH =
  "M104 156 Q118 145 146 148 " +                                  // lewy bark (na wierzchu ramienia)
  "Q160 158 172 168 Q182 178 190 182 Q200 178 208 180 " +         // dekolt wzdluz linii podbrodka
  "Q216 182 214 188 Q206 192 201 198 " +                          // prawy bark i pacha
  "Q198 212 202 224 " +                                           // prawy bok
  "Q192 236 166 236 Q142 236 130 230 " +                          // dol na pasie, nad odwlokiem
  "Q128 212 131 198 Q116 186 108 172 Q104 164 104 156 Z";         // lewy bok, pacha, wyciecie na reke
const VEST_BOX = { x: 98, y: 142, w: 122, h: 100 }; // obszar kamizelki w sprite (do ikonki)
let vestCanvas = null;
function vestImage() {
  if (vestCanvas) return vestCanvas;
  const c = document.createElement("canvas");
  c.width = 385; c.height = 400;
  const g = c.getContext("2d");
  g.lineJoin = "round"; g.lineCap = "round";
  const body = new Path2D(VEST_PATH);
  g.fillStyle = "#3f4a2c"; g.fill(body);
  g.save();
  g.clip(body);
  // plyty balistyczne (kieszenie) i pas na dole
  g.fillStyle = "#56633b"; g.strokeStyle = "#000"; g.lineWidth = 3;
  for (const [x, y, w, h] of [[140, 202, 26, 24], [176, 200, 22, 24]]) {
    g.fillRect(x, y, w, h); g.strokeRect(x, y, w, h);
    g.beginPath(); g.moveTo(x, y + 7); g.lineTo(x + w, y + 7); g.stroke(); // klapka kieszeni
  }
  g.fillStyle = "#2c3420"; g.fillRect(100, 228, 130, 12);
  // szew na barku i zapiecie na srodku
  g.beginPath(); g.moveTo(112, 176); g.quadraticCurveTo(126, 160, 150, 154); g.stroke();
  g.beginPath(); g.moveTo(189, 184); g.quadraticCurveTo(170, 210, 172, 238); g.stroke();
  // naszywka
  g.fillStyle = "#e8e8e8"; g.fillRect(142, 186, 22, 9); g.strokeRect(142, 186, 22, 9);
  g.restore();
  g.lineWidth = 5; g.strokeStyle = "#000"; g.stroke(body);
  return (vestCanvas = c);
}

// ikonka do zebrania: ta sama kamizelka wycieta z ukladu sprite'a, wysrodkowana
function drawVestIcon(x, y, scale) {
  const b = VEST_BOX;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);
  ctx.drawImage(vestImage(), b.x, b.y, b.w, b.h, -b.w / 2, -b.h / 2, b.w, b.h);
  ctx.restore();
}

function label(text, x, y, size = 24, align = "left") {
  ctx.font = `${size}px Verdana, Geneva, sans-serif`;
  ctx.textAlign = align;
  ctx.textBaseline = "top";
  ctx.fillStyle = "#000";
  ctx.fillText(text, x, y);
}

function draw() {
  ctx.setTransform(canvas.width / W, 0, 0, canvas.height / H, 0, 0);

  if (state === "over") {
    // GameOver.tscn: tlo widok2 przesuniete i przeskalowane, napis nad srodkiem
    const bg = img.widok2;
    ctx.drawImage(bg, 516.748 - 1029.9 / 2, 292.396 - 626.2 / 2, 1029.9, 626.2);
    drawSprite(gameOverImage(), 506.67, 243.42, 5 * 0.255456, 5 * 0.276081);
    ctx.fillStyle = "rgba(255,255,255,.7)";
    ctx.fillRect(0, 455, W, 100);
    label("Your time: " + finalTime, W / 2, 465, 36, "center");
    label(matchMedia("(pointer: coarse)").matches ? "Dotknij, aby zagrać ponownie" : "Spacja / krzyżyk na padzie: jeszcze raz", W / 2, 517, 22, "center");
    return;
  }

  ctx.drawImage(img.widok2, 0, 0, W, H);
  const frame = Math.floor(animTime * ANIM_FPS) % 2;
  for (const s of seicentos) drawSprite(frame ? img.seicento_duze : img.seicento_male, s.x, s.y, s.scale);
  for (const s of sprays) drawSprite(img.dezodorant, s.x, s.y, s.scale, s.scale, s.rot);
  for (const g of gases) drawSprite(img.psikpsik, g.x, g.y, g.scale);
  for (const v of vests) {
    const bob = Math.sin(animTime * 4 + v.phase) * 6;
    ctx.save();
    ctx.shadowColor = "rgba(255,230,80,.9)"; ctx.shadowBlur = 18 + Math.sin(animTime * 8) * 8;
    drawVestIcon(v.x, v.y + bob, 0.75);
    ctx.restore();
  }
  drawSprite(frame ? img.szerszen3 : img.szerszen4, hornet.x, hornet.y, hornet.scale);
  // w ostatnich 2 s kamizelka miga, zeby bylo widac, ze zaraz zniknie
  if (armorTime > 0 && (armorTime > 2 || Math.floor(armorTime * 8) % 2 === 0)) {
    drawSprite(vestImage(), hornet.x, hornet.y, hornet.scale);
  }

  label("Your time: " + Math.ceil(timer), 16, 12);
  if (armorTime > 0) {
    ctx.fillStyle = "rgba(255,255,255,.7)"; ctx.fillRect(16, 46, 204, 22);
    ctx.fillStyle = "#56633b"; ctx.fillRect(18, 48, 200 * armorTime / VEST_DURATION, 18);
    ctx.strokeStyle = "#000"; ctx.lineWidth = 2; ctx.strokeRect(16, 46, 204, 22);
    label("Kamizelka: " + Math.ceil(armorTime) + " s", 228, 46, 18);
  }

  if (touch.id !== null) {
    ctx.strokeStyle = "rgba(0,0,0,.35)"; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(touch.sx, touch.sy, 80, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = "rgba(0,0,0,.25)";
    const tx = touch.x - touch.sx, ty = touch.y - touch.sy, len = Math.hypot(tx, ty), k = len > 80 ? 80 / len : 1;
    ctx.beginPath(); ctx.arc(touch.sx + tx * k, touch.sy + ty * k, 30, 0, Math.PI * 2); ctx.fill();
  }

  if (paused) {
    ctx.fillStyle = "rgba(255,255,255,.6)";
    ctx.fillRect(0, 0, W, H);
    label("PAUZA", W / 2, 240, 64, "center");
    label("Esc / kółko na padzie / klik, aby wrócić", W / 2, 330, 22, "center");
  }
}

// ---------- skalowanie i petla ----------
function resize() {
  const scale = Math.min(innerWidth / W, innerHeight / H);
  const cssW = Math.floor(W * scale), cssH = Math.floor(H * scale);
  canvas.style.width = cssW + "px";
  canvas.style.height = cssH + "px";
  const dpr = Math.min(devicePixelRatio || 1, 2);
  canvas.width = Math.round(cssW * dpr);
  canvas.height = Math.round(cssH * dpr);
  ctx.imageSmoothingQuality = "high";
}
addEventListener("resize", resize);

let last = 0, acc = 0;
function loop(t) {
  acc += Math.min(0.25, (t - last) / 1000 || 0);
  last = t;
  while (acc >= STEP) { update(STEP); acc -= STEP; }
  draw();
  requestAnimationFrame(loop);
}

resize();
loadAssets().then(() => {
  document.getElementById("loading").remove();
  newGame();
  requestAnimationFrame(t => { last = t; loop(t); });
}).catch(err => {
  document.getElementById("loading").textContent = err.message +
    " (jesli otwierasz plik bezposrednio, uruchom lokalny serwer: python3 -m http.server)";
});
