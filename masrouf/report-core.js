/* مصروفي: محرك التقارير (بلا واجهة، يعمل في المتصفح وفي Node للاختبار)
   - buildReport: تجميع العمليات في فترة معيّنة (مؤشرات، أقسام، فئات، سلاسل زمنية، أعلى العمليات ...)
   - makeXlsx: ملف Excel حقيقي (.xlsx) بعدة أوراق مع تنسيق عربي من اليمين لليسار */
(function (root) {
  'use strict';
  const pad = n => String(n).padStart(2, '0');
  const MONTHS = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
  const DAYS = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
  const dayNum = d => Math.round(Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10)) / 86400000);
  const fromDayNum = n => { const d = new Date(n * 86400000); return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`; };
  const dow = d => new Date(dayNum(d) * 86400000).getUTCDay();
  const r2 = x => Math.round(x * 100) / 100;
  const nrm = x => String(x || '').toLowerCase().replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').replace(/\s+/g, ' ').trim();
  const monthLabel = k => `${MONTHS[+k.slice(5, 7) - 1]} ${k.slice(0, 4)}`;
  const dateLabel = d => `${+d.slice(8, 10)} ${MONTHS[+d.slice(5, 7) - 1]} ${d.slice(0, 4)}`;

  /** يحوّل اختيار المستخدم إلى مدى تواريخ {from,to,label} */
  function resolveRange(spec, allTx, today) {
    const t = today || fromDayNum(Math.floor(Date.now() / 86400000)), y = +t.slice(0, 4), m = +t.slice(5, 7);
    const lastOf = (yy, mm) => fromDayNum(dayNum(`${mm === 12 ? yy + 1 : yy}-${pad(mm === 12 ? 1 : mm + 1)}-01`) - 1);
    switch (spec.kind) {
      case 'cur-month': return {from: `${y}-${pad(m)}-01`, to: lastOf(y, m), label: monthLabel(`${y}-${pad(m)}`)};
      case 'prev-month': { const yy = m === 1 ? y - 1 : y, mm = m === 1 ? 12 : m - 1; return {from: `${yy}-${pad(mm)}-01`, to: lastOf(yy, mm), label: monthLabel(`${yy}-${pad(mm)}`)}; }
      case 'cur-year': return {from: `${y}-01-01`, to: `${y}-12-31`, label: `سنة ${y}`};
      case 'month': { const [yy, mm] = spec.month.split('-').map(Number); return {from: `${yy}-${pad(mm)}-01`, to: lastOf(yy, mm), label: monthLabel(`${yy}-${pad(mm)}`)}; }
      case 'year': return {from: `${spec.year}-01-01`, to: `${spec.year}-12-31`, label: `سنة ${spec.year}`};
      case 'custom': { let a = spec.from, b = spec.to; if (a > b) [a, b] = [b, a]; return {from: a, to: b, label: `${dateLabel(a)} – ${dateLabel(b)}`}; }
      default: { const ds = allTx.map(x => x.date).sort(); const a = ds[0] || t, b = ds[ds.length - 1] || t; return {from: a, to: b, label: `كل الفترة: ${dateLabel(a)} – ${dateLabel(b)}`}; }
    }
  }

  /**
   * info(catId) => {name, group, groupName, color, icon}
   * opts: {today}
   */
  function buildReport(tx, info, range, opts) {
    opts = opts || {};
    const today = opts.today || fromDayNum(Math.floor(Date.now() / 86400000));
    const inR = (t, a, b) => t.date >= a && t.date <= b;
    const cmp = (a, b) => a.date.localeCompare(b.date) || (a.time || '').localeCompare(b.time || '') || (a.ts || 0) - (b.ts || 0);
    const rows = tx.filter(t => inR(t, range.from, range.to)).sort(cmp);
    const exp = rows.filter(t => t.type === 'exp'), inc = rows.filter(t => t.type === 'inc');
    const sum = a => a.reduce((s, t) => s + t.amount, 0);
    const span = dayNum(range.to) - dayNum(range.from) + 1;
    const effTo = range.to > today ? today : range.to;
    const elapsed = Math.max(1, dayNum(effTo) - dayNum(range.from) + 1);
    const expTotal = r2(sum(exp)), incTotal = r2(sum(inc));
    const biggest = exp.reduce((m, t) => (!m || t.amount > m.amount ? t : m), null);
    // أقسام وفئات
    const groups = new Map(), cats = new Map();
    exp.forEach(t => {
      const i = info(t.cat), gk = i.group || 'other';
      let g = groups.get(gk); if (!g) groups.set(gk, g = {id: gk, name: i.groupName || 'أخرى', color: i.groupColor || i.color, total: 0, count: 0});
      g.total += t.amount; g.count++;
      let c = cats.get(t.cat); if (!c) cats.set(t.cat, c = {id: t.cat, name: i.name, group: gk, groupName: i.groupName || 'أخرى', color: i.color, total: 0, count: 0});
      c.total += t.amount; c.count++;
    });
    const byGroup = [...groups.values()].map(g => ({...g, total: r2(g.total), pct: expTotal ? g.total / expTotal : 0})).sort((a, b) => b.total - a.total);
    const byCat = [...cats.values()].map(c => ({...c, total: r2(c.total), pct: expTotal ? c.total / expTotal : 0, avg: r2(c.total / c.count)})).sort((a, b) => b.total - a.total);
    // السلسلة الزمنية
    const gran = span <= 62 ? 'day' : (span <= 366 * 6 ? 'month' : 'year'), sMap = new Map();
    const keyOf = d => gran === 'day' ? d : gran === 'month' ? d.slice(0, 7) : d.slice(0, 4);
    if (gran === 'day') for (let n = dayNum(range.from); n <= dayNum(range.to); n++) sMap.set(fromDayNum(n), {k: fromDayNum(n), exp: 0, inc: 0, count: 0});
    else if (gran === 'month') { let y = +range.from.slice(0, 4), m = +range.from.slice(5, 7); while (`${y}-${pad(m)}` <= range.to.slice(0, 7)) { const k = `${y}-${pad(m)}`; sMap.set(k, {k, exp: 0, inc: 0, count: 0}); if (++m > 12) { m = 1; y++; } } }
    else for (let y = +range.from.slice(0, 4); y <= +range.to.slice(0, 4); y++) sMap.set(String(y), {k: String(y), exp: 0, inc: 0, count: 0});
    rows.forEach(t => { const e = sMap.get(keyOf(t.date)); if (!e) return; e[t.type] += t.amount; e.count++; });
    const series = [...sMap.values()].map(e => ({...e, exp: r2(e.exp), inc: r2(e.inc), net: r2(e.inc - e.exp)}));
    // جدول شهري دائماً (للـ Excel)
    const mMap = new Map(); rows.forEach(t => { const k = t.date.slice(0, 7); let e = mMap.get(k); if (!e) mMap.set(k, e = {k, exp: 0, inc: 0, count: 0}); e[t.type] += t.amount; e.count++; });
    const months = [...mMap.values()].sort((a, b) => a.k.localeCompare(b.k)).map(e => ({...e, exp: r2(e.exp), inc: r2(e.inc), net: r2(e.inc - e.exp)}));
    // أيام الأسبوع وأوقات اليوم
    const wk = Array.from({length: 7}, () => ({total: 0, count: 0})), part = [{n: 'الفجر والصباح الباكر', h: '٠٠:٠٠ – ٠٦:٥٩', total: 0, count: 0}, {n: 'الصباح والظهر', h: '٠٧:٠٠ – ١٣:٥٩', total: 0, count: 0}, {n: 'العصر والمساء', h: '١٤:٠٠ – ١٩:٥٩', total: 0, count: 0}, {n: 'الليل', h: '٢٠:٠٠ – ٢٣:٥٩', total: 0, count: 0}];
    exp.forEach(t => { const w = wk[dow(t.date)]; w.total += t.amount; w.count++; if (t.time) { const h = +t.time.slice(0, 2), p = part[h < 7 ? 0 : h < 14 ? 1 : h < 20 ? 2 : 3]; p.total += t.amount; p.count++; } });
    // أعلى العمليات والجهات
    const topTx = [...exp].sort((a, b) => b.amount - a.amount).slice(0, 10);
    const nMap = new Map(); exp.forEach(t => { const raw = String(t.note || '').trim(); if (!raw) return; const k = nrm(raw); let e = nMap.get(k); if (!e) nMap.set(k, e = {name: raw, total: 0, count: 0}); e.total += t.amount; e.count++; });
    const topNotes = [...nMap.values()].map(e => ({...e, total: r2(e.total)})).sort((a, b) => b.total - a.total).slice(0, 10);
    // الفترة السابقة بنفس الطول
    let prev = null;
    if (opts.compare !== false && rows.length) {
      const pTo = fromDayNum(dayNum(range.from) - 1), pFrom = fromDayNum(dayNum(range.from) - span), pe = tx.filter(t => t.type === 'exp' && inR(t, pFrom, pTo));
      if (pe.length) { const pt = r2(sum(pe)); prev = {from: pFrom, to: pTo, expense: pt, count: pe.length, deltaPct: pt ? (expTotal - pt) / pt : null}; }
    }
    // أفضل/أسوأ يوم
    const dayTot = new Map(); exp.forEach(t => dayTot.set(t.date, (dayTot.get(t.date) || 0) + t.amount));
    const topDay = [...dayTot.entries()].sort((a, b) => b[1] - a[1])[0] || null;
    return {
      range, span, elapsed, rows, expCount: exp.length, incCount: inc.length,
      kpis: {expense: expTotal, income: incTotal, net: r2(incTotal - expTotal), count: rows.length, avgDaily: r2(expTotal / elapsed), avgTx: exp.length ? r2(expTotal / exp.length) : 0,
        biggest: biggest ? {amount: biggest.amount, date: biggest.date, note: biggest.note || info(biggest.cat).name} : null, topDay: topDay ? {date: topDay[0], total: r2(topDay[1])} : null},
      byGroup, byCat, gran, series, months, weekday: wk.map((w, i) => ({name: DAYS[i], total: r2(w.total), count: w.count})), dayparts: part.map(p => ({...p, total: r2(p.total)})),
      topTx, topNotes, prev
    };
  }

  /* ================= كتابة xlsx ================= */
  const esc = s => String(s == null ? '' : s).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const colName = i => { let s = ''; i++; while (i > 0) { const m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); } return s; };
  // فهارس الأنماط (cellXfs) — يطابق styles.xml أدناه
  const ST = {def: 0, head: 1, title: 2, text: 3, money: 4, date: 5, time: 6, pct: 7, int: 8, bmoney: 9, label: 10, kpi: 11, sub: 12, inc: 13, exp: 14, subt: 15, note: 16, bint: 17, bpct: 18, subtMoney: 19};
  const STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<numFmts count="5"><numFmt numFmtId="164" formatCode="#,##0.00"/><numFmt numFmtId="165" formatCode="yyyy\\-mm\\-dd"/><numFmt numFmtId="166" formatCode="hh:mm"/><numFmt numFmtId="167" formatCode="0.0%"/><numFmt numFmtId="168" formatCode="#,##0"/></numFmts>
<fonts count="6"><font><sz val="11"/><name val="Calibri"/><family val="2"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/><family val="2"/></font><font><b/><sz val="16"/><color rgb="FF0F766E"/><name val="Calibri"/><family val="2"/></font><font><b/><sz val="11"/><name val="Calibri"/><family val="2"/></font><font><sz val="11"/><color rgb="FF16A34A"/><name val="Calibri"/><family val="2"/></font><font><sz val="11"/><color rgb="FF5B6A79"/><name val="Calibri"/><family val="2"/></font></fonts>
<fills count="6"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF0F766E"/><bgColor indexed="64"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFE6F4F2"/><bgColor indexed="64"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFF3F6F6"/><bgColor indexed="64"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFFFF7E6"/><bgColor indexed="64"/></patternFill></fill></fills>
<borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border><left/><right/><top/><bottom style="thin"><color rgb="FFE3EAEA"/></bottom><diagonal/></border></borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="20">
<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
<xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>
<xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
<xf numFmtId="164" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
<xf numFmtId="165" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
<xf numFmtId="166" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
<xf numFmtId="167" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
<xf numFmtId="168" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
<xf numFmtId="164" fontId="3" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
<xf numFmtId="0" fontId="5" fillId="4" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
<xf numFmtId="164" fontId="3" fillId="3" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
<xf numFmtId="0" fontId="3" fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
<xf numFmtId="164" fontId="4" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
<xf numFmtId="164" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
<xf numFmtId="0" fontId="3" fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center" wrapText="1"/></xf>
<xf numFmtId="168" fontId="3" fillId="3" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
<xf numFmtId="167" fontId="3" fillId="3" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
<xf numFmtId="164" fontId="3" fillId="3" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
</cellXfs>
<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>`;

  /** ورقة: sheet = {name, rows:[[cell...]], cols:[width...], freeze:n, filter:'A1:H9', merges:[], bars:[{ref}], heights:{row:h}} ؛ الخلية: v | {v, s, f} */
  function sheetXml(sh) {
    let maxC = 0; sh.rows.forEach(r => { if (r.length > maxC) maxC = r.length; });
    const toD = d => (Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10)) - Date.UTC(1899, 11, 30)) / 86400000;
    const cell = (c, ri, ci) => {
      if (c == null || c === '') return '';
      const o = typeof c === 'object' && !Array.isArray(c) ? c : {v: c}, ref = colName(ci) + (ri + 1), s = o.s != null ? ` s="${o.s}"` : '';
      if (o.f) return `<c r="${ref}"${s}><f>${esc(o.f)}</f><v>${typeof o.v === 'number' ? o.v : 0}</v></c>`;
      if (o.date) return `<c r="${ref}"${s}><v>${toD(o.date)}</v></c>`;
      if (o.time) { const [h, m] = o.time.split(':').map(Number); return `<c r="${ref}"${s}><v>${(h * 60 + m) / 1440}</v></c>`; }
      if (typeof o.v === 'number') return `<c r="${ref}"${s}><v>${o.v}</v></c>`;
      return `<c r="${ref}"${s} t="inlineStr"><is><t xml:space="preserve">${esc(o.v)}</t></is></c>`;
    };
    const data = sh.rows.map((r, ri) => { const h = sh.heights && sh.heights[ri] ? ` ht="${sh.heights[ri]}" customHeight="1"` : ''; return `<row r="${ri + 1}"${h}>${r.map((c, ci) => cell(c, ri, ci)).join('')}</row>`; }).join('');
    const pane = sh.freeze ? `<pane ySplit="${sh.freeze}" topLeftCell="A${sh.freeze + 1}" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft" activeCell="A${sh.freeze + 1}" sqref="A${sh.freeze + 1}"/>` : '';
    const cols = sh.cols ? `<cols>${sh.cols.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols>` : '';
    const merges = sh.merges && sh.merges.length ? `<mergeCells count="${sh.merges.length}">${sh.merges.map(m => `<mergeCell ref="${m}"/>`).join('')}</mergeCells>` : '';
    const bars = (sh.bars || []).map((b, i) => `<conditionalFormatting sqref="${b}"><cfRule type="dataBar" priority="${i + 1}"><dataBar><cfvo type="num" val="0"/><cfvo type="max"/><color rgb="FF14B8A6"/></dataBar></cfRule></conditionalFormatting>`).join('');
    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheetPr><tabColor rgb="FF0F766E"/><pageSetUpPr fitToPage="1"/></sheetPr><dimension ref="A1:${colName(Math.max(maxC - 1, 0))}${Math.max(sh.rows.length, 1)}"/><sheetViews><sheetView rightToLeft="1" showGridLines="0" workbookViewId="0"${sh.active ? ' tabSelected="1"' : ''}>${pane}</sheetView></sheetViews><sheetFormatPr defaultRowHeight="18"/>${cols}<sheetData>${data}</sheetData>${sh.filter ? `<autoFilter ref="${sh.filter}"/>` : ''}${merges}${bars}<pageMargins left="0.5" right="0.5" top="0.6" bottom="0.6" header="0.3" footer="0.3"/><pageSetup paperSize="9" orientation="${sh.landscape ? 'landscape' : 'portrait'}" fitToWidth="1" fitToHeight="0"/><headerFooter><oddFooter>&amp;Cمصروفي · صفحة &amp;P من &amp;N</oddFooter></headerFooter></worksheet>`;
  }

  // zip بلا ضغط (method 0) — صالح تماماً لملفات xlsx
  const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  const crc32 = u8 => { let c = 0xFFFFFFFF; for (let i = 0; i < u8.length; i++) c = CRC[(c ^ u8[i]) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
  /** entries: [{name, raw:Uint8Array, comp?:Uint8Array}] — إن وُجد comp يُكتب بطريقة deflate */
  function zipEntries(entries) {
    const enc = new TextEncoder(), parts = [], central = []; let off = 0;
    const now = new Date(), dt = ((now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1)) & 0xFFFF, dd = (((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate()) & 0xFFFF;
    for (const e of entries) {
      const nb = enc.encode(e.name), method = e.comp ? 8 : 0, data = e.comp || e.raw, crc = crc32(e.raw);
      const lh = new DataView(new ArrayBuffer(30)); lh.setUint32(0, 0x04034b50, true); lh.setUint16(4, 20, true); lh.setUint16(6, 0x0800, true); lh.setUint16(8, method, true); lh.setUint16(10, dt, true); lh.setUint16(12, dd, true);
      lh.setUint32(14, crc, true); lh.setUint32(18, data.length, true); lh.setUint32(22, e.raw.length, true); lh.setUint16(26, nb.length, true); lh.setUint16(28, 0, true);
      parts.push(new Uint8Array(lh.buffer), nb, data);
      const ch = new DataView(new ArrayBuffer(46)); ch.setUint32(0, 0x02014b50, true); ch.setUint16(4, 20, true); ch.setUint16(6, 20, true); ch.setUint16(8, 0x0800, true); ch.setUint16(10, method, true); ch.setUint16(12, dt, true); ch.setUint16(14, dd, true);
      ch.setUint32(16, crc, true); ch.setUint32(20, data.length, true); ch.setUint32(24, e.raw.length, true); ch.setUint16(28, nb.length, true); ch.setUint32(42, off, true);
      central.push(new Uint8Array(ch.buffer), nb); off += 30 + nb.length + data.length;
    }
    const csz = central.reduce((a, b) => a + b.length, 0), end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true); end.setUint16(8, entries.length, true); end.setUint16(10, entries.length, true); end.setUint32(12, csz, true); end.setUint32(16, off, true);
    const all = [...parts, ...central, new Uint8Array(end.buffer)], out = new Uint8Array(all.reduce((a, b) => a + b.length, 0)); let p = 0; all.forEach(b => { out.set(b, p); p += b.length; }); return out;
  }
  const toRaw = f => ({name: f[0], raw: typeof f[1] === 'string' ? new TextEncoder().encode(f[1]) : f[1]});
  const zip = files => zipEntries(files.map(toRaw));
  async function deflateRaw(u8) { const cs = new CompressionStream('deflate-raw'), w = cs.writable.getWriter(); w.write(u8); w.close(); return new Uint8Array(await new Response(cs.readable).arrayBuffer()); }
  async function zipAsync(files) {
    const es = files.map(toRaw);
    if (typeof CompressionStream !== 'undefined') for (const e of es) { try { const c = await deflateRaw(e.raw); if (c.length < e.raw.length) e.comp = c; } catch (x) {} }
    return zipEntries(es);
  }

  /** type: summary | detailed | both */
  function xlsxFiles(model, info, o) {
    o = o || {}; const type = o.type || 'both', cur = o.cur || 'ر.س', k = model.kpis, sheets = [];
    const H = (arr) => arr.map(v => ({v, s: ST.head}));
    const title = (t) => [{v: t, s: ST.title}];
    // ---- لوحة المعلومات
    if (type !== 'detailed') {
      const rows = [], merges = [], bars = [];
      rows.push(title('تقرير مصروفي — ' + model.range.label)); merges.push('A1:E1');
      rows.push([{v: 'تاريخ الإصدار: ' + (o.genAt || ''), s: ST.label}, {v: `العملة: ${cur}`, s: ST.label}]);
      rows.push([]);
      rows.push(H(['المؤشر', 'القيمة']));
      const kp = (l, v, s) => rows.push([{v: l, s: ST.label}, {v, s: s || ST.bmoney}]);
      kp('إجمالي المصروفات', k.expense); kp('إجمالي الدخل', k.income); kp('الصافي (الدخل − المصروفات)', k.net);
      kp('عدد العمليات', k.count, ST.bint); kp('متوسط الصرف اليومي', k.avgDaily); kp('متوسط العملية الواحدة', k.avgTx);
      if (k.biggest) { kp('أكبر عملية', k.biggest.amount); rows.push([{v: 'تفاصيل أكبر عملية', s: ST.label}, {v: `${k.biggest.date} · ${k.biggest.note}`, s: ST.text}]); }
      if (k.topDay) rows.push([{v: 'أكثر يوم صرفاً', s: ST.label}, {v: `${k.topDay.date} · ${k.topDay.total.toLocaleString('en-US')}`, s: ST.text}]);
      if (model.prev) { kp('مصروفات الفترة السابقة (نفس الطول)', model.prev.expense); rows.push([{v: 'التغيّر عن الفترة السابقة', s: ST.label}, {v: model.prev.deltaPct == null ? 0 : model.prev.deltaPct, s: ST.bpct}]); }
      rows.push([]);
      rows.push([{v: 'المصروفات حسب القسم الرئيسي', s: ST.title}]); merges.push(`A${rows.length}:E${rows.length}`);
      rows.push(H(['القسم الرئيسي', 'عدد العمليات', 'المجموع', 'النسبة']));
      const g0 = rows.length + 1;
      model.byGroup.forEach(g => rows.push([{v: g.name, s: ST.text}, {v: g.count, s: ST.int}, {v: g.total, s: ST.money}, {v: g.pct, s: ST.pct}]));
      if (model.byGroup.length) bars.push(`C${g0}:C${rows.length}`);
      rows.push([]);
      if (model.series.length > 1 || true) {
        rows.push([{v: model.gran === 'day' ? 'المصروف اليومي' : model.gran === 'month' ? 'المصروف الشهري' : 'المصروف السنوي', s: ST.title}]); merges.push(`A${rows.length}:E${rows.length}`);
        rows.push(H([model.gran === 'day' ? 'اليوم' : model.gran === 'month' ? 'الشهر' : 'السنة', 'المصروفات', 'الدخل', 'الصافي', 'عدد العمليات']));
        const s0 = rows.length + 1;
        model.series.forEach(e => rows.push([{v: model.gran === 'month' ? monthLabel(e.k) : e.k, s: ST.text}, {v: e.exp, s: ST.money}, {v: e.inc, s: ST.money}, {v: e.net, s: ST.money}, {v: e.count, s: ST.int}]));
        if (model.series.length) bars.push(`B${s0}:B${rows.length}`);
        rows.push([]);
      }
      rows.push([{v: 'أعلى 10 عمليات', s: ST.title}]); merges.push(`A${rows.length}:E${rows.length}`);
      rows.push(H(['التاريخ', 'الفئة', 'الملاحظة', 'المبلغ']));
      model.topTx.forEach(t => rows.push([{date: t.date, s: ST.date}, {v: info(t.cat).name, s: ST.text}, {v: t.note || '', s: ST.text}, {v: t.amount, s: ST.money}]));
      if (model.topNotes.length) {
        rows.push([]); rows.push([{v: 'أكثر الجهات والبنود صرفاً (حسب الملاحظة)', s: ST.title}]); merges.push(`A${rows.length}:E${rows.length}`);
        rows.push(H(['الجهة / البند', 'عدد المرات', 'المجموع']));
        model.topNotes.forEach(n => rows.push([{v: n.name, s: ST.text}, {v: n.count, s: ST.int}, {v: n.total, s: ST.money}]));
      }
      sheets.push({name: 'لوحة المعلومات', rows, merges, bars, cols: [34, 18, 34, 16, 16], heights: {0: 28}, active: true});
    }
    // ---- العمليات
    if (type !== 'summary') {
      const rows = [H(['التاريخ', 'الوقت', 'اليوم', 'النوع', 'القسم الرئيسي', 'الفئة', 'الملاحظة', 'المبلغ'])];
      model.rows.forEach(t => { const i = info(t.cat); rows.push([{date: t.date, s: ST.date}, t.time ? {time: t.time, s: ST.time} : {v: '', s: ST.text}, {v: DAYS[dow(t.date)], s: ST.text}, {v: t.type === 'inc' ? 'دخل' : 'مصروف', s: ST.text}, {v: i.groupName || '', s: ST.text}, {v: i.name, s: ST.text}, {v: t.note || '', s: ST.note}, {v: t.amount, s: t.type === 'inc' ? ST.inc : ST.exp}]); });
      const n = rows.length, last = n + 1;
      rows.push([{v: 'إجمالي المصروفات', s: ST.subt}, {v: '', s: ST.subt}, {v: '', s: ST.subt}, {v: '', s: ST.subt}, {v: '', s: ST.subt}, {v: '', s: ST.subt}, {v: '', s: ST.subt}, {f: `SUMIFS(H2:H${n},D2:D${n},"مصروف")`, v: k.expense, s: ST.subtMoney}]);
      rows.push([{v: 'إجمالي الدخل', s: ST.subt}, {v: '', s: ST.subt}, {v: '', s: ST.subt}, {v: '', s: ST.subt}, {v: '', s: ST.subt}, {v: '', s: ST.subt}, {v: '', s: ST.subt}, {f: `SUMIFS(H2:H${n},D2:D${n},"دخل")`, v: k.income, s: ST.subtMoney}]);
      sheets.push({name: 'العمليات', rows, cols: [13, 9, 11, 9, 22, 22, 42, 14], freeze: 1, filter: `A1:H${n}`, heights: {0: 24}, landscape: true, active: type === 'detailed'});
    }
    // ---- حسب الفئة
    { const rows = [H(['القسم الرئيسي', 'الفئة', 'عدد العمليات', 'المجموع', 'النسبة من المصروفات', 'متوسط العملية'])], bars = [], byG = new Map();
      model.byCat.forEach(c => { (byG.get(c.group) || byG.set(c.group, []).get(c.group)).push(c); });
      model.byGroup.forEach(g => {
        rows.push([{v: g.name, s: ST.sub}, {v: 'إجمالي القسم', s: ST.sub}, {v: g.count, s: ST.bint}, {v: g.total, s: ST.subtMoney}, {v: g.pct, s: ST.bpct}, {v: g.count ? r2(g.total / g.count) : 0, s: ST.subtMoney}]);
        const s0 = rows.length + 1;
        (byG.get(g.id) || []).forEach(c => rows.push([{v: '', s: ST.text}, {v: c.name, s: ST.text}, {v: c.count, s: ST.int}, {v: c.total, s: ST.money}, {v: c.pct, s: ST.pct}, {v: c.avg, s: ST.money}]));
        if (rows.length >= s0) bars.push(`D${s0}:D${rows.length}`);
      });
      rows.push([{v: 'الإجمالي', s: ST.subt}, {v: '', s: ST.subt}, {v: model.expCount, s: ST.bint}, {v: k.expense, s: ST.subtMoney}, {v: 1, s: ST.bpct}, {v: k.avgTx, s: ST.subtMoney}]);
      sheets.push({name: 'حسب الفئة', rows, cols: [26, 28, 14, 16, 18, 16], freeze: 1, bars, heights: {0: 24}}); }
    // ---- حسب الشهر
    { const rows = [H(['الشهر', 'المصروفات', 'الدخل', 'الصافي', 'عدد العمليات', 'متوسط الصرف اليومي'])], bars = [];
      model.months.forEach(e => { const [y, m] = e.k.split('-').map(Number), days = new Date(Date.UTC(y, m, 0)).getUTCDate(); rows.push([{v: monthLabel(e.k), s: ST.text}, {v: e.exp, s: ST.money}, {v: e.inc, s: ST.money}, {v: e.net, s: ST.money}, {v: e.count, s: ST.int}, {v: r2(e.exp / days), s: ST.money}]); });
      if (model.months.length) bars.push(`B2:B${rows.length}`);
      const n = rows.length;
      rows.push([{v: 'الإجمالي', s: ST.subt}, {f: `SUM(B2:B${n})`, v: k.expense, s: ST.subtMoney}, {f: `SUM(C2:C${n})`, v: k.income, s: ST.subtMoney}, {f: `SUM(D2:D${n})`, v: k.net, s: ST.subtMoney}, {f: `SUM(E2:E${n})`, v: k.count, s: ST.bint}, {v: k.avgDaily, s: ST.subtMoney}]);
      sheets.push({name: 'حسب الشهر', rows, cols: [22, 16, 16, 16, 16, 20], freeze: 1, bars, heights: {0: 24}}); }

    const files = [];
    files.push(['[Content_Types].xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${sheets.map((s, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>`]);
    files.push(['_rels/.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>`]);
    files.push(['docProps/core.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>${esc('تقرير مصروفي — ' + model.range.label)}</dc:title><dc:creator>مصروفي</dc:creator></cp:coreProperties>`]);
    files.push(['xl/workbook.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><bookViews><workbookView xWindow="0" yWindow="0" windowWidth="24000" windowHeight="12000" activeTab="0"/></bookViews><sheets>${sheets.map((s, i) => `<sheet name="${esc(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets><calcPr calcId="191029" fullCalcOnLoad="1"/></workbook>`]);
    files.push(['xl/_rels/workbook.xml.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((s, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`]);
    files.push(['xl/styles.xml', STYLES]);
    sheets.forEach((s, i) => files.push([`xl/worksheets/sheet${i + 1}.xml`, sheetXml(s)]));
    return files;
  }
  const makeXlsx = (model, info, o) => zip(xlsxFiles(model, info, o));
  const makeXlsxAsync = (model, info, o) => zipAsync(xlsxFiles(model, info, o));

  const api = {buildReport, resolveRange, makeXlsx, makeXlsxAsync, zip, zipAsync, crc32, MONTHS, DAYS, monthLabel, dateLabel, dayNum, fromDayNum};
  if (typeof module !== 'undefined') module.exports = api; else root.ReportCore = api;
})(this);
