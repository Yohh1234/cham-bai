// TC-SCN-901: regression of the recognition core on simulated photos.
// Generates SIM-SET-V1 (layout 1, baseline) and SIM-SET-V2 (layout 2) from the same 27 specs and seeds,
// scans every image with the app's own OMR.scan, and scores:
//   step 1  per-question reads vs ground truth (correct / wrong but flagged / wrong and NOT flagged)
//   step 2  images missing a corner marker → rejected with error 'markers' (ERR-SCN-422-01)
//   step 3  V2 images scanned with another exam's code → rejected with 'wrongExam' (ERR-SCN-409-02)
// Usage: node tests/sim/run-sim.js [V1|V2|wrong] [--save DIR] | --check   (no argument: all three, report to stdout)
const path = require('path');
const fs = require('fs');
const { chromium } = require('playwright');

const APP = require('url').pathToFileURL(path.resolve(__dirname, '../../index.html')).href;
const SIM_JS = fs.readFileSync(path.join(__dirname, 'sim-browser.js'), 'utf8');
const N = 30, DIGITS = 3, CODE = 137, OTHER_CODE = 42;

// Conditions of brainstorm §7 (tilt ≤ 20°, perspective, 90°/180°, shadow, blur, noise, 1600×1200,
// blue ink, light pencil, erased, double, blank, red ticks, one image with a corner cut off).
const SPECS = [
  { id: 'S01-clean' }, { id: 'S02-tilt8', tilt: 8 }, { id: 'S03-tilt15', tilt: -15 }, { id: 'S04-tilt20', tilt: 20 },
  { id: 'S05-persp', persp: 0.12 }, { id: 'S06-persp-tilt', persp: 0.08, tilt: 10 },
  { id: 'S07-rot90', rot: 90 }, { id: 'S08-rot180', rot: 180 }, { id: 'S09-rot90-tilt', rot: 90, tilt: 5 },
  { id: 'S10-shadow', shadow: 0.45 }, { id: 'S11-shadow-tilt', shadow: 0.6, tilt: -6 },
  { id: 'S12-blur', blur: 1 }, { id: 'S13-blur-noise', blur: 2, noise: 8 }, { id: 'S14-noise', noise: 14 },
  { id: 'S15-1600x1200', size: [1200, 1600], fill: 0.7 }, { id: 'S16-1600x1200-tilt', size: [1200, 1600], fill: 0.7, tilt: 12, rot: 90 },
  { id: 'S17-blue', ink: 'blue' }, { id: 'S18-blue-persp', ink: 'blue', persp: 0.1 },
  { id: 'S19-light-pencil', ink: 'lightPencil' }, { id: 'S20-pencil-erase', ink: 'pencil', erase: 6 },
  { id: 'S21-double', double: 5 }, { id: 'S22-blank', blank: 5 }, { id: 'S23-red', red: true }, { id: 'S24-red-blue', red: true, ink: 'blue' },
  { id: 'S25-mixed', ink: 'pencil', erase: 3, double: 2, blank: 3, tilt: 7 }, { id: 'S26-dim', dim: 0.62 },
  { id: 'S27-crop', crop: true, tilt: 8 }
].map((s, i) => ({ seed: 1000 + i * 17, ...s }));
const MUST_REJECT = new Set(['S27-crop']);

async function runSet(page, cfg, saveDir) {
  const rows = [];
  for (const spec of SPECS) {
    const r = await page.evaluate(async ({ cfg, spec, scanCfg }) => {
      const p = await SIM.photo(cfg, spec);
      const res = await SIM.scanUrl(p.url, scanCfg || cfg);
      return { url: p.url, truth: p.truth, sbd: p.sbd, kind: p.kind,
        res: res.ok ? { ok: true, answers: res.answers.map(a => ({ opt: a.opt, status: a.status })), sbd: res.sbd.value, T: res.threshold, codeScores: res.codeScores }
          : { ok: false, error: res.error, code: res.code, codeScores: res.codeScores } };
    }, { cfg, spec, scanCfg: cfg.scanCfg });
    if (saveDir) { fs.mkdirSync(saveDir, { recursive: true }); fs.writeFileSync(path.join(saveDir, spec.id + '.jpg'), Buffer.from(r.url.split(',')[1], 'base64')); }
    const row = { id: spec.id, ok: r.res.ok, error: r.res.error, code: r.res.code, codeScores: r.res.codeScores, correct: 0, flagged: 0, unflagged: 0, total: N, sbdOk: false, misses: [] };
    if (r.res.ok) {
      r.res.answers.forEach((a, i) => {
        if (a.opt === r.truth[i]) row.correct++;
        else { const fl = a.status === 'uncertain' || a.status === 'multi'; fl ? row.flagged++ : row.unflagged++; row.misses.push(`Q${i + 1}:${r.kind[i]} truth=${r.truth[i]} read=${a.opt}/${a.status}`); }
      });
      row.sbdOk = r.res.sbd === r.sbd; row.T = r.res.T; row.codeScores = r.res.codeScores;
    }
    rows.push(row);
  }
  return rows;
}

