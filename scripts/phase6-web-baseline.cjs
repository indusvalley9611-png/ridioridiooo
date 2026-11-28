// Measure exported asset sizes without uploading code or contacting live services.
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const root = path.resolve('dist');
const totals = { files: 0, bytes: 0, jsFiles: 0, jsBytes: 0, jsGzipBytes: 0 };
function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full);
    else if (entry.isFile()) {
      const size = fs.statSync(full).size;
      totals.files++;
      totals.bytes += size;
      if (entry.name.endsWith('.js')) {
        totals.jsFiles++;
        totals.jsBytes += size;
        totals.jsGzipBytes += zlib.gzipSync(fs.readFileSync(full)).length;
      }
    }
  }
}
walk(root);
if (!fs.existsSync(path.join(root, 'index.html')) || totals.jsFiles === 0) throw Error('Missing web export');
console.log('PHASE6_WEB_BASELINE ' + JSON.stringify(totals));
