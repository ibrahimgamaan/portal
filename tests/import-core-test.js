// تشغيل: node tests/import-core-test.js  — بيانات تجريبية فقط (لا ملفات شخصية)
const fs = require('fs'), path = require('path'), assert = require('assert');
const C = require(path.join(__dirname, '..', 'masrouf', 'import-core.js'));
let ok = 0; const t = (name, fn) => { try { fn(); ok++; } catch (e) { console.log('FAIL', name, '\n  ', e.message); process.exitCode = 1; } };

// ---- قارئ xls مقابل xlrd على ملف تجريبي كبير (يتجاوز حدود CONTINUE داخل جدول النصوص)
t('xls reader == xlrd on fixture', () => {
  const rows = C.readXLS(fs.readFileSync(path.join(__dirname, 'fixtures', 'sample-old-app.xls')))[0].rows;
  const ref = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'sample-old-app.cells.json'), 'utf8'));
  assert.strictEqual(rows.length, ref.length);
  for (let r = 0; r < ref.length; r++) for (let c = 0; c < ref[r].length; c++) assert.strictEqual(rows[r][c], ref[r][c], `cell ${r},${c}`);
});
t('columns + records from fixture', () => {
  const rows = C.readXLS(fs.readFileSync(path.join(__dirname, 'fixtures', 'sample-old-app.xls')))[0].rows;
  const cols = C.detectColumns(rows[0]); assert.deepStrictEqual([cols.date, cols.amount, cols.leaf, cols.parent, cols.note], [9, 6, 7, 8, 0]);
  const {records, bad} = C.toRecords(rows, cols); assert.strictEqual(records.length, 1500); assert.strictEqual(bad.length, 0);
  assert.ok(records.every(r => r.type === 'exp' && r.amount > 0 && /^\d{4}-\d\d-\d\d$/.test(r.date)));
});

// ---- التواريخ والمبالغ
t('dates', () => {
  const d = C.parseDateTime;
  assert.deepStrictEqual(d('30 نوفمبر، 2026 12:10 AM'), {date: '2026-11-30', time: '00:10'});
  assert.deepStrictEqual(d('28 ابريل، 2026 06:55 PM'), {date: '2026-04-28', time: '18:55'});
  assert.deepStrictEqual(d('28 أبريل، 2026 11:19 AM'), {date: '2026-04-28', time: '11:19'});
  assert.deepStrictEqual(d('٢٨ مارس، ٢٠٢٦ ٠٩:٠٥ م'), {date: '2026-03-28', time: '21:05'});
  assert.deepStrictEqual(d('2026-11-23 18:59:10'), {date: '2026-11-23', time: '18:59'});
  assert.deepStrictEqual(d('23/11/2026'), {date: '2026-11-23', time: ''});
  assert.deepStrictEqual(d(46000.5), {date: '2025-12-09', time: '12:00'});
  assert.strictEqual(d('غير تاريخ'), null);
});
t('amounts', () => {
  const a = C.parseAmount;
  assert.strictEqual(a(-53), -53); assert.strictEqual(a('1,234.50'), 1234.5); assert.strictEqual(a('-45.5 ر.س'), -45.5); assert.strictEqual(a('(30)'), -30); assert.strictEqual(a('٤٥٫٥'), 45.5); assert.strictEqual(a('abc'), null);
});
t('CSV', () => {
  const r = C.readCSV('﻿التاريخ,المبلغ,الملاحظة\n2026-11-01,"1,200",\"قال ""مرحبا""\"\n')[0].rows;
  assert.deepStrictEqual(r[1], ['2026-11-01', '1,200', 'قال "مرحبا"']);
});
t('category suggestions', () => {
  const s = C.suggestTarget;
  assert.strictEqual(s('المطاعم', 'المطاعم والكافيهات', ''), 'food'); assert.strictEqual(s('الإنترنت', 'فواتير', ''), 'telecom');
  assert.strictEqual(s('مصاريف اضافية للمناسبات والطوارئ', 'مصاريف الأهل باليمن', 'لسداد دين صلاح'), 'parentx');
  assert.strictEqual(s('مصاريف اضافية للمناسبات والطوارئ', 'مصاريف الأهل باليمن', 'مصاريف رمضان'), 'parente');
  assert.strictEqual(s('مصاريف الأهل باليمن', 'مصاريف الأهل باليمن', ''), 'g:parents'); assert.strictEqual(s('مجهول', 'مجهول', ''), null);
});

// ---- كشف التكرار
const R = (date, time, amount, note = '', type = 'exp') => ({date, time, amount, note, type});
const E = (date, time, amount, note = '', type = 'exp', ik) => ({date, time, amount, note, type, ik});
t('rounded amount + 45min time gap = sure', () => { const r = C.findDuplicates([R('2026-11-17', '19:13', 81)], [E('2026-11-17', '19:58', 81, 'Shawerma')]); assert.strictEqual(r[0].status, 'sure'); });
t('fraction difference', () => { const r = C.findDuplicates([R('2026-11-19', '00:53', 56)], [E('2026-11-19', '00:52', 56.35, 'Keemart')]); assert.strictEqual(r[0].status, 'sure'); });
t('date-only old row, similar note', () => { const r = C.findDuplicates([R('2026-11-25', '', 125, 'إشتراك شريحة الانترنت')], [E('2026-11-25', '17:09', 125, 'اشتراك شريحة النت')]); assert.strictEqual(r[0].status, 'sure'); });
t('same day+amount but no other evidence = maybe', () => { const r = C.findDuplicates([R('2026-11-20', '', 50)], [E('2026-11-20', '23:30', 50, 'x')]); assert.strictEqual(r[0].status, 'maybe'); });
t('different amount = new', () => { const r = C.findDuplicates([R('2026-11-20', '10:00', 50)], [E('2026-11-20', '10:00', 70)]); assert.strictEqual(r[0].status, 'new'); });
t('different type = new', () => { const r = C.findDuplicates([R('2026-11-20', '10:00', 50, '', 'inc')], [E('2026-11-20', '10:00', 50)]); assert.strictEqual(r[0].status, 'new'); });
t('one-to-one: two identical coffees in file vs one in app', () => {
  const r = C.findDuplicates([R('2026-11-20', '09:00', 7), R('2026-11-20', '15:00', 7)], [E('2026-11-20', '09:01', 7)]);
  assert.deepStrictEqual(r.map(x => x.status).sort(), ['new', 'sure']); assert.strictEqual(r[0].status, 'sure');
});
t('combined: one old row = sum of three', () => {
  const r = C.findDuplicates([R('2026-11-18', '23:58', 483)], [E('2026-11-18', '22:56', 435.77), E('2026-11-18', '23:16', 18), E('2026-11-18', '23:28', 29)]);
  assert.strictEqual(r[0].status, 'combined'); assert.strictEqual(r[0].refs.length, 3);
});
t('previous import of the same file is recognised', () => {
  const rec = R('2026-05-01', '10:00', 12, 'قهوة'); const r = C.findDuplicates([rec], [E('2026-05-01', '10:00', 12, 'قهوة', 'exp', C.ikey(rec))]); assert.strictEqual(r[0].status, 'same');
});
t('nothing near = new', () => { const r = C.findDuplicates([R('2023-06-01', '08:29', 15)], [E('2026-11-20', '10:00', 15)]); assert.strictEqual(r[0].status, 'new'); });
console.log(`import-core: ${ok} passed`);
