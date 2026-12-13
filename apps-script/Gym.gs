/**
 * Gym app <-> Google Sheet bridge.
 * In your fitness tracker sheet: Extensions > Apps Script > + (Add a file) > Script, name it Gym, paste this.
 * Change SECRET below to any password-like text, and type the same text into the app's Settings.
 *
 * What it does, and what it never does:
 * - Workouts: writes one cell per exercise, in the row for that date and the column with that exercise's
 *   name, using your usual text, for example "20x8,6 (1)". Hidden columns stay hidden.
 * - Daily stats: fills the Macros row for that date (Calories, Protein, Fats, Carbs, Weight, Steps, ...).
 * - It only writes into an EMPTY cell, or a cell that still holds exactly what the app wrote there last time.
 *   If you typed something else into that cell, it leaves your text alone and tells the app.
 * - It never sorts, deletes, reformats or moves your existing rows and columns.
 * - If a date has no row yet, it inserts one in date order with the same date format as the row above.
 * - If an exercise has no column yet, it adds one after the last exercise column of that tab.
 */
const SECRET = 'change-me-to-something-long';
const MACROS_TAB = 'Macros';

function doPost(e) {
  try {
    const body = JSON.parse(e.postData.contents);
    if (String(body.secret || '').trim() !== String(SECRET).trim()) return out({ok: false, error: 'Wrong secret'});
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    if (body.action === 'ping') return out({ok: true, sheet: ss.getName()});
    if (body.action === 'pull') return out(pull(ss));
    if (body.action !== 'push') return out({ok: false, error: 'Unknown action'});
    const lock = LockService.getScriptLock();
    lock.waitLock(20000);
    try {
      return out(push(ss, body));
    } finally {
      lock.releaseLock();
    }
  } catch (err) {
    return out({ok: false, error: String(err && err.message || err)});
  }
}

function doGet() {
  return out({ok: true, note: 'Gym bridge is running. The app talks to it with POST.'});
}

/* ---------- reading (Import from Google Sheet) ---------- */

function pull(ss) {
  const tz = ss.getSpreadsheetTimeZone();
  const res = {ok: true, tabs: [], macros: null, machines: []};
  ss.getSheets().forEach(sh => {
    const name = sh.getName();
    if (/machine/i.test(name)) {
      const v = sh.getDataRange().getDisplayValues();
      v.forEach(r => { if (String(r[0]).trim() && String(r[1]).trim()) res.machines.push([String(r[0]).trim(), String(r[1]).trim()]); });
      return;
    }
    const h = headerRow(sh);
    if (!h) return;
    const lastCol = sh.getLastColumn(), lastRow = sh.getLastRow();
    const headers = sh.getRange(h, 1, 1, lastCol).getDisplayValues()[0];
    const rows = [];
    if (lastRow > h) {
      const vals = sh.getRange(h + 1, 1, lastRow - h, lastCol).getValues();
      const disp = sh.getRange(h + 1, 1, lastRow - h, lastCol).getDisplayValues();
      vals.forEach((r, i) => {
        if (r[0] === '' || r[0] === null) return;
        if (!disp[i].slice(1).some(x => String(x).trim() !== '')) return;   // empty future dates
        const d = r[0] instanceof Date ? Utilities.formatDate(r[0], tz, 'yyyy-MM-dd') : String(disp[i][0]);
        rows.push([d].concat(disp[i].slice(1)));
      });
    }
    const t = {name: name, headers: headers, rows: rows};
    if (name.toLowerCase() === MACROS_TAB.toLowerCase()) res.macros = t; else res.tabs.push(t);
  });
  return res;
}

/* ---------- writing (Push to Sheet) ---------- */

function push(ss, body) {
  const tz = ss.getSpreadsheetTimeZone();
  const results = [];
  (body.workouts || []).forEach(w => {
    try {
      let sh = ss.getSheetByName(w.tab);
      if (!sh) sh = newWorkoutTab(ss, w.tab);
      const h = headerRow(sh);
      const col = exerciseCol(sh, h, w.name);
      const row = dateRow(sh, h, w.date, tz);
      results.push(Object.assign({id: w.id}, writeCell(sh.getRange(row, col), w.text, w.prev)));
    } catch (err) {
      results.push({id: w.id, status: 'error', error: String(err && err.message || err)});
    }
  });
  (body.macros || []).forEach(m => {
    try {
      const sh = ss.getSheetByName(MACROS_TAB);
      if (!sh) throw new Error('No tab named ' + MACROS_TAB);
      const h = headerRow(sh);
      const row = dateRow(sh, h, m.date, tz);
      const headers = sh.getRange(h, 1, 1, sh.getLastColumn()).getDisplayValues()[0].map(norm);
      const fields = {};
      Object.keys(m.fields || {}).forEach(k => {
        const f = m.fields[k];
        let c = headers.indexOf(norm(k)) + 1;
        if (k === '__note') c = m.noteInCalories ? headers.indexOf('calories') + 1 : headers.indexOf('calories') + 2;
        if (c < 1) { fields[k] = {status: 'error', error: 'No column ' + k}; return; }
        fields[k] = writeCell(sh.getRange(row, c), f.v, f.prev);
      });
      const bad = Object.keys(fields).filter(k => fields[k].status !== 'ok');
      results.push({id: m.id, status: bad.length ? 'conflict' : 'ok', fields: fields});
    } catch (err) {
      results.push({id: m.id, status: 'error', error: String(err && err.message || err)});
    }
  });
  return {ok: true, results: results};
}

