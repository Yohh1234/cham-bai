// TC-REV-019, 020, 021 (test-cases.md 1.1.0) on harness H1. Expected values from BR-OMR-019 / ERR-REV-409-01 / AC-REV-19..21.
const test = require('node:test');
const assert = require('node:assert/strict');
const H = require('./h1');

const KEY12 = 'ABCDABCDABCD'.split('');
const ANS_10OF12 = KEY12.map((k, i) => (i === 7 || i === 10 ? 'ABCD'[('ABCD'.indexOf(k) + 2) % 4] : k)); // Q8 = B, Q11 = A (wrong)
const KEY_SHEET_Q6C = KEY12.map((k, i) => (i === 5 ? 'C' : k));
const base = o => ({ className: '', digits: 3, points: 10, round: 0.25, roster: [], results: {}, createdAt: 1, updatedAt: 1, layoutVersion: 2, ...o });
const EX12 = base({ id: 'ex12', name: 'KT 12 câu', n: 12, key: KEY12.slice(), examCode: 12 });
const KEY20 = 'ABCDABCDABCDABCDABCD'.split('');
const ROS3 = [{ sbd: '001', name: 'Trần Doãn Doanh' }, { sbd: '593', name: 'Lê Thị Thanh Thủy' }, { sbd: '003', name: 'Nguyễn Văn An' }];
const EX20 = base({ id: 'ex20', name: 'Kiểm tra thường xuyên 3 – Toán 6', className: '6A2', n: 20, key: KEY20.slice(), roster: ROS3, examCode: 137 });
const cfgOf = e => ({ n: e.n, digits: e.digits, layoutVersion: e.layoutVersion, examCode: e.examCode });
const TITLE = 'Bỏ các thay đổi chưa lưu?', TEXT = 'Các chỉnh sửa trên bài này chưa được lưu và sẽ mất.';

let h;
test.beforeEach(async () => { h = await new H.Harness().start(); });
test.afterEach(async () => { for (const d of h.devices) assert.deepEqual(d.errors || [], [], 'page errors on ' + d.name); await h.stop(); });
async function editChip(page, i, opt) { await page.click(`[data-chip="${i}"]`); await page.click(`[data-pick="${opt}"]`); }
const chip = (page, i) => page.textContent(`[data-chip="${i}"] b`);
const dialogOpen = page => page.locator('#dialog').count();
async function back(page) { await page.click('.review [data-act="closeReview"]'); await page.waitForTimeout(150); }

test('TC-REV-019 quay lại khi đã sửa câu → hộp thoại; "Ở lại" giữ nguyên câu sửa và điểm', async () => {
  h.store.seed(EX12.id, EX12);
  const A = await h.device('A');
  await H.waitReady(A.page); await H.openExam(A.page, EX12.name);
  await H.scanSheet(A.page, cfgOf(EX12), '045', ANS_10OF12);
  assert.match(await A.page.textContent('.verdict'), /10\/12 câu đúng/);
  await editChip(A.page, 7, 'A');
  const verdict = await A.page.textContent('.verdict');
  await back(A.page);
  assert.equal(await dialogOpen(A.page), 1);
  assert.equal((await A.page.textContent('#dialog h2, #dialog h3')).trim(), TITLE);
  assert.equal((await A.page.textContent('#dialog p')).trim(), TEXT);
  assert.equal((await A.page.textContent('#dialog [data-a="yes"]')).trim(), 'Bỏ thay đổi');
  await A.page.click('#dialog [data-a="no"]');
  assert.equal(await dialogOpen(A.page), 0);
  assert.equal(await A.page.locator('.review').count(), 1, 'màn hình xác nhận vẫn mở');
  assert.match(await chip(A.page, 7), /8\. A/);
  assert.equal(await A.page.textContent('.verdict'), verdict, 'điểm không đổi');
  await back(A.page); await A.page.click('#dialog [data-a="yes"]');
  assert.equal(await A.page.locator('.review').count(), 0, '"Bỏ thay đổi" thì đóng');
  assert.equal(h.store.writes('A').length, 0);
});

test('TC-REV-020 bỏ qua bài 2/3 khi đã chọn học sinh → "Bỏ thay đổi" → bài 3/3, không lưu', async () => {
  h.store.seed(EX20.id, EX20);
  const A = await h.device('A');
  await H.waitReady(A.page); await H.openExam(A.page, EX20.name);
  await H.scanBatch(A.page, cfgOf(EX20), [{ sbd: '001', answers: KEY20 }, { sbd: '5x3', answers: KEY20 }, { sbd: '003', answers: KEY20 }]);
  await A.page.click('[data-act="skip"]');                          // image 1 untouched: no dialog
  await A.page.waitForFunction(() => /Chấm bài 2\/3/.test(document.querySelector('.topbar').textContent) && document.querySelector('#sbdSel'));
  assert.equal(await dialogOpen(A.page), 0);
  await A.page.selectOption('#sbdSel', '593');
  await editChip(A.page, 0, 'B'); await editChip(A.page, 0, 'A'); // re-render must keep the chosen student
  assert.equal(await A.page.$eval('#sbdSel', s => s.value), '593');
  await A.page.click('[data-act="skip"]');
  assert.equal(await dialogOpen(A.page), 1);
  assert.equal((await A.page.textContent('#dialog p')).trim(), TEXT);
  await A.page.click('#dialog [data-a="yes"]');
  await A.page.waitForFunction(() => /Chấm bài 3\/3/.test(document.querySelector('.topbar').textContent) && document.querySelector('.verdict'));
  await A.page.waitForTimeout(700);
  assert.equal(h.store.writes('A').length, 0, 'bài 2 không được lưu');
});

test('TC-REV-021 không thay đổi thì không hỏi; quét đáp án có sửa thì hỏi', async () => {
  h.store.seed(EX12.id, EX12);
  const A = await h.device('A');
  await H.waitReady(A.page); await H.openExam(A.page, EX12.name);
  await H.scanSheet(A.page, cfgOf(EX12), '045', ANS_10OF12);
  await editChip(A.page, 0, 'A');                                  // re-pick the value already read: not a change
  await back(A.page);
  assert.equal(await dialogOpen(A.page), 0);
  assert.equal(await A.page.locator('.review').count(), 0, 'đóng ngay');
  await H.scanSheet(A.page, cfgOf(EX12), '', KEY_SHEET_Q6C, { act: 'scanKey' });
  await editChip(A.page, 5, 'B');
  await back(A.page);
  assert.equal(await dialogOpen(A.page), 1);
  assert.equal((await A.page.textContent('#dialog p')).trim(), TEXT);
});

test('TC-REV-901 màn hình lỗi mã bài không hỏi khi quay lại (ngoại lệ BR-OMR-019)', async () => {
  h.store.seed(EX12.id, EX12);
  const A = await h.device('A');
  await H.waitReady(A.page); await H.openExam(A.page, EX12.name);
  await H.scanSheet(A.page, cfgOf(EX12), '045', ANS_10OF12);
  await editChip(A.page, 7, 'A');
  await A.page.click('[data-act="skip"]'); await A.page.click('#dialog [data-a="yes"]');
  await H.scanSheet(A.page, { ...cfgOf(EX12), examCode: 99 }, '045', ANS_10OF12);
  assert.ok(await A.page.locator('.note.err').count());
  await back(A.page);
  assert.equal(await dialogOpen(A.page), 0);
  assert.equal(await A.page.locator('.review').count(), 0);
});
