const fs = require("fs");
const files = ["index.html", "styles.css", "app.js", "server.js"];
let failed = false;
for (const file of files) {
  if (!fs.existsSync(file)) {
    console.error(`Missing ${file}`);
    failed = true;
  }
}
const html = fs.existsSync("index.html") ? fs.readFileSync("index.html", "utf8") : "";
if (!html.includes("GTpot") || !html.includes("app")) {
  console.error("index.html is missing the GTpot app mount");
  failed = true;
}
if (failed) process.exit(1);
console.log("GTpot build check passed");
