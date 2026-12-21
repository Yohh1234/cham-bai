// TC-TPL-001, 003, 013, 014, 015 and TC-SCN-019, 020, 021 (test-cases.md 1.1.0) on harness H1.
// Expected values come from BR-OMR-015/016, AC-TPL-* and AC-SCN-19..21.
const test = require('node:test');
const assert = require('node:assert/strict');
const H = require('./h1');

const KEY = 'ABCDABCDABCDABCDABCD'.split('');
const KEY_B = 'DCBADCBADCBADCBADCBA'.split('');
const base = (o) => ({ className: '', n: 20, digits: 3, points: 10, round: 0.25, key: KEY.slice(), roster: [], results: {}, createdAt: 1, updatedAt: 1, ...o });
const EX20 = base({ id: 'ex20', name: 'Kiểm tra thường xuyên 3 – Toán 6', className: '6A2', examCode: 137, layoutVersion: 2, updatedAt: 3 });
const EX20B = base({ id: 'ex20b', name: 'KT 15 phút – Toán 6', className: '6A3', key: KEY_B.slice(), examCode: 42, layoutVersion: 2, updatedAt: 2 });
const EXV1 = base({ id: 'exv1', name: 'Bài cũ bố cục 1' });
const cfgOf = e => ({ n: e.n, digits: e.digits, layoutVersion: e.layoutVersion, examCode: e.examCode });
const ERR_409_02 = 'Phiếu này thuộc bài kiểm tra khác (KT 15 phút – Toán 6 – 6A3, mã 042). Kiểm tra lại chồng bài đang chấm.';
const ERR_422_04 = 'Không đọc được mã bài ở cạnh dưới khối phiếu. Chụp lại sao cho cạnh dưới rõ nét, không bị che hoặc loá.';

let h;
test.beforeEach(async () => { h = await new H.Harness().start(); });
test.afterEach(async () => { for (const d of h.devices) assert.deepEqual(d.errors || [], [], 'page errors on ' + d.name); await h.stop(); });
async function openTab(page, name, t) { await H.waitReady(page); await H.openExam(page, name); await H.tab(page, t); }
// Exam-code squares drawn in the preview SVG, as a bit string left → right (cells: 3 mm squares, 5 mm pitch)
const previewBits = page => page.evaluate(() => {
  const svg = document.querySelector('#tplBox svg');
  const sq = [...svg.querySelectorAll('rect')].filter(r => +r.getAttribute('width') === 3 && +r.getAttribute('height') === 3);
  const vb = svg.viewBox.baseVal, x0 = vb.width / 2 - 19;
  const bits = new Array(8).fill('0');
  sq.forEach(r => { bits[Math.round((+r.getAttribute('x') - x0) / 5)] = '1'; });
  return { bits: bits.join(''), y: sq.map(r => +r.getAttribute('y') + 1.5), W: vb.width, H: vb.height };
});

test('TC-TPL-013 + TC-TPL-001 khối phiếu bố cục 2 của EX-20: dải mã 10001001, dòng hướng dẫn, mã bài, kích thước', async () => {
  h.store.seed(EX20.id, EX20);
  const A = await h.device('A');
  await openTab(A.page, EX20.name, 'Phiếu');
  const p = await previewBits(A.page);
  assert.equal(p.bits, '10001001');
  const L = await A.page.evaluate(c => OMR.layout(c), cfgOf(EX20));
  const yMarker = L.markers[3].y;
  p.y.forEach(y => assert.ok(Math.abs(y - yMarker) < 0.01, 'tâm ô mã nằm trên đường nối tâm 2 ô định vị dưới'));
  const svgText = await A.page.$eval('#tplBox svg', s => s.textContent);
  assert.match(svgText, /Tô kín bằng bút chì hoặc mực đen\/xanh\. Không dùng mực đỏ\./);
  const tab = await A.page.textContent('.sheet');
  assert.match(tab, /Mã bài: 137/);
  assert.match(tab, /Kích thước in chuẩn: 12,6 × 9,2 cm/);
  assert.equal(L.cols, 2); assert.equal(L.rows, 10); assert.equal(L.sbd.length, 3);
});

