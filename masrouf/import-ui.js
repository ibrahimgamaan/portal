/* مصروفي: واجهة الاستيراد من ملف (Excel / CSV) — تعتمد على import-core.js وعلى دوال التطبيق العامة */
'use strict';
const IMP = {};   // حالة عملية الاستيراد الجارية

const impEsc = s => esc(String(s == null ? '' : s));
const impMoney = x => num(x, 2);

function importStart() {
  IMP.file = null; IMP.step = 'pick';
  sheet(`<div class="sh"><b>استيراد من ملف</b><button class="x" data-act="close">✕</button></div>
    <div class="card" style="line-height:1.9">
      استورد مصاريفك السابقة من تطبيق آخر عبر ملف <b>Excel</b> (‎.xls أو ‎.xlsx) أو <b>CSV</b>.<br>
      <span class="hint">ما سيحدث: يقرأ التطبيق الأعمدة، ثم تطابق الفئات القديمة بفئاتك، ثم يعرض لك ما يبدو <b>مكرراً</b> مع ما سجّلته هنا قبل أي إضافة. لا يُحذف شيء مما سجّلته، وتُؤخذ نسخة احتياطية قبل الاستيراد، ويمكنك التراجع بعده.</span>
    </div>
    <div class="btns"><button class="btn p" data-imp="choose">اختيار الملف</button></div>
    <input type="file" id="impfile" hidden>
    <div id="imperr" class="hint" style="color:var(--exp);margin-top:10px"></div>`);
}

async function impLoad(file) {
  const err = $('#imperr'); if (err) err.textContent = '';
  try {
    const buf = await file.arrayBuffer();
    const sheets = await ImportCore.readAny(buf, file.name);
    const sh = sheets.find(s => s.rows.length > 1); if (!sh) throw new Error('الملف فارغ');
    IMP.file = file.name; IMP.rows = sh.rows;
    // أول صف فيه عناوين فعلية
    let hi = sh.rows.findIndex(r => r.filter(c => String(c).trim() !== '').length >= 3); if (hi < 0) hi = 0;
    if (hi > 0) IMP.rows = sh.rows.slice(hi);
    IMP.cols = ImportCore.detectColumns(IMP.rows[0].map(String));
    if (IMP.cols.date < 0 || IMP.cols.amount < 0) return impColumnsStep();
    impBuild();
  } catch (e) { const el = $('#imperr'); if (el) el.textContent = 'تعذّرت قراءة الملف: ' + (e.message || e); else toast('تعذّرت قراءة الملف'); }
}

function impColumnsStep() {
  const hd = IMP.rows[0].map((h, i) => `<option value="${i}">${impEsc(String(h) || 'عمود ' + (i + 1))}</option>`).join('');
  const sel = (id, label, cur) => `<div class="fld"><label style="flex:1;font-weight:600">${label}</label><select id="${id}" style="flex:1.4"><option value="-1">— بدون —</option>${hd.replace(`value="${cur}"`, `value="${cur}" selected`)}</select></div>`;
  sheet(`<div class="sh"><b>حدّد الأعمدة</b><button class="x" data-act="close">✕</button></div>
    <div class="hint" style="margin-bottom:10px">لم أتعرف تلقائياً على عمود التاريخ أو المبلغ. اختر الأعمدة الصحيحة:</div>
    ${sel('ccDate', 'التاريخ', IMP.cols.date)}${sel('ccAmt', 'المبلغ', IMP.cols.amount)}${sel('ccLeaf', 'الفئة', IMP.cols.leaf)}${sel('ccNote', 'الملاحظة', IMP.cols.note)}
    <div class="btns"><button class="btn p" data-imp="cols-ok">متابعة</button></div>`);
}

