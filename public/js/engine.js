// Pure planning logic for the four assistant modes. No DOM, no storage, no network:
// every function takes plain objects and returns { ...result, markdown, data }.
import { esc, pad2, ratioLabel, money, today, daysUntil, addDaysISO, longDate, slug } from './util.js';

export const DEFAULTS = {
  plan: { type: 'portrait', date: '', call: '09:00', location: '', brief: '', setup: 'flash', light: 'overcast', scheme: 'auto', gobo: 'none', focal: 85, aperture: '', action: 'perched', crew: 'Photographer, 1 assistant' },
  gear: { body: '', lens: '', tc: '0', subject: 'bird', light: 'daylight', crop: 100, tripod: false },
  cull: { tone: 'plain', keywords: 6, useLocation: true },
  quote: { name: '', email: '', date: '', type: 'portrait', hours: 2, images: 20, usage: 'web', travel: 'local', notes: '', inquiryId: '' }
};
export const withDefaults = (mode, inp) => ({ ...DEFAULTS[mode], ...(inp || {}) });

// ---------- exposure helpers ----------
const SHUT = [1 / 8000, 1 / 6400, 1 / 5000, 1 / 4000, 1 / 3200, 1 / 2500, 1 / 2000, 1 / 1600, 1 / 1250, 1 / 1000, 1 / 800, 1 / 640, 1 / 500, 1 / 400, 1 / 320, 1 / 250, 1 / 200, 1 / 160, 1 / 125, 1 / 100, 1 / 80, 1 / 60, 1 / 50, 1 / 40, 1 / 30, 1 / 25, 1 / 20, 1 / 15, 1 / 10, 1 / 8, 1 / 6, 1 / 5, 1 / 4];
const ISOS = [50, 64, 80, 100, 125, 160, 200, 250, 320, 400, 500, 640, 800, 1000, 1250, 1600, 2000, 2500, 3200, 4000, 5000, 6400, 8000, 10000, 12800, 16000, 20000, 25600, 51200];
const snapShutter = t => SHUT.reduce((b, x) => Math.abs(Math.log2(x / t)) < Math.abs(Math.log2(b / t)) ? x : b);
export const fmtShutter = t => '1/' + Math.round(1 / t) + ' s';
const fmtF = n => 'f/' + (Math.round(n * 10) / 10);
const parseShutter = s => { const m = String(s || '').match(/^1\/(\d+(\.\d+)?)/); return m ? 1 / +m[1] : (+s > 0 ? +s : null); };

export const LIGHTS = {
  sun: { label: 'Direct sun', ev: 15, wb: 5500 }, hazy: { label: 'Hazy sun', ev: 14, wb: 5800 }, golden: { label: 'Golden hour', ev: 12.5, wb: 5000 },
  overcast: { label: 'Overcast', ev: 12.5, wb: 6500 }, shade: { label: 'Open shade', ev: 11.5, wb: 7500 }, window: { label: 'Window light indoors', ev: 8, wb: 6200 }, dim: { label: 'Dim interior, tungsten', ev: 5, wb: 3200 }
};
export const TYPES = { portrait: 'Portrait', wildlife: 'Wildlife', editorial: 'Editorial', commercial: 'Commercial' };
const ACTION_T = { perched: 1 / 1000, walking: 1 / 1250, flight: 1 / 3200, fast: 1 / 4000 };

function cameraSettings(inp) {
  const L = LIGHTS[inp.light] || LIGHTS.overcast, type = inp.type, focal = +inp.focal || 85, rows = [], warn = [];
  const flash = type !== 'wildlife' && (inp.setup === 'flash' || inp.setup === 'mixed');
  const defN = { portrait: flash ? 5.6 : 2.8, editorial: flash ? 8 : 4, commercial: 11, wildlife: 6.3 }[type] || 5.6;
  const N = +inp.aperture > 0 ? +inp.aperture : defN;
  let t, iso, wb, wbWhy, nWhy;
  if (flash) {
    t = inp.setup === 'mixed' && L.ev >= 13 ? 1 / 200 : 1 / 160; iso = 100;
    const under = Math.log2(N * N / t) - L.ev;
    nWhy = 'Sets flash exposure. Change aperture to match flash power, not to change the ambient.';
    wb = 5500; wbWhy = 'Flash is near 5500K. Set Kelvin, not auto, so frames match.';
    const sh = 'Locked near sync speed. It controls ambient only.' + (inp.setup === 'mixed' ? ` At ${fmtF(N)} the ambient sits about ${under.toFixed(1)} stops ${under >= 0 ? 'under' : 'over'} a correct exposure.` : ` Ambient is effectively off (${under.toFixed(1)} stops under).`);
    rows.push({ param: 'Aperture', value: fmtF(N), why: nWhy }, { param: 'Shutter', value: fmtShutter(snapShutter(t)), why: sh }, { param: 'ISO', value: '100', why: 'Base ISO. Raise flash power before raising ISO.' });
    if (inp.setup === 'mixed' && under < 1) warn.push('Ambient is within a stop of the flash exposure, so expect double shadows. Shorten the shutter with high-speed sync or stop down.');
    if (t > 1 / (focal * 1.5) && inp.setup === 'mixed') warn.push('Shutter is slower than the hand-held minimum for this focal length; rely on the flash pulse to freeze motion.');
  } else {
    let tMin;
    if (type === 'wildlife') tMin = ACTION_T[inp.action] || 1 / 1000;
    else if (type === 'commercial') tMin = 1 / 15;
    else tMin = Math.min(1 / 200, 1 / (focal * 1.5));
    const tAt = i => N * N * 100 / (Math.pow(2, L.ev) * i);
    iso = ISOS.find(i => tAt(i) <= tMin) || ISOS[ISOS.length - 1];
    t = snapShutter(tAt(iso));
    nWhy = type === 'wildlife' ? 'Near the lens’s widest setting for light and subject separation.' : 'Chosen for depth of field. Open up for separation, close down for sharper edges.';
    wb = L.wb; wbWhy = (inp.light === 'dim' ? 'Tungsten bulbs run near 3200K; set Kelvin, not auto.' : inp.light === 'golden' ? 'Slightly under the true colour temperature keeps the warm cast.' : 'Typical for this light. Use a grey card for exact skin tones.');
    rows.push({ param: 'Aperture', value: fmtF(N), why: nWhy }, { param: 'Shutter', value: fmtShutter(t), why: type === 'wildlife' ? `Fast enough for a ${inp.action} subject at ${focal} mm.` : 'Fast enough to hold sharp at this focal length and for small movements.' }, { param: 'ISO', value: String(iso), why: `Solved from ${L.label.toLowerCase()} (about EV ${L.ev} at ISO 100).` });
    if (iso >= 6400) warn.push(`ISO ${iso} is high. Open the aperture, accept a slower shutter, or add light.`);
    if (iso > 51200 || tAt(iso) > tMin * 1.6) warn.push('This light cannot reach a safe shutter even at the highest ISO. Add light or change the plan.');
  }
  rows.push({ param: 'White balance', value: wb + 'K', why: wbWhy });
  if (N >= 16) warn.push('Apertures from f/16 on lose sharpness to diffraction on high-resolution sensors.');
  if (!flash && t > 1 / (focal * 1.5) && type !== 'commercial') warn.push('Shutter is slower than 1/(1.5 × focal length). Use stabilisation, a support, or a faster shutter.');
  return { rows, warn };
}

