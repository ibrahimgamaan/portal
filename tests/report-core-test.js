// تشغيل: node tests/report-core-test.js — بيانات تجريبية فقط
const path = require('path'), assert = require('assert'), zlib = require('zlib');
const RC = require(path.join(__dirname, '..', 'masrouf', 'report-core.js'));
let ok = 0; const t = (n, f) => { try { const r = f(); if (r && r.then) return r.then(() => { ok++; }).catch(e => { console.log('FAIL', n, '\n  ', e.message); process.exitCode = 1; }); ok++; } catch (e) { console.log('FAIL', n, '\n  ', e.message); process.exitCode = 1; } };
const info = id => ({name: 'فئة ' + id, group: id === 'p' ? 'parents' : 'food', groupName: id === 'p' ? 'مصاريف الأهل' : 'الطعام', groupColor: '#111', color: '#222'});
const tx = [
  {type: 'exp', amount: 10.5, cat: 'a', date: '2026-01-05', time: '10:00', note: 'قهوة', ts: 1},
  {type: 'exp', amount: 20, cat: 'a', date: '2026-01-05', time: '23:30', note: 'قهوة', ts: 2},
  {type: 'exp', amount: 300, cat: 'p', date: '2026-02-10', time: '', note: 'للأهل', ts: 3},
  {type: 'inc', amount: 1000, cat: 'salary', date: '2026-02-01', time: '', note: '', ts: 4},
  {type: 'exp', amount: 40, cat: 'a', date: '2025-12-20', time: '12:00', note: '', ts: 5}];
const rep = (spec, today) => { const r = RC.resolveRange(spec, tx, today || '2026-03-01'); return RC.buildReport(tx, info, r, {today: today || '2026-03-01'}); };

t('ranges', () => {
  assert.deepStrictEqual(RC.resolveRange({kind: 'month', month: '2026-02'}, tx, '2026-03-01'), {from: '2026-02-01', to: '2026-02-28', label: 'فبراير 2026'});
  assert.strictEqual(RC.resolveRange({kind: 'prev-month'}, tx, '2026-01-15').from, '2025-12-01');
  assert.strictEqual(RC.resolveRange({kind: 'cur-year'}, tx, '2026-06-01').to, '2026-12-31');
  const r = RC.resolveRange({kind: 'custom', from: '2026-03-01', to: '2026-01-01'}, tx); assert.deepStrictEqual([r.from, r.to], ['2026-01-01', '2026-03-01']);
  assert.deepStrictEqual([RC.resolveRange({kind: 'all'}, tx).from, RC.resolveRange({kind: 'all'}, tx).to], ['2025-12-20', '2026-02-10']);
});
t('totals and kpis', () => {
  const m = rep({kind: 'all'}); assert.strictEqual(m.kpis.expense, 370.5); assert.strictEqual(m.kpis.income, 1000); assert.strictEqual(m.kpis.net, 629.5); assert.strictEqual(m.kpis.count, 5);
  assert.strictEqual(m.kpis.biggest.amount, 300); assert.strictEqual(m.expCount, 4);
});
t('january only', () => { const m = rep({kind: 'month', month: '2026-01'}); assert.strictEqual(m.kpis.expense, 30.5); assert.strictEqual(m.rows.length, 2); assert.strictEqual(m.gran, 'day'); assert.strictEqual(m.series.length, 31); });
t('previous period comparison', () => { const m = rep({kind: 'month', month: '2026-01'}); assert.ok(m.prev); assert.strictEqual(m.prev.expense, 40); assert.ok(Math.abs(m.prev.deltaPct - (30.5 - 40) / 40) < 1e-9); assert.strictEqual(rep({kind: 'all'}).prev, null); });
t('groups and categories sum to total', () => { const m = rep({kind: 'all'}); assert.strictEqual(Math.round(m.byGroup.reduce((a, g) => a + g.total, 0) * 100) / 100, m.kpis.expense); assert.strictEqual(m.byCat[0].id, 'p'); assert.strictEqual(m.byGroup[0].name, 'مصاريف الأهل'); });
t('months table', () => { const m = rep({kind: 'all'}); assert.deepStrictEqual(m.months.map(x => x.k), ['2025-12', '2026-01', '2026-02']); assert.strictEqual(m.months[2].net, 1000 - 300); });
t('top notes grouped by normalized note', () => { const m = rep({kind: 'all'}); const c = m.topNotes.find(n => n.name === 'قهوة'); assert.strictEqual(c.count, 2); assert.strictEqual(c.total, 30.5); });
t('day parts only count rows with time', () => { const m = rep({kind: 'all'}); assert.strictEqual(m.dayparts.reduce((a, p) => a + p.count, 0), 3); });
t('future days are not counted in daily average', () => { const m = rep({kind: 'month', month: '2026-03'}, '2026-03-10'); assert.strictEqual(m.elapsed, 10); });
t('empty period', () => { const m = rep({kind: 'month', month: '2030-01'}); assert.strictEqual(m.rows.length, 0); assert.strictEqual(m.kpis.expense, 0); });