function impBuild() {
  const {records, bad} = ImportCore.toRecords(IMP.rows, IMP.cols);
  IMP.records = records; IMP.bad = bad;
  if (!records.length) { sheet(`<div class="sh"><b>استيراد من ملف</b><button class="x" data-act="close">✕</button></div><div class="card empty"><h3>لم أجد عمليات صالحة</h3><p>تأكد أن الملف فيه تاريخ ومبلغ لكل صف.</p></div>`); return; }
  // مفاتيح الفئات القديمة
  const m = new Map();
  records.forEach(r => { const k = r.parent + '‖' + r.leaf + (r.type === 'inc' ? '‖inc' : ''); let e = m.get(k); if (!e) m.set(k, e = {k, parent: r.parent, leaf: r.leaf, inc: r.type === 'inc', n: 0, sum: 0, sample: r}); e.n++; e.sum += r.amount; });
  IMP.keys = [...m.values()].sort((a, b) => b.n - a.n);
  IMP.map = {};
  IMP.keys.forEach(e => {
    if (e.inc) { IMP.map[e.k] = {id: 'extra'}; return; }
    const s = ImportCore.suggestTarget(e.leaf, e.parent, '');
    const auto = ImportCore.suggestTarget(e.leaf, e.parent, 'x') !== ImportCore.suggestTarget(e.leaf, e.parent, 'سداد دين');
    IMP.map[e.k] = auto ? {auto: true} : {id: impResolve(s, e)};
  });
  impMapStep();
}

/** يحوّل هدفاً مقترحاً إلى فئة موجودة فعلاً عند المستخدم (حتى لو أعاد تسمية فئاته الافتراضية) */
function impResolve(id, e) {
  if (id && id.startsWith('g:')) return id;
  if (id && S.d.cats.some(c => c.id === id)) return id;
  const d = id && DEF_CATS.find(x => x.id === id);
  if (d) { const m = S.d.cats.find(c => ImportCore.nrm(c.name) === ImportCore.nrm(d.name)); if (m) return m.id; }
  const nm = ImportCore.nrm(e ? e.leaf : '');
  if (nm) { const m = S.d.cats.find(c => ImportCore.nrm(c.name) === nm); if (m) return m.id; }
  return 'other';
}
function impCatFor(r) {
  const key = r.parent + '‖' + r.leaf + (r.type === 'inc' ? '‖inc' : ''), mp = IMP.map[key] || {};
  if (r.type === 'inc') return /راتب|salary/i.test(r.note) ? 'salary' : (mp.id || 'extra');
  if (mp.auto) return impResolve(ImportCore.suggestTarget(r.leaf, r.parent, r.note), {leaf: r.leaf});
  return mp.id || 'other';
}

function impMapStep() {
  const rec = IMP.records, dates = rec.map(r => r.date).sort(), total = rec.reduce((a, r) => a + (r.type === 'exp' ? r.amount : 0), 0);
  const rows = IMP.keys.map((e, i) => {
    const mp = IMP.map[e.k], c = mp.auto ? null : catOf(mp.id);
    const btn = `<button type="button" class="pick" data-imp="map" data-i="${i}">${c ? chipIc(c) : `<span class="pi" style="background:var(--pri-soft);color:var(--pri)">${I('tags', 22)}</span>`}<b>${impEsc(c ? c.name : 'تلقائي حسب الملاحظة')}</b><span class="cv">${CK}</span></button>`;
    return `<div class="mrow"><div class="top2"><b>${impEsc(e.leaf || '—')}${e.parent && e.parent !== e.leaf ? `<small style="display:block;color:var(--mute);font-weight:400">${impEsc(e.parent)}</small>` : ''}</b><em>${dg(e.n)} <small>عملية</small></em></div><div style="margin-top:8px">${btn}</div></div>`;
  }).join('');
  sheet(`<div class="sh"><b>مطابقة الفئات</b><button class="x" data-act="close">✕</button></div>
    <div class="hint" style="margin-bottom:8px;line-height:1.8"><b>${impEsc(IMP.file)}</b><br>${dg(rec.length)} عملية · من ${dayLabel(dates[0])} إلى ${dayLabel(dates[dates.length - 1])} · المجموع ${impMoney(total)} ${impEsc(S.d.set.cur)}${IMP.bad.length ? `<br><span style="color:var(--exp)">تعذّر فهم ${dg(IMP.bad.length)} صف وسيُتجاوز</span>` : ''}</div>
    <div class="hint" style="margin-bottom:8px">اقترحت لكل فئة قديمة فئة من فئاتك، عدّل ما لا يناسبك:</div>
    <div class="impl">${rows}</div>
    <div class="btns"><button class="btn p" data-imp="dups">التالي: مراجعة التكرار</button></div>`);
}

function impDups() {
  const ex = S.d.tx;
  const recs = IMP.records.map(r => ({...r, cat: impCatFor(r)}));
  IMP.recs = recs;
  const res = ImportCore.findDuplicates(recs, ex);
  IMP.dups = res;
  IMP.take = {};   // قرار المستخدم للمحتمل: true = استورد
  impPreview();
}

