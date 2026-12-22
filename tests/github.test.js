// CR-2026-010 phase 4a: the app as teachers get it on GitHub Pages. Served over HTTP under a sub-path, no window.claude.
// AC-OPS-10, AC-OPS-12, AC-RPT-08, AC-RPT-10..12, AC-STO-02, AC-STO-18..20. (AC-OPS-11 = the workflow itself.)
const nodeTest = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const XLSX = require('xlsx');
const H = require('./h1');
// These pages never see the fake account, so one pass per viewport (H1_ACCOUNT=0) is enough.
const test = (name, fn) => nodeTest(name, { skip: H.ACCOUNT ? 'chạy ở lượt không có kho tài khoản' : false }, fn);

const ROOT = path.resolve(__dirname, '..');
const SUB = '/ten-repo/';                      // project page: every asset path must be relative
const TYPES = { html: 'text/html; charset=utf-8', js: 'text/javascript', png: 'image/png', webmanifest: 'application/manifest+json' };
const KEY = 'ABCDABCDABCDABCDABCD'.split('');
const NOTE = 'Dữ liệu chỉ lưu trên trình duyệt này.';
const FONT_HOSTS = ['fonts.googleapis.com', 'fonts.gstatic.com'];
const res = (sbd, answers) => ({ sbd, answers, status: answers.map(() => 'ok'), flags: 0, scannedAt: 1000, modifiedAt: 1000, deletedAt: null, edited: false });
const EX = { id: 'g1', name: 'Kiểm tra thường xuyên 3 – Toán 6', className: '6A2', n: 20, digits: 3, points: 10, round: 0.25, key: KEY, examCode: 137, layoutVersion: 2,
  roster: [{ sbd: '001', name: 'Trần Doãn Doanh' }, { sbd: '593', name: 'Lê Thị Thanh Thủy' }, { sbd: '003', name: 'Nguyễn Văn An' }],
  results: { '001': res('001', KEY), '593': res('593', ['B', ...KEY.slice(1)]) }, createdAt: 1, updatedAt: 1, configAt: 1 };

let server, base, browser;
nodeTest.before(async () => {
  server = http.createServer((q, r) => {
    const rel = decodeURIComponent(new URL(q.url, 'http://x').pathname);
    const file = path.join(ROOT, rel.startsWith(SUB) ? rel.slice(SUB.length) || 'index.html' : '__none__');
    if (!file.startsWith(ROOT) || !fs.existsSync(file) || !fs.statSync(file).isFile()) { r.writeHead(404); return r.end(); }
    r.writeHead(200, { 'content-type': TYPES[file.split('.').pop()] || 'application/octet-stream' }); fs.createReadStream(file).pipe(r);
  });
  await new Promise(ok => server.listen(0, '127.0.0.1', ok));
  base = `http://127.0.0.1:${server.address().port}${SUB}`;
  browser = await chromium.launch();
});
nodeTest.after(async () => { await browser.close(); server.close(); });

async function open({ exams = null, init = null, storageState } = {}) {
  const ctx = await browser.newContext({ storageState, viewport: { width: +(process.env.H1_W || 390), height: +(process.env.H1_H || 844) } });
  const log = { errors: [], requests: [], bad: [] };
  await ctx.route(u => u.hostname !== '127.0.0.1', r => FONT_HOSTS.includes(new URL(r.request().url()).hostname) ? r.fulfill({ contentType: 'text/css', body: '' }) : r.abort());
  if (exams) await ctx.addInitScript(v => { if (!localStorage.getItem('omr-exams-v1')) localStorage.setItem('omr-exams-v1', v); }, JSON.stringify(exams));
  if (init) await ctx.addInitScript(init);
  const page = await ctx.newPage();
  page.on('pageerror', e => log.errors.push(String(e)));
  page.on('console', m => { if (m.type() === 'error') log.errors.push(m.text()); });
  page.on('request', r => { if (/^https?:/.test(r.url())) log.requests.push({ url: r.url(), method: r.method(), body: r.postData() }); });
  page.on('response', r => { if (r.status() >= 400) log.bad.push(r.url()); });
  await page.goto(base); await H.waitReady(page); await page.waitForSelector('.mode-note');
  return { ctx, page, log };
}
const cfg = { n: EX.n, digits: EX.digits, layoutVersion: 2, examCode: EX.examCode };

