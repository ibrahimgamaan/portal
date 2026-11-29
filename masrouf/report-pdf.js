/* مصروفي: تقارير PDF — تُرسم كل صفحة على canvas بخط التطبيق العربي ثم تُجمع في ملف PDF (JPEG لكل صفحة)
   يعتمد على ReportCore (النموذج) ويعمل في المتصفح/WebView فقط. */
(function (root) {
  'use strict';
  const W = 794, H = 1123, M = 36, FOOT = 44;
  const cfg = {SC: 1.3, Q: 0.72};   // دقة الصفحة (مضاعف أبعاد التصميم) وجودة JPEG   // أبعاد A4 بوحدات تصميم، ومقياس الدقة
  const C = {teal: '#0f766e', teal2: '#14b8a6', ink: '#0f1f1e', mute: '#5b6a79', line: '#e3eaea', bg: '#f3f6f6', card: '#ffffff', exp: '#e11d48', inc: '#16a34a', soft: '#e6f4f2', amber: '#d97706'};
  const FONT = '"IBM Plex Sans Arabic", Tahoma, "Segoe UI", sans-serif';
  const isAr = s => /[؀-ۿ]/.test(s);
  const nf = (x, d = 2) => (Math.round(x * 100) / 100).toLocaleString('en-US', {maximumFractionDigits: d});
  const signed = x => (x < 0 ? '‎-' : '') + nf(Math.abs(x));
  const pct = x => (Math.round(x * 1000) / 10).toLocaleString('en-US') + '%';

  async function ensureFonts() { await Promise.all(['400', '500', '600', '700'].map(w => document.fonts.load(`${w} 20px "IBM Plex Sans Arabic"`))); }

  function T(ctx, s, x, y, o) {
    o = o || {}; s = String(s == null ? '' : s); if (!s) return;
    ctx.font = `${o.weight || 400} ${o.size || 12}px ${FONT}`; ctx.fillStyle = o.color || C.ink;
    ctx.direction = isAr(s) ? 'rtl' : 'ltr'; ctx.textAlign = o.align || 'right'; ctx.textBaseline = 'alphabetic';
    if (o.maxW) { let t = s; if (ctx.measureText(t).width > o.maxW) { while (t.length > 1 && ctx.measureText(t + '…').width > o.maxW) t = t.slice(0, -1); s = t + '…'; } }
    ctx.fillText(s, x, y);
  }
  const rr = (ctx, x, y, w, h, r, fill, stroke) => { ctx.beginPath(); ctx.roundRect(x, y, w, h, r); if (fill) { ctx.fillStyle = fill; ctx.fill(); } if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = 1; ctx.stroke(); } };
  function logo(ctx, cx, cy, r, light) {
    ctx.save(); ctx.translate(cx, cy); ctx.rotate(-Math.PI / 2); ctx.lineCap = 'round'; ctx.lineWidth = r * 0.46;
    [[0, 2 * Math.PI, light ? 'rgba(255,255,255,.28)' : 'rgba(15,118,110,.2)'], [0, 1.5 * Math.PI * 1.15, light ? '#fff' : C.teal], [4.6, 5.45, '#fcd34d']].forEach(([a, b, c]) => { ctx.strokeStyle = c; ctx.beginPath(); ctx.arc(0, 0, r * 0.62, a, b); ctx.stroke(); });
    ctx.restore(); ctx.fillStyle = light ? '#fff' : C.teal; ctx.beginPath(); ctx.arc(cx, cy, r * 0.2, 0, 7); ctx.fill();
  }

  /* ---------- رسوم ---------- */
  function bars(ctx, x, y, w, h, series, o) {
    // x..x+w؛ الأحدث إلى اليسار (اتجاه عربي): العنصر الأول عند اليمين
    const vals = series.map(s => s.v), max = Math.max(...vals, 1), nice = (() => { const p = Math.pow(10, Math.floor(Math.log10(max))); const m = max / p; return (m <= 1 ? 1 : m <= 2 ? 2 : m <= 5 ? 5 : 10) * p; })();
    const lh = 18, top = y + 8, bot = y + h - lh, ch = bot - top, step = w / Math.max(series.length, 1), bw = Math.min(step * 0.7, 26);
    ctx.strokeStyle = C.line; ctx.lineWidth = 1;
    for (let i = 0; i <= 4; i++) { const yy = bot - ch * i / 4; ctx.beginPath(); ctx.moveTo(x, yy); ctx.lineTo(x + w, yy); ctx.stroke(); T(ctx, nf(nice * i / 4, 0), x + w + 0, yy - 3, {size: 8.5, color: C.mute, align: 'left'}); }
    const hi = vals.indexOf(Math.max(...vals)), every = Math.ceil(series.length / (o.maxLabels || 14));
    series.forEach((s, i) => {
      const cx = x + w - step * (i + 0.5), bh = Math.max(s.v / nice * ch, s.v > 0 ? 1.5 : 0);
      rr(ctx, cx - bw / 2, bot - bh, bw, bh, Math.min(3, bw / 2), i === hi && s.v > 0 ? C.exp : C.teal2);
      if (s.label && i % every === 0) T(ctx, s.label, cx, bot + 12, {size: 8.5, color: C.mute, align: 'center'});
    });
  }
  function donut(ctx, cx, cy, r, inner, segs) {
    const tot = segs.reduce((a, s) => a + s.v, 0) || 1; let a0 = -Math.PI / 2;
    ctx.save(); ctx.lineWidth = r - inner;
    segs.forEach(s => { const a1 = a0 + s.v / tot * 2 * Math.PI; ctx.strokeStyle = s.color; ctx.beginPath(); ctx.arc(cx, cy, (r + inner) / 2, a0, Math.max(a1 - 0.012, a0 + 0.004)); ctx.stroke(); a0 = a1; });
    ctx.restore();
  }
  function hbars(ctx, x, y, w, rows, rh, o) {
    const max = Math.max(...rows.map(r => r.v), 1); o = o || {};
    rows.forEach((r, i) => {
      const yy = y + i * rh;
      T(ctx, r.label, x + w, yy + 12, {size: 10.5, weight: 500, maxW: o.labelW || 150});
      const bx = x + (o.valW || 96), bw = w - (o.labelW || 150) - (o.valW || 96) - 10;
      rr(ctx, bx, yy + 17, bw, 7, 3.5, C.bg); rr(ctx, bx + bw - Math.max(bw * r.v / max, 2), yy + 17, Math.max(bw * r.v / max, 2), 7, 3.5, r.color || C.teal2);
      T(ctx, r.value, x, yy + 12, {size: 10.5, weight: 600, align: 'left'});
      if (r.sub) T(ctx, r.sub, x, yy + 24, {size: 8.5, color: C.mute, align: 'left'});
    });
  }

  /* ---------- مستند متعدد الصفحات ---------- */
  async function build(model, info, o, hooks) {
    // مرحلتان: الأولى لعدّ الصفحات (canvas صغير)، والثانية الرسم الفعلي بعدد الصفحات المعروف
    let total = 0;
    const count = await layout(model, info, o, 0, null);
    total = count;
    return layout(model, info, o, total, hooks);
  }

  async function layout(model, info, o, total, hooks) {
    const real = !!hooks, k = model.kpis, cur = o.cur || 'ر.س', type = o.type || 'both', jpegs = [];
    let cv, ctx, y, page = 0;
    const money = x => `${nf(x)} ${cur}`;
    async function endPage() {
      if (!cv) return;
      if (real) { const blob = await new Promise(r => cv.toBlob(r, 'image/jpeg', cfg.Q)); jpegs.push(new Uint8Array(await blob.arrayBuffer())); if (hooks.onProgress) hooks.onProgress(page, total); await new Promise(r => setTimeout(r, 0)); }
    }
    async function newPage(chrome) {
      await endPage(); page++;
      cv = document.createElement('canvas'); cv.width = real ? Math.round(W * cfg.SC) : 4; cv.height = real ? Math.round(H * cfg.SC) : 4;
      ctx = cv.getContext('2d'); if (real) ctx.scale(cfg.SC, cfg.SC); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, W, H);
      if (chrome !== false) {   // ترويسة الصفحات الداخلية
        logo(ctx, W - M - 11, 30, 11, false); T(ctx, 'تقرير مصروفي', W - M - 28, 30, {size: 13, weight: 700, color: C.teal}); T(ctx, model.range.label, W - M - 28, 44, {size: 9.5, color: C.mute});
        ctx.lineWidth = 1; ctx.strokeStyle = C.line; ctx.beginPath(); ctx.moveTo(M, 54); ctx.lineTo(W - M, 54); ctx.stroke(); y = 68;
      } else y = 0;
      // التذييل
      ctx.lineWidth = 1; ctx.strokeStyle = C.line; ctx.beginPath(); ctx.moveTo(M, H - FOOT + 12); ctx.lineTo(W - M, H - FOOT + 12); ctx.stroke();
      T(ctx, `صفحة ${page}${total ? ' من ' + total : ''}`, W / 2, H - 16, {size: 9.5, color: C.mute, align: 'center'});
      T(ctx, 'مصروفي', M, H - 16, {size: 9.5, color: C.mute, align: 'left'}); T(ctx, `تاريخ الإصدار ${o.genAt || ''}`, W - M, H - 16, {size: 9.5, color: C.mute});
    }
    const room = h => y + h <= H - FOOT;
    const need = async (h, chrome) => { if (!room(h)) await newPage(chrome); };
    const section = (title, yy, xr) => { xr = xr == null ? W - M : xr; T(ctx, title, xr, yy, {size: 14, weight: 700, color: C.ink}); ctx.fillStyle = C.teal2; ctx.fillRect(xr - 26, yy + 6, 26, 3); };

    // ---- جدول عام يكرّر ترويسته عند الانتقال لصفحة جديدة
    async function table(cols, rows, o2) {
      o2 = o2 || {}; const rh = o2.rh || 24, hh = 24, x0 = W - M;
      const header = () => { rr(ctx, M, y, W - 2 * M, hh, 6, C.teal); let xr = x0; cols.forEach(c => { T(ctx, c.t, c.align === 'left' ? xr - c.w + 8 : xr - 8, y + 16, {size: 10, weight: 700, color: '#fff', align: c.align === 'left' ? 'left' : 'right'}); xr -= c.w; }); y += hh + 2; };
      await need(hh + rh * Math.min(rows.length, 2) + 6); header();
      for (let i = 0; i < rows.length; i++) {
        const r = rows[i];
        if (r.band) { if (!room(rh + hh)) { await newPage(); header(); } rr(ctx, M, y, W - 2 * M, rh, 5, C.soft); T(ctx, r.band, x0 - 8, y + rh - 8, {size: 10.5, weight: 700, color: C.teal}); if (r.right) T(ctx, r.right, M + 8, y + rh - 8, {size: 10.5, weight: 600, color: C.teal, align: 'left'}); y += rh + 1; continue; }
        if (!room(rh)) { await newPage(); header(); }
        if (i % 2) { ctx.fillStyle = '#fafcfc'; ctx.fillRect(M, y, W - 2 * M, rh); }
        let xr = x0; cols.forEach((c, j) => { const v = r.cells[j]; if (v != null && v !== '') T(ctx, v, c.align === 'left' ? xr - c.w + 8 : xr - 8, y + rh - 8, {size: c.size || 10, weight: c.weight || 400, color: (r.colors && r.colors[j]) || c.color || C.ink, align: c.align === 'left' ? 'left' : 'right', maxW: c.w - 14}); xr -= c.w; });
        ctx.lineWidth = 1; ctx.strokeStyle = '#eef2f2'; ctx.beginPath(); ctx.moveTo(M, y + rh); ctx.lineTo(W - M, y + rh); ctx.stroke(); y += rh;
      }
      y += 8;
    }

    /* ===== الصفحة الأولى: لافتة + مؤشرات ===== */
    await newPage(false);
    const g = ctx.createLinearGradient(0, 0, W, 150); g.addColorStop(0, '#14b8a6'); g.addColorStop(1, '#0b5f59'); ctx.fillStyle = g; ctx.fillRect(0, 0, W, 150);
    logo(ctx, W - M - 26, 62, 26, true); T(ctx, 'تقرير مصروفي', W - M - 66, 58, {size: 28, weight: 700, color: '#fff'});
    T(ctx, type === 'detailed' ? 'التقرير التفصيلي للعمليات' : type === 'summary' ? 'لوحة المعلومات المختصرة' : 'لوحة المعلومات والتقرير التفصيلي', W - M - 66, 80, {size: 12, color: 'rgba(255,255,255,.8)'});
    T(ctx, model.range.label, W - M, 122, {size: 16, weight: 600, color: '#fff'});
    T(ctx, `${model.rows.length.toLocaleString('en-US')} عملية`, M, 122, {size: 12, color: 'rgba(255,255,255,.85)', align: 'left'});
    y = 172;
    const card = (x, yy, w, h, label, value, sub, color) => { rr(ctx, x, yy, w, h, 14, C.bg); ctx.fillStyle = color || C.teal2; ctx.fillRect(x + w - 4, yy + 14, 4, h - 28); T(ctx, label, x + w - 16, yy + 24, {size: 11, color: C.mute}); T(ctx, value, x + w - 16, yy + 52, {size: 21, weight: 700, color: color && color !== C.teal2 ? color : C.ink, maxW: w - 28}); if (sub) T(ctx, sub, x + w - 16, yy + 70, {size: 9.5, color: sub.startsWith('▲') ? C.exp : sub.startsWith('▼') ? C.inc : C.mute, maxW: w - 28}); };
    const cw = (W - 2 * M - 24) / 3, rowsK = type === 'detailed' ? 1 : 2;
    const prevTxt = model.prev ? `${model.prev.deltaPct >= 0 ? '▲' : '▼'} ${pct(Math.abs(model.prev.deltaPct || 0))} عن الفترة السابقة` : '';
    const cards = [['إجمالي المصروفات', money(k.expense), prevTxt, C.exp], ['إجمالي الدخل', money(k.income), '', C.inc], ['الصافي', signed(k.net) + ' ' + cur, k.net >= 0 ? 'فائض' : 'عجز', k.net >= 0 ? C.inc : C.exp],
      ['عدد العمليات', nf(k.count, 0), `${nf(model.expCount, 0)} مصروف · ${nf(model.incCount, 0)} دخل`, C.teal2], ['متوسط الصرف اليومي', money(k.avgDaily), `على ${nf(model.elapsed, 0)} يوماً`, C.teal2], ['أكبر عملية', k.biggest ? money(k.biggest.amount) : '—', k.biggest ? k.biggest.note : '', C.amber]];
    cards.slice(0, rowsK * 3).forEach((c, i) => card(W - M - cw * (i % 3 + 1) - 12 * (i % 3), y + Math.floor(i / 3) * 90, cw, 80, c[0], c[1], c[2], c[3]));
    y += rowsK * 90 + 14;

    if (type !== 'detailed') {
      /* ===== مخطط زمني ===== */
      await need(250);
      section(model.gran === 'day' ? 'المصروف اليومي' : model.gran === 'month' ? 'المصروف الشهري' : 'المصروف السنوي', y + 12); y += 26;
      const lab = e => model.gran === 'day' ? String(+e.k.slice(8)) : model.gran === 'month' ? (root.ReportCore.MONTHS[+e.k.slice(5, 7) - 1].slice(0, 4) + (e.k.slice(5, 7) === '01' || e.k === model.series[0].k ? ' ' + e.k.slice(2, 4) : '')) : e.k;
      bars(ctx, M + 30, y, W - 2 * M - 30, 190, model.series.map(e => ({v: e.exp, label: lab(e)})), {maxLabels: model.gran === 'day' ? 16 : 14}); y += 206;
      /* ===== الأقسام والفئات ===== */
      await need(270);
      const colW = (W - 2 * M - 20) / 2, xR = W - M, xL = M;
      section('توزيع المصروفات حسب القسم', y + 12);
      const gs = model.byGroup.slice(0, 8), segs = gs.map(s => ({v: s.total, color: s.color}));
      if (model.byGroup.length > 8) segs.push({v: model.byGroup.slice(8).reduce((a, s) => a + s.total, 0), color: '#94a3b8'});
      donut(ctx, xR - 62, y + 120, 56, 34, segs); T(ctx, nf(k.expense, 0), xR - 62, y + 122, {size: 12, weight: 700, align: 'center'});
      gs.forEach((s, i) => { const yy = y + 40 + i * 24; ctx.fillStyle = s.color; ctx.beginPath(); ctx.arc(xR - 138, yy - 3, 4.5, 0, 7); ctx.fill(); T(ctx, s.name, xR - 148, yy, {size: 10.5, weight: 500, maxW: 118}); T(ctx, pct(s.pct), xR - colW + 78, yy, {size: 10, color: C.mute, align: 'left'}); T(ctx, nf(s.total, 0), xR - colW + 36, yy, {size: 10, weight: 600, align: 'left'}); });
      section('أعلى الفئات صرفاً', y + 12, xL + colW);
      hbars(ctx, xL, y + 34, colW - 4, model.byCat.slice(0, 8).map(c => ({label: c.name, value: nf(c.total, 0), sub: pct(c.pct), v: c.total, color: c.color})), 26, {labelW: 118, valW: 62});
      y += 252;
      /* ===== أعلى العمليات ===== */
      await need(24 + 26 + 10 * 24 + 20); section('أعلى 10 عمليات', y + 12); y += 24;
      await table([{t: '#', w: 28}, {t: 'التاريخ', w: 84}, {t: 'الفئة', w: 150}, {t: 'الملاحظة', w: 360}, {t: 'المبلغ', w: 100, align: 'left'}], model.topTx.map((t, i) => ({cells: [i + 1, t.date, info(t.cat).name, t.note || '', nf(t.amount)]})));
      /* ===== أيام الأسبوع وفترات اليوم ===== */
      await need(190);
      const cw2 = (W - 2 * M - 20) / 2; section('الصرف حسب أيام الأسبوع', y + 12); const wmax = Math.max(...model.weekday.map(d => d.total), 1);
      hbars(ctx, W - M - cw2, y + 20, cw2 - 4, model.weekday.map(d => ({label: d.name, value: nf(d.total, 0), sub: d.count + ' عملية', v: d.total, color: d.total === wmax ? C.exp : C.teal2})), 24, {labelW: 70, valW: 70});
      section('الصرف حسب أوقات اليوم', y + 12, M + cw2);
      hbars(ctx, M, y + 20, cw2 - 4, model.dayparts.map(p => ({label: p.n, value: nf(p.total, 0), sub: p.count + ' عملية', v: p.total, color: C.teal2})), 28, {labelW: 120, valW: 70});
      y += 20 + 7 * 24 + 14;
      /* ===== أكثر الجهات ===== */
      if (model.topNotes.length) { await need(120); section('أكثر الجهات والبنود صرفاً (حسب الملاحظة)', y + 12); y += 24; await table([{t: '#', w: 28}, {t: 'الجهة / البند', w: 394}, {t: 'عدد المرات', w: 110}, {t: 'المجموع', w: 190, align: 'left'}], model.topNotes.map((n, i) => ({cells: [i + 1, n.name, nf(n.count, 0), nf(n.total)]}))); }
      /* ===== كل الفئات ===== */
      await need(120); section('تفصيل الفئات', y + 12); y += 24;
      await table([{t: '#', w: 28}, {t: 'الفئة', w: 190}, {t: 'القسم الرئيسي', w: 160}, {t: 'العدد', w: 70}, {t: 'النسبة', w: 80}, {t: 'المجموع', w: 194, align: 'left'}], model.byCat.map((c, i) => ({cells: [i + 1, c.name, c.groupName, nf(c.count, 0), pct(c.pct), nf(c.total)]})));
    }

    if (type !== 'summary') {
      /* ===== جدول العمليات ===== */
      if (type === 'both') await newPage();
      await need(160); section('تفاصيل العمليات', y + 12); y += 24;
      const rows = []; let cur_m = null, n = 0;
      const monthAgg = {}; model.rows.forEach(t => { const m = t.date.slice(0, 7); (monthAgg[m] || (monthAgg[m] = {e: 0, i: 0, c: 0})); monthAgg[m][t.type === 'exp' ? 'e' : 'i'] += t.amount; monthAgg[m].c++; });
      model.rows.forEach(t => {
        const m = t.date.slice(0, 7);
        if (m !== cur_m) { cur_m = m; const a = monthAgg[m]; rows.push({band: `${root.ReportCore.monthLabel(m)}  ·  ${a.c} عملية`, right: `المصروف ${nf(a.e)}${a.i ? '  ·  الدخل ' + nf(a.i) : ''}`}); }
        const i = info(t.cat), inc = t.type === 'inc';
        rows.push({cells: [++n, t.date, t.time || '', i.groupName || '', i.name, t.note || '', (inc ? '+' : '') + nf(t.amount)], colors: inc ? {6: C.inc} : null});
      });
      await table([{t: '#', w: 34, size: 9}, {t: 'التاريخ', w: 70, size: 9.5}, {t: 'الوقت', w: 44, size: 9.5}, {t: 'القسم', w: 102, size: 9.5}, {t: 'الفئة', w: 112, size: 9.5}, {t: 'الملاحظة', w: 264, size: 9.5}, {t: 'المبلغ', w: 96, align: 'left', weight: 600}], rows, {rh: 21});
      // ملخص ختامي
      await need(100); rr(ctx, M, y, W - 2 * M, 70, 14, C.soft);
      T(ctx, 'الإجمالي', W - M - 16, y + 26, {size: 12, weight: 700, color: C.teal});
      [['المصروفات', money(k.expense), C.exp], ['الدخل', money(k.income), C.inc], ['الصافي', signed(k.net) + ' ' + cur, k.net >= 0 ? C.inc : C.exp]].forEach((c, i) => { const xx = W - M - 150 - i * 190; T(ctx, c[0], xx, y + 26, {size: 10.5, color: C.mute}); T(ctx, c[1], xx, y + 50, {size: 15, weight: 700, color: c[2]}); });
    }
    await endPage();
    return real ? jpegs : page;
  }

  /* ---------- كتابة PDF ---------- */
  function makePdf(jpegs, dims, title) {
    const enc = new TextEncoder(), chunks = [], offs = []; let len = 0;
    const push = b => { const u = typeof b === 'string' ? enc.encode(b) : b; chunks.push(u); len += u.length; };
    const n = jpegs.length, pw = 595.28, ph = 841.89;
    const hex = s => 'FEFF' + [...s].map(c => c.charCodeAt(0).toString(16).padStart(4, '0')).join('').toUpperCase();
    push('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');
    const obj = (i, body) => { offs[i] = len; push(`${i} 0 obj\n${body}\nendobj\n`); };
    obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
    obj(2, `<< /Type /Pages /Count ${n} /Kids [${jpegs.map((_, i) => `${3 + i * 3} 0 R`).join(' ')}] >>`);
    jpegs.forEach((j, i) => {
      const p = 3 + i * 3, c = p + 1, im = p + 2, content = `q ${pw} 0 0 ${ph} 0 0 cm /Im0 Do Q`;
      obj(p, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pw} ${ph}] /Resources << /XObject << /Im0 ${im} 0 R >> >> /Contents ${c} 0 R >>`);
      obj(c, `<< /Length ${content.length} >>\nstream\n${content}\nendstream`);
      offs[im] = len; push(`${im} 0 obj\n<< /Type /XObject /Subtype /Image /Width ${dims.w} /Height ${dims.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${j.length} >>\nstream\n`); push(j); push('\nendstream\nendobj\n');
    });
    const infoId = 3 + n * 3; obj(infoId, `<< /Title <${hex(title || 'تقرير مصروفي')}> /Creator (Masrouf) /Producer (Masrouf) >>`);
    const xr = len; push(`xref\n0 ${infoId + 1}\n0000000000 65535 f \n`); for (let i = 1; i <= infoId; i++) push(String(offs[i]).padStart(10, '0') + ' 00000 n \n');
    push(`trailer\n<< /Size ${infoId + 1} /Root 1 0 R /Info ${infoId} 0 R >>\nstartxref\n${xr}\n%%EOF`);
    const out = new Uint8Array(len); let p = 0; chunks.forEach(c => { out.set(c, p); p += c.length; }); return out;
  }

  async function generatePdf(model, info, o, onProgress) {
    await ensureFonts();
    const jpegs = await build(model, info, o, {onProgress});
    return makePdf(jpegs, {w: Math.round(W * cfg.SC), h: Math.round(H * cfg.SC)}, 'تقرير مصروفي — ' + model.range.label);
  }
  root.ReportPdf = {cfg, generatePdf, makePdf, countPages: async (model, info, o) => { await ensureFonts(); return layout(model, info, o, 0, null); }};
})(this);
