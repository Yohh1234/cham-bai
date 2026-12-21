// Simulated phone photos of filled answer blocks (SIM-SET-V1 / SIM-SET-V2), runs inside the app page.
// Uses the app's own OMR.layout / OMR.templateSVG, so layout 1 and layout 2 get identical marks per seed.
// Deterministic: same spec + seed → same image and ground truth.
(function () {
  'use strict';
  const OPT = 'ABCD';
  const rng = seed => () => { seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  const INK = {
    black: ['20,20,22', 0.95], blue: ['25,45,150', 0.92],
    pencil: ['62,62,68', 0.72], lightPencil: ['80,80,86', 0.5]
  };

  function groundTruth(cfg, spec, r) {
    const n = cfg.n, order = [...Array(n).keys()];
    for (let i = n - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
    const kind = new Array(n).fill('one');
    let k = 0;
    for (const [name, cnt] of [['blank', spec.blank || 0], ['double', spec.double || 0], ['erase', spec.erase || 0]]) for (let c = 0; c < cnt; c++) kind[order[k++]] = name;
    const truth = [], marks = [];
    for (let i = 0; i < n; i++) {
      const o = Math.floor(r() * 4), o2 = (o + 1 + Math.floor(r() * 3)) % 4;
      if (kind[i] === 'blank') { truth.push(null); continue; }
      if (kind[i] === 'double') { truth.push(null); marks.push({ i, o, a: 1 }, { i, o: o2, a: 1 }); continue; }
      truth.push(OPT[o]); marks.push({ i, o, a: 1 });
      if (kind[i] === 'erase') marks.push({ i, o: o2, a: 0.14 });   // erased mark: faint residue
    }
    let sbd = ''; for (let j = 0; j < cfg.digits; j++) sbd += Math.floor(r() * 10);
    return { truth, marks, sbd, kind };
  }

  async function sheetCanvas(cfg, spec, gt, r) {
    const L = OMR.layout(cfg), s = 8, pageW = 210, pageH = 100 + L.H + 25, ox = (pageW - L.W) / 2, oy = 100;
    const c = document.createElement('canvas'); c.width = Math.round(pageW * s); c.height = Math.round(pageH * s);
    const g = c.getContext('2d');
    g.fillStyle = '#fbfbf8'; g.fillRect(0, 0, c.width, c.height);
    g.fillStyle = '#555';                                   // stand-in for the printed questions above the block
    for (let y = 14; y < 92; y += 6.5) { let x = 18; while (x < 192) { const w = 4 + r() * 18; g.fillRect(x * s, y * s, Math.min(w, 192 - x) * s, 2.2 * s); x += w + 2; } }
    const img = new Image(); img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(OMR.templateSVG(cfg, 'KIỂM TRA MÔ PHỎNG – LỚP 6A2'));
    await img.decode();
    g.drawImage(img, ox * s, oy * s, L.W * s, L.H * s);
    const [rgb, alpha] = INK[spec.ink || 'black'];
    const blob = (p, a) => {                                // irregular hand-filled bubble
      const cx = (ox + p.x + (r() - 0.5) * 0.6) * s, cy = (oy + p.y + (r() - 0.5) * 0.6) * s, rad = L.d / 2 * (0.78 + r() * 0.17) * s;
      g.fillStyle = `rgba(${rgb},${alpha * a})`;
      for (let k = 0; k < 3; k++) { g.beginPath(); g.arc(cx + (r() - 0.5) * rad * 0.25, cy + (r() - 0.5) * rad * 0.25, rad * (0.85 + r() * 0.15), 0, 7); g.fill(); }
    };
    gt.marks.forEach(m => blob(L.q[m.i].row[m.o], m.a));
    [...gt.sbd].forEach((d, j) => blob(L.sbd[j][+d], 1));
    if (spec.red) {                                          // teacher's red ticks and a circled score
      g.strokeStyle = 'rgba(215,35,45,0.9)'; g.lineWidth = 0.7 * s; g.lineCap = 'round';
      for (let k = 0; k < 8; k++) {
        const q = L.q[Math.floor(r() * L.q.length)], x = (ox + q.row[0].x - 3) * s, y = (oy + q.y) * s;
        g.beginPath(); g.moveTo(x, y); g.lineTo(x + 2 * s, y + 2 * s); g.lineTo(x + 6 * s, y - 3 * s); g.stroke();
      }
      g.beginPath(); g.ellipse((ox + L.W - 25) * s, (oy - 8) * s, 9 * s, 6 * s, 0, 0, 7); g.stroke();
    }
    return { c, L, s, ox, oy, pageW, pageH };
  }

  // Photo: perspective-warp the page into a phone frame, then light, blur, noise, rotate, JPEG.
  async function photo(cfg, spec) {
    const r = rng(spec.seed);
    const gt = groundTruth(cfg, spec, r);
    const { c: src, L, s, ox, oy } = await sheetCanvas(cfg, spec, gt, r);
    const [PW, PH] = spec.size || [1500, 2000];
    const k = (spec.fill || 0.74) * PW / L.W;               // px per mm in the photo
    const th = (spec.tilt || 0) * Math.PI / 180, cs = Math.cos(th), sn = Math.sin(th);
    const bc = [{ x: ox, y: oy }, { x: ox + L.W, y: oy }, { x: ox + L.W, y: oy + L.H }, { x: ox, y: oy + L.H }];
    const mx = ox + L.W / 2, my = oy + L.H / 2;
    let cx = PW / 2 + (r() - 0.5) * PW * 0.06, cy = PH * 0.55 + (r() - 0.5) * PH * 0.06;
    const pp = spec.persp || 0;
    let dst = bc.map((p, i) => {
      let x = (p.x - mx) * k, y = (p.y - my) * k;
      const top = i < 2; x *= top ? 1 - pp : 1 + pp * 0.5; y *= top ? 1 - pp * 0.4 : 1;   // phone tilted away at the top
      return { x: x * cs - y * sn, y: x * sn + y * cs };
    });
    if (spec.crop) {                                        // push the lowest corner (with its marker) out of frame
      const low = dst.reduce((a, b) => (b.y > a.y ? b : a));
      cy = PH + (L.pad + L.m + 2) * k - low.y;
    }
    dst = dst.map(p => ({ x: p.x + cx, y: p.y + cy }));
    const Hinv = OMR.homography(dst, bc);                   // photo px → page mm
    const sctx = src.getContext('2d'), sd = sctx.getImageData(0, 0, src.width, src.height).data, SW = src.width, SH = src.height;
    const out = document.createElement('canvas'); out.width = PW; out.height = PH;
    const octx = out.getContext('2d'), od = octx.createImageData(PW, PH), o = od.data;
    const shadow = spec.shadow || 0, dim = spec.dim || 1;
    const shX = PW * (0.65 + r() * 0.2), shY = PH * (0.6 + r() * 0.2), shA = PW * 0.35, shB = PW * 0.16, shR = -0.7;
    for (let y = 0; y < PH; y++) for (let x = 0; x < PW; x++) {
      const w = Hinv[6] * x + Hinv[7] * y + Hinv[8];
      const u = (Hinv[0] * x + Hinv[1] * y + Hinv[2]) / w * s, v = (Hinv[3] * x + Hinv[4] * y + Hinv[5]) / w * s;
      let R, G, B;
      if (u >= 0 && v >= 0 && u < SW - 1 && v < SH - 1) {
        const x0 = u | 0, y0 = v | 0, fx = u - x0, fy = v - y0, i0 = (y0 * SW + x0) * 4, i1 = i0 + SW * 4;
        const bl = ch => (sd[i0 + ch] * (1 - fx) + sd[i0 + 4 + ch] * fx) * (1 - fy) + (sd[i1 + ch] * (1 - fx) + sd[i1 + 4 + ch] * fx) * fy;
        R = bl(0); G = bl(1); B = bl(2);
      } else { const t = 0.85 + 0.15 * (y / PH); R = 120 * t; G = 96 * t; B = 74 * t; }   // desk
      let f = dim * (1 - 0.12 * ((x - PW / 2) ** 2 + (y - PH / 2) ** 2) / (PW * PW));           // vignetting
      if (shadow) {
        const dx = x - shX, dy = y - shY, ex = (dx * Math.cos(shR) + dy * Math.sin(shR)) / shA, ey = (-dx * Math.sin(shR) + dy * Math.cos(shR)) / shB;
        const d = Math.sqrt(ex * ex + ey * ey); f *= 1 - shadow * Math.max(0, Math.min(1, (1.25 - d) / 0.5));
      }
      const j = (y * PW + x) * 4; o[j] = R * f * 1.02; o[j + 1] = G * f; o[j + 2] = B * f * 0.96; o[j + 3] = 255;
    }
    if (spec.blur) boxBlur(o, PW, PH, spec.blur);
    if (spec.noise) for (let j = 0; j < o.length; j += 4) { const nz = (r() + r() + r() - 1.5) * 2 * spec.noise; o[j] += nz; o[j + 1] += nz; o[j + 2] += nz; }
    octx.putImageData(od, 0, 0);
    let fin = out;
    const rot = ((spec.rot || 0) % 360 + 360) % 360;
    if (rot) {
      fin = document.createElement('canvas');
      fin.width = rot === 180 ? PW : PH; fin.height = rot === 180 ? PH : PW;
      const fctx = fin.getContext('2d'); fctx.translate(fin.width / 2, fin.height / 2); fctx.rotate(rot * Math.PI / 180); fctx.drawImage(out, -PW / 2, -PH / 2);
    }
    return { url: fin.toDataURL('image/jpeg', 0.88), truth: gt.truth, sbd: gt.sbd, kind: gt.kind };
  }
  function boxBlur(o, W, H, rad) {
    const tmp = new Float32Array(W * H);
    for (let ch = 0; ch < 3; ch++) for (let pass = 0; pass < 2; pass++) {
      for (let y = 0; y < H; y++) { let acc = 0, cnt = 0; for (let x = -rad; x < W + rad; x++) { if (x + rad < W) { acc += o[(y * W + x + rad) * 4 + ch]; cnt++; } if (x - rad - 1 >= 0) { acc -= o[(y * W + x - rad - 1) * 4 + ch]; cnt--; } if (x >= 0 && x < W) tmp[y * W + x] = acc / cnt; } }
      for (let x = 0; x < W; x++) { let acc = 0, cnt = 0; for (let y = -rad; y < H + rad; y++) { if (y + rad < H) { acc += tmp[(y + rad) * W + x]; cnt++; } if (y - rad - 1 >= 0) { acc -= tmp[(y - rad - 1) * W + x]; cnt--; } if (y >= 0 && y < H) o[(y * W + x) * 4 + ch] = acc / cnt; } }
    }
  }

  // Same steps as the app's analyse(): decode, cap the long side at 2000 px, gray (3R+G)/4, OMR.scan.
  async function scanUrl(url, cfg) {
    const img = new Image(); img.src = url; await img.decode();
    const k = Math.min(1, 2000 / Math.max(img.width, img.height));
    const w = Math.round(img.width * k), h = Math.round(img.height * k);
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const ctx = c.getContext('2d', { willReadFrequently: true }); ctx.drawImage(img, 0, 0, w, h);
    return OMR.scan(OMR.toGray(ctx.getImageData(0, 0, w, h).data, w, h), cfg);
  }

  window.SIM = { photo, scanUrl };
})();
