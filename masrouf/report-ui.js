/* مصروفي: واجهة تصدير التقارير (Excel / PDF) — تعتمد على report-core.js وreport-pdf.js وعلى دوال التطبيق العامة */
'use strict';
const RPT = {kind: 'cur-month', month: '', year: '', from: '', to: '', type: 'both', fmt: 'xlsx', busy: false};

function reportInfo(id) {
  const c = catOf(id), g = GROUPS.find(x => x.id === c.group);
  return {name: c.name, group: c.group || 'other', groupName: g ? g.name : 'أخرى', groupColor: g ? g.color : c.color, color: c.color};
}
const rptSpec = () => ({kind: RPT.kind, month: RPT.month, year: RPT.year, from: RPT.from, to: RPT.to});

/** preset: {mode, ref} من شاشة التقارير الحالية، أو بلا وسيط */
function reportStart(preset) {
  const ds = S.d.tx.map(t => t.date).sort(), today = todayStr(), now = new Date();
  RPT.type = 'both'; RPT.fmt = RPT.fmt || 'xlsx'; RPT.busy = false;
  RPT.month = RPT.month || `${now.getFullYear()}-${pad(now.getMonth() + 1)}`;
  RPT.year = RPT.year || String(now.getFullYear());
  RPT.from = ds[0] || today; RPT.to = ds[ds.length - 1] || today;
  RPT.kind = 'cur-month';
  if (preset) {
    const r = preset.ref, y = r.getFullYear();
    if (preset.mode === 'month') { RPT.kind = 'month'; RPT.month = `${y}-${pad(r.getMonth() + 1)}`; }
    else if (preset.mode === 'year') { RPT.kind = 'year'; RPT.year = String(y); }
    else if (preset.mode === 'week') { const w = weekStart(r), e = new Date(w); e.setDate(e.getDate() + 6); RPT.kind = 'custom'; RPT.from = ymd(w); RPT.to = ymd(e); }
    else if (preset.mode === 'day') { RPT.kind = 'custom'; RPT.from = RPT.to = ymd(r); }
  }
  reportSheet();
}

function rptModel() {
  const range = ReportCore.resolveRange(rptSpec(), S.d.tx, todayStr());
  return ReportCore.buildReport(S.d.tx, reportInfo, range, {today: todayStr()});
}

function rptEstimate(m) {
  const detailedPages = Math.ceil((m.rows.length + m.months.length) / 45) + 1;
  const pages = RPT.type === 'summary' ? 3 : RPT.type === 'detailed' ? detailedPages : 3 + detailedPages;
  return {pages, mb: pages * 0.14};
}

