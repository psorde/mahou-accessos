// Grava el vídeo de la demo (≈3 min) amb Chromium i una càmera simulada que mostra un QR real.
//   npm run dev                      (en una altra terminal; o BASE=https://… per gravar contra producció)
//   node scripts/demo-video.mjs [carpeta-de-sortida]
// Variables: BASE (per defecte http://localhost:8787), STAFF_PIN i ADMIN_PIN (per defecte, els de .dev.vars).
import { chromium } from 'playwright';
import { readFileSync, writeFileSync, mkdirSync, openSync, writeSync, closeSync, renameSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const qrcode = require('qrcode-generator');

const BASE = process.env.BASE || 'http://localhost:8787';
const vars = (() => { try { return Object.fromEntries(readFileSync(new URL('../.dev.vars', import.meta.url), 'utf8').split(/\r?\n/).filter(Boolean).map((l) => l.split('='))); } catch { return {}; } })();
const STAFF_PIN = process.env.STAFF_PIN || vars.STAFF_PIN, ADMIN_PIN = process.env.ADMIN_PIN || vars.ADMIN_PIN;
const OUT = resolve(process.argv[2] || 'demo-video'); mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const call = async (path, { method = 'GET', body, token } = {}) => {
  const r = await fetch(BASE + path, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: 'Bearer ' + token } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const t = await r.text(); try { return JSON.parse(t); } catch { return t; }
};

// 1. Dades: esborro tot i creo 145 convidats de prova amb casuístiques; la Núria es registrarà al vídeo.
const admin = (await call('/api/login', { method: 'POST', body: { pin: ADMIN_PIN } })).token;
if (!admin) throw new Error('No puc entrar com a administració a ' + BASE);
await call('/api/admin/erase', { method: 'POST', token: admin, body: { confirm: 'ESBORRAR' } });
await call('/api/admin/seed', { method: 'POST', token: admin, body: { n: 145 } });
const NURIA = { name: 'Núria Camps Roca', company: 'Hotel Sol Naixent', email: 'nuria.demo@exemple.invalid', needs: 'Cadira de rodes: ruta sense esglaons', allergies: 'Celíaca: sense gluten' };
// La Núria es registra en directe al vídeo. La càmera simulada mostra el QR del Pol, registrat ara.
const pol = await call('/api/register', { method: 'POST', body: { name: 'Pol Vidal Gil', company: 'Bars del Port', email: 'pol.demo@exemple.invalid', needs: "Audiòfon: bucle d'inducció", consent: true } });

// 2. Càmera simulada (Y4M, 320x240 a 5 fps): 4 s en blanc, 4 s amb el QR del Pol i després blanc.
function y4m(file, payload) {
  const W = 320, H = 240, FPS = 5, q = qrcode(0, 'M'); q.addData(payload); q.make();
  const n = q.getModuleCount(), cell = Math.floor(200 / (n + 8)), size = cell * (n + 8), ox = (W - size) >> 1, oy = (H - size) >> 1;
  const Yq = Buffer.alloc(W * H, 235);
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (q.isDark(r, c))
    for (let y = 0; y < cell; y++) Yq.fill(16, (oy + (r + 4) * cell + y) * W + ox + (c + 4) * cell, (oy + (r + 4) * cell + y) * W + ox + (c + 5) * cell);
  const Yb = Buffer.alloc(W * H, 200), UV = Buffer.alloc(W * H / 2, 128);
  const fd = openSync(file, 'w'); writeSync(fd, `YUV4MPEG2 W${W} H${H} F${FPS}:1 Ip A1:1 C420jpeg\n`);
  const frame = (Y) => { writeSync(fd, 'FRAME\n'); writeSync(fd, Y); writeSync(fd, UV); };
  for (let i = 0; i < 4 * FPS; i++) frame(Yb);
  for (let i = 0; i < 3 * FPS; i++) frame(Yq);
  for (let i = 0; i < 240 * FPS; i++) frame(Yb);
  closeSync(fd);
}
const cam = join(OUT, 'camera.y4m'); y4m(cam, pol.payload);

// 3. Navegador i gravació
const browser = await chromium.launch({ args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--use-file-for-fake-video-capture=' + cam] });
const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 }, recordVideo: { dir: OUT, size: { width: 1280, height: 720 } }, permissions: ['camera'], locale: 'ca-ES' });
const page = await ctx.newPage();
const errors = []; page.on('pageerror', (e) => errors.push(String(e)));