// ---------- lighting schemes ----------
const SCHEMES = {
  'softkey-rim': { name: 'Soft key with rim', lights: [
    { id: 'A', role: 'Key', mod: '120 cm octabox, grid optional', ang: 45, dist: 1.3, power: 'Start at 1/8', note: 'Feather the edge past the subject so the light falls off softly.' },
    { id: 'B', role: 'Rim', mod: '30 × 140 cm strip, gridded', ang: -135, dist: 1.8, power: 'Start at 1/16', note: 'Skims hair and shoulder. Flag it so it cannot reach the lens.' }] },
  rembrandt: { name: 'Rembrandt with fill', lights: [
    { id: 'A', role: 'Key', mod: '60 cm gridded softbox, raised', ang: 45, dist: 1.5, power: 'Start at 1/8', note: 'Raise until a triangle of light sits under the shadow-side eye.' },
    { id: 'B', role: 'Fill', mod: 'Umbrella, bounced', ang: -90, dist: 2.5, power: 'Two stops under the key', note: 'Keeps the shadow side open without flattening the key.' }] },
  'hard-edge': { name: 'Hard edge with kicker', lights: [
    { id: 'A', role: 'Key', mod: 'Standard reflector with 20° grid', ang: 60, dist: 2, power: 'Start at 1/4', note: 'Small source, long throw: hard, directional shadows.', gobo: true },
    { id: 'B', role: 'Background kicker', mod: 'Bare head, colour gel', ang: 180, dist: 1.5, power: 'Start at 1/16', note: 'Aim at the wall behind the subject, not at the lens.' }] },
  clamshell: { name: 'Clamshell beauty', lights: [
    { id: 'A', role: 'Key', mod: 'Beauty dish with sock, above lens', ang: 0, dist: 1.3, power: 'Start at 1/8', note: 'Centred above the camera axis for symmetrical shadows under nose and chin.' },
    { id: 'B', role: 'Fill', mod: 'Silver reflector or low strip', ang: 0, dist: 0.7, power: 'One stop under the key', note: 'Held low and close. Lifts the jaw and neck and adds a catchlight below.' }] },
  'tabletop-edge': { name: 'Edge light, tabletop', lights: [
    { id: 'A', role: 'Left edge', mod: '30 × 140 cm strip', ang: 100, dist: 0.8, power: 'Start at 1/8', note: 'Slightly behind the product so a thin bright line traces the shape.' },
    { id: 'B', role: 'Right edge', mod: '30 × 140 cm strip', ang: -100, dist: 0.8, power: 'Match A', note: 'Moving it forward widens the highlight. Black flags keep the room out of the glass.' }] },
  'window-card': { name: 'Window with bounce card', lights: [
    { id: 'A', role: 'Key (window)', mod: 'Window, diffused or bare', ang: 60, dist: 1.6, power: 'Meter it', note: 'Close the curtains halfway to narrow the source and add contrast.', natural: true },
    { id: 'B', role: 'Fill (card)', mod: 'White foam board', ang: -60, dist: 1, power: 'Passive', note: 'Move it nearer for more fill, farther for more shape.', natural: true }] },
  'golden-side': { name: 'Low side sun with fill', lights: [
    { id: 'A', role: 'Sun', mod: 'Low sun, side-lit', ang: 60, dist: 99, power: 'Ambient', note: 'Shoot with the sun about 60° off the lens axis for modelling. Directly behind gives rim only.', sun: true },
    { id: 'B', role: 'Fill (optional)', mod: 'Reflector or fill flash', ang: -20, dist: 1.2, power: 'Fill flash about 1.7 stops under ambient', note: 'Only useful at close range; at long range use shadow recovery.', natural: true }] }
};
const AUTO_SCHEME = { portrait: 'softkey-rim', editorial: 'hard-edge', commercial: 'tabletop-edge', wildlife: 'golden-side' };
export const SCHEME_OPTIONS = Object.entries(SCHEMES).map(([k, v]) => [k, v.name]);

