const fs = require("fs");
const files = ["index.html", "styles.css", "pot-utils.js", "app.js", "server.js", "wallet-kit-entry.js", "wallet-kit.bundle.js", "pot.md"];
let failed = false;
for (const file of files) {
  if (!fs.existsSync(file)) {
    console.error(`Missing ${file}`);
    failed = true;
  }
}
const html = fs.existsSync("index.html") ? fs.readFileSync("index.html", "utf8") : "";
const walletScriptIndex = html.indexOf('src="/wallet-kit.bundle.js"');
const potUtilsScriptIndex = html.indexOf('src="/pot-utils.js"');
const appScriptIndex = html.indexOf('src="/app.js"');
if (!html.includes("GTpot") || !html.includes("app")) {
  console.error("index.html is missing the GTpot app mount");
  failed = true;
}
if (walletScriptIndex < 0 || appScriptIndex < 0 || walletScriptIndex > appScriptIndex) {
  console.error("index.html must load the wallet kit before the application");
  failed = true;
}
if (potUtilsScriptIndex < 0 || potUtilsScriptIndex > appScriptIndex) {
  console.error("index.html must load Pot utilities before the application");
  failed = true;
}
if (fs.existsSync("wallet-kit.bundle.js") &&
    !fs.readFileSync("wallet-kit.bundle.js", "utf8").includes("window.GTPotWalletKit")) {
  console.error("wallet-kit.bundle.js is missing the GTpot wallet-kit entry point");
  failed = true;
}
if (failed) process.exit(1);
console.log("GTpot build check passed");
