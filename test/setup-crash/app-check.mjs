// Talks to an installed, running Nexapop (opened with --remote-debugging-port=9333) and tries its main parts.
// Usage: node app-check.mjs <version> <save|kept|new> <picture.png>
import fs from "node:fs";
const [version, data, picture] = process.argv.slice(2);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let page;
for (let i = 0; i < 60 && !page; i++) {
  page = await fetch("http://127.0.0.1:9333/json").then((r) => r.json()).then((l) => l.find((t) => t.type === "page" && /index\.html/.test(t.url)), () => null);
  if (!page) await sleep(1000);
}
if (!page) throw new Error("no app window to talk to");
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no; });
let id = 0; const waiting = new Map();
ws.onmessage = (m) => { const d = JSON.parse(m.data); waiting.get(d.id)?.(d); waiting.delete(d.id); };
const send = (method, params = {}) => new Promise((ok, no) => {
  const n = ++id; const t = setTimeout(() => no(new Error(`${method} took too long`)), 120000);
  waiting.set(n, (d) => { clearTimeout(t); d.error ? no(new Error(d.error.message)) : ok(d.result); });
  ws.send(JSON.stringify({ id: n, method, params }));
});
const run = async (code) => {
  const r = await send("Runtime.evaluate", { expression: `(async () => { ${code} })()`, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
  return r.result.value;
};
let bad = 0;
const check = (what, ok, saw) => { console.log(`  ${ok ? "ok " : "BAD"} ${what}: ${typeof saw === "string" ? saw : JSON.stringify(saw)}`); if (!ok) bad++; };
for (let i = 0; i < 30 && !(await run("return !!window.nexapop && document.body.innerText.length > 20")); i++) await sleep(1000);
const info = await run("return nexapop.app.getInfo()");
check("version", info.version === version, info);
const voices = await run("return nexapop.tts.voices()");
check("offline voices", voices.includes("ur") && voices.includes("ar"), voices);
for (const [lang, text] of [["ur", "کتاب"], ["ar", "كتاب"]]) {
  const wav = await run(`const w = await nexapop.tts.speak(${JSON.stringify(text)}, "${lang}"); return w && { size: w.length, head: String.fromCharCode(...w.slice(0, 4)), loud: Math.max(...new Int16Array(w.slice(44).buffer)) }`);
  check(`speaks ${lang}`, !!wav && wav.head === "RIFF" && wav.size > 8000 && wav.loud > 1000, wav);
}
const km = await run('return nexapop.convert.run("10 km")');
check("converts 10 km", !!km?.rows?.length, km?.heading);
let word;
for (let i = 0; i < 3 && !word?.entry; i++) word = await run('return nexapop.lookup("harvest", "en", true)');
check("looks up harvest online", !!word?.entry, word?.entry ? Object.keys(word.entry).length + " parts" : word);
if (data === "save") {
  await run('await nexapop.favorites.add("harvest", "en", ["kept"]); await nexapop.theme.set("dark"); await nexapop.accent.set("sky")');
  await sleep(3000);
}
if (data !== "new") {
  const f = await run('return { fav: await nexapop.favorites.get(), theme: await nexapop.theme.get(), accent: await nexapop.accent.get(), history: (await nexapop.history.get()).length }');
  check("favourite, theme, colour and history", f.fav.some((x) => x.word === "harvest" && x.tags[0] === "kept") && f.theme === "dark" && f.accent === "sky" && f.history > 0, { ...f, fav: f.fav.map((x) => x.word) });
}
if (version !== "1.2.1") {
  const s = await run('nexapop.updates.act("run"); for (let i = 0; i < 60; i++) { await new Promise((r) => setTimeout(r, 500)); const s = await nexapop.updates.get(); if (!["idle", "checking"].includes(s.status)) return s; } return "no answer"');
  check("Check for Updates", s.status === "current" || /limiting requests/.test(s.text ?? ""), s.text ?? s);
}
const shot = await send("Page.captureScreenshot", { format: "png" });
fs.writeFileSync(picture, Buffer.from(shot.data, "base64"));
ws.close();
if (bad) { console.log(`  ${bad} check(s) failed`); process.exit(1); }
process.exit(0);
