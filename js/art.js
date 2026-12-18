// Procedural stand-ins for photographs, drawn on canvas at the photo's real aspect ratio.
// Replace each with an uploaded image in Studio; these exist so the layout can be judged.
function rng(seed) {
  let a = seed >>> 0;
  return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}
const hsl = (h, s, l, a = 1) => `hsla(${((h % 360) + 360) % 360},${s}%,${l}%,${a})`;
const lin = (g, x0, y0, x1, y1, stops) => { const gr = g.createLinearGradient(x0, y0, x1, y1); stops.forEach(([o, c]) => gr.addColorStop(o, c)); return gr; };
const rad = (g, x, y, r0, r1, stops) => { const gr = g.createRadialGradient(x, y, r0, x, y, r1); stops.forEach(([o, c]) => gr.addColorStop(o, c)); return gr; };

function sun(g, W, H, x, y, r, hue) {
  g.fillStyle = rad(g, x, y, 0, r * 7, [[0, hsl(hue, 90, 85, .9)], [.15, hsl(hue, 85, 70, .45)], [1, hsl(hue, 80, 60, 0)]]); g.fillRect(0, 0, W, H);
  g.fillStyle = hsl(hue + 5, 95, 92); g.beginPath(); g.arc(x, y, r, 0, 7); g.fill();
}
function hills(g, W, H, R, hue, layers, top, amp) {
  for (let i = 0; i < layers; i++) {
    const t = i / (layers - 1 || 1), base = H * (top + (1 - top) * (0.1 + 0.85 * t)), p1 = R() * 6, p2 = R() * 6, f1 = 1.2 + R() * 1.6, f2 = 3 + R() * 3;
    g.fillStyle = hsl(hue + t * 14, 22 - t * 6, 70 - t * 52 + R() * 3); g.beginPath(); g.moveTo(0, H);
    for (let x = 0; x <= W; x += 6) { const u = x / W; g.lineTo(x, base - amp * H * (Math.sin(u * f1 * 6.28 + p1) * 0.6 + Math.sin(u * f2 * 6.28 + p2) * 0.25) * (1 - t * 0.4)); }
    g.lineTo(W, H); g.fill();
  }
}
function heron(g, x, y, s, col) {
  g.strokeStyle = col; g.fillStyle = col; g.lineCap = 'round'; g.lineWidth = Math.max(1.5, s * 0.02);
  g.beginPath(); g.moveTo(x - s * .02, y); g.lineTo(x - s * .03, y + s * .34); g.moveTo(x + s * .03, y); g.lineTo(x + s * .035, y + s * .34); g.stroke();
  g.beginPath(); g.ellipse(x, y - s * .02, s * .1, s * .06, -.2, 0, 7); g.fill();
  g.lineWidth = s * .028; g.beginPath(); g.moveTo(x + s * .07, y - s * .05); g.bezierCurveTo(x + s * .17, y - s * .16, x + s * .06, y - s * .22, x + s * .12, y - s * .34); g.stroke();
  g.lineWidth = s * .018; g.beginPath(); g.moveTo(x + s * .12, y - s * .34); g.lineTo(x + s * .24, y - s * .32); g.stroke();
}
function bird(g, x, y, s, col) {
  g.strokeStyle = col; g.fillStyle = col; g.lineCap = 'round'; g.lineWidth = s * .035;
  g.beginPath(); g.moveTo(x - s * .5, y - s * .06); g.quadraticCurveTo(x - s * .22, y - s * .26, x, y); g.quadraticCurveTo(x + s * .22, y - s * .26, x + s * .5, y - s * .06); g.stroke();
  g.beginPath(); g.ellipse(x, y + s * .01, s * .05, s * .02, 0, 0, 7); g.fill();
}
function person(g, x, y, s, skin, cloth) {
  g.fillStyle = cloth; g.beginPath(); g.ellipse(x, y + s * .62, s * .5, s * .38, 0, Math.PI, 0); g.lineTo(x + s * .5, y + s * 1.2); g.lineTo(x - s * .5, y + s * 1.2); g.fill();
  g.fillStyle = skin; g.fillRect(x - s * .075, y + s * .22, s * .15, s * .16);
  g.beginPath(); g.ellipse(x, y, s * .17, s * .22, 0, 0, 7); g.fill();
}