const GOBO = {
  none: 'No gobo. Grid or flag the lights so spill does not reach the background; add pattern later in post only if the brief allows it.',
  slats: 'Slat or blind gobo. About 4 cm slats with a 5 cm gap. Closer to the subject gives crisp bars and a small pattern. Closer to the light gives softer, larger, more diffuse bars. Tilt it until the bars run level on the wall.',
  foliage: 'Foliage gobo. Hold branches or a leaf cutter just outside the frame, between the light and the subject. Use a bare or gridded small source for defined leaf edges. Check the shadow does not land on the eyes unless intended.',
  flag: 'Flag or cutter. Use black foam board to carve a clean shadow edge. Move it toward the light to feather the edge, toward the subject to sharpen it.',
  window: 'Window-frame gobo. Cut mullions from foam board and place it in front of a small, distant source to imitate sun through a window. Set white balance to daylight.'
};
export const GOBO_OPTIONS = Object.entries({ none: 'None', slats: 'Slats or blinds', foliage: 'Foliage', flag: 'Flag or cutter', window: 'Window frame' });

function diagram(sc, gobo) {
  const W = 320, H = 250, sx = 160, sy = 100, K = 48, cls = n => `class="${n}"`;
  let s = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Top view of the lighting setup: subject at centre, camera at the bottom, ${sc.lights.length} lights.">`;
  s += `<circle ${cls('d-ring')} cx="${sx}" cy="${sy}" r="${K}"/><circle ${cls('d-ring')} cx="${sx}" cy="${sy}" r="${K * 2}"/>`;
  s += `<text ${cls('d-t')} x="${sx + 4}" y="${sy - K - 3}">1 m</text><text ${cls('d-t')} x="${sx + 4}" y="${sy - K * 2 - 3}">2 m</text>`;
  s += `<path ${cls('d-fov')} d="M${sx} 222 L${sx - 38} ${sy + 6} M${sx} 222 L${sx + 38} ${sy + 6}"/>`;
  s += `<g ${cls('d-cam')}><rect x="${sx - 12}" y="222" width="24" height="15" rx="3"/><circle cx="${sx}" cy="222" r="5"/></g><text ${cls('d-t')} x="${sx + 18}" y="236">Camera</text>`;
  s += `<g ${cls('d-subj')}><circle cx="${sx}" cy="${sy}" r="10"/><path d="M${sx - 3} ${sy + 9} L${sx} ${sy + 15} L${sx + 3} ${sy + 9}"/></g><text ${cls('d-t')} x="${sx + 14}" y="${sy + 4}">Subject</text>`;
  sc.lights.forEach((l, i) => {
    const a = l.ang * Math.PI / 180, r = Math.min(l.dist * K, 112);
    let x = sx - Math.sin(a) * r, y = sy + Math.cos(a) * r;
    if (Math.abs(l.ang) < 8 && i) { x += 22; }
    x = Math.max(16, Math.min(W - 16, x)); y = Math.max(16, Math.min(206, y));
    const dx = sx - x, dy = sy - y, len = Math.hypot(dx, dy) || 1, ux = dx / len, uy = dy / len, deg = Math.atan2(dy, dx) * 180 / Math.PI;
    s += `<line ${cls('d-beam')} x1="${x.toFixed(1)}" y1="${y.toFixed(1)}" x2="${(sx - ux * 12).toFixed(1)}" y2="${(sy - uy * 12).toFixed(1)}"/>`;
    s += l.sun ? `<g ${cls('d-sun')}><circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="9"/></g>` : `<g ${cls('d-light' + (l.natural ? ' nat' : ''))} transform="translate(${x.toFixed(1)} ${y.toFixed(1)}) rotate(${deg.toFixed(1)})"><rect x="-4" y="-14" width="8" height="28" rx="2"/></g>`;
    s += `<text ${cls('d-id')} x="${(x - ux * 22).toFixed(1)}" y="${(y - uy * 22 + 4).toFixed(1)}" text-anchor="middle">${esc(l.id)}</text>`;
    if (l.gobo && gobo !== 'none') {
      const gx = sx - ux * len * 0.38, gy = sy - uy * len * 0.38 + 0, px = -uy, py = ux;
      s += `<line ${cls('d-gobo')} x1="${(gx - px * 16).toFixed(1)}" y1="${(gy - py * 16).toFixed(1)}" x2="${(gx + px * 16).toFixed(1)}" y2="${(gy + py * 16).toFixed(1)}"/><text ${cls('d-t')} x="${(gx + px * 20).toFixed(1)}" y="${(gy + py * 20 + 3).toFixed(1)}">gobo</text>`;
    }
  });
  return s + '</svg>';
}