test('AC-OPS-10 mở link: chế độ cục bộ, 0 lỗi console; chấm và lưu chỉ gọi host của trang và Google Fonts', async () => {
  const { ctx, page, log } = await open({ exams: [EX] });
  assert.equal(await page.evaluate(() => typeof window.claude), 'undefined');
  assert.equal(await page.textContent('.mode-note'), NOTE);
  await H.openExam(page, EX.name);
  await H.scanAndSave(page, cfg, '003', KEY);
  await H.waitToast(page, 'Đã lưu SBD 003');
  assert.deepEqual(log.errors, []); assert.deepEqual(log.bad, []);
  const own = new URL(base).host;
  for (const r of log.requests) {
    const u = new URL(r.url);
    assert.ok(u.host === own || FONT_HOSTS.includes(u.host), 'host lạ: ' + r.url);
    assert.equal(r.method, 'GET'); assert.equal(r.body, null);
    if (u.host === own) assert.equal(u.search, '', 'không gửi dữ liệu trong URL');
  }
  await ctx.close();
});

test('AC-OPS-12 thêm vào Màn hình chính: manifest và biểu tượng tải được, đúng kích thước', async () => {
  const { ctx, page } = await open();
  const m = await page.evaluate(async () => {
    const link = document.querySelector('link[rel=manifest]').href, man = await (await fetch(link)).json();
    const size = src => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i.naturalWidth + 'x' + i.naturalHeight); i.onerror = () => no(new Error(src)); i.src = src; });
    const icons = []; for (const i of man.icons) icons.push([i.sizes, await size(new URL(i.src, link).href)]);
    return { man, icons, start: new URL(man.start_url, link).href, apple: await size(document.querySelector('link[rel=apple-touch-icon]').href) };
  });
  assert.equal(m.man.display, 'standalone'); assert.equal(m.start, base); assert.equal(m.apple, '180x180');
  assert.ok(m.icons.length >= 3); for (const [want, got] of m.icons) assert.equal(got, want);
  await ctx.close();
});

test('AC-RPT-10 xuất Excel bằng trình duyệt: 3 sheet, tiếng Việt có dấu', async () => {
  const { ctx, page, log } = await open({ exams: [EX] });
  await H.openExam(page, EX.name); await H.tab(page, 'Kết quả');
  const [d] = await Promise.all([page.waitForEvent('download'), page.click('[data-act="xlsx"]')]);
  assert.equal(d.suggestedFilename(), 'kiem-tra-thuong-xuyen-3-toan-6-6a2-ket-qua.xlsx');
  const wb = XLSX.read(fs.readFileSync(await d.path()));
  assert.deepEqual(wb.SheetNames, ['Kết quả', 'Thống kê theo câu', 'Thông tin']);
  const rows = XLSX.utils.sheet_to_json(wb.Sheets['Kết quả'], { header: 1 });
  assert.deepEqual(rows.slice(1).map(r => [r[1], r[2], r[3], r[5]]), [['001', 'Trần Doãn Doanh', 20, 10], ['593', 'Lê Thị Thanh Thủy', 19, 9.5]]);
  await H.waitToast(page, 'Đã tải kiem-tra-thuong-xuyen-3-toan-6-6a2-ket-qua.xlsx');
  assert.deepEqual(log.errors, []);
  await ctx.close();
});

test('AC-RPT-11 tải khối phiếu PNG 300 dpi và SVG bằng trình duyệt', async () => {
  const { ctx, page, log } = await open({ exams: [EX] });
  await H.openExam(page, EX.name); await H.tab(page, 'Phiếu');
  const get = async act => { const [d] = await Promise.all([page.waitForEvent('download'), page.click(`[data-act="${act}"]`)]); return [d.suggestedFilename(), fs.readFileSync(await d.path())]; };
  const [pn, png] = await get('dlPng'), [sn, svg] = await get('dlSvg');
  assert.equal(pn, 'kiem-tra-thuong-xuyen-3-toan-6-phieu-tra-loi.png');
  assert.equal(png.subarray(1, 4).toString(), 'PNG');
  const at = png.indexOf('pHYs'); assert.equal(png.readUInt32BE(at + 4), 11811, '300 dpi');
  assert.equal(sn, 'kiem-tra-thuong-xuyen-3-toan-6-phieu-tra-loi.svg');
  assert.match(svg.toString('utf8'), /^<svg[\s\S]*Không dùng mực đỏ/);
  assert.deepEqual(log.errors, []);
  await ctx.close();
});

test('AC-RPT-12 trình duyệt không tạo được file → ERR-RPT-503-04, dữ liệu không đổi', async () => {
  const { ctx, page } = await open({ exams: [EX], init: () => { URL.createObjectURL = () => { throw new DOMException('x', 'NotAllowedError'); }; } });
  const before = await H.ls(page, 'omr-exams-v1');
  await H.openExam(page, EX.name); await H.tab(page, 'Kết quả'); await page.click('[data-act="xlsx"]');
  await H.waitToast(page, 'Không tải được file (NotAllowedError).');
  assert.deepEqual(await H.ls(page, 'omr-exams-v1'), before);
  await ctx.close();
});

