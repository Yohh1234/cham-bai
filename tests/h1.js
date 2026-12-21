// Harness H1 (test-cases.md §1): runs the app HTML in Playwright with a fake
// window.claude whose db is ONE in-memory store shared by every simulated device.
// H1_ACCOUNT=0 runs the same tests the way GitHub Pages does: no window.claude at all. The store then
// mirrors each device's localStorage (seed → omr-exams-v1, app writes → store), so test bodies stay the same.
// Semantics follow db.d.ts 0.2.110: set = full replace; update = recursive merge of
// plain objects, arrays replaced, rejects invalid_argument if the doc is missing.
const path = require('path');
const fs = require('fs');
const os = require('os');
const { chromium } = require('playwright');

const APP = require('url').pathToFileURL(path.resolve(__dirname, '..', 'index.html')).href;
const ACCOUNT = process.env.H1_ACCOUNT !== '0';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'h1-'));   // one folder per process: runs may go in parallel
process.on('exit', () => fs.rmSync(TMP, { recursive: true, force: true }));
const XLSX = require('xlsx');

const isObj = v => v && typeof v === 'object' && !Array.isArray(v);
function deepMerge(base, patch) {
  const out = isObj(base) ? { ...base } : {};
  for (const [k, v] of Object.entries(patch)) out[k] = isObj(v) ? deepMerge(out[k], v) : JSON.parse(JSON.stringify(v));
  return out;
}

class FakeStore {
  constructor() { this.docs = new Map(); this.log = []; this.faults = []; this.listeners = new Set(); this.localPages = []; }
  seed(id, data) {
    this.docs.set(id, JSON.parse(JSON.stringify(data)));
    // Not awaited on purpose: Playwright sends it before the page.reload() that follows in the test.
    this.localPages.forEach(p => p.evaluate(v => window.__h1rawSet('omr-exams-v1', v), JSON.stringify([...this.docs.values()])).catch(() => {}));
  }
  // H1_ACCOUNT=0: the app wrote its whole list to localStorage
  mirror(device, json) {
    const next = new Map(JSON.parse(json).map(e => [e.id, e]));
    for (const [id, data] of next) if (JSON.stringify(this.docs.get(id)) !== JSON.stringify(data)) this.log.push({ device, op: 'local', id, data });
    this.docs = next;
  }
  get(id) { const d = this.docs.get(id); return d && JSON.parse(JSON.stringify(d)); }
  // fail the next `times` calls of `op` (optionally only from one device) with {code}
  fail(op, code, times = 1, device = null) { this.faults.push({ op, code, times, device }); }
  heal() { this.faults = []; }
  writes(device, id) { return this.log.filter(w => (!device || w.device === device) && (!id || w.id === id)); }
  async call(device, op, id, data) {
    const f = this.faults.find(x => x.op === op && x.times > 0 && (!x.device || x.device === device));
    if (f) { f.times--; this.log.push({ device, op, id, data, failed: f.code }); throw { code: f.code }; }
    if (op === 'set') this.docs.set(id, JSON.parse(JSON.stringify(data)));
    else if (op === 'update') {
      if (!this.docs.has(id)) { this.log.push({ device, op, id, data, failed: 'invalid_argument' }); throw { code: 'invalid_argument' }; }
      this.docs.set(id, deepMerge(this.docs.get(id), data));
    } else if (op === 'delete') this.docs.delete(id);
    this.log.push({ device, op, id, data });
    await this.broadcast();
  }
  snapshot() { return [...this.docs.entries()].map(([id, data]) => ({ id, data })); }
  async broadcast() {
    const snap = this.snapshot();
    for (const l of [...this.listeners]) {
      try { await l.page.evaluate(s => window.__h1snap && window.__h1snap(s), snap); }
      catch (e) { this.listeners.delete(l); }
    }
  }
}

