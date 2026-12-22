// TC-STO-004, 006, 010, 011, 012, 013, 014 (test-cases.md 1.1.0) on harness H1.
// Expected values come from SRS 1.1.0 BR-OMR-017 / FR-OMR-STO-001 and AC-STO-*, not from the code.
// Fixture note: EX-20 is used with layout 1 here (US-TPL-05 / layout 2 is not built yet).
const test = require('node:test');
const assert = require('node:assert/strict');
const H = require('./h1');

const ID = 'ex20';
const NAME = 'Kiểm tra thường xuyên 3 – Toán 6';
const KEY = 'ABCDABCDABCDABCDABCD'.split('');
const CFG = { n: 20, digits: 3 };
const ROS3 = [{ sbd: '001', name: 'Trần Doãn Doanh' }, { sbd: '593', name: 'Lê Thị Thanh Thủy' }, { sbd: '003', name: 'Nguyễn Văn An' }];
const T = (h, m) => Date.UTC(2026, 11, 17, h - 7, m); // Vietnam time on 2026-12-17
const res = (sbd, answers, extra = {}) => ({ sbd, answers, status: answers.map(a => a ? 'ok' : 'blank'), flags: 0, scannedAt: T(9, 0), edited: false, ...extra });
// EX-20 as app 1.1 stored it (no configAt / modifiedAt: legacy fallback must apply)
const ex20 = (over = {}) => ({ id: ID, name: NAME, className: '6A2', n: 20, digits: 3, points: 10, round: 0.25,
  key: KEY.slice(), roster: ROS3, results: {}, createdAt: T(8, 0), updatedAt: T(8, 0), ...over });

let h;
test.beforeEach(async () => { h = await new H.Harness().start(); });
test.afterEach(async () => { for (const d of h.devices) assert.deepEqual(d.errors || [], [], 'page errors on ' + d.name); await h.stop(); });

async function open(page) { await H.waitReady(page); await H.openExam(page, NAME); }
const resultRows = page => page.$$eval('tr[data-detail]', trs => trs.map(t => t.getAttribute('data-detail')));
const resultWrites = (dev, id = ID) => h.store.writes(dev, id).filter(w => !w.failed);

test('TC-STO-004 ghi lỗi thì chuyển sang lưu cục bộ (ERR-SYS-503-01)', H.accountOnly(), async () => {
  h.store.seed(ID, ex20());
  const A = await h.device('A');
  await open(A.page);
  h.store.fail('update', 'unavailable', 5); h.store.fail('set', 'unavailable', 5);
  await H.scanAndSave(A.page, CFG, '001', KEY);
  await H.waitToast(A.page, 'Không lưu được lên tài khoản (unavailable). Đã lưu tạm trên máy này.');
  await H.tab(A.page, 'Kết quả');
  assert.deepEqual(await resultRows(A.page), ['001']);
  await A.page.click('[data-act="home"]').catch(() => {});
  await A.page.waitForSelector('.mode-note');
  assert.equal(await A.page.textContent('.mode-note'), 'Dữ liệu chỉ lưu trên trình duyệt này.');
  assert.deepEqual(await H.ls(A.page, 'omr-pending-v1'), [ID], 'BUG-STO-01: bài phải vào danh sách chờ đồng bộ');
});

test('TC-STO-006 10 lần chạm trong 500 ms → đúng 1 lệnh ghi, snapshot không làm mất lựa chọn', H.accountOnly(), async () => {
  h.store.seed(ID, ex20({ key: new Array(20).fill(null) }));
  const A = await h.device('A');
  await open(A.page); // opens on "Đáp án" because key is incomplete
  await A.page.waitForSelector('[data-key="0"]');
  for (let i = 0; i < 10; i++) {
    await A.page.click(`[data-key="${i}"][data-opt="${KEY[i]}"]`);
    if (i === 4) await h.store.broadcast(); // stale snapshot from the account mid-burst
  }
  await A.page.waitForTimeout(1200);
  const w = resultWrites('A');
  assert.equal(w.length, 1, 'số lệnh ghi: ' + JSON.stringify(w.map(x => x.op)));
  assert.deepEqual(h.store.get(ID).key.slice(0, 10), KEY.slice(0, 10));
  const pressed = await A.page.$$eval('[aria-pressed="true"][data-key]', b => b.length);
  assert.equal(pressed, 10);
});