const stubPersist = granted => `window.__persist = 0; Object.defineProperty(navigator, 'storage', { value: { persisted: async () => ${granted}, persist: async () => { window.__persist++; return false; } } });`;
test('AC-STO-18 xin giữ dữ liệu khi mở app, không hiện kết quả; đã được giữ thì không xin lại', async () => {
  for (const [granted, calls] of [[false, 1], [true, 0]]) {
    const { ctx, page } = await open({ init: stubPersist(granted) });
    await page.waitForTimeout(200);
    assert.equal(await page.evaluate(() => window.__persist), calls);
    assert.equal(await page.locator('#toast').isVisible(), false);
    assert.equal(await page.textContent('.mode-note'), NOTE);
    await ctx.close();
  }
  const { ctx, page, log } = await open({ init: `Object.defineProperty(navigator, 'storage', { value: undefined });` });   // old browser
  assert.deepEqual(log.errors, []); assert.equal(await page.textContent('.mode-note'), NOTE);
  await ctx.close();
});

test('AC-STO-19 đóng trình duyệt rồi mở lại: bài và kết quả còn nguyên', async () => {
  const a = await open();
  await a.page.click('[data-act="new"]'); await a.page.fill('#fName', 'Bài tạo trên GitHub'); await a.page.click('[data-act="createExam"]');
  await H.tab(a.page, 'Đáp án'); for (let i = 0; i < 20; i++) await a.page.click(`[data-key="${i}"][data-opt="${KEY[i]}"]`);
  const e = (await H.ls(a.page, 'omr-exams-v1'))[0];
  for (const sbd of ['045', '046']) { await H.scanAndSave(a.page, { n: e.n, digits: e.digits, layoutVersion: 2, examCode: e.examCode }, sbd, KEY); await H.waitToast(a.page, 'Đã lưu SBD ' + sbd); }
  const saved = await H.ls(a.page, 'omr-exams-v1'), storageState = await a.ctx.storageState();
  await a.ctx.close();
  const b = await open({ storageState });
  assert.deepEqual(await H.ls(b.page, 'omr-exams-v1'), saved);
  await H.openExam(b.page, 'Bài tạo trên GitHub'); await H.tab(b.page, 'Kết quả');
  assert.deepEqual((await b.page.$$eval('tr[data-detail]', t => t.map(x => x.dataset.detail))).sort(), ['045', '046']);
  assert.equal(await H.ls(b.page, 'omr-pending-v1'), null);
  await b.ctx.close();
});

test('AC-STO-02 dữ liệu gắn với trình duyệt: trình duyệt khác không thấy, cùng trình duyệt thì thấy chung', async () => {
  const a = await open({ exams: [EX] }), b = await open();
  assert.equal(await a.page.locator('.exam-item').count(), 1);
  assert.equal(await b.page.locator('.exam-item').count(), 0);
  const a2 = await a.ctx.newPage(); await a2.goto(base); await H.waitReady(a2);
  assert.equal(await a2.locator('.exam-item').count(), 1);
  await a.ctx.close(); await b.ctx.close();
});

test('AC-STO-20 bộ nhớ đầy khi tạo bài hoặc lưu kết quả → chỉ hiện ERR-SYS-507-01, dữ liệu cũ còn nguyên', async () => {
  const full = () => { Storage.prototype.setItem = () => { throw new DOMException('full', 'QuotaExceededError'); }; };
  const FULL = 'Không lưu được vào bộ nhớ trình duyệt.';
  const { ctx, page } = await open({ exams: [EX] });
  const before = await H.ls(page, 'omr-exams-v1');
  await page.evaluate(full);
  await page.click('[data-act="new"]'); await page.fill('#fName', 'Bài X'); await page.click('[data-act="createExam"]');
  await page.waitForTimeout(100); assert.equal(await H.toastText(page), FULL);
  await page.click('[data-act="home"]'); await H.openExam(page, EX.name);
  await H.scanAndSave(page, cfg, '003', KEY);          // "Đã lưu SBD…" must not hide the failure
  await page.waitForTimeout(100); assert.equal(await H.toastText(page), FULL);
  assert.deepEqual(await H.ls(page, 'omr-exams-v1'), before);
  await ctx.close();
});

