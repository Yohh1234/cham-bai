// CR-2026-009 on harness H1: TC-EXM-022..024, TC-EXM-902, TC-REV-023..025 (test-cases.md 1.3.0).
// Expected values come from SRS 1.3.0 (BR-OMR-020, FR-OMR-EXM-004/006, FR-OMR-REV-002/006) and AC 1.3.0.
const test = require('node:test');
const assert = require('node:assert/strict');
const H = require('./h1');

const KEY = 'ABCDABCDABCDABCDABCD'.split('');
const CFG = { n: 20, digits: 3 };
const T = (h, m) => Date.UTC(2026, 11, 17, h - 7, m);
const roster = k => Array.from({ length: k }, (_, i) => ({ sbd: String(i + 1).padStart(3, '0'), name: 'Học sinh ' + (i + 1) }));
const ROS3 = [{ sbd: '001', name: 'Trần Doãn Doanh' }, { sbd: '593', name: 'Lê Thị Thanh Thủy' }, { sbd: '003', name: 'Nguyễn Văn An' }];
const wrongAt = (idx) => KEY.map((k, i) => idx.includes(i) ? (k === 'A' ? 'B' : 'A') : k);
const res = (sbd, answers, status) => ({ sbd, answers, status: status || answers.map(a => a ? 'ok' : 'blank'), flags: (status || []).filter(s => s === 'uncertain' || s === 'multi').length, scannedAt: T(9, 0), modifiedAt: T(9, 0), edited: false });
const exam = (id, name, over = {}) => ({ id, name, className: '6A2', n: 20, digits: 3, points: 10, round: 0.25, key: KEY.slice(), roster: [], results: {}, createdAt: T(8, 0), updatedAt: T(8, 0), configAt: T(8, 0), ...over });

let h;
test.beforeEach(async () => { h = await new H.Harness().start(); });
test.afterEach(async () => { for (const d of h.devices) assert.deepEqual(d.errors || [], [], 'page errors on ' + d.name); await h.stop(); });
const texts = (page, sel) => page.$$eval(sel, els => els.map(e => e.textContent.trim()));

test('TC-EXM-022 từ 960 px danh sách bài luôn ở khung trái (BR-OMR-020)', async () => {
  h.store.seed('e1', exam('e1', 'EX-20', { examCode: 42, layoutVersion: 2, updatedAt: T(10, 0) }));
  h.store.seed('e2', exam('e2', 'KT hai', { updatedAt: T(9, 0) }));
  h.store.seed('e3', exam('e3', 'KT ba', { updatedAt: T(8, 0) }));
  const A = await h.device('A'); const p = A.page;
  await p.setViewportSize({ width: 1280, height: 800 }); await H.waitReady(p);
  await H.openExam(p, 'EX-20');
  assert.equal(await p.locator('.side .exam-item').count(), 3);
  assert.match(await p.textContent('.exam-item.sel'), /EX-20/);
  assert.equal(await p.textContent('.stamp'), 'Mã 042');
  assert.equal(await p.locator('.pane .tab').count(), 5);
  await p.click('[data-act="home"]');
  assert.equal(await p.textContent('.pane-empty'), 'Chọn một bài ở danh sách bên trái.');
  assert.equal(await p.locator('.exam-item.sel').count(), 0);
  await p.setViewportSize({ width: 900, height: 800 });
  await p.waitForFunction(() => !document.querySelector('.side'));
  assert.equal(await p.locator('.exam-item').count(), 3);
  assert.equal(await p.textContent('.topbar h1'), 'Chấm trắc nghiệm');
});

