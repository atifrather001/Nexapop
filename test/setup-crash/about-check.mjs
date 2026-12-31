// Tries the About screen of a running, installed Nexapop (remote debugging on port 9333) and takes pictures of it.
// Usage: node about-check.mjs <version> <save|kept|new> <pictures folder>
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
const [version, data, folder] = process.argv.slice(2);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const page = await fetch("http://127.0.0.1:9333/json").then((r) => r.json()).then((l) => l.find((t) => t.type === "page" && /index\.html/.test(t.url)));
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no; });
let id = 0; const waiting = new Map();
ws.onmessage = (m) => { const d = JSON.parse(m.data); waiting.get(d.id)?.(d); waiting.delete(d.id); };
const send = (method, params = {}) => new Promise((ok, no) => {
  const n = ++id; const t = setTimeout(() => no(new Error(`${method} took too long`)), 60000);
  waiting.set(n, (d) => { clearTimeout(t); d.error ? no(new Error(d.error.message)) : ok(d.result); });
  ws.send(JSON.stringify({ id: n, method, params }));
});
const run = async (code) => {
  const r = await send("Runtime.evaluate", { expression: `(async () => { const D = document.querySelector('[role=dialog]'); const B = (t) => [...(D ?? document).querySelectorAll('button')].find((b) => b.textContent.trim() === t || b.ariaLabel === t); ${code} })()`, awaitPromise: true, returnByValue: true, userGesture: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
  return r.result.value;
};
const ps = (c) => { try { return execFileSync("powershell", ["-NoProfile", "-Command", c], { encoding: "utf8" }).trim(); } catch (e) { return `failed: ${e.message}`; } };
let bad = 0;
const check = (what, ok, saw) => { console.log(`  ${ok ? "ok " : "BAD"} About, ${what}: ${typeof saw === "string" ? saw : JSON.stringify(saw)}`); if (!ok) bad++; };
const openAbout = async () => { await run('if (!D) B("About Nexapop").click()'); await sleep(700); };

await openAbout();
const look = await run(`
  const i = D.querySelector('img[alt="NexaSecureAI"]'); if (!i) return null;
  await i.decode(); i.scrollIntoView({ block: "center" }); const r = i.getBoundingClientRect(), p = D.firstElementChild.getBoundingClientRect();
  const before = B("Copy version info"), after = [...D.querySelectorAll("div")].find((d) => /^©/.test(d.textContent) && !d.children.length);
  const mid = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
  return { natural: [i.naturalWidth, i.naturalHeight], shown: [r.width, r.height], inside: r.left >= p.left && r.right <= p.right && r.top >= p.top && r.bottom <= p.bottom, centred: Math.abs((r.left + r.right) / 2 - (p.left + p.right) / 2) < 12,
    order: before.getBoundingClientRect().bottom <= r.top && r.bottom <= after.getBoundingClientRect().top, onTop: mid === i, version: D.textContent.includes("Version ${version}") };`);
check("the logo is between the version details and the small print", !!look && look.natural[0] === 776 && Math.round(look.shown[0]) === 194 && Math.abs(look.shown[1] - 91) < 2 /* its border adds about 1 */ && look.inside && look.centred && look.order && look.onTop && look.version, look);

if (data === "new") {
  // Pictures first, before anything is pressed. "tall" makes the page taller so the whole screen fits in one picture.
  const was = await run("return nexapop.theme.get()");
  const shoot = async (name) => fs.writeFileSync(path.join(folder, `about-${name}.png`), Buffer.from((await send("Page.captureScreenshot", { format: "png" })).data, "base64"));
  for (const theme of ["light", "dark"]) {
    await run(`await nexapop.theme.set("${theme}")`); await sleep(600);
    await run("D.querySelector('.overflow-y-auto').scrollTop = 0"); await sleep(200); await shoot(`${theme}-window-top`);
    await run("D.querySelector('.overflow-y-auto').scrollTop = 99999"); await sleep(200); await shoot(`${theme}-window-bottom`);
    await send("Emulation.setDeviceMetricsOverride", { width: 560, height: 960, deviceScaleFactor: 2, mobile: false }); await sleep(600);
    check(`${theme}, everything fits in the tall picture`, await run("const s = D.querySelector('.overflow-y-auto'); return s.scrollHeight <= s.clientHeight"), theme);
    await shoot(`${theme}-tall`);
    await send("Emulation.setDeviceMetricsOverride", { width: 504, height: 361, deviceScaleFactor: 1, mobile: false }); await sleep(400);
    const small = await run(`const i = D.querySelector('img[alt="NexaSecureAI"]'); i.scrollIntoView({ block: "center" }); const r = i.getBoundingClientRect(), p = D.firstElementChild.getBoundingClientRect(); return { shown: [r.width, r.height], inside: r.left >= p.left && r.right <= p.right && r.top >= p.top && r.bottom <= p.bottom, sideways: D.querySelector('.overflow-y-auto').scrollWidth > D.querySelector('.overflow-y-auto').clientWidth }`);
    check(`${theme}, fits the smallest window`, small.inside && !small.sideways && Math.round(small.shown[0]) === 194, small);
    await send("Emulation.clearDeviceMetricsOverride"); await sleep(300);
  }
  await run(`await nexapop.theme.set(${JSON.stringify(was)})`);

  // Every button on the screen
  await run('B("Licenses").click()'); await sleep(300);
  check("Licenses opens the list", await run('return D.textContent.includes("Open-source software and data in Nexapop")'), "list shown");
  await run('B("Licenses").click()'); await sleep(300);
  check("Licenses closes it again", await run('return !D.textContent.includes("Open-source software and data in Nexapop")'), "list hidden");
  await run('window.focus(); B("Copy version info").click()'); await sleep(500);
  const clip = ps("Get-Clipboard -Raw"); check("Copy version info", clip.startsWith(`Nexapop ${version}`), clip.replace(/\s+/g, " "));
  for (const [name, url] of [["GitHub", "https://github.com/atifrather001/nexapop"], ["Report issue", "https://github.com/atifrather001/nexapop/issues/new"], ["Source", "https://github.com/atifrather001/nexapop"]]) {
    ps("Get-Process msedge -ErrorAction Ignore | Stop-Process -Force"); await sleep(1000);
    await run(`B("${name}").click()`);
    let saw = "";
    for (let i = 0; i < 15 && !saw; i++) { await sleep(700); saw = ps("(Get-CimInstance Win32_Process | Where-Object { $_.Name -ne 'powershell.exe' -and $_.CommandLine -match 'https://github.com/atifrather001' } | Select-Object -First 1).CommandLine -replace '.*(https://github\\.com/atifrather001\\S*).*', '$1'"); }
    check(`${name} opens its page in the browser`, saw.replace(/"/g, "") === url, saw || "no browser started");
  }
  ps("Get-Process msedge -ErrorAction Ignore | Stop-Process -Force");
}
await run('(B("Check for Updates") ?? B("Try Again")).click()');
let said = "";
for (let i = 0; i < 60 && !/newest version|limiting requests|available/.test(said); i++) { await sleep(500); said = await run('return D.querySelector("[role=status]")?.textContent ?? ""'); }
check("Check for Updates", /newest version|limiting requests/.test(said), said);
await run('window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }))'); await sleep(400);
check("Escape closes it", await run("return !D"), "closed");
await openAbout(); await run('B("Close").click()'); await sleep(400);
check("Close closes it", await run("return !D"), "closed");
ws.close();
if (bad) { console.log(`  ${bad} About check(s) failed`); process.exit(1); }
process.exit(0);
