'use strict';
/* CSV export (v0.5.3): CSV files are NEVER created automatically (not on
 * Embed, not on Rename). They are written only when Mamun runs Export for
 * ticked marketplaces, into a "CSV" subfolder of the output folder.
 * Category lives only in these CSVs (never embedded in files). */
const fs = require('fs');
const path = require('path');
const core = require('./core');

const NO_MARKET_MSG = 'No marketplace selected — tick at least one marketplace in Settings → CSV Export, then export again.';

/**
 * Write ticked-marketplace CSVs into <baseDir>/CSV/.
 * files: [{ agency, csv }] — only ticked markets, built by the caller.
 * If files is empty: creates nothing (no CSV folder) and returns an error.
 */
function writeCsvExports(baseDir, files) {
  const list = (files || []).filter(f => f && core.AGENCIES[f.agency] && typeof f.csv === 'string');
  if (!list.length) return { saved: false, error: NO_MARKET_MSG, paths: [] };
  if (!baseDir) return { saved: false, error: 'No output folder yet — add files first.', paths: [] };
  const csvDir = path.join(String(baseDir), 'CSV');
  fs.mkdirSync(csvDir, { recursive: true });
  const paths = [];
  for (const f of list) {
    const target = path.join(csvDir, core.csvFileName(f.agency));
    fs.writeFileSync(target, f.csv, 'utf8');
    paths.push(target);
  }
  return { saved: true, folder: csvDir, paths };
}

/**
 * After a rename, refresh Filename rows in CSV files that ALREADY exist
 * (from a previous Export): <outputDir>/CSV/<agency>.csv for any agency,
 * plus a legacy <outputDir>/shutterstock.csv left by older versions.
 * Never creates a CSV folder or file. Returns [{path, rows}] / errors.
 */
function updateExistingCsvs(outputDirs, items, settings) {
  const out = [];
  for (const dir of outputDirs || []) {
    const rows = (items || [])
      .filter(i => [i.embedPath].concat(i.extraPaths || []).some(p => p && path.dirname(p) === dir))
      .map(i => {
        const outs = [i.embedPath].concat(i.extraPaths || []).filter(p => p && path.dirname(p) === dir);
        const pick = outs.find(p => /\.(jpe?g|png)$/i.test(p)) || outs[0];
        return Object.assign({}, i, { filename: path.basename(pick || i.filename || '') });
      });
    if (!rows.length) continue;
    const candidates = Object.keys(core.AGENCIES)
      .map(a => ({ agency: a, csvPath: path.join(dir, 'CSV', core.csvFileName(a)) }))
      .concat([{ agency: 'shutterstock', csvPath: path.join(dir, 'shutterstock.csv') }]);
    for (const c of candidates) {
      if (!fs.existsSync(c.csvPath)) continue; // update only, never create
      try {
        fs.writeFileSync(c.csvPath, core.csvForAgency(rows, c.agency, settings), 'utf8');
        out.push({ path: c.csvPath, rows: rows.length });
      } catch (e) {
        out.push({ path: c.csvPath, rows: 0, error: String((e && e.message) || e) });
      }
    }
  }
  return out;
}

module.exports = { NO_MARKET_MSG, writeCsvExports, updateExistingCsvs };