function reportSheet() {
  const years = [...new Set(S.d.tx.map(t => t.date.slice(0, 4)))].sort().reverse(); if (!years.length) years.push(String(new Date().getFullYear()));
  if (!years.includes(RPT.year)) RPT.year = years[0];
  const chip = (k, l) => `<button class="chip ${RPT.kind === k ? 'on' : ''}" data-rpt="kind" data-v="${k}">${l}</button>`;
  const seg = (key, items) => `<div class="seg">${items.map(([v, l]) => `<button class="${RPT[key] === v ? 'on' : ''}" data-rpt="${key}" data-v="${v}">${l}</button>`).join('')}</div>`;
  const extra = RPT.kind === 'month' ? `<div class="fld"><input type="month" id="rpMonth" value="${RPT.month}"></div>`
    : RPT.kind === 'year' ? `<div class="fld"><select id="rpYear">${years.map(y => `<option value="${y}" ${y === RPT.year ? 'selected' : ''}>${dg(y)}</option>`).join('')}</select></div>`
    : RPT.kind === 'custom' ? `<div class="fld"><label style="font-size:13px;color:var(--mute)">من</label><input type="date" id="rpFrom" value="${RPT.from}"><label style="font-size:13px;color:var(--mute)">إلى</label><input type="date" id="rpTo" value="${RPT.to}"></div>` : '';
  sheet(`<div class="sh"><b>تصدير تقرير</b><button class="x" data-act="close">✕</button></div>
    <div class="gh">الفترة</div>
    <div class="pills" style="margin-bottom:8px">${chip('cur-month', 'الشهر الحالي')}${chip('prev-month', 'الشهر الماضي')}${chip('cur-year', 'السنة الحالية')}${chip('all', 'كل الفترة')}${chip('month', 'شهر محدد')}${chip('year', 'سنة محددة')}${chip('custom', 'فترة مخصصة')}</div>
    ${extra}
    <div class="gh" style="margin-top:12px">نوع التقرير</div>
    ${seg('type', [['summary', 'مختصر'], ['detailed', 'تفصيلي'], ['both', 'كامل']])}
    <div class="hint" style="margin:6px 2px;color:var(--mute);line-height:1.7">${{summary: 'لوحة معلومات: مؤشرات ورسوم وأعلى الفئات والعمليات.', detailed: 'كل عملية بتاريخها وساعتها وفئتها وملاحظتها ومبلغها.', both: 'لوحة المعلومات ثم جدول العمليات التفصيلي.'}[RPT.type]}</div>
    <div class="gh" style="margin-top:12px">الصيغة</div>
    ${seg('fmt', [['xlsx', 'Excel'], ['pdf', 'PDF']])}
    <div class="card" id="rpPrev" style="margin-top:14px;line-height:1.9"></div>
    <div id="rpProg" class="hint" style="margin:8px 2px;min-height:20px"></div>
    <div class="btns"><button class="btn p" data-rpt="go" id="rpGo">تنزيل التقرير</button></div>`);
  rptPreview();
}

function rptPreview() {
  const el = $('#rpPrev'); if (!el) return;
  const bad = RPT.kind === 'custom' && (!RPT.from || !RPT.to), cur = esc(S.d.set.cur);
  if (bad || (RPT.kind === 'month' && !RPT.month)) { el.innerHTML = '<span class="hint">اختر التواريخ</span>'; $('#rpGo').disabled = true; return; }
  const m = rptModel(), k = m.kpis, est = rptEstimate(m);
  $('#rpGo').disabled = !m.rows.length || RPT.busy;
  if (!m.rows.length) { el.innerHTML = `<b>${esc(m.range.label)}</b><br><span class="hint">لا توجد عمليات في هذه الفترة</span>`; return; }
  const big = RPT.fmt === 'pdf' && RPT.type !== 'summary' && est.mb > 6;
  el.innerHTML = `<b>${esc(m.range.label)}</b><br>${dg(m.rows.length)} عملية · المصروف <b>${num(k.expense)}</b> ${cur}${k.income ? ` · الدخل <b>${num(k.income)}</b> ${cur}` : ''}
    ${RPT.fmt === 'pdf' ? `<br><span class="hint">حوالي ${dg(est.pages)} صفحة (${dg(Math.max(1, Math.round(est.mb)))} ميغابايت تقريباً)</span>` : ''}
    ${big ? `<br><span class="hint" style="color:var(--warn);font-weight:600">التقرير التفصيلي لهذه الفترة كبير الحجم. ننصح بـ Excel للعمليات الكثيرة أو بتضييق الفترة.</span>` : ''}`;
}

const rptSlug = m => {
  const r = m.range, base = RPT.kind === 'month' || RPT.kind === 'cur-month' || RPT.kind === 'prev-month' ? r.from.slice(0, 7)
    : RPT.kind === 'year' || RPT.kind === 'cur-year' ? r.from.slice(0, 4) : RPT.kind === 'all' ? `All-${r.from.slice(0, 7)}_${r.to.slice(0, 7)}` : `${r.from}_${r.to}`;
  return `Masrouf-Report-${base}${RPT.type === 'summary' ? '-Summary' : RPT.type === 'detailed' ? '-Detailed' : ''}`;
};

function rptB64(u8) { let s = ''; for (let i = 0; i < u8.length; i += 32768) s += String.fromCharCode.apply(null, u8.subarray(i, i + 32768)); return btoa(s); }