test('TC-EXM-023 dòng trạng thái dưới mỗi tab (FR-OMR-EXM-006)', async () => {
  const results = {}; for (let i = 1; i <= 8; i++) { const s = String(i).padStart(3, '0'); results[s] = res(s, wrongAt([0, 1, 2, 3, 4])); }   // 15/20 → 7,5
  h.store.seed('e1', exam('e1', 'EX-20', { examCode: 42, layoutVersion: 2, roster: roster(32), results }));
  const A = await h.device('A'); const p = A.page;
  await H.waitReady(p); await H.openExam(p, 'EX-20');
  assert.deepEqual(await texts(p, '.tab .ts'), ['Mã 042', 'Đủ 20 câu', '32 học sinh', '8/32 bài', 'Trung bình 7,5']);
  assert.deepEqual(await texts(p, '.tab .tt'), ['Phiếu', 'Đáp án', 'Danh sách lớp', 'Chấm bài', 'Kết quả (8)']);
  await H.tab(p, 'Đáp án'); await p.click('[data-key="2"][data-opt="C"]');
  assert.equal(await p.textContent('[data-tab="dapan"] .tt'), 'Đáp án (1)');
  assert.equal(await p.textContent('[data-tab="dapan"] .ts'), 'Cần đủ đáp án trước khi chấm');
});

test('TC-EXM-024 dòng gợi ý và chấm đủ lớp thì mở tab Kết quả (FR-OMR-EXM-004)', async () => {
  h.store.seed('e1', exam('e1', 'EX-20', { roster: ROS3, results: { '001': res('001', KEY), '593': res('593', KEY), '003': res('003', KEY) }, updatedAt: T(10, 0) }));
  h.store.seed('e2', exam('e2', 'KT mới', { updatedAt: T(9, 0) }));
  h.store.seed('e3', exam('e3', 'KT thiếu', { key: [null, ...KEY.slice(1)], updatedAt: T(8, 0) }));
  const A = await h.device('A'); const p = A.page;
  await H.waitReady(p); await p.waitForSelector('.exam-item .nx');   // list arrives with the first db snapshot
  assert.deepEqual(await texts(p, '.exam-item .nx'), ['Mở để xem kết quả', 'Mở để chấm bài', 'Mở để nhập đáp án']);
  await H.openExam(p, 'EX-20');
  assert.equal(await p.getAttribute('.tab[aria-selected="true"]', 'data-tab'), 'ketqua');
  assert.equal(await p.textContent('.tab[aria-selected="true"] .tt'), 'Kết quả (3)');
  await p.click('[data-act="home"]'); await H.openExam(p, 'KT mới');
  assert.equal(await p.getAttribute('.tab[aria-selected="true"]', 'data-tab'), 'cham');
});

test('TC-EXM-902 bố cục 360–1280 px không cuộn ngang (NFR-USA-001)', async () => {
  const results = { '001': res('001', wrongAt([3])) };
  h.store.seed('e1', exam('e1', 'Kiểm tra thường xuyên 3 – Toán 6 lớp chọn', { examCode: 137, layoutVersion: 2, cloneSeq: 1, roster: ROS3, results }));
  const A = await h.device('A'); const p = A.page; await H.waitReady(p);
  const bad = [];
  for (const w of [360, 390, 768, 960, 1280]) {
    await p.setViewportSize({ width: w, height: 800 });
    await p.click('[data-act="home"]').catch(() => {});
    const chk = async n => { const [sw, cw] = await p.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]); if (sw > cw) bad.push(`${w}px ${n}: ${sw}>${cw}`); };
    await chk('danh sách'); await H.openExam(p, 'Kiểm tra thường xuyên');
    for (const t of ['Phiếu', 'Đáp án', 'Danh sách lớp', 'Chấm', 'Kết quả']) { await H.tab(p, t); await chk(t); }
    await p.click('tr[data-detail="001"]'); await p.click('[data-chip="0"]'); await chk('chi tiết');
  }
  assert.deepEqual(bad, []);
});

