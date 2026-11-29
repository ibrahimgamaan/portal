/* مصروفي: منطق الاستيراد من ملفات التطبيقات الأخرى (بلا واجهة، يعمل في المتصفح وفي Node للاختبار)
   - قارئ .xls (BIFF8) و .xlsx و .csv
   - فهم الأعمدة والتواريخ والمبالغ
   - مطابقة الفئات
   - كشف التكرار مقابل ما سُجّل في التطبيق */
(function (root) {
  'use strict';
  const AR_DIG = '٠١٢٣٤٥٦٧٨٩';
  const latin = s => String(s).replace(/[٠-٩]/g, d => AR_DIG.indexOf(d)).replace(/[۰-۹]/g, d => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d)).replace(/٫/g, '.').replace(/٬/g, ',');
  const nrm = x => String(x == null ? '' : x).toLowerCase().replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').replace(/[ً-ْـ]/g, '').replace(/\s+/g, ' ').trim();
  const pad = n => String(n).padStart(2, '0');

  /* ================= قارئ .xls (BIFF8 داخل OLE2) ================= */
  function readXLS(buf) {
    const u8 = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
    const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
    if (u8[0] !== 0xD0 || u8[1] !== 0xCF || u8[2] !== 0x11 || u8[3] !== 0xE0) throw new Error('ليس ملف Excel قديماً');
    const ss = 1 << dv.getUint16(0x1E, true), mss = 1 << dv.getUint16(0x20, true);
    const dirStart = dv.getUint32(0x30, true), cutoff = dv.getUint32(0x38, true), mfStart = dv.getUint32(0x3C, true);
    const difStart = dv.getUint32(0x44, true), nDif = dv.getUint32(0x48, true), END = 0xFFFFFFFA;
    const secOff = s => (s + 1) * ss;
    const fatSecs = [];
    for (let i = 0; i < 109; i++) { const v = dv.getUint32(0x4C + 4 * i, true); if (v < END) fatSecs.push(v); }
    for (let d = difStart, k = 0; k < nDif && d < END; k++) {
      const off = secOff(d); for (let i = 0; i < ss / 4 - 1; i++) { const v = dv.getUint32(off + 4 * i, true); if (v < END) fatSecs.push(v); }
      d = dv.getUint32(off + ss - 4, true);
    }
    const fat = [];
    for (const s of fatSecs) { const off = secOff(s); for (let i = 0; i < ss / 4; i++) fat.push(dv.getUint32(off + 4 * i, true)); }
    const chain = (start, table) => { const o = []; let s = start, g = 0; while (s < END && g++ < 2e6) { o.push(s); s = table[s]; if (s === undefined) break; } return o; };
    const readChain = start => {
      const secs = chain(start, fat), out = new Uint8Array(secs.length * ss);
      secs.forEach((s, i) => out.set(u8.subarray(secOff(s), secOff(s) + ss), i * ss)); return out;
    };
    const dir = readChain(dirStart), entries = [];
    for (let i = 0; i + 128 <= dir.length; i += 128) {
      const dd = new DataView(dir.buffer, dir.byteOffset + i, 128), nl = dd.getUint16(0x40, true);
      let name = ''; for (let k = 0; k < Math.max(0, nl - 2); k += 2) name += String.fromCharCode(dd.getUint16(k, true));
      entries.push({name, type: dir[i + 0x42], start: dd.getUint32(0x74, true), size: dd.getUint32(0x78, true)});
    }
    const rootE = entries.find(e => e.type === 5), wbE = entries.find(e => e.type === 2 && (e.name === 'Workbook' || e.name === 'Book'));
    if (!wbE) throw new Error('لم أجد جدول البيانات داخل الملف');
    let wbBytes;
    if (wbE.size < cutoff && rootE) {
      const mini = readChain(rootE.start), mfBytes = readChain(mfStart), mdv = new DataView(mfBytes.buffer, mfBytes.byteOffset, mfBytes.byteLength);
      const mfat = []; for (let i = 0; i + 4 <= mfBytes.length; i += 4) mfat.push(mdv.getUint32(i, true));
      const secs = chain(wbE.start, mfat); wbBytes = new Uint8Array(secs.length * mss);
      secs.forEach((s, i) => wbBytes.set(mini.subarray(s * mss, s * mss + mss), i * mss));
    } else wbBytes = readChain(wbE.start);
    wbBytes = wbBytes.subarray(0, wbE.size);
    return parseBIFF(wbBytes);
  }

  function parseBIFF(b) {
    const dv = new DataView(b.buffer, b.byteOffset, b.byteLength), recs = [];
    for (let p = 0; p + 4 <= b.length;) { const t = dv.getUint16(p, true), l = dv.getUint16(p + 2, true); recs.push([t, p + 4, l]); p += 4 + l; }
    let sst = [], sheets = [], eofSeen = 0;
    for (let i = 0; i < recs.length; i++) {
      const [t, off, len] = recs[i];
      if (t === 0x000A) { if (++eofSeen >= 1) break; }
      if (t === 0x00FC) {
        const chunks = [b.subarray(off, off + len)];
        while (i + 1 < recs.length && recs[i + 1][0] === 0x003C) { i++; chunks.push(b.subarray(recs[i][1], recs[i][1] + recs[i][2])); }
        sst = parseSST(chunks);
      } else if (t === 0x0085) {
        const pos = dv.getUint32(off, true), vis = b[off + 4], typ = b[off + 5], cch = b[off + 6], fl = b[off + 7];
        let name = ''; for (let k = 0; k < cch; k++) name += String.fromCharCode(fl & 1 ? dv.getUint16(off + 8 + 2 * k, true) : b[off + 8 + k]);
        sheets.push({name, pos, vis, typ});
      }
    }
    const out = [];
    for (const sh of sheets) {
      if (sh.typ !== 0) continue;
      const rows = parseSheet(b, dv, sh.pos, sst); out.push({name: sh.name, rows});
    }
    return out;
  }

  function parseSST(chunks) {
    let ci = 0, cur = chunks[0], p = 8;
    const dv0 = new DataView(chunks[0].buffer, chunks[0].byteOffset, chunks[0].byteLength), unique = dv0.getUint32(4, true), out = [];
    const nextChunk = () => { ci++; cur = chunks[ci]; p = 0; };
    const u8 = () => { if (p >= cur.length) nextChunk(); return cur[p++]; };
    const u16 = () => u8() | (u8() << 8);
    const u32 = () => (u16() | (u16() << 16)) >>> 0;
    for (let i = 0; i < unique; i++) {
      if (ci >= chunks.length || (ci === chunks.length - 1 && p >= cur.length)) break;
      const cch = u16(), flags = u8(); let runs = 0, ext = 0;
      if (flags & 8) runs = u16(); if (flags & 4) ext = u32();
      let wide = !!(flags & 1), s = '', remain = cch;
      while (remain > 0) {
        if (p >= cur.length) { nextChunk(); wide = !!(cur[p++] & 1); }
        const per = wide ? 2 : 1, n = Math.min(remain, Math.floor((cur.length - p) / per));
        if (n <= 0) { nextChunk(); wide = !!(cur[p++] & 1); continue; }
        for (let k = 0; k < n; k++) { s += String.fromCharCode(wide ? (cur[p] | (cur[p + 1] << 8)) : cur[p]); p += per; }
        remain -= n;
      }
      let skip = runs * 4 + ext;
      while (skip > 0) { if (p >= cur.length) nextChunk(); const n = Math.min(skip, cur.length - p); p += n; skip -= n; }
      out.push(s);
    }
    return out;
  }

  function rkVal(rk) {
    let v;
    if (rk & 2) v = rk >> 2; else { const tmp = new DataView(new ArrayBuffer(8)); tmp.setUint32(4, (rk & 0xFFFFFFFC) >>> 0, true); v = tmp.getFloat64(0, true); }
    return (rk & 1) ? v / 100 : v;
  }

  function parseSheet(b, dv, start, sst) {
    const cells = {}; let maxR = -1, maxC = -1, lastFormula = null;
    const put = (r, c, v) => { (cells[r] || (cells[r] = {}))[c] = v; if (r > maxR) maxR = r; if (c > maxC) maxC = c; };
    let started = false;
    for (let p = start; p + 4 <= b.length;) {
      const t = dv.getUint16(p, true), l = dv.getUint16(p + 2, true), o = p + 4; p += 4 + l;
      if (t === 0x0809) { if (started) break; started = true; continue; }
      if (t === 0x000A) break;
      if (t === 0x00FD) put(dv.getUint16(o, true), dv.getUint16(o + 2, true), sst[dv.getUint32(o + 6, true)] ?? '');
      else if (t === 0x0203) put(dv.getUint16(o, true), dv.getUint16(o + 2, true), dv.getFloat64(o + 6, true));
      else if (t === 0x027E) put(dv.getUint16(o, true), dv.getUint16(o + 2, true), rkVal(dv.getUint32(o + 6, true)));
      else if (t === 0x00BD) {
        const r = dv.getUint16(o, true), c0 = dv.getUint16(o + 2, true), n = (l - 6) / 6;
        for (let k = 0; k < n; k++) put(r, c0 + k, rkVal(dv.getUint32(o + 4 + 6 * k + 2, true)));
      } else if (t === 0x0204) {
        const r = dv.getUint16(o, true), c = dv.getUint16(o + 2, true), cch = dv.getUint16(o + 6, true), fl = b[o + 8]; let s = '';
        for (let k = 0; k < cch; k++) s += String.fromCharCode(fl & 1 ? dv.getUint16(o + 9 + 2 * k, true) : b[o + 9 + k]);
        put(r, c, s);
      } else if (t === 0x0006) {
        const r = dv.getUint16(o, true), c = dv.getUint16(o + 2, true);
        if (dv.getUint16(o + 12, true) === 0xFFFF) lastFormula = [r, c]; else { put(r, c, dv.getFloat64(o + 6, true)); lastFormula = null; }
      } else if (t === 0x0207 && lastFormula) {
        const cch = dv.getUint16(o, true), fl = b[o + 2]; let s = '';
        for (let k = 0; k < cch; k++) s += String.fromCharCode(fl & 1 ? dv.getUint16(o + 3 + 2 * k, true) : b[o + 3 + k]);
        put(lastFormula[0], lastFormula[1], s); lastFormula = null;
      }
    }
    const rows = [];
    for (let r = 0; r <= maxR; r++) { const row = []; for (let c = 0; c <= maxC; c++) row.push(cells[r] && cells[r][c] !== undefined ? cells[r][c] : ''); rows.push(row); }
    return rows;
  }

  /* ================= CSV ================= */
  function readCSV(text) {
    text = String(text).replace(/^﻿/, '');
    const first = text.split(/\r?\n/, 1)[0] || '', delim = [',', ';', '\t'].map(d => [d, first.split(d).length]).sort((a, b) => b[1] - a[1])[0][0];
    const rows = []; let row = [], cur = '', q = false;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (q) { if (ch === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += ch; }
      else if (ch === '"') q = true;
      else if (ch === delim) { row.push(cur); cur = ''; }
      else if (ch === '\n') { row.push(cur.replace(/\r$/, '')); rows.push(row); row = []; cur = ''; }
      else cur += ch;
    }
    if (cur !== '' || row.length) { row.push(cur.replace(/\r$/, '')); rows.push(row); }
    return [{name: 'CSV', rows: rows.filter(r => r.some(c => String(c).trim() !== ''))}];
  }

  /* ================= .xlsx (zip + XML) — يعمل في المتصفح ================= */
  async function inflateRaw(u8) {
    const ds = new DecompressionStream('deflate-raw'), w = ds.writable.getWriter(); w.write(u8); w.close();
    return new Uint8Array(await new Response(ds.readable).arrayBuffer());
  }
  async function readXLSX(buf) {
    const u8 = new Uint8Array(buf), dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
    let e = u8.length - 22; while (e >= 0 && dv.getUint32(e, true) !== 0x06054b50) e--;
    if (e < 0) throw new Error('ملف مضغوط غير صالح');
    const n = dv.getUint16(e + 10, true); let p = dv.getUint32(e + 16, true); const files = {};
    for (let i = 0; i < n; i++) {
      const method = dv.getUint16(p + 10, true), csz = dv.getUint32(p + 20, true), nl = dv.getUint16(p + 28, true), el = dv.getUint16(p + 30, true), cl = dv.getUint16(p + 32, true), lo = dv.getUint32(p + 42, true);
      const name = new TextDecoder().decode(u8.subarray(p + 46, p + 46 + nl)); p += 46 + nl + el + cl;
      const lnl = dv.getUint16(lo + 26, true), lel = dv.getUint16(lo + 28, true), ds = lo + 30 + lnl + lel;
      files[name] = {method, data: u8.subarray(ds, ds + csz)};
    }
    const get = async nm => { const f = files[nm]; if (!f) return null; return new TextDecoder().decode(f.method === 0 ? f.data : await inflateRaw(f.data)); };
    const dom = s => new DOMParser().parseFromString(s, 'application/xml');
    const ssX = await get('xl/sharedStrings.xml'), shared = [];
    if (ssX) dom(ssX).querySelectorAll('si').forEach(si => shared.push([...si.querySelectorAll('t')].map(t => t.textContent).join('')));
    const wbX = dom(await get('xl/workbook.xml')), relX = dom(await get('xl/_rels/workbook.xml.rels'));
    const sh = wbX.querySelector('sheet'); const rid = sh.getAttribute('r:id') || sh.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id');
    let target = [...relX.querySelectorAll('Relationship')].find(r => r.getAttribute('Id') === rid).getAttribute('Target'); target = target.replace(/^\//, ''); if (!target.startsWith('xl/')) target = 'xl/' + target;
    const sx = dom(await get(target)), rows = [];
    const colIdx = ref => { const m = /^([A-Z]+)/.exec(ref)[1]; let c = 0; for (const ch of m) c = c * 26 + ch.charCodeAt(0) - 64; return c - 1; };
    sx.querySelectorAll('row').forEach(rw => {
      const r = +rw.getAttribute('r') - 1, arr = rows[r] || (rows[r] = []);
      rw.querySelectorAll('c').forEach(c => {
        const t = c.getAttribute('t'), v = c.querySelector('v'), idx = colIdx(c.getAttribute('r')); let val = '';
        if (t === 's' && v) val = shared[+v.textContent] ?? ''; else if (t === 'inlineStr') val = [...c.querySelectorAll('t')].map(x => x.textContent).join('');
        else if (v) val = t === 'str' || t === 'b' || t === 'e' ? v.textContent : parseFloat(v.textContent);
        arr[idx] = val;
      });
    });
    const W = Math.max(0, ...rows.map(r => (r ? r.length : 0)));
    return [{name: sh.getAttribute('name'), rows: Array.from({length: rows.length}, (_, i) => Array.from({length: W}, (_, j) => (rows[i] && rows[i][j] !== undefined ? rows[i][j] : '')))}];
  }

  async function readAny(buf, name) {
    const u8 = new Uint8Array(buf);
    if (u8[0] === 0xD0 && u8[1] === 0xCF) return readXLS(u8);
    if (u8[0] === 0x50 && u8[1] === 0x4B) return readXLSX(buf);
    return readCSV(new TextDecoder('utf-8').decode(u8));
  }

  /* ================= الأعمدة ================= */
  const HEAD = {
    date: ['التاريخ', 'تاريخ', 'date', 'datetime', 'الوقت', 'time'],
    amount: ['التكلفه', 'تكلفه', 'المبلغ', 'مبلغ', 'القيمه', 'amount', 'cost', 'value', 'price', 'الاجمالي'],
    leaf: ['القسم', 'الفئه', 'التصنيف', 'الصنف', 'category', 'subcategory', 'sub category'],
    parent: ['القسم الرئيسي', 'الفئه الرئيسيه', 'التصنيف الرئيسي', 'parent', 'main category', 'group'],
    note: ['الملاحظات', 'ملاحظات', 'ملاحظه', 'الوصف', 'وصف', 'البيان', 'التفاصيل', 'note', 'notes', 'memo', 'description', 'title'],
    type: ['النوع', 'نوع العمليه', 'type'],
    currency: ['العمله', 'currency'],
    wallet: ['المحفظه', 'الحساب', 'wallet', 'account']
  };
  function detectColumns(header) {
    const H = header.map(h => nrm(h)), res = {};
    const find = (keys, exact) => { for (const k of keys) { const i = H.findIndex(h => h === nrm(k)); if (i >= 0) return i; } if (exact) return -1; for (const k of keys) { const i = H.findIndex(h => h.includes(nrm(k))); if (i >= 0) return i; } return -1; };
    res.parent = find(HEAD.parent, true);
    res.date = find(HEAD.date); res.amount = find(HEAD.amount);
    let leaf = find(HEAD.leaf, true); if (leaf < 0) { leaf = H.findIndex((h, i) => i !== res.parent && (h.includes('قسم') || h.includes('فئ') || h.includes('categor'))); }
    res.leaf = leaf; res.note = find(HEAD.note); res.type = find(HEAD.type, true); res.currency = find(HEAD.currency, true); res.wallet = find(HEAD.wallet, true);
    return res;
  }

  /* ================= التاريخ والمبلغ ================= */
  const MONTHS = {'يناير': 1, 'كانون الثاني': 1, 'فبراير': 2, 'شباط': 2, 'مارس': 3, 'اذار': 3, 'ابريل': 4, 'نيسان': 4, 'مايو': 5, 'ايار': 5, 'يونيو': 6, 'حزيران': 6, 'يوليو': 7, 'تموز': 7, 'اغسطس': 8, 'اب': 8, 'سبتمبر': 9, 'ايلول': 9, 'اكتوبر': 10, 'تشرين الاول': 10, 'نوفمبر': 11, 'تشرين الثاني': 11, 'ديسمبر': 12, 'كانون الاول': 12,
    jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12, january: 1, february: 2, march: 3, april: 4, june: 6, july: 7, august: 8, september: 9, october: 10, november: 11, december: 12};
  function to24(h, ap) { ap = (ap || '').toLowerCase(); if (/^(pm|م)/.test(ap) && h < 12) h += 12; if (/^(am|ص)/.test(ap) && h === 12) h = 0; return h; }
  function parseDateTime(v) {
    if (v === '' || v == null) return null;
    if (typeof v === 'number') {
      if (v < 20000 || v > 80000) return null;
      const ms = Math.round((v - 25569) * 86400000), d = new Date(ms), t = Math.round((v % 1) * 1440);
      return {date: `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`, time: t ? `${pad(Math.floor(t / 60) % 24)}:${pad(t % 60)}` : ''};
    }
    const s = nrm(latin(v)).replace(/[،,]/g, ' ').replace(/\s+/g, ' ');
    let m = s.match(/^(\d{1,2}) ([^\d\s]+(?: [^\d\s]+)?) (\d{4})(?: (\d{1,2}):(\d{2})(?::\d{2})? ?(am|pm|ص|م)?)?$/i);
    if (m) { const mo = MONTHS[m[2]]; if (mo) { const h = m[4] != null ? to24(+m[4], m[6]) : null; return {date: `${m[3]}-${pad(mo)}-${pad(+m[1])}`, time: h != null ? `${pad(h)}:${m[5]}` : ''}; } }
    m = s.match(/^(\d{4})[-\/](\d{1,2})[-\/](\d{1,2})(?:[ t](\d{1,2}):(\d{2})(?::\d{2})? ?(am|pm|ص|م)?)?/i);
    if (m) { const h = m[4] != null ? to24(+m[4], m[6]) : null; return {date: `${m[1]}-${pad(+m[2])}-${pad(+m[3])}`, time: h != null ? `${pad(h)}:${m[5]}` : ''}; }
    m = s.match(/^(\d{1,2})[-\/](\d{1,2})[-\/](\d{4})(?: (\d{1,2}):(\d{2})(?::\d{2})? ?(am|pm|ص|م)?)?/i);
    if (m) { const h = m[4] != null ? to24(+m[4], m[6]) : null; return {date: `${m[3]}-${pad(+m[2])}-${pad(+m[1])}`, time: h != null ? `${pad(h)}:${m[5]}` : ''}; }
    return null;
  }
  function parseAmount(v) {
    if (typeof v === 'number') return isFinite(v) ? v : null;
    let s = latin(String(v == null ? '' : v)).trim(); if (!s) return null;
    const neg = /^\(.*\)$/.test(s) || /^[-−–]/.test(s) || /[-−–]$/.test(s);
    s = s.replace(/[^\d.,]/g, ''); if (!s) return null;
    if (/,\d{1,2}$/.test(s) && !/\./.test(s)) s = s.replace(',', '.'); s = s.replace(/,/g, '');
    const n = parseFloat(s); return isFinite(n) ? (neg ? -n : n) : null;
  }

  /* ================= الصفوف إلى عمليات ================= */
  function toRecords(rows, cols) {
    const out = [], bad = []; let hasNeg = false;
    for (let r = 1; r < rows.length; r++) { const a = parseAmount(rows[r][cols.amount]); if (a !== null && a < 0) { hasNeg = true; break; } }
    for (let r = 1; r < rows.length; r++) {
      const row = rows[r], dt = parseDateTime(row[cols.date]), a = parseAmount(row[cols.amount]);
      if (!dt || a === null || a === 0) { if (row.some(c => String(c).trim() !== '')) bad.push(r + 1); continue; }
      let type = hasNeg ? (a < 0 ? 'exp' : 'inc') : 'exp';
      if (cols.type >= 0) { const t = nrm(row[cols.type]); if (/دخل|income|ايداع|وارد|revenue/.test(t)) type = 'inc'; else if (/مصروف|expense|صرف|سحب/.test(t)) type = 'exp'; }
      out.push({row: r + 1, date: dt.date, time: dt.time, amount: Math.round(Math.abs(a) * 100) / 100, type,
        leaf: String(cols.leaf >= 0 ? row[cols.leaf] : '').trim(), parent: String(cols.parent >= 0 ? row[cols.parent] : '').trim(),
        note: String(cols.note >= 0 ? row[cols.note] : '').trim(), cur: cols.currency >= 0 ? String(row[cols.currency]).trim() : ''});
    }
    return {records: out, bad};
  }

  /* ================= مطابقة الفئات القديمة بالجديدة ================= */
  const LEAF_MAP = {
    'المطاعم': 'food', 'شاي وقهوه': 'food', 'المطاعم والكافيهات': 'food', 'بقاله ومواد غذائيه': 'groc',
    'مستلزمات البيت': 'supplies', 'التسوق': 'shop', 'ملابس': 'shop', 'الصيانه المنزليه': 'repair', 'الكترونيات': 'tech', 'احذيه': 'shop', 'اكسسوارات': 'acc',
    'الادويه': 'health', 'مستشفيات وعيادات': 'health', 'العنايه الشخصيه': 'care', 'تامين طبي': 'medins',
    'شحن رصيد': 'telecom', 'الانترنت': 'telecom', 'الكهرباء': 'elec', 'الغاز': 'gas', 'الايجار': 'home',
    'خروجات ومنتزهات': 'fun', 'اشتراكات': 'subs', 'الترفيه': 'fun', 'سينما': 'fun',
    'المصروف الشهري': 'parentm', 'مصاريف الدراسه': 'parentm', 'مصاريف الاهل باليمن': 'g:parents', 'مصروف شخصي للاهل': 'parentm',
    'مصاريف اضافيه للمناسبات والطوارئ': '@emergency',
    'البنزين': 'trans', 'غسيل سياره': 'carwash', 'الكراج': 'car', 'الصيانه': 'car', 'الاجره': 'taxi', 'السياره والمواصلات': 'g:trans',
    'مستلزمات كنان': 'fam', 'رسوم حكوميه': 'gov', 'حلاقه': 'care', 'الهدايا': 'gift', 'الزكاه': 'charity', 'اخري': 'other', 'اخرى': 'other',
    'الرسوم و الاشتراكات': 'subs', 'الرسوم والاشتراكات': 'subs', 'غسيل ملابس': 'laundry', 'السفر': 'travel', 'شراء اسهم': 'other', 'استثمار': 'other',
    'سداد مخالفات': 'fines', 'مناسبات': 'gift', 'الدورات التدريبيه': 'edu', 'التعليم': 'edu'
  };
  const PARENT_MAP = {'الصحه و اللياقه البدنيه': 'health', 'فواتير': 'bills', 'مصاريف الاهل باليمن': 'g:parents', 'التعليم': 'edu', 'الاسره': 'fam'};
  const EMERGENCY = /دين|سلف|طارئ|طوار|علاج|مستشف|عمليه|مرض|اسعاف|حادث|وفاه|عزاء/;
  /** الفئة المقترحة لسجل قديم (قد ترجع '@emergency' فتُحسم حسب الملاحظة) */
  function suggestTarget(leaf, parent, note) {
    const l = nrm(leaf), p = nrm(parent);
    let t = LEAF_MAP[l] || PARENT_MAP[p] || LEAF_MAP[p] || null;
    if (t === '@emergency') t = EMERGENCY.test(nrm(note)) ? 'parentx' : 'parente';
    return t;
  }

  /* ================= كشف التكرار ================= */
  const toks = s => new Set(nrm(s).split(/[^\p{L}\p{N}]+/u).filter(w => w.length > 2));
  function nsim(a, b) { const A = toks(a), B = toks(b); if (!A.size || !B.size) return 0; let k = 0; A.forEach(w => { if (B.has(w)) k++; }); return k / Math.min(A.size, B.size); }
  const tolOf = (a, b) => Math.max(1, 0.02 * Math.max(a, b));
  const minutes = x => { const [h, m] = (x.time || '00:00').split(':').map(Number); return Date.UTC(+x.date.slice(0, 4), +x.date.slice(5, 7) - 1, +x.date.slice(8, 10)) / 60000 + h * 60 + m; };
  const dayNum = d => Math.round(Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10)) / 86400000);
  function score(o, n) {
    if (o.type !== n.type) return 0;
    if (Math.abs(o.amount - n.amount) > tolOf(o.amount, n.amount)) return 0;
    const dd = Math.abs(dayNum(o.date) - dayNum(n.date)); if (dd > 1) return 0;
    let sc = dd === 0 ? 3 : 1;
    sc += Math.abs(o.amount - n.amount) < 0.005 ? 2 : 1;
    if (o.time && n.time) { const mins = Math.abs(minutes(o) - minutes(n)); if (mins <= 120) sc += 2; else if (mins <= 360) sc += 1; }
    if (nsim(o.note, n.note) >= 0.34) sc += 2;
    return sc;
  }
  const ikey = r => `${r.date}|${r.time}|${r.amount}|${nrm(r.note)}`;
  /** يقارن السجلات المستوردة بما في التطبيق. يرجع لكل سجل: status = new | sure | maybe | combined | same */
  function findDuplicates(records, existing) {
    const byDay = new Map();
    existing.forEach((t, j) => { const k = dayNum(t.date); (byDay.get(k) || byDay.set(k, []).get(k)).push(j); });
    const ex = existing.map(t => ({date: t.date, time: t.time || '', amount: t.amount, type: t.type, note: t.note || '', ik: t.ik}));
    const res = records.map(() => ({status: 'new', refs: [], score: 0}));
    const cands = [];
    records.forEach((o, i) => {
      const dn = dayNum(o.date); [dn - 1, dn, dn + 1].forEach(k => (byDay.get(k) || []).forEach(j => { const sc = score(o, ex[j]); if (sc >= 4) cands.push([sc, i, j]); }));
    });
    cands.sort((a, b) => b[0] - a[0]);
    const usedO = new Set(), usedN = new Set();
    // استيراد سابق لنفس الملف: تطابق تام بالمفتاح
    const ikSet = new Map(); ex.forEach((e, j) => { if (e.ik) (ikSet.get(e.ik) || ikSet.set(e.ik, []).get(e.ik)).push(j); });
    records.forEach((o, i) => { const js = (ikSet.get(ikey(o)) || []).filter(j => !usedN.has(j)); if (js.length) { usedO.add(i); usedN.add(js[0]); res[i] = {status: 'same', refs: [js[0]], score: 99}; } });
    for (const [sc, i, j] of cands) {
      if (usedO.has(i) || usedN.has(j)) continue;
      usedO.add(i); usedN.add(j); res[i] = {status: sc >= 6 ? 'sure' : 'maybe', refs: [j], score: sc};
    }
    // سجل واحد قديم = مجموع عدة عمليات جديدة
    records.forEach((o, i) => {
      if (usedO.has(i)) return;
      const dn = dayNum(o.date), pool = [];
      [dn - 1, dn, dn + 1].forEach(k => (byDay.get(k) || []).forEach(j => { if (!usedN.has(j) && ex[j].type === o.type && ex[j].amount < o.amount + 1) pool.push(j); }));
      if (pool.length < 2 || pool.length > 14) return;
      let found = null;
      for (let k = 2; k <= 4 && !found; k++) {
        const comb = []; const rec = (start, picked, sum) => {
          if (found) return; if (picked.length === k) { if (Math.abs(sum - o.amount) <= tolOf(o.amount, sum) && picked.every(j => !o.time || !ex[j].time || Math.abs(minutes(o) - minutes(ex[j])) <= 360)) found = picked.slice(); return; }
          for (let x = start; x < pool.length; x++) { picked.push(pool[x]); rec(x + 1, picked, sum + ex[pool[x]].amount); picked.pop(); if (found) return; }
        }; rec(0, comb, 0);
      }
      if (found) { usedO.add(i); found.forEach(j => usedN.add(j)); res[i] = {status: 'combined', refs: found, score: 0}; }
    });
    return res;
  }

  const api = {readXLS, readCSV, readXLSX, readAny, detectColumns, parseDateTime, parseAmount, toRecords, suggestTarget, findDuplicates, ikey, nrm, LEAF_MAP};
  if (typeof module !== 'undefined') module.exports = api; else root.ImportCore = api;
})(this);