// Darkness of printed code cells on located images: weakest black cell vs strongest white cell (BR-OMR-016: ≥0.50 / ≤0.15).
function codeMargin(rows, code = CODE) {
  const on = [], off = [];
  rows.forEach(r => (r.codeScores || []).forEach((v, i) => ((code >> (7 - i)) & 1 ? on : off).push({ v, id: r.id })));
  if (!on.length) return null;
  const mn = on.reduce((a, b) => (b.v < a.v ? b : a)), mx = off.reduce((a, b) => (b.v > a.v ? b : a));
  return { minBlack: mn, maxWhite: mx };
}
function summary(name, rows) {
  const read = rows.filter(r => !MUST_REJECT.has(r.id));
  const agg = k => read.reduce((s, r) => s + (r[k] || 0), 0);
  const total = read.length * N;
  return { name, images: rows.length, notLocated: read.filter(r => !r.ok).map(r => `${r.id} (${r.error})`),
    correct: agg('correct'), total, flagged: agg('flagged'), unflagged: agg('unflagged'),
    sbdOk: read.filter(r => r.sbdOk).length, mustReject: rows.filter(r => MUST_REJECT.has(r.id)).map(r => `${r.id}: ${r.ok ? 'ĐỌC ĐƯỢC (sai)' : r.error}`),
    misses: read.flatMap(r => r.misses.map(m => `${r.id} ${m}`)), codeMargin: codeMargin(read) };
}

(async () => {
  const which = process.argv[2] && !process.argv[2].startsWith('--') ? process.argv[2] : 'all';
  const si = process.argv.indexOf('--save'), saveRoot = si > 0 ? process.argv[si + 1] : null;
  const browser = await chromium.launch();
  const page = await browser.newPage();
  await page.route(/^https?:\/\//, r => r.abort());
  await page.goto(APP);
  await page.addScriptTag({ content: SIM_JS });
  const out = {};
  if (which === 'all' || which === 'V1') out.V1 = summary('SIM-SET-V1 (bố cục 1)', await runSet(page, { n: N, digits: DIGITS }, saveRoot && path.join(saveRoot, 'SIM-SET-V1')));
  if (which === 'all' || which === 'V2') out.V2 = summary('SIM-SET-V2 (bố cục 2, mã 137)', await runSet(page, { n: N, digits: DIGITS, layoutVersion: 2, examCode: CODE }, saveRoot && path.join(saveRoot, 'SIM-SET-V2')));
  if (which === 'stress') {
    const STRESS = [{ id: 'X1-blur3', blur: 3 }, { id: 'X2-dim45', dim: 0.45, noise: 10 }, { id: 'X3-shadow-strip', shadow: 0.75, tilt: -4 },
      { id: 'X4-small-block', fill: 0.4 }, { id: 'X5-lowres-small', size: [1200, 1600], fill: 0.5, blur: 1 }, { id: 'X6-persp-tilt-blur', persp: 0.15, tilt: 18, blur: 2 }].map((x, i) => ({ seed: 5000 + i, ...x }));
    SPECS.length = 0; STRESS.forEach(x => SPECS.push(x));
    out.stressV1 = summary('Stress bố cục 1', await runSet(page, { n: N, digits: DIGITS }, saveRoot && path.join(saveRoot, 'STRESS-V1')));
    out.stressV2 = summary('Stress bố cục 2', await runSet(page, { n: N, digits: DIGITS, layoutVersion: 2, examCode: CODE }, saveRoot && path.join(saveRoot, 'STRESS-V2')));
  }
  if (which === 'all' || which === 'wrong') {
    const rows = await runSet(page, { n: N, digits: DIGITS, layoutVersion: 2, examCode: CODE, scanCfg: { n: N, digits: DIGITS, layoutVersion: 2, examCode: OTHER_CODE } });
    const located = rows.filter(r => r.error !== 'markers');
    out.wrong = { name: 'SIM-SET-V2 quét với mã bài khác (042)', located: located.length,
      rejectedWrongExam: located.filter(r => r.error === 'wrongExam' && r.code === CODE).length,
      other: located.filter(r => r.error !== 'wrongExam').map(r => `${r.id}: ${r.ok ? 'TRẢ KẾT QUẢ' : r.error} ${JSON.stringify(r.codeScores || '')}`) };
  }
  console.log(JSON.stringify(out, null, 1));
  if (process.argv.includes('--check')) {            // acceptance thresholds of TC-SCN-901, for CI
    const bad = [];
    for (const v of [out.V1, out.V2]) {
      if (v.correct !== 780 || v.total !== 780) bad.push(`${v.name}: đúng ${v.correct}/780`);
      if (v.unflagged) bad.push(`${v.name}: ${v.unflagged} câu sai không gắn cờ`);
      if (v.mustReject.some(m => !m.endsWith(': markers'))) bad.push(`${v.name}: ảnh thiếu ô định vị không bị từ chối`);
    }
    if (out.wrong.rejectedWrongExam !== 26 || out.wrong.located !== 26) bad.push(`từ chối sai mã ${out.wrong.rejectedWrongExam}/26`);
    if (bad.length) { console.error('TC-SCN-901 KHÔNG ĐẠT\n' + bad.join('\n')); process.exitCode = 1; } else console.error('TC-SCN-901 ĐẠT');
  }
  await browser.close();
})().catch(e => { console.error(e); process.exit(1); });
