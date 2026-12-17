'use strict';
/* Rename execution: IN PLACE ONLY (Mamun, 2026-12-16).
 * Existing output/original files are renamed where they already are via
 * fs.renameSync — never re-saved, re-embedded, copied, or moved to a new
 * folder. A plan whose target folder differs from its source folder is
 * refused, so rename can never create an embedded/ folder or duplicates. */
const fs = require('fs');
const path = require('path');

function executeRenamePlans(plans) {
  const results = [];
  const renamedOutputDirs = new Set();
  for (const plan of plans || []) {
    const done = [];
    let error = '';
    for (const r of plan.renames || []) {
      try {
        if (path.dirname(path.resolve(r.to)) !== path.dirname(path.resolve(r.from))) {
          throw new Error('Rename must stay in the same folder: ' + path.basename(r.from));
        }
        if (!fs.existsSync(r.from)) {
          throw new Error(r.kind === 'output'
            ? 'Output file not found — embed/save first, then rename: ' + path.basename(r.from)
            : 'File not found: ' + r.from);
        }
        if (fs.existsSync(r.to) && r.to.toLowerCase() !== r.from.toLowerCase()) {
          throw new Error('A file with that name already exists: ' + path.basename(r.to));
        }
        fs.renameSync(r.from, r.to); // same folder, same file — only the name changes
        done.push(r);
        if (r.kind === 'output') renamedOutputDirs.add(path.dirname(r.to));
      } catch (e) { error = String((e && e.message) || e); break; }
    }
    results.push({ id: plan.id, base: plan.base, skipped: !!plan.skipped,
      reason: plan.reason || '', renames: done, error });
  }
  return { results, renamedOutputDirs };
}

module.exports = { executeRenamePlans };