async function caption(text, ms = 0) {
  await page.evaluate((t) => {
    let c = document.getElementById('__cap');
    if (!c) { c = document.createElement('div'); c.id = '__cap'; c.style.cssText = 'position:fixed;left:50%;bottom:26px;transform:translateX(-50%);z-index:99999;max-width:82%;background:rgba(30,26,23,.92);color:#fff;font:700 22px/1.35 Arial,sans-serif;padding:12px 22px;border-radius:12px;border:3px solid #C8102E;text-align:center;box-shadow:0 6px 24px rgba(0,0,0,.35);pointer-events:none'; document.body.appendChild(c); }
    c.textContent = t; c.style.display = t ? 'block' : 'none';
  }, text);
  if (ms) await sleep(ms);
}
async function card(title, lines, ms) {
  await page.goto('about:blank'); // atura els temporitzadors de la pàgina anterior
  await page.setContent(`<body style="margin:0;height:100vh;display:flex;flex-direction:column;justify-content:center;align-items:center;background:#1E1A17;color:#fff;font-family:Arial;text-align:center">
    <div style="width:120px;height:8px;background:#C8102E;margin-bottom:28px"></div>
    <h1 style="font-size:54px;margin:0 0 18px">${title}</h1>${lines.map((l) => `<p style="font-size:26px;margin:6px;color:#e8dfcd">${l}</p>`).join('')}</body>`);
  await sleep(ms);
}
const type = (sel, text) => page.locator(sel).pressSequentially(text, { delay: 35 });

// Escena 0: portada
await card('La revelación · Control d\'accessos', ['Mahou San Miguel · La Pedrera, Barcelona', '150 convidats · 2 portes · 30 minuts · 185 d\'aforament', 'Cloudflare Workers + D1 · PWA sense connexió · QR signat amb HMAC'], 6000);

// Escena 1: registre del convidat
await page.goto(BASE + '/');
await caption('1. El convidat es registra: sense DNI, amb consentiment RGPD i necessitats d\'accessibilitat', 2500);
await type('#name', NURIA.name); await type('#company', NURIA.company); await type('#email', NURIA.email);
await type('#needs', NURIA.needs); await type('#allergies', NURIA.allergies);
await page.check('#consent'); await sleep(600);
await page.click('#send'); await page.waitForURL('**/ticket*');
await caption('Rep un QR personal signat al servidor (HMAC-SHA256). El QR no porta cap dada personal', 5500);
await caption('Torn del taller assignat automàticament: les persones de la mateixa empresa es reparteixen', 4000);

// Escena 2: escàner a la porta
await page.goto(BASE + '/scan.html');
await caption('2. A la porta, el personal entra a l\'escàner (PWA instal·lable al mòbil) amb el seu PIN', 1500);
await type('#pin', STAFF_PIN); await page.click('#btnLogin');
await caption('La càmera llegeix el QR. Verd: entrada permesa, amb les necessitats d\'accessibilitat per a l\'hostessa', 0);
await page.waitForSelector('#ov:not(.hidden)', { timeout: 30000 });
await sleep(2000);
await page.click('#ovOk').catch(() => {});
await caption('Ara algú intenta entrar amb el mateix QR (captura de pantalla passada a un amic)…', 2500);
await type('#manual', pol.payload); await page.click('#goManual');
await page.waitForSelector('#ov.dup'); await caption('Vermell: QR ja llegit. Diu on i quan va ser la primera lectura i demana el DNI', 4500);
await page.click('#ovOk');
await caption('I un QR falsificat: sense la clau del servidor no es pot fabricar una signatura vàlida', 2000);
await type('#manual', pol.payload.slice(0, -3) + 'xyz'); await page.click('#goManual');
await page.waitForSelector('#ov:not(.hidden)'); await sleep(3000); await page.click('#ovOk');