const SHOTS = {
  portrait: ['Establishing frame: full length, setting visible', 'Waist up, eyes to camera, neutral expression', 'Head and shoulders, three-quarter turn', 'Candid between takes: laughing, adjusting, looking away', 'Detail: hands, jewellery or a prop', 'Hero look in both vertical and horizontal', 'Hero look with the key turned off and rim only'],
  wildlife: ['Habitat frame: subject small in the landscape', 'Behaviour: feeding, preening or calling', 'Eye-level portrait with a catchlight', 'Action burst: pre-focus on the perch, shoot the take-off', 'Silhouette against sky or water at first light', 'Pair or group interaction', 'Backlit rim light on feather or fur', 'Slow-shutter pan at 1/60 to 1/125 for motion'],
  editorial: ['Wide: full look with the location legible', 'Three-quarter walking, mid-stride', 'Seated or leaning, hands visible', 'Tight: texture and accessories', 'Movement frame: fabric or hair with a fast shutter', 'Hard-shadow pattern frame using the gobo', 'One undirected closing frame'],
  commercial: ['Hero angle at three-quarters with the label legible', 'Straight-on, centred, for catalogue crops', 'Top-down flat lay', 'Macro detail: texture, edge or logo', 'Scale frame with a hand or prop', 'Soft lifestyle context', 'Clean cut-out plate on white (separate pass)']
};
const SCHEDULE = {
  portrait: [[0, 'Crew call, load-in, power check', 'Photographer, assistant'], [20, 'Build lights, meter A and B, test frames on a stand-in', 'Photographer'], [70, 'Subject arrives, brief and shot list review', 'Photographer, subject'], [85, 'Hair and makeup, if booked', 'Subject, MUA'], [120, 'Look 1: shoot block', 'All'], [165, 'Wardrobe change; reset to rim-only', 'All'], [180, 'Look 2: shoot block', 'All'], [225, 'Hero retakes and selects on screen', 'Photographer, client'], [250, 'Wrap, back up cards twice, gear check-in', 'Assistant']],
  wildlife: [[0, 'Arrive and approach quietly to the vantage point or hide', 'Photographer, guide'], [20, 'Check wind and sun azimuth; set support; test exposure on foreground', 'Photographer'], [40, 'First-light session: low side sun on resting subjects', 'Photographer'], [130, 'Light turns harsh; rest, swap batteries, back up cards', 'Photographer'], [180, 'Shade subjects or scout; first-pass cull', 'Photographer'], [360, 'Return to position; wind and light check', 'Photographer'], [390, 'Evening session: warm side light', 'Photographer'], [480, 'Pack out; second backup', 'Photographer']],
  editorial: [[0, 'Crew call and load-in', 'Photographer, assistant, stylist'], [30, 'Build set and gobo; meter; test on a stand-in', 'Photographer, assistant'], [75, 'Talent arrives; hair, makeup, first look', 'Talent, MUA, stylist'], [120, 'Look 1: wide and mid frames', 'All'], [180, 'Look 2: movement and detail', 'All'], [240, 'Lunch and ingest; review for art director', 'All'], [270, 'Look 3 and hard-shadow pattern frames', 'All'], [330, 'Wrap, backup, returns', 'Assistant, stylist']],
  commercial: [[0, 'Crew call; unpack and prep product (lint, fingerprints, glue)', 'Photographer, assistant'], [30, 'Build set: surface, background, flags, cards', 'Photographer, assistant'], [75, 'Light and meter; tethered test with grey card', 'Photographer'], [105, 'Hero shots with client review on screen', 'Photographer, client'], [180, 'Secondary angles and details', 'Photographer'], [240, 'Context and scale frames', 'Photographer, stylist'], [285, 'Clean plates on white; focus brackets', 'Photographer'], [330, 'Wrap and backup', 'Assistant']]
};
const addMin = (hhmm, m) => { const [h, mm] = (hhmm || '09:00').split(':').map(Number), t = ((h * 60 + mm + m) % 1440 + 1440) % 1440; return pad2(Math.floor(t / 60)) + ':' + pad2(t % 60); };

export function planShoot(raw) {
  const inp = withDefaults('plan', raw), type = TYPES[inp.type] ? inp.type : 'portrait';
  const natural = type === 'wildlife' || inp.setup === 'natural';
  let schemeKey = inp.scheme === 'auto' ? AUTO_SCHEME[type] : inp.scheme;
  if (inp.scheme === 'auto' && natural && type !== 'wildlife') schemeKey = 'window-card';
  const sc = SCHEMES[schemeKey] || SCHEMES['softkey-rim'];
  const settings = cameraSettings({ ...inp, type });
  const gobo = GOBO[inp.gobo] ? inp.gobo : 'none';
  const schedule = SCHEDULE[type].map(([m, item, who]) => ({ time: addMin(inp.call, m), item, who }));
  const title = `${TYPES[type]} shoot plan${inp.date ? ', ' + inp.date : ''}`;
  const header = { type: TYPES[type], date: inp.date ? longDate(inp.date) : 'Date to be confirmed', call: inp.call, location: inp.location || 'Location to be confirmed', crew: inp.crew, brief: inp.brief || 'No brief entered' };
  const diag = diagram(sc, gobo);
  const md = [`# ${title}`, '', `- **Date:** ${header.date}`, `- **Call:** ${header.call}`, `- **Location:** ${header.location}`, `- **Crew:** ${header.crew}`, `- **Brief:** ${header.brief}`, '',
    '## Call sheet', '', '| Time | What | Who |', '| --- | --- | --- |', ...schedule.map(r => `| ${r.time} | ${r.item} | ${r.who} |`), '',
    '## Shot list', '', ...SHOTS[type].map((s, i) => `${i + 1}. ${s}`), '',
    `## Lighting: ${sc.name}`, '', ...sc.lights.map(l => `- **${l.id} ${l.role}:** ${l.mod}. ${l.dist >= 99 ? 'Natural source' : l.dist + ' m'} at ${Math.abs(l.ang)}°${l.ang > 0 ? ' camera-left' : l.ang < 0 ? ' camera-right' : ' on axis'}. Power: ${l.power}. ${l.note}`), '',
    `**Gobo and shadow notes:** ${GOBO[gobo]}`, '',
    `## Camera settings (${(LIGHTS[inp.light] || LIGHTS.overcast).label}${type !== 'wildlife' ? ', ' + (natural ? 'natural light' : inp.setup === 'mixed' ? 'flash with ambient' : 'studio flash') : ''})`, '', '| Setting | Value | Why |', '| --- | --- | --- |', ...settings.rows.map(r => `| ${r.param} | ${r.value} | ${r.why} |`), '',
    ...(settings.warn.length ? ['**Watch for:**', ...settings.warn.map(w => `- ${w}`), ''] : []),
    '_Settings are starting points from a metering rule of thumb. Confirm with your meter or a test frame._'].join('\n');
  const data = { header, schedule, shots: SHOTS[type], scheme: { key: schemeKey, name: sc.name, lights: sc.lights }, gobo: { kind: gobo, note: GOBO[gobo] }, camera: settings.rows, warnings: settings.warn };
  return { title, header, schedule, shots: SHOTS[type], scheme: sc, lights: sc.lights, gobo, goboNote: GOBO[gobo], diagram: diag, settings: settings.rows, warn: settings.warn, markdown: md, data };
}

