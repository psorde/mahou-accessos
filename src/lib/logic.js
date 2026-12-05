// Regles de negoci, sense accés a la base de dades perquè es puguin provar soles.
export const TURN_TIMES = ['20:30', '20:50', '21:10', '21:30', '21:50'];
export const TURN_SIZE = 30;

export function madridHHMM(date = new Date()) {
  const p = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Madrid', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(date);
  return p;
}
export const toMin = (hhmm) => { const [h, m] = hhmm.split(':').map(Number); return h * 60 + m; };

// Torn del taller: el que té menys persones de la mateixa empresa i, si hi ha empat, el més buit.
// rows: [{turn, company}] dels convidats ja registrats.
export function pickTurn(rows, company) {
  const total = [0, 0, 0, 0, 0];
  const same = [0, 0, 0, 0, 0];
  const c = String(company).trim().toLowerCase();
  for (const r of rows) {
    total[r.turn - 1]++;
    if (String(r.company).trim().toLowerCase() === c) same[r.turn - 1]++;
  }
  let best = -1;
  for (let t = 0; t < 5; t++) {
    if (total[t] >= TURN_SIZE) continue;
    if (best < 0 || same[t] < same[best] || (same[t] === same[best] && total[t] < total[best])) best = t;
  }
  return best < 0 ? null : best + 1;
}

// Estat de l'hora segons el programa de la Fase 4: portes 18:30, presentació fins a les 19:40.
export function timeStatus(hhmm, cfg) {
  const t = toMin(hhmm);
  if (cfg.enforceHours && t < toMin(cfg.doorsOpen)) return 'early';
  if (t >= toMin(cfg.lateFrom) && t < toMin(cfg.lateUntil)) return 'late';
  return 'normal';
}

export function validateRegistration(b) {
  const err = {};
  const s = (v) => String(v ?? '').trim();
  if (s(b.web)) err.web = 'bot';
  if (s(b.name).length < 2 || s(b.name).length > 80) err.name = 'Escriu el nom i els cognoms.';
  if (s(b.company).length < 1 || s(b.company).length > 80) err.company = 'Escriu l\'empresa.';
  if (!/^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/.test(s(b.email))) err.email = 'El correu no és correcte.';
  if (s(b.needs).length > 300) err.needs = 'Massa llarg (màxim 300 caràcters).';
  if (s(b.allergies).length > 300) err.allergies = 'Massa llarg (màxim 300 caràcters).';
  if (b.consent !== true) err.consent = 'Cal acceptar el tractament de dades per registrar-se.';
  return err;
}

const FIRST = 'Marta Jordi Laia Pau Anna Marc Núria Oriol Carla Pol Mireia Arnau Júlia Ferran Clàudia Roger Irene Guillem Berta Albert Sara David Elena Xavier Paula Raül Laura Sergi Montse Biel Gemma Nil Aina Quim Eva Dani Maria Àlex Lídia Hugo'.split(' ');
const LAST = 'Ferrer Soler Puig Vila Roca Serra Mas Camps Molina Pons Garcia Ribas Sala Bosch Costa Vidal Font Prat Casals Vives Torres Navarro Ortega Ramos Gil Marín Sanz Pascual Iglesias Medina Rubio Crespo Vázquez Herrero Cano Moreno Blanco Gallego Castro Santos'.split(' ');
const COMP = 'Distribuciones Ribera|Hostelería Montjuïc|Grup Alba Hotels|Cafès del Born|Logística Vallès|Restauració Eixample|Bars del Port|Cerveses del Delta|Catering Sants|Gestió Horeca BCN|Terrasses Gràcia|Hotel Sol Naixent|Franquicias Levante|Grupo Mar y Sal|Tabernes Raval|Distribuïdora Garraf|Eventos Diagonal|Café Central 1900|Mercat Sant Antoni SL|Bodegas del Prat|Hoteles Mediterráneo|Pubs de Poblenou|Vendings Besòs|Grup Pirineu Food|Servicios Horeca Norte'.split('|');

// Casuístiques per assajar el que l'hostessa ha de veure a la porta.
export const NEEDS = ['Cadira de rodes: ruta sense esglaons', "Audiòfon: bucle d'inducció", 'Baixa visió: acompanyament a la sala', "Gos d'assistència", 'Mobilitat reduïda: cadira a la presentació', 'Embarassada: seient reservat'];
export const ALLERGIES = ['Celíaca: sense gluten (cervesa 0,0 sense gluten)', 'Fruits secs', 'Intolerància a la lactosa', 'Marisc', 'Vegana', 'Celíac: sense gluten', 'No beu alcohol'];
const PRESS = ['La Vanguardia Gastro', 'Hostelería Hoy', 'Barcelona Food Mag', 'Ràdio Ciutat'];

// Convidats fictius i deterministes per assajar (mai són persones reals).
// Inclou necessitats d'accessibilitat (1 de cada 7), al·lèrgies (1 de cada 5), premsa (carnet ocre)
// i diverses persones de la mateixa empresa, perquè es vegi el repartiment de torns.
export function fakeGuests(n) {
  let s = 2026;
  const rnd = () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
  const pick = (a) => a[Math.floor(rnd() * a.length)];
  const seen = new Set(); const out = [];
  while (out.length < n) {
    const name = `${pick(FIRST)} ${pick(LAST)} ${pick(LAST)}`;
    if (seen.has(name)) continue;
    seen.add(name);
    const i = out.length;
    const press = i % 19 === 0;
    out.push({
      name, company: press ? 'Premsa · ' + pick(PRESS) : pick(COMP),
      email: `prova-${i + 1}@exemple.invalid`, stripe: press ? 'ocre' : 'vermella',
      needs: i % 7 === 3 ? NEEDS[Math.floor(i / 7) % NEEDS.length] : '',
      allergies: i % 5 === 2 ? ALLERGIES[Math.floor(i / 5) % ALLERGIES.length] : '',
    });
  }
  return out;
}