// Escena 3: sense connexió
await caption('3. Cau el Wi-Fi de l\'edifici: l\'escàner continua validant en local', 1500);
await page.check('#sim'); await sleep(1500);
await caption('Té la llista descarregada només amb hashes SHA-256 dels QR: si roben el mòbil no es poden fabricar entrades', 3500);
const roster = await call('/api/guests', { token: admin });
const nuria = roster.guests.find((g) => g.email === NURIA.email);
await type('#manual', nuria.payload); await page.click('#goManual');
await page.waitForSelector('#ov:not(.hidden)');
await caption('La Núria entra sense connexió: lectura guardada a IndexedDB, pendent de sincronitzar', 4500);
await page.click('#ovOk'); await sleep(800);
await caption('Torna la xarxa i sincronitza. Si dos lectors han llegit el mateix QR sense xarxa, es detecta', 1500);
await page.uncheck('#sim'); await page.click('#syncNow'); await sleep(3000);

// Escena 4: tauler i simulador
await page.goto(BASE + '/admin.html');
await caption('4. L\'organització segueix l\'arribada en directe al tauler', 1200);
await type('#pin', ADMIN_PIN); await page.click('#btnLogin'); await page.waitForSelector('#app:not(.hidden)');
await page.click('#t-tools');
await caption('Simulador: 150 convidats per l\'API real, lectors A i B en línia, lector C sense connexió, QR repetits i falsos', 4000);
await page.selectOption('#simDur', '60'); await page.click('#sim'); await sleep(1500);
await page.click('#t-live');
await caption('Entrades acumulades, ritme per minut contra l\'objectiu de 5/min, previsió i latència de l\'API', 14000);
await page.locator('#readers').scrollIntoViewIfNeeded();
await caption('Lectors A i B en línia. El C treballa sense xarxa: no apareix fins que sincronitza', 12000);
await page.locator('#feed').scrollIntoViewIfNeeded();
await caption('Cada lectura queda registrada: entrades, QR repetits, QR no vàlids i dobles lectures', 12000);
await page.evaluate(() => { window.scrollTo(0, 0); document.documentElement.requestFullscreen = () => Promise.reject(new Error('gravació')); });
await page.click('#proj');
await caption('Mode projector, per ensenyar-ho a la sala', 16000);
await caption('El lector C ha sincronitzat: les dobles lectures surten com a incidència per revisar amb el DNI', 8000);
await page.click('#proj').catch(() => {});

// Escena 5: casuístiques
await page.click('#t-guests'); await page.waitForSelector('#gl tr');
await caption('5. Casuístiques: accessibilitat, al·lèrgies (celíacs, amb cervesa 0,0 sense gluten) i premsa amb carnet ocre', 1500);
await type('#gq', 'gluten'); await sleep(3500);
await page.fill('#gq', ''); await type('#gq', 'cadira'); await sleep(3500);
await page.fill('#gq', ''); await type('#gq', 'Premsa'); await sleep(4000);

// Escena 6: RGPD i tancament
await page.click('#t-tools'); await page.locator('#erase').scrollIntoViewIfNeeded();
await caption('RGPD: exportació del registre en CSV i esborrat total quatre setmanes després de l\'acte (E+4)', 5000);
await caption('', 0);
await card('Com està fet', ['Cloudflare Workers + D1 (SQLite) · capa gratuïta', 'PWA amb service worker i IndexedDB · funciona sense connexió', 'QR signat HMAC-SHA256 · CSP estricta · límit d\'intents de PIN', 'GitHub Actions: 9 proves unitàries + 10 d\'extrem a extrem → desplegament continu', 'github.com/psorde/mahou-accessos · mahou-accessos.psorde.workers.dev'], 9000);

const video = page.video();
await ctx.close(); await browser.close();
const final = join(OUT, 'video_proyecto_demo.webm');
renameSync(await video.path(), final);
for (const f of readdirSync(OUT)) if (f.endsWith('.y4m')) { try { (await import('node:fs')).unlinkSync(join(OUT, f)); } catch { /* res */ } }
writeFileSync(join(OUT, 'errors.log'), errors.join('\n'));
console.log('Vídeo:', final, '· errors JS:', errors.length);