// Only fill an empty cell, or one that still holds what the app wrote last time.
function writeCell(rg, text, prev) {
  const cur = rg.getDisplayValue();
  const want = text === null || text === undefined ? '' : String(text);
  if (cur === want) return {status: 'ok'};
  if (cur !== '' && (prev === null || prev === undefined || cur !== String(prev))) return {status: 'conflict', current: cur};
  if (want === '') rg.clearContent();
  else if (typeof text === 'number') rg.setValue(text);
  else rg.setValue(want);
  return {status: 'ok'};
}

function norm(s) { return String(s || '').trim().toLowerCase().replace(/\s+/g, ' '); }

// First row (within the top 10) whose column A says "Date".
function headerRow(sh) {
  const n = Math.min(10, Math.max(sh.getLastRow(), 1));
  const a = sh.getRange(1, 1, n, 1).getDisplayValues();
  for (let i = 0; i < a.length; i++) if (norm(a[i][0]) === 'date') return i + 1;
  return 0;
}

function exerciseCol(sh, h, name) {
  if (!h) throw new Error('No "Date" header in tab ' + sh.getName());
  const lastCol = Math.max(sh.getLastColumn(), 1);
  const headers = sh.getRange(h, 1, 1, lastCol).getDisplayValues()[0];
  for (let c = 1; c < headers.length; c++) if (norm(headers[c]) === norm(name)) return c + 1;
  let last = 1;
  for (let c = headers.length - 1; c >= 1; c--) if (String(headers[c]).trim() !== '') { last = c + 1; break; }
  const col = last + 1;
  if (col > sh.getMaxColumns()) sh.insertColumnAfter(sh.getMaxColumns());
  sh.getRange(h, last).copyTo(sh.getRange(h, col), SpreadsheetApp.CopyPasteType.PASTE_FORMAT, false);
  sh.getRange(h, col).setValue(name);
  return col;
}

function dateKey(v, disp, tz) {
  if (v instanceof Date) return Utilities.formatDate(v, tz, 'yyyy-MM-dd');
  const m = String(disp).match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})/);
  if (!m) return '';
  const y = m[3].length === 2 ? '20' + m[3] : m[3];
  return y + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[1]).slice(-2);
}

// Row for this date; inserted in date order if missing (formats copied from the row above).
function dateRow(sh, h, iso, tz) {
  const lastRow = sh.getLastRow();
  let after = h;
  if (lastRow > h) {
    const rg = sh.getRange(h + 1, 1, lastRow - h, 1);
    const v = rg.getValues(), d = rg.getDisplayValues();
    for (let i = 0; i < v.length; i++) {
      const k = dateKey(v[i][0], d[i][0], tz);
      if (k === iso) return h + 1 + i;
      if (k && k < iso) after = h + 1 + i;
    }
  }
  sh.insertRowAfter(after);
  const r = after + 1;
  const cell = sh.getRange(r, 1);
  cell.setValue(Utilities.parseDate(iso, tz, 'yyyy-MM-dd'));
  const src = after > h ? after : (sh.getLastRow() > r ? r + 1 : 0);   // copy the date look from a neighbouring date row
  if (src) cell.setNumberFormat(sh.getRange(src, 1).getNumberFormat());
  else {   // brand-new tab: borrow the date look from another workout tab
    const tpl = sh.getParent().getSheets().find(o => o.getName() !== sh.getName() && headerRow(o) && o.getLastRow() > headerRow(o));
    if (tpl) cell.setNumberFormat(tpl.getRange(headerRow(tpl) + 1, 1).getNumberFormat());
  }
  return r;
}

function newWorkoutTab(ss, name) {
  const tpl = ss.getSheets().find(s => headerRow(s) && norm(s.getName()) !== norm(MACROS_TAB));
  const sh = ss.insertSheet(name);
  sh.getRange(1, 1).setValue(name);
  sh.getRange(3, 1).setValue('Date');
  if (tpl) {
    tpl.getRange(1, 1).copyTo(sh.getRange(1, 1), SpreadsheetApp.CopyPasteType.PASTE_FORMAT, false);
    tpl.getRange(headerRow(tpl), 1).copyTo(sh.getRange(3, 1), SpreadsheetApp.CopyPasteType.PASTE_FORMAT, false);
  }
  return sh;
}

function out(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}