test('TC-STO-010 thay đổi lưu tạm được đồng bộ lại, gộp với SBD 593 của thiết bị khác', H.accountOnly(), async () => {
  h.store.seed(ID, ex20());
  const A = await h.device('A');
  await open(A.page);
  h.store.fail('update', 'unavailable', 5, 'A'); h.store.fail('set', 'unavailable', 5, 'A');
  await H.scanAndSave(A.page, CFG, '001', KEY);
  await H.waitToast(A.page, 'Đã lưu tạm trên máy này.');
  h.store.heal();
  const B = await h.device('B');
  await open(B.page);
  await H.scanAndSave(B.page, CFG, '593', KEY);
  await B.page.waitForTimeout(900);
  assert.ok(h.store.get(ID).results['593'], 'B đã ghi 593');
  await A.page.reload();
  await H.waitToast(A.page, 'Đã đồng bộ 1 bài lưu tạm lên tài khoản.');
  const doc = h.store.get(ID);
  assert.ok(doc.results['001'] && doc.results['001'].answers.length === 20, 'tài khoản có SBD 001');
  assert.ok(doc.results['593'], 'tài khoản vẫn còn SBD 593');
  assert.deepEqual(await H.ls(A.page, 'omr-pending-v1') || [], []);
  await H.tab(B.page, 'Kết quả');
  assert.deepEqual((await resultRows(B.page)).sort(), ['001', '593'], 'thiết bị khác thấy SBD 001');
});

for (const [choice, expect] of [['Khôi phục', 'restored'], ['Bỏ', 'discarded']]) {
  test(`TC-STO-014 bài chờ đồng bộ đã bị xoá trên tài khoản → "${choice}"`, H.accountOnly(), async () => {
    const local = { ...ex20({ results: { '001': res('001', KEY, { modifiedAt: T(9, 5) }) } }), syncedOnce: true };
    const A = await h.device('A', { localStorage: { 'omr-exams-v1': JSON.stringify([local]), 'omr-pending-v1': JSON.stringify([ID]) } });
    await A.page.waitForSelector('#dialog', { timeout: 8000 });
    assert.equal((await A.page.textContent('#dialog p')).trim(),
      `Bài “${NAME}” đã bị xoá trên tài khoản, nhưng máy này còn thay đổi chưa đồng bộ. Khôi phục bài này?`);
    await A.page.locator('#dialog button', { hasText: choice }).click();
    await A.page.waitForTimeout(800);
    if (expect === 'restored') {
      const doc = h.store.get(ID);
      assert.ok(doc && doc.results['001'], 'bài được ghi lại lên tài khoản');
      assert.equal(doc.syncedOnce, undefined, 'cờ syncedOnce chỉ lưu cục bộ');
      const B = await h.device('B'); await H.waitReady(B.page);
      // Máy CI chậm: .busy có thể chưa kịp hiện khi waitReady chạy, nên chờ đến khi bài xuất hiện.
      await B.page.locator('.exam-item', { hasText: NAME }).first().waitFor({ timeout: 8000 }).catch(() => {});
      assert.equal(await B.page.locator('.exam-item', { hasText: NAME }).count(), 1, 'xuất hiện trên thiết bị khác');
    } else {
      assert.equal(h.store.get(ID), undefined, 'không ghi lên tài khoản');
      assert.deepEqual(await H.ls(A.page, 'omr-pending-v1') || [], []);
      assert.ok(!(await H.ls(A.page, 'omr-exams-v1') || []).some(e => e.id === ID), 'bị xoá khỏi máy này');
      assert.equal(await A.page.locator('.exam-item', { hasText: NAME }).count(), 0);
    }
  });
}

test('TC-STO-011 hai thiết bị chấm cùng bài không ghi đè nhau', H.accountOnly('bản GitHub chỉ gộp khi nhập file sao lưu: kiểm ở US-STO-05 (4b)'), async () => {
  h.store.seed(ID, ex20());
  const A = await h.device('A'), B = await h.device('B');
  await open(A.page); await open(B.page);
  await Promise.all([H.scanAndSave(A.page, CFG, '001', KEY), H.scanAndSave(B.page, CFG, '593', KEY)]);
  await A.page.waitForTimeout(1200);
  for (const d of [A, B]) { await H.tab(d.page, 'Kết quả'); assert.deepEqual((await resultRows(d.page)).sort(), ['001', '593'], d.name); }
  for (const [dev, sbd] of [['A', '001'], ['B', '593']]) {
    const w = resultWrites(dev);
    assert.equal(w.length, 1, dev);
    assert.equal(w[0].op, 'update', dev);
    assert.deepEqual(Object.keys(w[0].data).sort(), ['results', 'updatedAt'], dev);
    assert.deepEqual(Object.keys(w[0].data.results), [sbd], dev);
  }
});

