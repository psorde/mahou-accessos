# Guió de la demo (exposició del 22 de gener)

Durada: 4 minuts dins l'exposició de la Fase 4. Si el temps és curt, es fan només els passos 1, 3, 4 i 6.

## Una setmana abans

- [ ] Publicar l'aplicació i provar-la des de dos mòbils amb dades mòbils (no només amb el Wi-Fi de casa).
- [ ] `ENFORCE_HOURS = "0"` (si no, les lectures abans de les 18:30 es rebutgen).
- [ ] Gravar un vídeo de 60 segons de la demo completa, per si falla tot.
- [ ] Imprimir la fulla de QR (Administració > Eines) i fer 3 captures de pantalla de cada resultat.
- [ ] Comprovar que l'aula té Wi-Fi o portar el mòbil com a punt d'accés.
- [ ] Preguntar al tribunal o al professorat si es pot projectar.
- [ ] Obrir l'escàner una vegada amb connexió a cada mòbil: així es desa l'aplicació i la llista de convidats per al mode sense connexió.
- [ ] Per al pas 8 calen dos mòbils (cadascun amb el seu lector). En un sol navegador, els dos lectors comparteixen la memòria i no es veu el conflicte.

## El dia abans i una hora abans

1. Administració > Eines > **Esborrar només les lectures**. Comprovar que hi ha 150 convidats de prova.
2. Obrir el tauler al projector i l'escàner a un mòbil, amb el PIN ja posat i la càmera permesa.
3. Tenir a mà el QR d'un convidat al segon mòbil o a la fulla impresa.

## Guió

| Pas | Què fas | Què veu el tribunal | Què dius |
|---|---|---|---|
| 1 | Obres el registre al mòbil, l'omples i envies | El QR personal del convidat i el seu torn del taller | «Cada convidat rep un QR signat. Porta només un número i una signatura, cap dada personal.» |
| 2 | Ensenyes el tauler | Torns equilibrats: 30 per torn | «El sistema reparteix les empreses entre torns perquè la gent parli amb algú nou.» |
| 3 | Llegeixes el QR amb l'escàner | Pantalla verda, nom, torn i necessitats d'accessibilitat | «L'hostessa veu el torn del carnet i si ha d'acompanyar la persona.» |
| 4 | Llegeixes el mateix QR un altre cop | Pantalla vermella: «QR ja llegit», amb l'hora i el lector | «Si passen el QR a un altre, surt aquí i es demana el DNI.» |
| 5 | Escrius a mà al camp de codi `MHU1.1.AAAAAAAAAAAAAA` | Pantalla negra: «QR no vàlid» | «Sense la clau del servidor no es pot fabricar cap QR vàlid.» |
| 6 | Registres un convidat nou, esperes 10 segons, actives **Simular que cau la xarxa** i el llegeixes | Verd amb «pendent de sincronitzar» i el comptador de pendents | «Si cau el Wi-Fi de La Pedrera, l'entrada no s'atura. El mòbil té la llista guardada.» |
| 7 | Tornes la xarxa | «Sincronitzat: 1 lectura» i el tauler s'actualitza | «Quan torna la xarxa, ho envia tot sol.» |
| 8 | (Opcional) Dos lectors sense xarxa llegeixen el mateix QR i es sincronitzen | «Doble lectura» a les incidències | «Això és el límit de qualsevol sistema sense connexió. Aquí queda registrat i es resol amb el DNI.» |
| 9 | Ensenyes l'aforament | 31 / 185, amb els 29 de l'equip | «És el càlcul de la Fase 4: 179 de 185.» |
| 10 | Eines > Esborrar totes les dades | Registres a zero | «A E+4 s'esborra tot, com diu el RGPD.» |

## Final espectacular (2 minuts)

| Pas | Què fas | Què veu el tribunal | Què dius |
|---|---|---|---|
| 11 | Administració > Eines > **Simular l'arribada** (1 minut) i tornes a «En directe» | La corba d'entrades puja, el ritme per minut i la previsió canvien sols, els lectors A i B treballen | «Això són 150 convidats passant per la mateixa API que fa servir l'escàner, amb dos lectors.» |
| 12 | Cliques **Mode projector** | Xifres grans: 150 / 150, 179 / 185 | «És el que veuria l'organització a la porta.» |
| 13 | Ensenyes les incidències | QR repetits, QR no vàlids i 2 dobles lectures del lector C | «El lector C ha treballat sense xarxa i, en sincronitzar, el sistema ha detectat les dobles lectures.» |
| 14 | Ensenyes GitHub > Actions | CI en verd i desplegament automàtic | «Cada canvi passa 19 proves abans de publicar-se sol.» |

Si falla la xarxa el dia de l'exposició: posa el vídeo `video_proyecto_demo.webm` (2 min 40 s), que ensenya el mateix.

## Preguntes que et poden fer

- **Per què no una eina ja feta, com Eventbrite?** Eventbrite Organizer també llegeix QR i té mode sense connexió, i per a l'acte real és una opció vàlida. Aquest prototip demostra que entenc el que passa per sota i que es pot fer sense pagar. Si no es pot mantenir, es fa servir l'eina feta.
- **I si algú fa una captura del QR d'un altre?** Només es pot llegir una vegada, i si surt repetit es demana el DNI.
- **Què passa si cau Internet?** Els lectors validen en local i sincronitzen després. Només es perd la detecció immediata de duplicats entre dos lectors.
- **Quant costa?** Zero: Cloudflare Workers i D1 en capa gratuïta. Cal vigilar els límits abans de l'acte.
- **Com protegeixes les dades?** Mínimes, amb consentiment, sense DNI, CSP estricta, accés amb token i esborrat total a E+4.
- **Què no has pogut fer?** Enviar el QR per correu, un accés individual per a cada persona del personal i un registre d'auditoria complet.
