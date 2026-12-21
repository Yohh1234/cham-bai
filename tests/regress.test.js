// Regression smoke for flows touched by the Store rewrite (not TC-mapped).
const test = require('node:test');
const assert = require('node:assert/strict');
const H = require('./h1');
let h;
test.beforeEach(async () => { h = await new H.Harness().start(); });
test.afterEach(async () => { for (const d of h.devices) assert.deepEqual(d.errors || [], []); await h.stop(); });
const KEY = 'ABCDABCDABCDABCDABCD'.split('');

async function createExam(page, name) {
  await H.waitReady(page);
  await page.click('[data-act="new"]');
  await page.fill('#fName', name); await page.fill('#fClass', '6A2');
  await page.click('[data-act="createExam"]');
  await page.waitForSelector('.tab');
}
const cfgOf = e => ({ n: e.n, digits: e.digits, layoutVersion: e.layoutVersion, examCode: e.examCode });
async function fillKey(page) { await H.tab(page, 'Đáp án'); for (let i = 0; i < 20; i++) await page.click(`[data-key="${i}"][data-opt="${KEY[i]}"]`); }

test('tài khoản: tạo bài = set() có configAt; sửa tay câu = update() có modifiedAt; đổi số câu khi có kết quả = set(); xoá bài = delete()', H.accountOnly(), async () => {
  const A = await h.device('A');
  await createExam(A.page, 'Bài R');
  await A.page.waitForTimeout(700);
  const id = [...h.store.docs.keys()][0];
  let w = h.store.writes('A', id);
  assert.equal(w[0].op, 'set'); assert.ok(w[0].data.configAt > 0); assert.equal(w[0].data.syncedOnce, undefined);
  await fillKey(A.page); await A.page.waitForTimeout(700);
  assert.deepEqual(h.store.get(id).key, KEY);
  assert.equal(h.store.get(id).layoutVersion, 2);
  await H.scanAndSave(A.page, cfgOf(h.store.get(id)), '045', KEY); await A.page.waitForTimeout(700);
  await H.tab(A.page, 'Kết quả'); await A.page.click('tr[data-detail="045"]');
  await A.page.click('[data-chip="4"]'); await A.page.click('[data-pick="none"]'); await A.page.waitForTimeout(700);
  w = h.store.writes('A', id).at(-1);
  assert.equal(w.op, 'update'); assert.deepEqual(Object.keys(w.data.results), ['045']);
  assert.equal(h.store.get(id).results['045'].answers[4], null);
  assert.ok(h.store.get(id).results['045'].modifiedAt > h.store.get(id).results['045'].scannedAt - 1);
  // change n with results → confirm → set()
  await H.tab(A.page, 'Phiếu'); await A.page.fill('#fN', '25'); await A.page.click('[data-act="saveForm"]');
  await A.page.click('#dialog [data-a="yes"]'); await A.page.waitForTimeout(700);
  w = h.store.writes('A', id).at(-1);
  assert.equal(w.op, 'set'); assert.equal(h.store.get(id).n, 25); assert.deepEqual(h.store.get(id).results, {});
  // rename only → update with config fields
  await A.page.fill('#fName', 'Bài R2'); await A.page.click('[data-act="saveForm"]'); await A.page.waitForTimeout(700);
  w = h.store.writes('A', id).at(-1);
  assert.equal(w.op, 'update'); assert.equal(w.data.results, undefined); assert.equal(h.store.get(id).name, 'Bài R2');
  await H.tab(A.page, 'Phiếu'); await A.page.click('[data-act="delExam"]'); await A.page.click('#dialog [data-a="yes"]');
  await A.page.waitForTimeout(500);
  assert.equal(h.store.get(id), undefined);
});

test('không có tài khoản: lưu cục bộ, tải lại vẫn còn, không có danh sách chờ', async () => {
  const A = await h.device('A', { hasDb: false, account: true });
  await createExam(A.page, 'Bài L'); await fillKey(A.page);
  const local = (await H.ls(A.page, 'omr-exams-v1'))[0];
  assert.equal(local.layoutVersion, 2); assert.ok(local.examCode >= 1 && local.examCode <= 254);
  await H.scanAndSave(A.page, cfgOf(local), '045', KEY);
  await A.page.reload(); await H.waitReady(A.page); await H.openExam(A.page, 'Bài L');
  await H.tab(A.page, 'Kết quả');
  assert.equal(await A.page.locator('tr[data-detail="045"]').count(), 1);
  assert.equal(await H.ls(A.page, 'omr-pending-v1'), null);
  assert.equal(h.store.docs.size, 0);
});

test('chạm ngoài hộp thoại khôi phục không được coi là "Bỏ"', H.accountOnly(), async () => {
  const rec = { id: 'x1', name: 'Bài X', className: '', n: 20, digits: 3, points: 10, round: 0.25, key: KEY, roster: [], results: {}, createdAt: 1, updatedAt: 1, syncedOnce: true };
  const A = await h.device('A', { localStorage: { 'omr-exams-v1': JSON.stringify([rec]), 'omr-pending-v1': '["x1"]' } });
  await A.page.waitForSelector('#dialog');
  await A.page.mouse.click(5, 5);
  await A.page.waitForTimeout(300);
  assert.equal(await A.page.locator('#dialog').count(), 1);
  assert.deepEqual(await H.ls(A.page, 'omr-pending-v1'), ['x1']);
});