test('TC-TPL-003 kích thước bố cục 2 ở giá trị biên', async () => {
  const A = await h.device('A');
  await H.waitReady(A.page);
  for (const [n, digits, cols, rows, size] of [[1, 3, 1, 1, '8,8 × 9,2'], [60, 3, 3, 20, '16,4 × 15,2'], [100, 3, 3, 34, '16,4 × 23,6'], [100, 6, 3, 34, '18,3 × 23,6']]) {
    const id = 'b' + n + digits;
    h.store.seed(id, base({ id, name: `Biên ${n}-${digits}`, n, digits, key: new Array(n).fill('A'), examCode: n + digits, layoutVersion: 2 }));
    await A.page.reload();
    await openTab(A.page, `Biên ${n}-${digits}`, 'Phiếu');
    const L = await A.page.evaluate(c => OMR.layout(c), { n, digits, layoutVersion: 2 });
    assert.deepEqual([L.cols, L.rows], [cols, rows], `${n}/${digits}`);
    assert.match(await A.page.textContent('.sheet'), new RegExp(`Kích thước in chuẩn: ${size} cm`), `${n}/${digits}`);
  }
});

test('TC-TPL-014 hai bài cùng cấu hình khác mã; đổi số câu thì đổi mã', async () => {
  h.store.seed(EX20.id, EX20);
  const A = await h.device('A');
  await H.waitReady(A.page);
  await A.page.click('[data-act="new"]');
  await A.page.fill('#fName', 'Bài thứ hai'); await A.page.click('[data-act="createExam"]');
  await A.page.waitForTimeout(800);
  const id2 = [...h.store.docs.keys()].find(k => k !== EX20.id);
  const d2 = h.store.get(id2);
  assert.equal(d2.layoutVersion, 2);
  assert.ok(Number.isInteger(d2.examCode) && d2.examCode >= 1 && d2.examCode <= 254 && d2.examCode !== 137, 'mã ' + d2.examCode);
  await A.page.fill('#fN', '25'); await A.page.click('[data-act="saveForm"]');
  await H.waitToast(A.page, 'Đã lưu. Tải lại khối phiếu mới để in.');
  await A.page.waitForTimeout(800);
  const d3 = h.store.get(id2);
  assert.equal(d3.n, 25);
  assert.ok(d3.examCode >= 1 && d3.examCode <= 254 && d3.examCode !== d2.examCode && d3.examCode !== 137, 'mã mới ' + d3.examCode);
});

test('TC-TPL-902 bài bố cục 1 được nâng lên bố cục 2 khi đổi số chữ số SBD', async () => {
  h.store.seed(EXV1.id, EXV1);
  const A = await h.device('A');
  await openTab(A.page, EXV1.name, 'Phiếu');
  assert.doesNotMatch(await A.page.textContent('.sheet'), /Mã bài/);
  await A.page.selectOption('#fD', '4'); await A.page.click('[data-act="saveForm"]');
  await H.waitToast(A.page, 'Đã lưu. Tải lại khối phiếu mới để in.');
  await A.page.waitForTimeout(800);
  const d = h.store.get(EXV1.id);
  assert.equal(d.layoutVersion, 2); assert.ok(d.examCode >= 1 && d.examCode <= 254);
  assert.match(await A.page.textContent('.sheet'), new RegExp('Mã bài: ' + String(d.examCode).padStart(3, '0')));
});