// ---------- gear and crop check ----------
export const GEAR_SUBJECTS = { bird: 'Bird or animal, mid-tone', whitebird: 'White plumage, snow or surf', redsub: 'Red or orange subject (fox, flamingo, flowers)', person: 'Person', stage: 'Stage or performance', product: 'Product' };
export const GEAR_LIGHTS = { daylight: 'Daylight', golden: 'Sunrise or sunset', tungsten: 'Tungsten or candle', led: 'LED panels or signs', stage: 'Coloured stage LEDs' };

export function checkGear(raw, gear) {
  const inp = withDefaults('gear', raw), body = gear.find(g => g.id === inp.body && g.kind === 'body'), lens = gear.find(g => g.id === inp.lens && g.kind === 'lens');
  if (!body || !lens) return { incomplete: true, checks: [], markdown: 'Choose a camera body and a lens to run the check.', data: {} };
  const tc = inp.tc !== '0' ? gear.find(g => g.id === inp.tc && g.kind === 'tc') : null, f = tc ? tc.factor : 1, cropF = body.sensor === 'APS-C' ? 1.5 : 1;
  const checks = [], add = (status, title, detail) => checks.push({ status, title, detail });
  const mountOk = body.mount === lens.mount;
  add(mountOk ? 'ok' : 'fail', mountOk ? `Mount matches (${body.mount})` : `Mount mismatch: body ${body.mount}, lens ${lens.mount}`, mountOk ? 'Native pairing. Autofocus and stabilisation should work fully.' : 'This needs a mount adapter. Check that autofocus, aperture control and stabilisation survive the adapter before booking a shoot around it.');
  if (tc) {
    const ok = (lens.tc || []).includes(tc.factor);
    add(ok ? 'ok' : 'fail', ok ? `${tc.name} is listed for this lens` : `${tc.name} is not listed for this lens`, ok ? 'Confirm in the manufacturer’s compatibility list, since this comes from your gear list.' : 'Your gear list does not mark this lens as teleconverter compatible. Check the manufacturer before mounting; some lenses will not fit or will lose autofocus.');
  }
  const effTele = lens.apTele * f, effWide = lens.apWide * f, fmt = n => (Math.round(n * 10) / 10);
  add(effTele > body.afLimitF ? 'warn' : 'ok', `Widest aperture at the long end: f/${fmt(effTele)}${tc ? ` (f/${fmt(effWide)} at the short end)` : ''}`, effTele > body.afLimitF ? `This is beyond the f/${body.afLimitF} autofocus limit stored for ${body.name}. Expect slow or disabled autofocus in low contrast or low light. Edit the limit in Studio if your body supports more.` : `Within the f/${body.afLimitF} autofocus limit stored for ${body.name}.`);
  const effMax = lens.fMax * f, effMin = lens.fMin * f, eq = effMax * cropF;
  add('info', `Reach: ${Math.round(effMin)}${effMin !== effMax ? '–' + Math.round(effMax) : ''} mm${cropF > 1 ? `, ${Math.round(effMin * cropF)}–${Math.round(eq)} mm full-frame equivalent` : ''}`, cropF > 1 ? `${body.name} is APS-C, so the field of view is a 1.5× crop of the same lens on full frame.` : 'Full-frame sensor, no crop factor.');
  if (body.ibis && lens.oss) add('info', 'Body and lens both stabilise', 'Use the camera’s stabilisation coordination mode if it has one. Do not run a lens and body in independent modes unless the manual says it is supported.');
  else if (body.ibis) add('info', 'Body stabilisation only', 'The camera reads the focal length from the lens. Check a test frame to confirm the stored focal length is right.');
  else if (lens.oss) add('info', 'Lens stabilisation only', 'Benefit depends on the lens’s rating and drops as focal length grows.');
  else add('warn', 'No stabilisation', 'Use 1 / (1.5 × effective focal length) as the slowest hand-held shutter, or a support.');
  if (tc && (body.ibis || lens.oss)) add('warn', 'Teleconverter and stabilisation', 'Shake scales with focal length, so the stabilisation benefit is smaller than on the lens alone. With body stabilisation, check that the camera records the corrected focal length. If it does not, it under-corrects.');
  if (inp.tripod && (body.ibis || lens.oss)) add('warn', 'On a tripod', 'Switch stabilisation off on a rigid tripod unless the manual says it is tripod-aware. On a gimbal or monopod, leave it on.');
  const mpf = body.mp >= 60 ? 2 : body.mp >= 40 ? 1.5 : 1, tMov = 1 / (eq * mpf), tStill = 1 / Math.max(eq * mpf / Math.pow(2, body.ibis || lens.oss ? 3 : 0), 1);
  add('info', `Slowest hand-held shutter: ${fmtShutter(snapShutter(tMov))} for moving subjects`, `Rule of thumb 1 / (equivalent focal length${mpf > 1 ? ' × ' + mpf + ' for a ' + body.mp + ' MP sensor' : ''}). With stabilisation on a still subject you may gain up to 3 stops, about ${fmtShutter(snapShutter(tStill))}. Moving subjects get no help from stabilisation.`);
  const crop = Math.max(5, Math.min(100, +inp.crop || 100)), mp = body.mp * crop / 100, edge = Math.round(Math.sqrt(mp * 1e6 * 1.5));
  const out = mp >= 17.4 ? 'A3 at 300 ppi' : mp >= 8.7 ? 'A4 at 300 ppi' : mp >= 2 ? 'web and small prints only' : 'below web resolution';
  add(mp >= 8.7 ? 'ok' : 'warn', `After a ${crop}% crop: ${mp.toFixed(1)} MP, about ${edge.toLocaleString('en-US')} px on the long edge`, `Enough for ${out}.${crop < 100 ? ' Portfolio frames marked "crop locked" should be shot full frame, so a planned crop here conflicts with them.' : ''}`);
  // highlight and red-channel risk
  let score = 0; const s = inp.subject, l = inp.light;
  if (s === 'redsub') score += 2; if (s === 'whitebird') score += 2; if (s === 'stage') score += 1;
  if (l === 'golden') score += 1; if (l === 'tungsten') score += 2; if (l === 'led') score += 2; if (l === 'stage') score += 3;
  const risk = score >= 4 ? 'high' : score >= 2 ? 'medium' : 'low';
  const adv = [];
  if (['redsub', 'tungsten', 'stage', 'led', 'golden'].some(k => s === k || l === k) || risk !== 'low') adv.push('The red channel can clip before the brightness histogram shows a problem. Judge exposure on the RAW or per-channel histogram. The preview histogram reflects the JPEG rendering and looks safer than your RAW file.');
  if (s === 'whitebird') adv.push('White feathers, snow and surf lose detail first. Expose 1 to 1⅔ stops under the meter and set highlight warnings to your camera’s clipping threshold.');
  if (risk !== 'low') adv.push('Use spot or highlight-weighted metering on the brightest important area, and apply −⅓ to −1 stop of compensation.');
  if (['led', 'stage', 'tungsten'].includes(l)) adv.push('Set white balance in Kelvin or with a custom reading. Auto white balance drifts under LEDs and moves the clipping point from frame to frame.');
  if (['led', 'stage'].includes(l)) adv.push('LED sources can band with an electronic shutter. Test a burst, and switch to the mechanical shutter or the camera’s anti-flicker mode if you see stripes.');
  add(risk === 'high' ? 'fail' : risk === 'medium' ? 'warn' : 'ok', `Highlight and red-channel clipping risk: ${risk}`, adv.length ? adv.join(' ') : 'Ordinary light and a mid-tone subject. Standard highlight warnings are enough. Shoot RAW.');
  const verdict = checks.some(c => c.status === 'fail') ? 'Fix before the shoot' : checks.some(c => c.status === 'warn') ? 'Works, with caveats' : 'Ready to shoot';
  const md = [`# Gear and crop check`, '', `**${body.name}** with **${lens.name}**${tc ? ' and **' + tc.name + '**' : ''}`, `**Verdict:** ${verdict}`, '', ...checks.map(c => `- **${{ ok: 'OK', warn: 'Caution', fail: 'Problem', info: 'Note' }[c.status]}: ${c.title}.** ${c.detail}`), '', '_Compatibility and limits come from your own gear list. Confirm against the manufacturer’s documents._'].join('\n');
  return { checks, verdict, body, lens, tc, markdown: md, data: { verdict, body: body.name, lens: lens.name, teleconverter: tc ? tc.name : null, checks, effective: { focalMin: effMin, focalMax: effMax, equivalentMax: eq, apertureTele: effTele, croppedMP: +mp.toFixed(1) } } };
}