// سلامة ملف xlsx: بنية zip وCRC وفك الضغط والتحقق من XML الأساسي
const readZip = u8 => {
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength); let e = u8.length - 22; assert.strictEqual(dv.getUint32(e, true), 0x06054b50);
  const n = dv.getUint16(e + 10, true); let p = dv.getUint32(e + 16, true); const out = {};
  for (let i = 0; i < n; i++) {
    assert.strictEqual(dv.getUint32(p, true), 0x02014b50);
    const method = dv.getUint16(p + 10, true), crc = dv.getUint32(p + 16, true), cs = dv.getUint32(p + 20, true), us = dv.getUint32(p + 24, true), nl = dv.getUint16(p + 28, true), el = dv.getUint16(p + 30, true), cl = dv.getUint16(p + 32, true), lo = dv.getUint32(p + 42, true);
    const name = Buffer.from(u8.subarray(p + 46, p + 46 + nl)).toString('utf8'), ds = lo + 30 + dv.getUint16(lo + 26, true) + dv.getUint16(lo + 28, true);
    const raw = Buffer.from(u8.subarray(ds, ds + cs)), data = method === 8 ? zlib.inflateRawSync(raw) : raw;
    assert.strictEqual(data.length, us, name + ' size'); assert.strictEqual(RC.crc32(new Uint8Array(data)), crc, name + ' crc'); out[name] = data.toString('utf8'); p += 46 + nl + el + cl;
  }
  return out;
};
const xml = s => { assert.ok(/^<\?xml/.test(s)); const stack = []; for (const m of s.matchAll(/<(\/?)([A-Za-z:][\w:.-]*)([^>]*?)(\/?)>/g)) { if (m[0].startsWith('<?')) continue; if (m[4]) continue; if (m[1]) assert.strictEqual(stack.pop(), m[2], 'tag mismatch ' + m[2]); else stack.push(m[2]); } assert.strictEqual(stack.length, 0, 'unclosed tags'); };
for (const type of ['summary', 'detailed', 'both']) t('xlsx integrity: ' + type, async () => {
  const m = rep({kind: 'all'}), stored = RC.makeXlsx(m, info, {type, cur: 'ر.س', genAt: '2026-03-01'}), comp = await RC.makeXlsxAsync(m, info, {type, cur: 'ر.س', genAt: '2026-03-01'});
  for (const bytes of [stored, comp]) {
    const f = readZip(bytes), sheets = Object.keys(f).filter(k => /worksheets\/sheet\d+\.xml$/.test(k));
    assert.strictEqual(sheets.length, type === 'both' ? 4 : 3); Object.entries(f).filter(([k]) => /\.(xml|rels)$/.test(k)).forEach(([k, v]) => xml(v));
    assert.ok(f['xl/workbook.xml'].includes('rId1')); assert.ok(f['xl/styles.xml'].includes('cellXfs count="20"'));
    if (type !== 'summary') { const ops = f['xl/worksheets/sheet' + (type === 'detailed' ? 1 : 2) + '.xml']; assert.ok(ops.includes('SUMIFS') && ops.includes('rightToLeft="1"') && ops.includes('autoFilter')); }
  }
  assert.ok(comp.length <= stored.length);
});
Promise.resolve().then(() => new Promise(r => setTimeout(r, 400))).then(() => console.log(`report-core: ${ok} passed`));