function impSide(r) { const c = catOf(r.cat); return `<div class="side"><b>${impMoney(r.amount)}</b> <small>${impEsc(S.d.set.cur)}</small><span>${dayLabel(r.date)}${r.time ? ' · ' + fmtTime(r.time) : ''}</span><span>${impEsc(c.name)}${r.note ? ' · ' + impEsc(r.note) : ''}</span></div>`; }

function impPreview() {
  const recs = IMP.recs, res = IMP.dups, ex = S.d.tx, by = {new: [], sure: [], maybe: [], combined: [], same: []};
  recs.forEach((r, i) => by[res[i].status].push(i));
  const sum = ids => ids.reduce((a, i) => a + (recs[i].type === 'exp' ? recs[i].amount : 0), 0);
  const maybeTaken = by.maybe.filter(i => IMP.take[i]);
  IMP.toImport = [...by.new, ...maybeTaken].sort((a, b) => a - b);
  const imp = IMP.toImport, cur = impEsc(S.d.set.cur);
  const card = (cls, n, label, sub) => `<div class="kpi ${cls}"><span>${label}</span><b>${dg(n)}</b>${sub ? `<em style="color:var(--mute)">${sub}</em>` : ''}</div>`;
  const exLine = j => `<div class="side"><b>${impMoney(ex[j].amount)}</b> <small>${cur}</small><span>${dayLabel(ex[j].date)}${ex[j].time ? ' · ' + fmtTime(ex[j].time) : ''}</span><span>${impEsc(catOf(ex[j].cat).name)}${ex[j].note ? ' · ' + impEsc(ex[j].note) : ''}</span></div>`;
  const pair = (i, extra) => `<div class="pairr"><div class="pl"><em>الملف</em>${impSide(recs[i])}</div><div class="pl"><em>في مصروفي</em>${res[i].refs.map(exLine).join('')}</div>${extra || ''}</div>`;
  const maybeHtml = by.maybe.length ? `<section class="card"><h3><span>${ic('mail-warning', 18)} محتمل التكرار (${dg(by.maybe.length)})</span></h3><div class="hint" style="margin-bottom:8px">اليوم والمبلغ متقاربان لكن لا دليل آخر. افتراضياً <b>لا تُستورد</b>، فعّل ما تراه عملية مختلفة:</div>${by.maybe.slice(0, 60).map(i => pair(i, `<label class="tgl"><input type="checkbox" data-imp="take" data-i="${i}" ${IMP.take[i] ? 'checked' : ''}> استوردها كعملية مستقلة</label>`)).join('')}${by.maybe.length > 60 ? `<div class="hint">وعشرات أخرى…</div>` : ''}</section>` : '';
  const combHtml = by.combined.length ? `<section class="card"><h3><span>${ic('repeat', 18)} عملية واحدة تقابل عدة عمليات (${dg(by.combined.length)})</span></h3><div class="hint" style="margin-bottom:8px">مبلغها يساوي مجموع عمليات سجّلتها هنا، فتُتجاهل:</div>${by.combined.slice(0, 30).map(i => pair(i)).join('')}</section>` : '';
  const sureHtml = by.sure.length ? `<details class="card"><summary><span>${ic('check-check', 18)} مكررة مؤكدة (${dg(by.sure.length)}) — تُتجاهل</span>${ic('chevron-down', 16)}</summary><div style="margin-top:10px">${by.sure.slice(0, 40).map(i => pair(i)).join('')}${by.sure.length > 40 ? `<div class="hint">و${dg(by.sure.length - 40)} أخرى…</div>` : ''}</div></details>` : '';
  const dates = imp.map(i => recs[i].date).sort();
  sheet(`<div class="sh"><b>مراجعة قبل الاستيراد</b><button class="x" data-act="close">✕</button></div>
    <div class="grid2">${card('', imp.length, 'ستُستورد', `${impMoney(sum(imp))} ${cur}`)}${card('', by.sure.length + by.combined.length + by.same.length, 'مكررة ستُتجاهل', '')}
    ${card('', by.maybe.length - maybeTaken.length, 'محتملة لم تُستورد', '')}${card('', IMP.bad.length, 'صفوف لم أفهمها', '')}</div>
    ${imp.length ? `<div class="hint" style="margin:8px 2px">من ${dayLabel(dates[0])} إلى ${dayLabel(dates[dates.length - 1])}</div>` : ''}
    ${maybeHtml}${combHtml}${sureHtml}
    ${by.same.length ? `<div class="hint" style="margin:8px 2px">${dg(by.same.length)} عملية سبق استيرادها من الملف نفسه، فلن تتكرر.</div>` : ''}
    <div class="btns"><button class="btn" data-imp="back">رجوع</button><button class="btn p" data-imp="go" ${imp.length ? '' : 'disabled'}>استيراد ${dg(imp.length)} عملية</button></div>`);
  const l = $('.sheet'); if (l && IMP.keepScroll != null) { l.scrollTop = IMP.keepScroll; IMP.keepScroll = null; }
}