const GEN = {
  mist(g, W, H, R, hue, a) {
    g.fillStyle = lin(g, 0, 0, 0, H, [[0, hsl(hue + 160, 28, 62)], [.55, hsl(hue, 60, 78)], [1, hsl(hue, 45, 60)]]); g.fillRect(0, 0, W, H);
    sun(g, W, H, W * (.25 + R() * .4), H * (.3 + R() * .08), Math.min(W, H) * .05, hue);
    hills(g, W, H, R, hue + 190, 4, .42, .06);
    g.fillStyle = lin(g, 0, H * .72, 0, H, [[0, hsl(hue, 40, 70, .0)], [1, hsl(hue, 30, 30, .55)]]); g.fillRect(0, H * .72, W, H * .28);
    const dark = hsl(hue + 200, 25, 14);
    if (a.fig === 'heron') heron(g, W * .68, H * .62, Math.min(W, H) * .62, dark);
    if (a.fig === 'bird') bird(g, W * (.35 + R() * .3), H * (.32 + R() * .12), Math.min(W, H) * .5, dark);
  },
  ridge(g, W, H, R, hue, a) {
    g.fillStyle = lin(g, 0, 0, 0, H, [[0, hsl(hue, 35, 45)], [.6, hsl(hue - 160, 55, 74)], [1, hsl(hue - 170, 50, 62)]]); g.fillRect(0, 0, W, H);
    sun(g, W, H, W * (.7 - R() * .4), H * .5, Math.min(W, H) * .035, hue - 165);
    hills(g, W, H, R, hue - 150, 5, .45, .09);
    g.fillStyle = hsl(hue, 20, 10);
    for (let i = 0; i < 9; i++) { const x = W * (.12 + R() * .76), y = H * (.58 + R() * .07), s = Math.min(W, H) * (.015 + R() * .012); g.beginPath(); g.ellipse(x, y, s * 1.6, s, 0, 0, 7); g.fill(); g.fillRect(x + s * .8, y - s * 1.2, s * .5, s * 1.4); }
  },
  window(g, W, H, R, hue) {
    g.fillStyle = lin(g, 0, 0, W, 0, [[0, hsl(hue + 10, 12, 16)], [1, hsl(hue, 14, 10)]]); g.fillRect(0, 0, W, H);
    const x0 = W * .06, x1 = W * .42;
    g.fillStyle = lin(g, x0, 0, x1, H, [[0, hsl(hue + 175, 30, 88, .85)], [1, hsl(hue + 175, 30, 70, .35)]]);
    g.beginPath(); g.moveTo(x0, H * .08); g.lineTo(x1, H * .02); g.lineTo(x1 + W * .08, H * .72); g.lineTo(x0 + W * .02, H * .78); g.fill();
    g.strokeStyle = hsl(hue, 14, 12); g.lineWidth = Math.max(3, W * .008); g.beginPath(); g.moveTo((x0 + x1) / 2, H * .04); g.lineTo((x0 + x1) / 2 + W * .04, H * .75); g.moveTo(x0, H * .42); g.lineTo(x1 + W * .04, H * .38); g.stroke();
    const s = Math.min(W, H) * .42; person(g, W * .62, H * .38, s, hsl(hue, 45, 58), hsl(hue + 200, 14, 22));
    g.fillStyle = rad(g, W * .5, H * .36, 0, s * 1.3, [[0, hsl(hue + 175, 30, 85, .22)], [1, hsl(hue, 20, 20, 0)]]); g.fillRect(0, 0, W, H);
  },
  studio(g, W, H, R, hue) {
    g.fillStyle = rad(g, W * .5, H * .4, 0, Math.max(W, H) * .75, [[0, hsl(hue, 30, 52)], [1, hsl(hue, 30, 10)]]); g.fillRect(0, 0, W, H);
    const s = Math.min(W, H) * .5; person(g, W * .5, H * .34, s, hsl(hue + 8, 42, 50), hsl(hue + 180, 12, 15));
    g.fillStyle = lin(g, W * .35, 0, W * .65, 0, [[0, hsl(hue, 70, 80, .0)], [.5, hsl(hue, 70, 80, .0)], [1, hsl(hue + 20, 80, 85, .45)]]); g.fillRect(W * .5, H * .12, W * .22, H * .6);
  },
  gobo(g, W, H, R, hue) {
    g.fillStyle = lin(g, 0, 0, W, H, [[0, hsl(hue, 55, 70)], [1, hsl(hue + 14, 50, 52)]]); g.fillRect(0, 0, W, H);
    g.save(); g.fillStyle = hsl(hue + 8, 45, 22, .72); const gap = W * .13, bar = W * .06;
    for (let x = -H; x < W + H; x += gap) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x + bar, 0); g.lineTo(x + bar - H * .5, H); g.lineTo(x - H * .5, H); g.fill(); }
    g.restore();
    const s = Math.min(W, H) * .4; person(g, W * .5, H * .36, s, hsl(hue, 40, 60), hsl(hue + 180, 20, 12));
    g.fillStyle = hsl(hue, 30, 8, .25); g.fillRect(0, H * .9, W, H * .1);
  },
  blocks(g, W, H, R, hue) {
    g.fillStyle = hsl(hue, 45, 80); g.fillRect(0, 0, W, H);
    g.fillStyle = hsl(hue + 180, 50, 38); g.fillRect(W * .55, 0, W * .45, H * .7);
    g.fillStyle = hsl(hue + 25, 70, 60); g.fillRect(0, H * .62, W, H * .38);
    sun(g, W, H, W * .3, H * .3, Math.min(W, H) * .09, hue + 20);
    g.fillStyle = hsl(hue + 180, 40, 10, .55); g.beginPath(); g.moveTo(W * .2, H); g.lineTo(W * .4, H * .62); g.lineTo(W * .62, H * .62); g.lineTo(W * .5, H); g.fill();
    person(g, W * .36, H * .42, Math.min(W, H) * .36, hsl(hue, 40, 55), hsl(hue + 190, 25, 14));
  },
  edge(g, W, H, R, hue) {
    g.fillStyle = lin(g, 0, 0, 0, H, [[0, hsl(hue, 12, 6)], [1, hsl(hue, 18, 14)]]); g.fillRect(0, 0, W, H);
    const bw = W * .26, bx = W / 2 - bw / 2, by = H * .26, bh = H * .52, nw = bw * .34, nx = W / 2 - nw / 2;
    g.fillStyle = hsl(hue, 70, 18); g.beginPath(); g.roundRect(bx, by + H * .1, bw, bh - H * .1, bw * .12); g.fill(); g.beginPath(); g.roundRect(nx, by - H * .02, nw, H * .16, 6); g.fill();
    g.fillStyle = hsl(hue, 80, 55, .55); g.fillRect(bx + bw * .15, by + H * .22, bw * .7, bh * .3);
    g.fillStyle = hsl(hue, 90, 92, .85); g.fillRect(bx + 2, by + H * .12, bw * .07, bh * .8); g.fillRect(bx + bw * .93 - 2, by + H * .12, bw * .05, bh * .8); g.fillRect(nx + 1, by, nw * .12, H * .13);
    g.fillStyle = lin(g, 0, by + bh, 0, H, [[0, hsl(hue, 70, 30, .35)], [1, hsl(hue, 20, 10, 0)]]); g.fillRect(bx, by + bh, bw, H - by - bh);
    g.fillStyle = hsl(hue, 30, 30, .5); g.fillRect(0, by + bh, W, 2);
  },
  still(g, W, H, R, hue) {
    g.fillStyle = lin(g, 0, 0, 0, H, [[0, hsl(hue, 10, 88)], [.62, hsl(hue, 14, 78)], [.62, hsl(hue, 14, 66)], [1, hsl(hue, 18, 52)]]); g.fillRect(0, 0, W, H);
    const items = [[.3, .18, .34], [.5, .22, .46], [.7, .14, .28]], gy = H * .8;
    for (const [cx, w, hh] of items) {
      const x = W * cx, bw = W * w, top = gy - H * hh;
      g.fillStyle = hsl(hue, 26, 20, .22); g.beginPath(); g.ellipse(x + bw * .35, gy + H * .01, bw * .7, H * .02, 0, 0, 7); g.fill();
      g.fillStyle = lin(g, x - bw / 2, 0, x + bw / 2, 0, [[0, hsl(hue, 30, 72)], [.45, hsl(hue, 30, 92)], [1, hsl(hue, 34, 38)]]); g.beginPath(); g.roundRect(x - bw / 2, top, bw, gy - top, bw * .18); g.fill();
      g.fillStyle = hsl(hue, 30, 94); g.beginPath(); g.ellipse(x, top + 2, bw / 2, bw * .1, 0, 0, 7); g.fill();
    }
  }
};

function grain(g, W, H, R) {
  const n = Math.min(14000, Math.round(W * H / 40));
  for (let i = 0; i < n; i++) { g.fillStyle = R() > .5 ? 'rgba(255,255,255,.045)' : 'rgba(0,0,0,.06)'; g.fillRect(R() * W, R() * H, 1.4, 1.4); }
  g.fillStyle = rad(g, W / 2, H / 2, Math.min(W, H) * .4, Math.max(W, H) * .8, [[0, 'rgba(0,0,0,0)'], [1, 'rgba(0,0,0,.28)']]); g.fillRect(0, 0, W, H);
}

export function drawArt(cv, art, ratio, long = 640) {
  const r = ratio > 0 ? ratio : 1.5;
  const W = r >= 1 ? long : Math.round(long * r), H = r >= 1 ? Math.round(long / r) : long;
  cv.width = W; cv.height = H;
  const g = cv.getContext('2d'), a = art || { kind: 'mist', seed: 1, hue: 30 }, R = rng(a.seed || 1);
  try { (GEN[a.kind] || GEN.mist)(g, W, H, R, a.hue ?? 30, a); grain(g, W, H, R); } catch { g.fillStyle = '#444'; g.fillRect(0, 0, W, H); }
}