test('TC-STO-012 xoá kết quả bằng bản ghi đánh dấu xoá', async () => {
  h.store.seed(ID, ex20({ results: { '001': res('001', KEY), '593': res('593', KEY) } }));
  const A = await h.device('A');
  await open(A.page);
  await H.tab(A.page, 'Kết quả');
  await A.page.click('tr[data-detail="001"]');
  await A.page.click('[data-act="delResult"]');
  await A.page.click('#dialog [data-a="yes"]');
  await A.page.waitForTimeout(900);
  const w = resultWrites('A');
  assert.equal(w.length, 1);
  if (H.ACCOUNT) { assert.equal(w[0].op, 'update'); assert.deepEqual(Object.keys(w[0].data.results), ['001']); }
  assert.ok(w[0].data.results['001'].deletedAt > 0);
  assert.deepEqual(await resultRows(A.page), ['593']);
  assert.equal(await A.page.textContent('.stat b'), '1');
  assert.match(await A.page.locator('.sheet', { hasText: 'Chưa chấm' }).textContent(), /001 Trần Doãn Doanh/);
  await A.page.click('[data-act="xlsx"]');
  await A.page.waitForTimeout(600);
  const rows = H.readXlsx(A.downloads[0].buf);
  assert.deepEqual(rows.slice(1).map(r => r[1]), ['593'], 'Excel không có dòng SBD 001');
  await A.page.reload(); await open(A.page);
  await H.tab(A.page, 'Kết quả');
  assert.deepEqual(await resultRows(A.page), ['593'], 'sau khi tải lại vẫn ẩn SBD 001');
  // step 2: grade SBD 001 again
  const file = await H.sheetPng(A.page, CFG, '001', KEY, require('path').join(H.TMP, 're001.png'));
  await H.tab(A.page, 'Chấm');
  const [fc] = await Promise.all([A.page.waitForEvent('filechooser'), A.page.click('[data-act="capture"]')]);
  await fc.setFiles(file);
  await A.page.waitForSelector('[data-act="saveResult"]');
  assert.equal((await A.page.textContent('[data-act="saveResult"]')).trim(), 'Lưu kết quả', 'bản ghi đã xoá không tính là "đã chấm"');
  await A.page.click('[data-act="saveResult"]');
  await A.page.waitForTimeout(900);
  await H.tab(A.page, 'Kết quả');
  assert.deepEqual((await resultRows(A.page)).sort(), ['001', '593']);
  assert.equal(h.store.get(ID).results['001'].deletedAt, null);
});

test('TC-STO-013 gộp theo modifiedAt từng SBD; loại kết quả của bố cục cũ', H.accountOnly('bản GitHub chỉ gộp khi nhập file sao lưu: kiểm ở US-STO-05 (4b)'), async () => {
  // Part 1: account 001 last changed 10:00 (legacy: modifiedAt absent, scannedAt 10:00);
  // device edited Q5 at 10:05 while the account write failed, scannedAt still 09:50.
  const remoteAns = KEY.slice(); remoteAns[4] = 'D';
  h.store.seed(ID, ex20({ results: { '001': res('001', remoteAns, { scannedAt: T(10, 0) }) } }));
  const localAns = KEY.slice();
  const local1 = { ...ex20({ results: { '001': res('001', localAns, { scannedAt: T(9, 50), modifiedAt: T(10, 5), edited: true }) } }), syncedOnce: true };
  // Part 2: other exam. Account changed to 25 questions later (configAt newer); device still has 20-question result 003.
  const ID2 = 'ex20b';
  h.store.seed(ID2, ex20({ id: ID2, name: 'KT 15 phút – Toán 6', n: 25, key: new Array(25).fill('A'), configAt: T(11, 0), updatedAt: T(11, 0) }));
  const local2 = { ...ex20({ id: ID2, name: 'KT 15 phút – Toán 6', configAt: T(10, 0), updatedAt: T(11, 30),
    results: { '003': res('003', KEY, { modifiedAt: T(11, 30) }) } }), syncedOnce: true };
  const A = await h.device('A', { localStorage: { 'omr-exams-v1': JSON.stringify([local1, local2]), 'omr-pending-v1': JSON.stringify([ID, ID2]) } });
  await H.waitToast(A.page, 'Đã đồng bộ 2 bài lưu tạm lên tài khoản.');
  const d1 = h.store.get(ID);
  assert.equal(d1.results['001'].answers[4], 'A', 'bản sửa lúc 10:05 thắng');
  assert.equal(d1.results['001'].modifiedAt, T(10, 5));
  const d2 = h.store.get(ID2);
  assert.equal(d2.n, 25);
  assert.ok(!d2.results['003'] || d2.results['003'].deletedAt, 'không còn kết quả 003 của bố cục 20 câu');
  for (const w of resultWrites('A').concat(h.store.writes('A', ID2).filter(x => !x.failed))) assert.equal(w.op, 'update', 'mỗi bài một update()');
  assert.equal(resultWrites('A').length, 1);
  assert.ok(h.store.writes('A', ID2).length <= 1, 'tối đa 1 update; không có chênh lệch thì không ghi (rule 5)');
});

test('TC-STO-902 bản lưu tạm của tài khoản khác không được đồng bộ vào tài khoản này', H.accountOnly(), async () => {
  const local = { ...ex20({ results: { '001': res('001', KEY, { modifiedAt: T(9, 5) }) } }), syncedOnce: false, ownerId: 'u-other' };
  const A = await h.device('A', { localStorage: { 'omr-exams-v1': JSON.stringify([local]), 'omr-pending-v1': JSON.stringify([ID]) } });
  await H.waitReady(A.page); await A.page.waitForTimeout(800);
  assert.equal(h.store.get(ID), undefined);
  assert.deepEqual(await H.ls(A.page, 'omr-pending-v1'), [ID], 'vẫn giữ để chủ tài khoản kia đồng bộ');
});