test('TC-TPL-015 hết 254 mã thì không tạo bài; khối nhỏ nhất: dải mã cách ô định vị ≥ 13 mm, dòng hướng dẫn bị cắt "…"', async () => {
  for (let c = 1; c <= 254; c++) h.store.seed('c' + c, base({ id: 'c' + c, name: 'Bài ' + c, examCode: c, layoutVersion: 2 }));
  const A = await h.device('A');
  await H.waitReady(A.page);
  await A.page.click('[data-act="new"]');
  await A.page.fill('#fName', 'Bài 255'); await A.page.click('[data-act="createExam"]');
  await H.waitToast(A.page, 'Đã dùng hết 254 mã bài. Xoá các bài không còn dùng để tạo bài mới.');
  await A.page.waitForTimeout(700);
  assert.equal(h.store.docs.size, 254, 'không có bài mới');
  const r = await A.page.evaluate(() => {
    const cfg = { n: 1, digits: 2, layoutVersion: 2, examCode: 85 };
    const L = OMR.layout(cfg);
    const div = document.createElement('div'); div.innerHTML = OMR.templateSVG(cfg, 'T');
    const t = [...div.querySelectorAll('text')].find(e => /^Tô kín bằng/.test(e.textContent));
    return { L, text: t.textContent, fs: +t.getAttribute('font-size'), x: +t.getAttribute('x'), anchor: t.getAttribute('text-anchor') };
  });
  const { L } = r;
  const stripL = L.code[0].x - 1.5, stripR = L.code[7].x + 1.5;
  const mL = L.markers[3].x + L.m / 2, mR = L.markers[2].x - L.m / 2;
  assert.ok(stripL - mL >= 13 - 1e-9 && mR - stripR >= 13 - 1e-9, `khoảng cách ${stripL - mL} / ${mR - stripR}`);
  assert.equal(r.fs, 2.2);
  assert.ok(r.text.endsWith('…'), r.text);
  assert.ok(L.guide.y1 <= L.markers[3].y - L.m / 2, 'dòng hướng dẫn nằm trên hàng ô định vị dưới');
  assert.ok(L.guide.x0 >= L.markers[3].x + L.m / 2 + 1 && L.guide.x1 <= L.markers[2].x - L.m / 2 - 1, 'không chồng lên ô định vị');
});

test('TC-SCN-019 phiếu đúng bài (mã 137) được chấm bình thường', async () => {
  h.store.seed(EX20.id, EX20);
  const A = await h.device('A');
  await H.waitReady(A.page); await H.openExam(A.page, EX20.name);
  await H.scanSheet(A.page, cfgOf(EX20), '593', KEY);
  assert.equal(await A.page.locator('.note.err').count(), 0);
  assert.match(await A.page.textContent('.verdict'), /20\/20 câu đúng/);
  assert.equal(await A.page.locator('.chip').count(), 20);
});

test('TC-SCN-020 phiếu của bài khác bị từ chối, cả khi quét phiếu đáp án', async () => {
  h.store.seed(EX20.id, EX20); h.store.seed(EX20B.id, EX20B);
  const A = await h.device('A');
  await H.waitReady(A.page); await H.openExam(A.page, EX20.name);
  await H.scanSheet(A.page, cfgOf(EX20B), '593', KEY);
  assert.equal((await A.page.textContent('.note.err')).trim(), ERR_409_02);
  assert.equal(await A.page.locator('.verdict').count(), 0, 'không hiển thị điểm');
  assert.equal((await A.page.textContent('[data-act="skip"]')).trim(), 'Đóng'); // last image of the batch
  assert.equal(await A.page.locator('[data-act="retake"]').count(), 1);
  await A.page.click('[data-act="skip"]');
  await H.scanSheet(A.page, cfgOf(EX20B), '', KEY_B, { act: 'scanKey' });
  assert.equal((await A.page.textContent('.note.err')).trim(), ERR_409_02);
  assert.equal(await A.page.locator('[data-act="useKey"]').count(), 0);
  await A.page.click('[data-act="skip"]');
  assert.deepEqual(h.store.get(EX20.id).key, KEY, 'đáp án EX-20 không đổi');
  assert.equal(h.store.writes('A').length, 0);
});

test('TC-SCN-021 bố cục 1 không kiểm tra mã; dải mã bị tô bút chì nhạt thì từ chối (ERR-SCN-422-04)', async () => {
  h.store.seed(EXV1.id, EXV1); h.store.seed(EX20.id, EX20);
  const A = await h.device('A');
  await H.waitReady(A.page); await H.openExam(A.page, EXV1.name);
  await H.scanSheet(A.page, cfgOf(EXV1), '593', KEY);
  assert.equal(await A.page.locator('.note.err').count(), 0);
  assert.match(await A.page.textContent('.verdict'), /20\/20 câu đúng/);
  await A.page.click('[data-act="skip"]'); await A.page.click('[data-act="home"]');
  await H.openExam(A.page, EX20.name);
  await H.scanSheet(A.page, cfgOf(EX20), '593', KEY, { opts: { smudgeCode: [1, 2] } }); // 137 = 1 0 0 0 1 0 0 1
  assert.equal((await A.page.textContent('.note.err')).trim(), ERR_422_04);
  assert.equal(await A.page.locator('.verdict').count(), 0);
  assert.equal(await A.page.locator('[data-act="saveResult"]').count(), 0);
  assert.deepEqual(h.store.get(EX20.id).results, {});
});
