# Accessos · La revelación

[![CI](https://github.com/psorde/mahou-accessos/actions/workflows/ci.yml/badge.svg)](https://github.com/psorde/mahou-accessos/actions/workflows/ci.yml) ![Cloudflare Workers](https://img.shields.io/badge/Cloudflare-Workers%20%2B%20D1-F38020?logo=cloudflare&logoColor=white) ![PWA](https://img.shields.io/badge/PWA-offline--first-5A0FC8) ![License: MIT](https://img.shields.io/badge/license-MIT-blue)

**Demo en directe:** https://mahou-accessos.psorde.workers.dev · escàner: [/scan.html](https://mahou-accessos.psorde.workers.dev/scan.html) · tauler: [/admin.html](https://mahou-accessos.psorde.workers.dev/admin.html) (els PIN només els té l'organització)

Sistema de control d'accessos per a un acte de 150 persones: registre amb QR personal, escàner per al mòbil que **funciona sense connexió** i tauler en directe. És el prototip real de la Fase 4 del projecte «Comercialització d'esdeveniments» (Mahou San Miguel, La Pedrera, Barcelona).

Es publica **gratis** (Cloudflare Workers i D1, capa gratuïta) i no depèn de cap servei de pagament.

| Convidat | Porta (personal) | Porta, QR repetit | Sense connexió |
|---|---|---|---|
| ![QR del convidat](docs/img/ticket.png) | ![Entrada](docs/img/scanner-ok.png) | ![QR repetit](docs/img/scanner-repetit.png) | ![Sense connexió](docs/img/scanner-offline.png) |

![Tauler en directe](docs/img/tauler.png)

## El problema

La Fase 4 demana que entrin 150 convidats en 30 minuts per dos punts de lectura, que ningú entri dues vegades, que la sala no passi de 185 persones (150 convidats més 29 d'equip) i que tot continuï funcionant si cau el Wi-Fi de l'edifici. A més, les dades personals s'han d'esborrar quatre setmanes després de l'acte.

## Què fa

- **Registre** amb nom, empresa, correu, necessitats d'accessibilitat, al·lèrgies i consentiment RGPD. No es demana el DNI. Assigna el **torn del taller** de trencadís (5 torns de 30), repartint les persones d'una mateixa empresa entre torns.
- **QR personal signat.** El QR només porta un identificador i una signatura. No porta cap dada personal.
- **Escàner PWA** (s'instal·la al mòbil des del navegador). Llegeix el QR amb la càmera, o amb el codi escrit si falla, i mostra a pantalla completa verd, ocre, vermell o negre, amb text. Ensenya les necessitats d'accessibilitat del convidat perquè l'hostessa l'acompanyi.
- **Mode sense connexió.** El lector baixa la llista abans de l'acte, valida els QR en local i guarda les lectures en una cua. Quan torna la xarxa, les sincronitza. Si dos lectors han llegit el mateix QR sense xarxa, es detecta en sincronitzar i queda registrat com a **doble lectura**.
- **Tauler en directe** per a l'organització: convidats a dins, aforament, torns, incidències, gràfic del flux d'entrada (acumulat i per interval), ritme per minut contra l'objectiu de 5/min, previsió de quan hi haurà tothom, estat de cada lector i latència de l'API. Té **mode projector**.
- **Simulador d'arribada**: fa passar els 150 convidats per l'API real amb dos lectors en línia, un tercer sense connexió que sincronitza al final, QR repetits i QR falsificats. Serveix per assajar i per a la demo.
- **Convidats de prova amb casuístiques**: necessitats d'accessibilitat (cadira de rodes, bucle d'inducció, baixa visió…), al·lèrgies (celíacs, amb la cervesa 0,0 sense gluten), premsa amb carnet ocre i diverses persones de la mateixa empresa.
- **Llista de suport** amb cerca i entrada manual, que només es pot fer si s'ha comprovat el DNI.
- **RGPD.** Exportació del registre en CSV i botó d'esborrat total (E+4).

## Arquitectura

```mermaid
flowchart LR
  subgraph Mòbil del personal
    PWA[Escàner PWA<br/>jsQR + càmera]
    IDB[(IndexedDB<br/>llista en hash + cua)]
    SW[Service worker<br/>app en memòria cau]
    PWA <--> IDB
    SW -.-> PWA
  end
  subgraph Cloudflare gratuït
    W[Worker<br/>API + signatura HMAC]
    A[Assets estàtics]
    D1[(D1 · SQLite<br/>guests, checkins, events)]
    W <--> D1
  end
  C[Convidat<br/>registre i QR] --> A
  C --> W
  PWA -- lectura en línia --> W
  PWA -. sincronització quan torna la xarxa .-> W
  ADM[Tauler d'administració] --> W
```

Un únic Worker serveix la web i l'API. No hi ha cap pas de compilació: el frontend són fitxers JavaScript normals.

## Decisions de disseny

**El QR no es pot falsificar.** El contingut és `MHU1.<id>.<signatura>`, amb una signatura HMAC-SHA256 de 80 bits calculada al servidor amb una clau que mai surt d'allà. Sense la clau no es pot fabricar un QR vàlid. Es comprova en temps constant.

**Entrar dues vegades és impossible, també amb lectures alhora.** La taula `checkins` té el `guest_id` com a clau primària. Si quatre lectors llegeixen el mateix QR a la vegada, la base de dades deixa passar una sola inserció (hi ha una prova d'això a `tests/e2e.mjs`).

**El mòbil no té la clau.** Per validar sense connexió, el servidor envia al lector el SHA-256 de cada QR vàlid. El lector fa el resum del que llegeix i el busca a la llista. Si algú roba el mòbil, no pot fabricar QR nous, i els hashes no deixen recuperar els QR.

**Conflictes sense connexió.** Dos lectors sense xarxa no poden saber què ha llegit l'altre. Quan se sincronitzen, el servidor aplica la regla «la primera lectura guanya» i deixa un esdeveniment `conflict` amb les dues hores, perquè l'organització ho comprovi amb el DNI. Això és una limitació de qualsevol sistema sense connexió i aquí queda visible, no amagada.

**Accessos del personal.** Dos PIN (personal i administració) donen un token signat que caduca en 12 hores. Els intents de PIN i els registres tenen límit per IP.

**Una sola anada a la base de dades.** El tauler fa set consultes en un únic `batch` de D1 i retorna el temps a la capçalera `Server-Timing`. El tauler mostra la latència real (mediana de les últimes 20 peticions).

**Capçaleres.** Content-Security-Policy estricta (`script-src 'self'`, sense inline), sense CDN, càmera només per al mateix origen, i exportació CSV protegida contra la injecció de fórmules.

**Accessibilitat.** Etiquetes a tots els camps, `aria-live` als resultats, contrast alt, text gran i mai només color: cada color porta també un text i una icona. Resultats a pantalla completa pensats per llegir-se de lluny i amb una mà.

**RGPD.** Només es guarden les dades que fan falta, amb consentiment amb data. El DNI no entra mai al sistema. Hi ha esborrat total amb confirmació i el registre de lectures s'esborra també.

## Posar-ho en marxa en local

Cal Node 22. Es pot fer a Codespaces.

```bash
npm ci
cp .dev.vars.example .dev.vars   # claus només per provar
npm run setup                    # crea la base de dades local
npm run dev                      # http://localhost:8787
```

- Registre: `/`
- Escàner: `/scan.html` (PIN del personal: `1234`)
- Administració: `/admin.html` (PIN: `9999`). A **Eines** es poden crear 150 convidats de prova i imprimir una fulla de QR.

Proves:

```bash
npm test            # unitàries: signatura, torns, regles d'hora, validació
npm run test:e2e    # amb el servidor en marxa: 10 proves de l'API
python3 tests/ui_camera.py   # opcional: Chromium amb càmera simulada que mostra un QR
```

Vídeo de la demo (≈3 min, amb subtítols i una càmera simulada que mostra un QR real):

```bash
npx playwright install chromium
npm run video -- demo-video      # deixa demo-video/video_proyecto_demo.webm
```

Contra producció: `BASE=https://mahou-accessos.psorde.workers.dev STAFF_PIN=… ADMIN_PIN=… npm run video`. Atenció: esborra les dades i crea convidats de prova.

La càmera del navegador només funciona des de `https` o `localhost`.

## Publicar-ho gratis (Cloudflare)

```bash
npx wrangler login
npx wrangler d1 create mahou-accessos            # copia el database_id a wrangler.toml
npx wrangler d1 execute mahou-accessos --remote --file=schema.sql
npx wrangler secret put SIGN_KEY                 # una cadena llarga i aleatòria
npx wrangler secret put STAFF_PIN
npx wrangler secret put ADMIN_PIN
npx wrangler deploy                              # et dona una adreça https://….workers.dev
```

**Desplegament continu:** cada push a `main` passa el CI (proves unitàries i d'extrem a extrem) i, si surt en verd, `.github/workflows/deploy.yml` el publica a Cloudflare i comprova que la web respon. Secrets del repositori: `CLOUDFLARE_API_TOKEN` i `CLOUDFLARE_ACCOUNT_ID`.

Abans de l'acte real: `ENFORCE_HOURS = "1"` a `wrangler.toml` perquè les portes no s'obrin abans de les 18:30.

## Què no fa, i què faria en producció

- **No envia correus.** En acabar el registre, el QR surt a pantalla amb un enllaç per desar-lo o enviar-se'l. En producció, un servei de correu amb capa gratuïta enviaria el QR automàticament.
- **Els PIN són compartits.** Per a un acte d'una nit és suficient. En producció, cada persona del personal tindria el seu accés (per exemple amb Cloudflare Access).
- **Un QR es pot passar a una altra persona.** Per això el primer en llegir-lo guanya, i si surt repetit, es demana el DNI.
- **Les xifres de capacitat de la capa gratuïta** s'han de comprovar abans de l'acte. Per a 150 persones i uns pocs mòbils, el volum és minúscul.

## Estructura

```
src/index.js        API (Worker)
src/lib/crypto.js   signatura i verificació dels QR, tokens
src/lib/logic.js    torns, regles d'hora, validació (sense base de dades)
schema.sql          taules de D1
public/             pàgines, escàner PWA, service worker, llibreries
tests/              unitàries, extrem a extrem i prova amb càmera
scripts/demo-video.mjs   grava el vídeo de la demo amb Playwright
docs/GUIO-EXPOSICIO.md   guió de la demo per al 22 de gener
```

Llicència MIT. Les llibreries de tercers són a `THIRD_PARTY.md`.