async function rptGo() {
  if (RPT.busy) return; RPT.busy = true; const go = $('#rpGo'), pg = $('#rpProg'); go.disabled = true;
  try {
    const m = rptModel(), name = rptSlug(m), opt = {type: RPT.type, cur: S.d.set.cur, genAt: todayStr()};
    let bytes, mime, ext;
    if (RPT.fmt === 'xlsx') { pg.textContent = 'جارٍ إنشاء ملف Excel…'; await new Promise(r => setTimeout(r, 30)); bytes = await ReportCore.makeXlsxAsync(m, reportInfo, opt); mime = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'; ext = 'xlsx'; }
    else { pg.textContent = 'جارٍ تجهيز الخطوط والصفحات…'; await new Promise(r => setTimeout(r, 30)); bytes = await ReportPdf.generatePdf(m, reportInfo, opt, (d, t) => { pg.textContent = `جارٍ إنشاء الصفحات ${dg(d)} من ${dg(t)}…`; }); mime = 'application/pdf'; ext = 'pdf'; }
    rptDeliver(name + '.' + ext, mime, bytes, m);
  } catch (e) { pg.textContent = 'تعذّر إنشاء التقرير: ' + (e.message || e); }
  RPT.busy = false; const g2 = $('#rpGo'); if (g2) g2.disabled = false;
}

function rptDeliver(name, mime, bytes, m) {
  const kb = bytes.length / 1024, size = kb > 1024 ? `${dg((kb / 1024).toFixed(1))} ميغابايت` : `${dg(Math.round(kb))} كيلوبايت`;
  let uri = '';
  if (window.AndroidBridge && AndroidBridge.saveFile) { try { uri = AndroidBridge.saveFile(name, mime, rptB64(bytes)) || ''; } catch (e) { uri = ''; } if (!uri) { toast('تعذّر حفظ الملف في التنزيلات'); return; } }
  else { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([bytes], {type: mime})); a.download = name; document.body.append(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 800); }
  RPT.last = {name, mime, uri};
  sheet(`<div class="sh"><b>تم إنشاء التقرير</b><button class="x" data-act="close">✕</button></div>
    <div class="card empty" style="padding:18px 8px"><div style="color:var(--pri)">${ic('check-check', 48, 1.6)}</div><h3 style="word-break:break-all;direction:ltr">${esc(name)}</h3><p style="margin:0">${esc(m.range.label)} · ${dg(m.rows.length)} عملية · ${size}</p></div>
    <div class="hint" style="margin:6px 2px;line-height:1.8">${uri ? 'حُفظ الملف في مجلد <b>التنزيلات</b> على جوالك.' : 'نزّل المتصفح الملف إلى مجلد التنزيلات.'}</div>
    <div class="btns">${uri ? `<button class="btn" data-rpt="share">مشاركة</button><button class="btn p" data-rpt="open">فتح الملف</button>` : `<button class="btn p" data-act="close">تم</button>`}</div>`);
}

document.addEventListener('click', e => {
  const el = e.target.closest('[data-rpt]'); if (!el) return;
  const a = el.dataset.rpt, v = el.dataset.v;
  if (a === 'kind') { RPT.kind = v; reportSheet(); }
  else if (a === 'type') { RPT.type = v; reportSheet(); }
  else if (a === 'fmt') { RPT.fmt = v; reportSheet(); }
  else if (a === 'go') rptGo();
  else if (a === 'open') { if (!AndroidBridge.openFile(RPT.last.uri, RPT.last.mime)) toast('لا يوجد تطبيق يفتح هذا النوع من الملفات، ابحث عن الملف في التنزيلات'); }
  else if (a === 'share') AndroidBridge.shareFile(RPT.last.uri, RPT.last.mime);
});
document.addEventListener('change', e => {
  const id = e.target.id; if (!['rpMonth', 'rpYear', 'rpFrom', 'rpTo'].includes(id)) return;
  if (id === 'rpMonth') RPT.month = e.target.value; else if (id === 'rpYear') RPT.year = e.target.value; else if (id === 'rpFrom') RPT.from = e.target.value; else RPT.to = e.target.value;
  rptPreview();
});