// ---------- culling and captioning ----------
const ORI = r => r > 1.05 ? 'horizontal' : r < 0.95 ? 'vertical' : 'square';
const trim = (s, n) => s.length <= n ? s : s.slice(0, n - 1).replace(/[\s,;:.]+\S*$/, '') + '…';
const exifLine = e => e && e.camera ? `${e.camera}, ${e.lens || ''} at ${e.focal || '?'} mm, f/${e.aperture || '?'}, ${e.shutter || '?'} s, ISO ${e.iso || '?'}.`.replace(', ,', ',') : '';

export function draftCaptions(photos, raw, site) {
  const o = withDefaults('cull', raw), name = site.name || 'the photographer';
  const items = photos.map(p => {
    const cats = (Array.isArray(p.categories) && p.categories.length ? p.categories : [p.category]).filter(Boolean), e = p.exif || {}, ratio = ratioLabel(p.aspectRatio || 1.5), ori = ORI(p.aspectRatio || 1.5), loc = o.useLocation && p.location ? p.location : '';
    const tags = (p.tags || []).filter(Boolean);
    let alt = `${p.title}. ${cats.join(' and ')} photograph${loc ? ' made at ' + loc : ''}${tags.length ? ', with ' + tags.slice(0, 3).join(', ') : ''}.`;
    alt = trim(alt, 125);
    const first = (p.notes || '').split(/(?<=[.!?])\s/)[0] || '';
    let caption;
    if (o.tone === 'technical') caption = `${p.title}. ${exifLine(e)}`.trim();
    else if (o.tone === 'editorial') caption = `${p.title}${loc ? ', ' + loc : ''}${p.year ? ', ' + p.year : ''}. ${first} Photograph by ${name}.`.replace(/\s+/g, ' ');
    else caption = `${p.title} — ${cats[0].toLowerCase()} photograph by ${name}${loc ? ', ' + loc : ''}${p.year ? ', ' + p.year : ''}.`;
    const kw = [...tags, ...cats.map(c => c.toLowerCase()), ...(loc ? [loc.toLowerCase()] : []), ...(e.focal >= 200 ? ['telephoto'] : e.focal >= 70 && e.focal <= 135 ? ['portrait lens'] : []), ...(ori === 'vertical' ? ['vertical'] : [])];
    const keywords = [...new Set(kw)].slice(0, Math.max(3, +o.keywords || 6));
    const seoTitle = trim(`${p.title} | ${cats[0]} photography by ${name}`, 60);
    const flags = [], t = parseShutter(e.shutter), notes = [];
    if (t && e.focal && t > 1 / (e.focal * 1.5)) flags.push(`Shutter ${e.shutter} s at ${e.focal} mm is slower than 1/(1.5 × focal length). Check sharpness at 100% before keeping it.`);
    if (e.iso >= 6400) flags.push(`ISO ${e.iso}: check noise in the shadows.`);
    if (e.aperture >= 16) flags.push(`f/${e.aperture}: diffraction may soften fine detail.`);
    if (p.lockCrop) notes.push(`Crop locked at ${ratio}. The caption and alt text describe the full frame, so do not recompose or trim to fit a layout.`);
    const dup = photos.find(q => q.id !== p.id && q.series === p.series && q.exif && e.lens && q.exif.lens === e.lens && q.exif.focal === e.focal && q.exif.shutter === e.shutter && q.exif.aperture === e.aperture && photos.indexOf(q) < photos.indexOf(p));
    if (dup) flags.push(`Same settings and series as “${dup.title}”. Possible near-duplicate: keep the stronger of the two.`);
    return { id: p.id, title: p.title, ratio, orientation: ori, lockCrop: !!p.lockCrop, alt, caption, seoTitle, keywords, filename: `${slug(p.title)}-${ratio.replace(':', 'x')}.jpg`, flags, notes, call: flags.length ? 'Check' : 'Keep' };
  });
  const groups = {};
  photos.forEach(p => { const k = p.series || 'none'; (groups[k] = groups[k] || []).push(p); });
  const seriesNotes = Object.entries(groups).map(([k, ps]) => {
    const lenses = [...new Set(ps.map(p => p.exif && p.exif.lens).filter(Boolean))], ap = ps.map(p => +(p.exif && p.exif.aperture)).filter(Boolean), iso = ps.map(p => +(p.exif && p.exif.iso)).filter(Boolean);
    const locked = ps.filter(p => p.lockCrop), ori = ps.reduce((a, p) => (a[ORI(p.aspectRatio || 1.5)]++, a), { horizontal: 0, vertical: 0, square: 0 });
    return { series: k, count: ps.length, lenses, aperture: ap.length ? [Math.min(...ap), Math.max(...ap)] : null, iso: iso.length ? [Math.min(...iso), Math.max(...iso)] : null, locked: locked.length, orientation: ori,
      note: `${ps.length} frame${ps.length > 1 ? 's' : ''}. ${lenses.length ? 'Lenses: ' + lenses.join('; ') + '. ' : ''}${ap.length ? (Math.min(...ap) === Math.max(...ap) ? `Aperture f/${ap[0]}. ` : `Apertures f/${Math.min(...ap)}–f/${Math.max(...ap)}. `) : ''}${iso.length ? (Math.min(...iso) === Math.max(...iso) ? `ISO ${iso[0]}. ` : `ISO ${Math.min(...iso)}–${Math.max(...iso)}. `) : ''}Orientation: ${ori.horizontal} horizontal, ${ori.vertical} vertical, ${ori.square} square. ${locked.length ? locked.length + ' crop-locked frame' + (locked.length > 1 ? 's' : '') + ' stay at their original framing. ' : ''}Sequencing: open with ${locked.length ? 'a crop-locked frame' : 'the strongest frame'}, alternate orientations, close on a quiet frame.` };
  });
  const sMeta = k => (site._series || []).find(s => s.id === k);
  const md = [`# Culling and captions`, '', ...items.flatMap(i => [`## ${i.title} (${i.ratio}, ${i.orientation})`, '', `- **Cull call:** ${i.call}`, `- **Alt text (draft, check against the image):** ${i.alt}`, `- **Caption:** ${i.caption}`, `- **SEO title:** ${i.seoTitle}`, `- **Keywords:** ${i.keywords.join(', ')}`, `- **File name:** ${i.filename}`, ...i.notes.map(n => `- **Framing:** ${n}`), ...i.flags.map(f => `- **Flag:** ${f}`), '']),
    '## Series notes', '', ...seriesNotes.map(s => `**${(sMeta(s.series) || {}).title || (s.series === 'none' ? 'Unassigned' : s.series)}.** ${s.note}`), ''].join('\n');
  return { items, seriesNotes, markdown: md, data: { items, seriesNotes } };
}

