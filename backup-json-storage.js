const fs = require("fs");
const path = require("path");

const source = path.join(__dirname, "gtpot-data.json");
const stamp = new Date().toISOString().replace(/[:.]/g, "-");
const backup = path.join(__dirname, `.gtpot-json-backup-${stamp}.json`);

if (!fs.existsSync(source)) {
  console.error("No gtpot-data.json file found.");
  process.exit(1);
}

fs.copyFileSync(source, backup, fs.constants.COPYFILE_EXCL);
fs.chmodSync(backup, 0o600);
console.log(`JSON storage backup created: ${path.basename(backup)}`);