const INIT = ({ userId, hasDb }) => {
  const deepFreeze = o => { if (o && typeof o === 'object') { Object.values(o).forEach(deepFreeze); Object.freeze(o); } return o; };
  let next = null;
  window.__h1snap = docs => {
    if (!next) return;
    next({ metadata: { fromCache: false, hasPendingWrites: false },
      docs: docs.map(d => deepFreeze({ id: d.id, exists: true, data: () => deepFreeze(JSON.parse(JSON.stringify(d.data))) })) });
  };
  const call = async (op, id, data) => {
    const r = await window.__h1call(op, id, data === undefined ? null : JSON.parse(JSON.stringify(data)));
    if (r && r.error) throw { code: r.error };
  };
  const db = {
    collection: () => ({
      onSnapshot(n) { next = n; window.__h1sub(); return () => { next = null; }; },
      doc: id => ({ id, set: d => call('set', id, d), update: d => call('update', id, d), delete: () => call('delete', id) })
    })
  };
  window.claude = {
    use: async name => {
      if (name === 'db') return hasDb ? db : null;
      if (name === 'user') return { id: async () => userId };
      if (name === 'downloads') return { save: async ({ filename, data }) => {
        const buf = new Uint8Array(await data.arrayBuffer()); let s = ''; buf.forEach(b => { s += String.fromCharCode(b); });
        await window.__h1dl(filename, btoa(s));
      } };
      return null;
    }
  };
};

// GitHub Pages: nothing injected, only a mirror of what the app writes to localStorage.
const INIT_LOCAL = seeded => {
  const raw = Storage.prototype.setItem;
  window.__h1rawSet = (k, v) => raw.call(localStorage, k, v);
  if (seeded !== '[]' && !sessionStorage.getItem('__h1seed')) { window.__h1rawSet('omr-exams-v1', seeded); raw.call(sessionStorage, '__h1seed', '1'); }
  Storage.prototype.setItem = function (k, v) { raw.call(this, k, v); if (this === localStorage && k === 'omr-exams-v1') window.__h1mirror(v); };
};