// ---------- client and quote ----------
function addWorkingDays(iso, n) { let d = new Date(iso + 'T12:00:00'); while (n > 0) { d.setDate(d.getDate() + 1); if (d.getDay() % 6) n--; } return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()); }

export function draftQuote(raw, site) {
  const inp = withDefaults('quote', raw), cur = site.currency || '$', r = site.rates.find(x => x.key === inp.type) || site.rates[0];
  const hours = Math.max(r.baseHours, +inp.hours || 0), images = Math.max(r.baseImages, +inp.images || 0);
  const extraH = Math.max(0, hours - r.baseHours), extraI = Math.max(0, images - r.baseImages);
  const usage = site.usage.find(u => u.key === inp.usage) || site.usage[0], travel = site.travel.find(t => t.key === inp.travel) || site.travel[0];
  const lines = [{ label: `${r.label}: up to ${r.baseHours} h and ${r.baseImages} edited images`, amount: r.base }];
  if (extraH) lines.push({ label: `${extraH} extra hour${extraH > 1 ? 's' : ''} at ${money(r.hour, cur)}`, amount: extraH * r.hour });
  if (extraI) lines.push({ label: `${extraI} extra edited image${extraI > 1 ? 's' : ''} at ${money(r.image, cur)}`, amount: extraI * r.image });
  const creative = lines.reduce((a, l) => a + l.amount, 0);
  if (usage.mult !== 1) lines.push({ label: `Licence uplift: ${usage.label} (×${usage.mult})`, amount: creative * (usage.mult - 1) });
  const rush = inp.date && daysUntil(inp.date) >= 0 && daysUntil(inp.date) < 14;
  if (rush) lines.push({ label: `Short-notice surcharge (${site.rushPct || 25}%)`, amount: creative * (site.rushPct || 25) / 100 });
  if (travel.fee) lines.push({ label: `Travel: ${travel.label}`, amount: travel.fee });
  const total = Math.round(lines.reduce((a, l) => a + l.amount, 0)), deposit = Math.round(total * (site.depositPct || 30) / 100);
  const first = (inp.name || '').trim().split(/\s+/)[0] || 'there', me = site.name || 'Photographer';
  const deliver = inp.date ? addWorkingDays(inp.date, site.turnaroundDays || 10) : null;
  const scope = [`# Scope: ${r.label}`, '', `Prepared for ${inp.name || 'the client'}${inp.email ? ' (' + inp.email + ')' : ''}`, '', '## Shoot', `- **Date:** ${longDate(inp.date)}`, `- **Duration:** up to ${hours} hours`, `- **Location:** ${travel.label}`, '', '## Deliverables', `- ${images} edited, full-resolution images in colour, delivered in a private online gallery`, '- Web-size copies for each image', '- Original framing preserved: images are not cropped beyond what was composed on the day', '', '## Licence', `- ${usage.label}`, '- Copyright stays with the photographer. Wider use needs a written extension.', '', '## Timeline', `- Gallery delivered by ${deliver ? longDate(deliver) : (site.turnaroundDays || 10) + ' working days after the shoot'}`, '- Selection and light retouching included; heavier retouching is quoted separately', '', '## Fee', ...lines.map(l => `- ${l.label}: ${money(l.amount, cur)}`), `- **Total: ${money(total, cur)}**`, `- Deposit to confirm the date: ${money(deposit, cur)} (${site.depositPct || 30}%). Balance due on delivery.`, '', '## Notes', inp.notes ? `- ${inp.notes}` : '- None recorded.', `- ${r.note}`, '- Quote is valid for 14 days.'].join('\n');
  const emails = {
    acknowledge: { subject: `Your enquiry, ${longDate(inp.date)}`, body: `Hi ${first},\n\nThanks for getting in touch about a ${r.label.toLowerCase()}${inp.date ? ' on ' + longDate(inp.date) : ''}. I have noted the details and will send a scope and quote within two working days.\n\nA few questions that help me price it properly:\n- Where will it be used (web, print, advertising)?\n- Is there a reference image or mood you like?\n- Is the date fixed, or is there some flexibility?\n\nBest,\n${me}` },
    proposal: { subject: `Scope and quote: ${r.label}`, body: `Hi ${first},\n\nHere is the scope for the ${r.label.toLowerCase()}. In short: up to ${hours} hours, ${images} edited images, ${usage.label.toLowerCase()}, delivered by ${deliver ? longDate(deliver) : 'the agreed date'}. The total is ${money(total, cur)}, with a ${money(deposit, cur)} deposit to hold the date.\n\nThe full scope is attached. If anything is off, tell me and I will revise it.\n\nBest,\n${me}` },
    nudge: { subject: `Checking in on your ${r.label.toLowerCase()}`, body: `Hi ${first},\n\nJust checking whether you had a chance to look at the scope I sent.${inp.date ? ' The date ' + longDate(inp.date) + ' is still free on my side, but I can only hold it for a few more days.' : ''} If the budget or scope needs adjusting, I am happy to talk it through.\n\nBest,\n${me}` },
    booked: { subject: 'You are booked: next steps', body: `Hi ${first},\n\nYour deposit has landed and ${inp.date ? longDate(inp.date) : 'the date'} is confirmed. Next:\n1. Send any references or must-have shots by the end of this week.\n2. I will share a call sheet two days before the shoot.\n3. Gallery delivery follows the timeline in the scope.\n\nLooking forward to it.\n\n${me}` }
  };
  const md = [scope, '', '---', '', '## Follow-up emails', '', ...Object.entries(emails).flatMap(([k, m]) => [`### ${k[0].toUpperCase() + k.slice(1)}`, `**Subject:** ${m.subject}`, '', m.body, ''])].join('\n');
  return { lines, total, deposit, rush, deliver, scope, emails, currency: cur, markdown: md, data: { input: inp, lines, total, deposit, rush, deliverBy: deliver, emails } };
}