function impRun() {
  const recs = IMP.recs, ids = IMP.toImport; if (!ids.length) return;
  try { localStorage.setItem('masrouf.v1.preimport', JSON.stringify({at: Date.now(), data: S.d})); } catch (e) {}
  const impId = 'i' + Date.now().toString(36), base = Date.now();
  ids.forEach((i, k) => { const r = recs[i];
    S.d.tx.push({id: uid(), ts: base + k, type: r.type, amount: r.amount, cat: r.cat, note: r.note, date: r.date, time: r.time, imp: impId, ik: ImportCore.ikey(r)}); });
  (S.d.imports = S.d.imports || []).push({id: impId, at: base, n: ids.length, file: IMP.file});
  save(); S.logN = 150; render();
  const total = ids.reduce((a, i) => a + (recs[i].type === 'exp' ? recs[i].amount : 0), 0);
  sheet(`<div class="sh"><b>تم الاستيراد</b><button class="x" data-act="close">✕</button></div>
    <div class="card empty" style="padding:18px 8px"><div style="color:var(--pri)">${ic('check-check', 48, 1.6)}</div><h3>أُضيفت ${dg(ids.length)} عملية</h3><p style="margin:0">بمجموع ${impMoney(total)} ${impEsc(S.d.set.cur)}</p></div>
    <div class="hint" style="margin:6px 2px;line-height:1.8">أُخذت نسخة احتياطية قبل الاستيراد. إن لم تعجبك النتيجة فاضغط "التراجع" لحذف ما أُضيف الآن فقط، دون المساس بما سجّلته من قبل.</div>
    <div class="btns"><button class="btn d" data-imp="undo">التراجع عن هذا الاستيراد</button><button class="btn p" data-act="close">تم</button></div>`);
}

function impUndo(impId) {
  const list = S.d.imports || []; const last = impId ? list.find(x => x.id === impId) : list[list.length - 1]; if (!last) { toast('لا يوجد استيراد للتراجع عنه'); return; }
  const n = S.d.tx.filter(t => t.imp === last.id).length;
  if (!confirm(`سيُحذف ${n} عملية أُضيفت بالاستيراد الأخير فقط. متابعة؟`)) return;
  S.d.tx = S.d.tx.filter(t => t.imp !== last.id); S.d.imports = list.filter(x => x.id !== last.id); save(); closeSheet(); render(); toast(`تم حذف ${n} عملية`);
}

document.addEventListener('click', e => {
  const el = e.target.closest('[data-imp]'); if (!el) return;
  const a = el.dataset.imp;
  if (a === 'choose') { $('#impfile').click(); }
  else if (a === 'cols-ok') { IMP.cols.date = +$('#ccDate').value; IMP.cols.amount = +$('#ccAmt').value; IMP.cols.leaf = +$('#ccLeaf').value; IMP.cols.note = +$('#ccNote').value; if (IMP.cols.date < 0 || IMP.cols.amount < 0) { toast('اختر عمود التاريخ وعمود المبلغ'); return; } impBuild(); }
  else if (a === 'map') { const k = IMP.keys[+el.dataset.i], mp = IMP.map[k.k]; openCatPick('اختر الفئة', mp.auto ? '' : mp.id, false, false, id => { IMP.map[k.k] = {id}; impMapStep(); }, k.inc ? 'inc' : 'exp'); }
  else if (a === 'dups') impDups();
  else if (a === 'take') { IMP.take[+el.dataset.i] = el.checked; IMP.keepScroll = $('.sheet')?.scrollTop; impPreview(); }
  else if (a === 'back') impMapStep();
  else if (a === 'go') impRun();
  else if (a === 'undo') impUndo();
});
document.addEventListener('change', e => { if (e.target.id === 'impfile' && e.target.files[0]) impLoad(e.target.files[0]); });