class Harness {
  constructor() { this.store = new FakeStore(); this.devices = []; }
  async start() { this.browser = await chromium.launch(); return this; }
  async stop() { await this.browser.close(); }
  // A device = its own browser context (own localStorage), like a separate phone.
  async device(name, { userId = 'u1', hasDb = true, account = ACCOUNT, localStorage = null } = {}) {
    const ctx = await this.browser.newContext({ viewport: { width: +(process.env.H1_W || 420), height: +(process.env.H1_H || 900) } });
    const dev = { name, ctx, account, downloads: [], dialogs: [] };
    await ctx.route(/^https?:\/\//, r => r.abort());
    await ctx.exposeBinding('__h1call', async ({ page }, op, id, data) => {
      try { await this.store.call(name, op, id, data); return null; } catch (e) { return { error: e.code || 'x' }; }
    });
    await ctx.exposeBinding('__h1sub', async ({ page }) => {
      this.store.listeners.add({ page, device: name });
      setTimeout(() => page.evaluate(s => window.__h1snap && window.__h1snap(s), this.store.snapshot()).catch(() => {}), 30);
    });
    await ctx.exposeBinding('__h1dl', async (_, filename, b64) => { dev.downloads.push({ filename, buf: Buffer.from(b64, 'base64') }); });
    if (localStorage) await ctx.addInitScript(ls => { if (!sessionStorage.getItem('__seeded')) { for (const [k, v] of Object.entries(ls)) window.localStorage.setItem(k, v); sessionStorage.setItem('__seeded', '1'); } }, localStorage);
    if (account) await ctx.addInitScript(INIT, { userId, hasDb });
    else {
      await ctx.exposeBinding('__h1mirror', (_, json) => this.store.mirror(name, json));
      await ctx.addInitScript(INIT_LOCAL, JSON.stringify([...this.store.docs.values()]));
    }
    dev.page = await ctx.newPage();
    if (!account) {
      this.store.localPages.push(dev.page);
      dev.page.on('download', async d => { try { dev.downloads.push({ filename: d.suggestedFilename(), buf: fs.readFileSync(await d.path()) }); } catch (e) { /* page closed before the file was read */ } });
    }
    dev.page.on('pageerror', e => { dev.errors = (dev.errors || []).concat(String(e)); });
    await dev.page.goto(APP);
    this.devices.push(dev);
    return dev;
  }
}

// ---------- UI helpers ----------
async function waitReady(page) { await page.waitForFunction(() => !document.querySelector('.busy')); }
async function openExam(page, name) { await page.locator('.exam-item', { hasText: name }).click(); }
const TAB = { 'Phiếu': 'phieu', 'Đáp án': 'dapan', 'Danh sách lớp': 'lop', 'Chấm': 'cham', 'Kết quả': 'ketqua' };
async function tab(page, label) { await page.click(`.tab[data-tab="${TAB[label] || label}"]`); }
async function toastText(page) { return page.locator('#toast').textContent(); }
async function waitToast(page, text) { await page.waitForFunction(t => { const e = document.getElementById('toast'); return e && !e.hidden && e.textContent.includes(t); }, text, { timeout: 8000 }); }
async function ls(page, key) { return page.evaluate(k => JSON.parse(localStorage.getItem(k) || 'null'), key); }

// Render a filled answer sheet for cfg with the OMR core of the page itself.
// opts.smudgeCode: indices of exam-code cells to cover with light pencil (darkness ~0.15–0.50)
async function sheetPng(page, cfg, sbd, answers, file, opts = {}) {
  const b64 = await page.evaluate(async ({ cfg, sbd, answers, opts }) => {
    const L = OMR.layout(cfg), s = 9, mg = 14;
    const img = new Image(); img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(OMR.templateSVG(cfg, 'T'));
    await img.decode();
    const c = document.createElement('canvas'); c.width = Math.round((L.W + 2 * mg) * s); c.height = Math.round((L.H + 2 * mg) * s);
    const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
    g.drawImage(img, mg * s, mg * s, L.W * s, L.H * s);
    g.fillStyle = '#111';
    const dot = p => { g.beginPath(); g.arc((p.x + mg) * s, (p.y + mg) * s, L.d / 2 * 0.85 * s, 0, 7); g.fill(); };
    [...sbd].forEach((d, j) => { if (/\d/.test(d)) dot(L.sbd[j][+d]); });   // non-digit = column left blank
    answers.forEach((a, i) => { if (a) dot(L.q[i].row['ABCD'.indexOf(a)]); });
    g.fillStyle = 'rgba(90,90,90,0.42)';
    (opts.smudgeCode || []).forEach(i => { const p = L.code[i]; g.beginPath(); g.arc((p.x + mg) * s, (p.y + mg) * s, 1.6 * s, 0, 7); g.fill(); });
    return c.toDataURL('image/png').split(',')[1];
  }, { cfg, sbd, answers, opts });
  fs.writeFileSync(file, Buffer.from(b64, 'base64'));
  return file;
}
// Open the camera picker from `act` (capture | scanKey) with a rendered sheet; waits for the review screen.
async function scanSheet(page, cfg, sbd, answers, { act = 'capture', opts = {} } = {}) {
  const file = await sheetPng(page, cfg, sbd, answers, path.join(TMP, `sheet-${sbd}-${Date.now()}.png`), opts);
  await tab(page, act === 'scanKey' ? 'Đáp án' : 'Chấm');
  const [fc] = await Promise.all([page.waitForEvent('filechooser'), page.click(`[data-act="${act}"]`)]);
  await fc.setFiles(file);
  await page.waitForFunction(() => !document.querySelector('.review .busy') && document.querySelector('.review .actions'), null, { timeout: 15000 });
}
// Batch via "Chọn nhiều ảnh có sẵn": sheets = [{sbd, answers}]
async function scanBatch(page, cfg, sheets) {
  const files = [];
  for (const [i, sh] of sheets.entries()) files.push(await sheetPng(page, cfg, sh.sbd, sh.answers, path.join(TMP, `batch-${i}-${Date.now()}.png`)));
  await tab(page, 'Chấm');
  const [fc] = await Promise.all([page.waitForEvent('filechooser'), page.click('[data-act="pick"]')]);
  await fc.setFiles(files);
  await page.waitForFunction(() => !document.querySelector('.review .busy') && document.querySelector('.review .actions'), null, { timeout: 15000 });
}
async function scanAndSave(page, cfg, sbd, answers) {
  await scanSheet(page, cfg, sbd, answers);
  await page.waitForSelector('[data-act="saveResult"]', { timeout: 15000 });
  await page.click('[data-act="saveResult"]');
}
function readXlsx(buf) { const wb = XLSX.read(buf); return XLSX.utils.sheet_to_json(wb.Sheets['Kết quả'], { header: 1 }); }

// Tests of the claude.ai account store: they have no meaning on GitHub Pages.
const accountOnly = (why = 'chỉ bản artifact: cần kho tài khoản') => ({ skip: ACCOUNT ? false : why });

module.exports = { ACCOUNT, TMP, accountOnly, Harness, deepMerge, waitReady, openExam, tab, toastText, waitToast, ls, scanAndSave, scanSheet, scanBatch, sheetPng, readXlsx };