// Detail view of result 005: câu 7 uncertain, câu 19 tô nhiều ô, 6 câu khác sai → Sai 7
const flagged = () => { const a = wrongAt([2, 4, 9, 11, 13, 15]); const st = a.map(() => 'ok'); st[6] = 'uncertain'; a[18] = null; st[18] = 'multi'; return res('005', a, st); };
async function openDetail(width) {
  h.store.seed('e1', exam('e1', 'EX-20', { roster: [...ROS3, { sbd: '005', name: 'Phạm Gia Bảo' }], results: { '005': flagged() } }));
  const A = await h.device('A'); const p = A.page;
  await p.setViewportSize({ width, height: 900 }); await H.waitReady(p);
  await H.openExam(p, 'EX-20'); await H.tab(p, 'Kết quả'); await p.click('tr[data-detail="005"]');
  return p;
}
const chipIds = p => p.$$eval('.chips .chip', cs => cs.map(c => +c.dataset.chip));

test('TC-REV-023 lọc câu cần xem và câu sai (FR-OMR-REV-006)', async () => {
  const p = await openDetail(390);
  assert.deepEqual(await texts(p, '.fbtn'), ['Tất cả 20', 'Cần xem 2', 'Sai 7']);
  assert.equal(await p.getAttribute('.fbtn[aria-pressed="true"]', 'data-filter'), 'all');
  await p.click('[data-filter="flag"]'); assert.deepEqual(await chipIds(p), [6, 18]);
  await p.click('[data-filter="wrong"]'); assert.deepEqual(await chipIds(p), [2, 4, 9, 11, 13, 15, 18]);
});

test('TC-REV-024 ô sửa mở ngay dưới hàng chứa câu (FR-OMR-REV-002)', async () => {
  const p = await openDetail(390);
  const cols = await p.$eval('.chips', g => getComputedStyle(g).gridTemplateColumns.split(' ').length);
  assert.equal(cols, 3);
  await p.click('[data-chip="4"]');   // câu 5 → sau câu 6, trước câu 7
  assert.equal(await p.$eval('.chips .picker', e => e.previousElementSibling.dataset.chip), '5');
  assert.equal(await p.$eval('.chips .picker', e => e.nextElementSibling.dataset.chip), '6');
  for (const b of await p.$$('.picker .bub')) { const r = await b.boundingBox(); assert.ok(r.width >= 44 && r.height >= 44, JSON.stringify(r)); }
  await p.click('[data-chip="7"]');   // câu 8 → sau câu 9
  assert.equal(await p.locator('.picker').count(), 1);
  assert.match(await p.textContent('.picker .lbl'), /Câu 8/);
  assert.equal(await p.$eval('.chips .picker', e => e.previousElementSibling.dataset.chip), '8');
});

test('TC-REV-025 bộ lọc về "Tất cả": nút 0 câu, ảnh mới, chi tiết (FR-OMR-REV-006)', async () => {
  const p = await openDetail(390);
  await p.click('[data-filter="flag"]');
  await p.click('[data-chip="6"]'); await p.click('.picker [data-pick="C"]');
  await p.click('[data-chip="18"]'); await p.click('.picker [data-pick="B"]');
  assert.equal(await p.textContent('[data-filter="flag"]'), 'Cần xem 0');
  assert.equal(await p.getAttribute('[data-filter="flag"]', 'disabled'), '');
  assert.equal(await p.getAttribute('.fbtn[aria-pressed="true"]', 'data-filter'), 'all');
  assert.equal(await p.locator('.chips .chip').count(), 20);
  // review: filter chosen on image 1/2 is reset on image 2/2
  await p.click('[data-act="closeDetail"]');
  await H.scanBatch(p, CFG, [{ sbd: '001', answers: wrongAt([1, 2]) }, { sbd: '593', answers: wrongAt([5]) }]);
  await p.click('[data-filter="wrong"]'); assert.deepEqual(await chipIds(p), [1, 2]);
  await p.click('[data-act="saveResult"]');
  await p.waitForFunction(() => /Chấm bài 2\/2/.test(document.querySelector('.topbar').textContent) && document.querySelector('.verdict'));
  assert.equal(await p.getAttribute('.fbtn[aria-pressed="true"]', 'data-filter'), 'all');
});