test('AC-RPT-08 không tải được SheetJS → ERR-RPT-503-01', async () => {
  const { ctx, page } = await open({ exams: [EX] });
  await ctx.route('**/vendor/**', r => r.abort()); await page.reload(); await H.waitReady(page);
  await H.openExam(page, EX.name); await H.tab(page, 'Kết quả'); await page.click('[data-act="xlsx"]');
  await H.waitToast(page, 'Chưa tải được thư viện Excel. Kiểm tra kết nối mạng rồi thử lại.');
  await ctx.close();
});

test('AC-RPT-08 bản artifact không có downloads: vẫn báo ERR-RPT-503-02 như 1.2-dev, không tải bằng trình duyệt, không xin persist', async () => {
  const { ctx, page } = await open({ exams: [EX], init: stubPersist(false) + 'window.claude = { use: async () => null };' });
  let dl = 0; page.on('download', () => dl++);
  await H.openExam(page, EX.name); await H.tab(page, 'Kết quả');
  assert.equal(await page.locator('[data-act="xlsx"]').count(), 0);
  assert.match(await page.textContent('.pane, main, body'), /Xuất Excel chỉ dùng được khi mở trang trong claude\.ai\./);
  await H.tab(page, 'Phiếu'); await page.click('[data-act="dlSvg"]');
  await H.waitToast(page, 'Tải file chỉ dùng được khi mở trang trong claude.ai.');
  await page.waitForTimeout(300);
  assert.equal(dl, 0); assert.equal(await page.evaluate(() => window.__persist), 0);
  await ctx.close();
});

// Phản hồi thử trên iPhone 2026-12-22: nút Back của trình duyệt (và vuốt lùi) phải quay lại trong app, không làm trang "đơ".
const atHome = page => page.waitForFunction(() => !document.querySelector('.review') && !document.querySelector('.tabs') && document.querySelector('.exam-item'));
const back = page => page.evaluate(() => history.back());

test('Back trình duyệt: từ bài, từ form tạo bài về danh sách; quay lại bằng nút trong app không để lại bước Back thừa', async () => {
  const { ctx, page, log } = await open({ exams: [EX] });
  const url = page.url();
  await H.openExam(page, EX.name); await page.waitForSelector('.tabs');
  await back(page); await atHome(page);
  assert.equal(page.url(), url);
  await page.click('[data-act="new"]'); await page.waitForSelector('#fName');
  await back(page); await atHome(page);
  await H.openExam(page, EX.name); await page.waitForSelector('.tabs');
  await page.click('.topbar [data-act="home"]'); await atHome(page);
  await page.waitForTimeout(200);
  assert.equal(await page.evaluate(() => history.state), null, 'ở danh sách: Back tiếp theo rời trang, không bấm hụt');
  assert.deepEqual(log.errors, []);
  await ctx.close();
});

test('Back trình duyệt khi đang xem bài vừa chụp: đóng màn xem bài, về bài kiểm tra; Back lần nữa về danh sách', async () => {
  const { ctx, page, log } = await open({ exams: [EX] });
  await H.openExam(page, EX.name);
  await H.scanSheet(page, cfg, '003', KEY);
  await back(page);
  await page.waitForFunction(() => !document.querySelector('.review') && document.querySelector('.tabs'));
  assert.equal(Object.keys(JSON.parse(await page.evaluate(() => localStorage.getItem('omr-exams-v1')))[0].results).length, 2, 'không tự lưu bài đang xem');
  await back(page); await atHome(page);
  assert.deepEqual(log.errors, []);
  await ctx.close();
});

test('Hai nút cạnh nhau cao bằng nhau; nút Xuất Excel không chạm vạch dưới tiêu đề', async () => {
  const { ctx, page } = await open({ exams: [EX] });
  await H.openExam(page, EX.name);
  const same = async (a, b) => {
    const [x, y] = [await page.locator(a).boundingBox(), await page.locator(b).boundingBox()];
    assert.ok(Math.abs(x.y - y.y) < 1 && Math.abs(x.height - y.height) < 1, `${a} ${JSON.stringify(x)} / ${b} ${JSON.stringify(y)}`);
  };
  await H.tab(page, 'Phiếu'); await same('[data-act="dlPng"]', '[data-act="dlSvg"]');
  await H.tab(page, 'Đáp án'); await same('[data-act="scanKey"]', '[data-act="pickKey"]');
  await H.tab(page, 'Kết quả');
  const btn = await page.locator('[data-act="xlsx"]').boundingBox(), st = await page.locator('.stats').boundingBox();
  assert.ok(st.y - (btn.y + btn.height) >= 8, `khoảng cách ${st.y - (btn.y + btn.height)}px`);
  await ctx.close();
});
