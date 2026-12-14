// Uitleg in het beheer: een ⓘ-knopje naast knoppen, velden en kopjes.
// Op een computer verschijnt de uitleg als je met de muis erop staat, op een telefoon als je erop tikt.
// Alle teksten staan hier bij elkaar; het knopje wordt automatisch toegevoegd, ook aan schermen
// die later verschijnen.
(() => {
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const info = text => `<span class="info-i" role="button" tabindex="0" aria-label="Uitleg" data-tip="${esc(text)}">i</span>`;

  // ---- teksten per element (CSS-selector) ----
  const BY_SELECTOR = {
    // bovenbalk
    '#dropSel': 'Kies welke dropping je bewerkt. Elke dropping heeft eigen punten, routes, teams en instellingen. Alleen droppings die op Actief staan, kunnen spelers kiezen op de startpagina.',
    '#orgSel': 'Als hoofdbeheerder kies je hier welk onderdeel je bekijkt. Je bewerkt dan de droppings van dat onderdeel, alsof je met hun eigen account bent ingelogd.',

    // stap 1: start en finish
    '#pickStart': 'Klik daarna op de kaart op de plek waar de teams worden afgezet. Dit wordt het eerste punt van de dropping, waar de teams inchecken om te beginnen.',
    '#pickEnd': 'Klik daarna op de kaart op de plek waar de tocht eindigt. Bij de finish vullen de teams het codewoord in. Kies dezelfde plek als de start voor een rondwandeling.',
    '#sfSave': 'Slaat de gekozen start en finish op. Zijn er nog geen punten, dan worden een startpunt en een finishpunt met het codewoord aangemaakt. Bestaan ze al, dan worden het eerste en het laatste punt naar de nieuwe plekken verplaatst. Tussenpunten blijven staan.',

    // stap 2: route
    '#tMin': 'Gewenste totale duur van de tocht, inclusief ongeveer 5 minuten per punt voor het uitvoeren van de opdracht. Gerekend wordt met een looptempo van 4,5 km per uur, een normaal tempo voor een groep in het donker.',
    '#tPhoto': 'Hoe vaak een punt een foto-opdracht krijgt in plaats van een vraag of doe-opdracht. Foto\'s komen binnen bij het tabblad Foto\'s, waar je ze goedkeurt en punten toekent.',
    '#tLoop': 'Aan: de tocht maakt een rondje en eindigt weer bij de start. Uit: de tocht eindigt bij de ingestelde finish en maakt onderweg een omweg om op de gewenste duur uit te komen.',
    '#tGo': 'Berekent een complete tocht over bestaande wegen en paden uit OpenStreetMap, langs bezienswaardigheden en buiten de verboden gebieden. Je ziet het resultaat eerst op de kaart en kunt het aanpassen voordat je het opslaat. Dit kan tot 30 seconden duren.',
    '#genPreview': 'Berekent de kortste route en, als die er is, een tweede route via de andere kant, over echte wegen en paden en buiten de verboden gebieden. Er wordt nog niets opgeslagen.',
    '#genFree': 'Aan: de route volgt na elke aanpassing de bestaande wegen en paden. Uit: tussen de bolletjes worden rechte lijnen getrokken, handig voor terrein zonder paden zoals strand of heide.',
    '#genDrawFree': 'Als dit aanstaat, wordt een bolletje dat je versleept een vrij punt: het stuk ernaartoe wordt een rechte lijn in plaats van een route over de paden. Gebruik dit om bijvoorbeeld over het strand of door een veld te lopen. Vrije punten zijn oranje.',
    '#genCount': 'Aantal punten dat gelijkmatig langs de route wordt verdeeld. Waar mogelijk komt een punt bij een bezienswaardigheid te liggen, zoals een uitkijkpunt, monument of kunstwerk.',
    '#genReplace': 'Verwijdert alle bestaande punten, inclusief start en finish, en maakt nieuwe punten langs deze route. Gebruik dit alleen als je helemaal opnieuw begint.',
    '#genFill': 'Vult bij elk nieuw punt alvast een opdracht in die past bij de plek en bij de ingestelde doelgroep. Je kunt elke opdracht daarna nog aanpassen bij stap 3.',
    '#genReplaceMid': 'Verwijdert de bestaande punten tussen start en finish en zet de nieuwe punten ervoor in de plaats. Start en finish blijven behouden.',
    '#genReplacePaths': 'Verwijdert de eerder opgeslagen routes, zodat alleen deze nieuwe route overblijft op de kaart en bij de schatten.',
    '#genApply': 'Slaat deze route op en zet de punten langs de route, afhankelijk van de gekozen opties hierboven.',
    '#genCancel': 'Sluit de berekende route zonder iets op te slaan.',
    '#drawPath': 'Teken de route zelf door op de kaart langs de weg te tikken, bocht voor bocht. Handig als de automatische route niet de weg kiest die je wilt.',
    '#addPath': 'Teken een looproute door op de kaart langs de weg te tikken. Schatten worden langs deze route verstopt.',
    '#showPath': 'Aan: de teams zien de looproute op hun kaart. Uit: ze zien alleen de richting naar het volgende punt en moeten zelf de weg zoeken.',
    '#areaQ': 'Zoek een bestaand gebied op naam, zoals een wijk, stadscentrum of natuurgebied. De officiële grens komt uit OpenStreetMap en wordt met één klik een verboden gebied.',
    '#addZone': 'Teken zelf een verboden gebied door op de kaart de hoeken aan te tikken. Gebruik dit voor gebieden zonder officiële grens, zoals een stuk bos of een privéterrein.',
    '[data-editpath]': 'Open deze route om aan te passen. Sleep een wit bolletje naar een andere weg en de route loopt daar over de paden langs. Blauwe bolletjes kun je verslepen of verwijderen.',
    '[data-delpath]': 'Verwijdert deze route van de kaart. Punten en schatten blijven staan.',
    '[data-vfree]': 'Bepaalt hoe het stuk route naar dit bolletje loopt: over de bestaande paden, of als rechte lijn (bijvoorbeeld over het strand).',
    '[data-vdel]': 'Verwijdert dit tussenpunt. De route wordt daarna opnieuw berekend zonder dit punt.',

    // stap 3: punten
    '#addPoint': 'Klik daarna op de kaart om een punt te plaatsen. Vlak bij de route springt het punt automatisch op de route en komt het op de juiste plek in de volgorde.',
    '#f_name': 'Naam van het punt zoals de teams die zien, bijvoorbeeld de naam van de plek. Geef geen aanwijzingen weg die je pas bij het punt wilt laten zien.',
    '#f_type': 'Alleen inchecken: het team hoeft alleen aanwezig te zijn. Open vraag: het team typt een antwoord. Meerkeuze: het team kiest uit opties. Opdracht: het team drukt op Gedaan. Foto-opdracht: het team stuurt een foto die jij beoordeelt.',
    '#f_intro': 'Tekst die het team ziet zodra dit punt het volgende doel wordt, nog voordat ze er zijn. Gebruik dit voor een aanwijzing of een verhaal dat ze onderweg naar het punt leidt.',
    '#f_question': 'De vraag of opdracht die het team pas te zien krijgt als het bij het punt is ingecheckt. Met de knop 💡 vul je een idee in dat past bij de doelgroep.',
    '#idea': 'Vult een kant-en-klare opdracht in van het gekozen soort, passend bij de doelgroep die bij Hele tocht maken is ingesteld. Druk nogmaals voor een ander idee en pas de tekst gerust aan.',
    '#f_answers': 'De antwoorden die goed worden gerekend, gescheiden door een verticale streep, bijvoorbeeld 12|twaalf. Hoofdletters en spaties maken niet uit. Laat leeg als elk antwoord goed is, bijvoorbeeld bij een schatting.',
    '#f_options': 'De keuzemogelijkheden, één per regel. De teams zien ze in deze volgorde.',
    '#f_correct': 'Het nummer van het goede antwoord in de lijst hierboven, waarbij 1 het eerste antwoord is.',
    '#f_hint': 'Een hint die het team kan opvragen als het vastzit. Het opvragen kost de punten die bij Instellingen zijn ingesteld.',
    '#f_points': 'Punten voor dit punt bij een goed antwoord of een afgeronde opdracht. Bij een foto-opdracht is dit het maximum; je bepaalt het werkelijke aantal bij het beoordelen.',
    '#f_radius': 'Hoe dichtbij een team moet komen om in te checken, in meters. Houd rekening met de nauwkeurigheid van gps: tussen gebouwen en bomen is 25 tot 40 meter verstandig.',
    '#f_letter': 'Letter van het codewoord die het team krijgt na dit punt. Bij de finish moeten alle letters samen het codewoord vormen.',
    '#f_kompas': 'Het team ziet geen kaart en geen lijn naar dit punt, alleen een kompaspijl en de afstand. Dit maakt het zoeken uitdagender.',
    '#save': 'Slaat de wijzigingen aan dit onderdeel op. Teams die al onderweg zijn, zien de nieuwe tekst direct.',
    '#del': 'Verwijdert dit onderdeel definitief. Dit kan niet ongedaan worden gemaakt.',
    '#spPoint': 'Plaatst een nieuw punt op deze plek op de kaart.',
    '#spTreasure': 'Verstopt een schat op deze plek op de kaart.',

    // stap 4: schatten
    '#scCount': 'Aantal schatten dat willekeurig langs de looproute wordt verstopt.',
    '#scPts': 'Punten voor het eerste team dat een schat vindt. Latere teams krijgen de helft.',
    '#scatter': 'Verstopt het opgegeven aantal schatten op willekeurige plekken langs de opgeslagen looproute, buiten de verboden gebieden.',
    '#addTreasure': 'Klik daarna op de kaart om zelf een schat op een precieze plek te leggen.',

    // stap 5: instellingen
    '#s_title': 'De naam van deze dropping, zoals spelers die zien op de startpagina en het scorebord.',
    '#s_radius': 'De standaard inchecking-afstand voor nieuwe punten, in meters. Per punt kun je dit nog aanpassen.',
    '#s_hint': 'Het aantal punten dat een team inlevert als het een hint opvraagt.',
    '#s_test': 'In testmodus kan een team overal inchecken, zonder bij het punt te zijn. Handig om de dropping vooraf thuis door te lopen. Zet dit uit voordat het echte spel begint.',
    '#s_map': 'Aan: spelers zien een kaart met hun positie en het volgende punt. Uit: ze zien alleen een kompaspijl en de afstand, wat het navigeren moeilijker maakt.',
    '#s_finish': 'Aan: het laatste punt in de lijst is voor alle teams de finish, ook als teams bij verschillende punten beginnen.',
    '#s_reveal': 'Op welke afstand een verstopte schat zichtbaar wordt voor een team, in meters.',
    '#s_code': 'Het woord dat teams bij de finish moeten invullen. Ze verzamelen de letters onderweg bij de punten. Een goed codewoord levert extra punten op.',
    '#docOrg': 'Pdf met de complete handleiding voor de leiding: accounts, het maken van een dropping in vijf stappen, testen, het volgen van het spel, de puntentelling en het oplossen van problemen.',
    '#docTeams': 'Pdf van twee pagina\'s voor de teams: inloggen, hoe het spel werkt, de punten, het codewoord, schatten, de mist-joker en veiligheid. Print hem of stuur hem vooraf door. Er is ruimte om het noodnummer van de leiding in te vullen.',
    '#s_save': 'Slaat de instellingen van deze dropping op.',
    '#s_reset': 'Wist alle voortgang, antwoorden, foto\'s en scores van alle teams in deze dropping. Punten, routes en teams blijven bestaan. Dit kan niet ongedaan worden gemaakt.',
    '#liveReset': 'Wist alle voortgang, antwoorden, foto\'s en scores van alle teams in deze dropping. Punten, routes en teams blijven bestaan. Dit kan niet ongedaan worden gemaakt.',
    '#pw_cur': 'Je huidige wachtwoord, ter bevestiging dat jij het bent.',
    '#pw_new': 'Het nieuwe wachtwoord voor dit beheeraccount. Kies minstens 6 tekens. Andere apparaten die met dit account zijn ingelogd, worden uitgelogd.',
    '#pw_rep': 'Typ het nieuwe wachtwoord nog een keer om typefouten te voorkomen.',
    '#pw_show': 'Toont de wachtwoorden van de teams leesbaar op het scherm, zodat je ze kunt doorgeven.',

    // teams
    '#addTeam': 'Voegt een team toe met een eigen naam, kleur en wachtwoord. Meerdere telefoons kunnen tegelijk met hetzelfde team inloggen.',
    '[data-f="pin"]': 'Het wachtwoord waarmee het team inlogt. Meerdere telefoons kunnen met hetzelfde wachtwoord inloggen en spelen dan samen.',
    '[data-f="color"]': 'De kleur van het team op de kaart, het tv-scherm en het scorebord.',
    '[data-f="offset"]': 'Bij welk punt dit team begint. Laat teams bij verschillende punten starten, zodat ze elkaar onderweg niet volgen.',

    // foto's en live
    '#dlAll': 'Downloadt alle ingestuurde foto\'s van deze dropping in één keer.',
    '#pmLater': 'Sluit dit venster. De foto blijft wachten bij het tabblad Foto\'s tot je hem beoordeelt.',

    // droppings
    '#d_name': 'De naam van de nieuwe dropping, bijvoorbeeld de naam van het weekend of de datum.',
    '#d_new': 'Maakt een nieuwe, lege dropping binnen dit onderdeel. Bestaande droppings blijven ongewijzigd.',
    '#d_import': 'Zet een eerder gedownloade back-up terug als nieuwe dropping. De bestaande droppings worden niet overschreven.',
    '[data-active]': 'Alleen actieve droppings zijn zichtbaar voor spelers op de startpagina. Zet een dropping pas actief als hij klaar is.',

    // hoofd
    '#o_name': 'De naam van het nieuwe onderdeel, bijvoorbeeld de naam van de speltak of groep.',
    '#o_pw': 'Het wachtwoord waarmee dit onderdeel inlogt in het beheer. Het moet anders zijn dan alle andere wachtwoorden.',
    '#o_new': 'Maakt een nieuw onderdeel met een eigen beheeraccount en een eerste, lege dropping. Het onderdeel ziet alleen zijn eigen droppings.',
    '#actOrg': 'Toon alleen de activiteiten van één onderdeel of van het hoofdaccount.',
    '[data-open=""]': 'Opent het beheer van dit onderdeel, zodat je de droppings kunt bekijken en aanpassen.',
    '[data-open]:not([data-open=""])': 'Schakelt over naar deze dropping, zodat je de punten, routes en teams ervan bewerkt.',
    '[data-copy]': 'Maakt een kopie van deze dropping met dezelfde punten, routes, teams en instellingen, maar zonder voortgang en scores. Handig om een tocht opnieuw te gebruiken.',
    '[data-export]': 'Downloadt een back-upbestand van deze dropping. Bewaar dit bestand op een veilige plek; je kunt het later terugzetten bij Back-up terugzetten.',
    'button.bad[data-del]': 'Verwijdert deze dropping definitief, inclusief punten, teams en scores. Download eerst een back-up als je hem later nog wilt gebruiken.',
    '[data-log]': 'Toont wat dit onderdeel recent heeft gedaan, zoals routes maken, teams die inloggen en het starten van het spel.',
    '[data-pw]': 'Stel een nieuw wachtwoord in voor dit onderdeel, bijvoorbeeld als het oude kwijt is.',
    '[data-rename=""]': 'Wijzig de naam van dit onderdeel.',
    '[data-rename]:not([data-rename=""])': 'Wijzig de naam van deze dropping.',
  };

  // ---- teksten per kopje (begin van de tekst) ----
  const BY_HEADING = {
    'Start & finish': 'Leg vast waar de teams worden afgezet en waar de tocht eindigt. Kies een knop en klik daarna op de kaart. Deze twee punten worden het eerste en het laatste punt van de dropping; routes en opdrachten komen daartussen. Voor een rondwandeling kies je voor de finish dezelfde plek als de start.',
    'Route & verboden gebied': 'Bepaal de looproute en de gebieden waar de teams niet mogen komen. Je kunt een complete tocht laten samenstellen, een route tussen start en finish laten berekenen, of de route zelf tekenen. Stel eerst de verboden gebieden in: automatisch berekende routes lopen daar altijd omheen. Verstopte schatten worden langs de opgeslagen routes geplaatst, en een route die toch door een verboden gebied loopt, wordt rood weergegeven.',
    'Punten & opdrachten': 'Plaats de punten langs de route en geef elk punt een opdracht. Teams zien steeds alleen het volgende punt. De volgorde in de lijst is de volgorde van de tocht; als dat is ingesteld, is het laatste punt de finish. Een punt dat je vlak bij de route zet, komt automatisch op de route en op de juiste plek in de volgorde. Sleep een pin op de kaart om een punt te verplaatsen, en klik op een punt in de lijst om de opdracht te bewerken. Het stuk route naar het geselecteerde punt licht blauw op.',
    'Schatten': 'Schatten zijn bonuspunten langs de route. Ze zijn onzichtbaar totdat een team dichtbij genoeg komt. Het eerste team dat een schat vindt, krijgt alle punten; latere teams krijgen de helft. In een verboden gebied kun je geen schat leggen. Op welke afstand een schat zichtbaar wordt, stel je in bij Instellingen.',
    'Instellingen': 'De spelregels van deze dropping, het codewoord en de wachtwoorden. Controleer hier voor de start of de testmodus uit staat. De inchecking-afstand en de kompasmodus kun je daarnaast per punt instellen bij stap 3.',
    '🧭 Hele tocht maken': 'Stelt vanaf de start een complete tocht samen van de gekozen duur, over bestaande wegen en paden, langs bezienswaardigheden en buiten de verboden gebieden. Bij elk punt wordt een opdracht ingevuld die past bij de plek en de doelgroep. Het resultaat is een basis: je kunt de route daarna verslepen en elke opdracht aanpassen.',
    'Automatisch over paden': 'Berekent een route van start naar finish over echte wegen en paden uit OpenStreetMap, buiten de verboden gebieden. Daarna pas je de route aan door de bolletjes op de lijn te verslepen.',
    '⛔ Verboden gebied': 'Gebieden waar de teams niet mogen komen, zoals een uitgaansgebied, privéterrein of een natuurgebied dat \'s nachts gesloten is. Routes worden er automatisch omheen berekend, punten kunnen er niet in worden geplaatst en spelers zien de gebieden rood op hun kaart. Loopt een team er toch in, dan krijgt het een rode waarschuwing en trilt de telefoon.',
    '🎯 Doelgroep': 'De automatisch ingevulde opdrachten worden afgestemd op deze doelgroep: leeftijd, thema en of de tocht in het donker of overdag plaatsvindt. De keuze wordt bewaard voor deze dropping en geldt ook voor de knop 💡 bij een punt. Bestaande opdrachten veranderen niet.',
    '＋ Nieuw onderdeel': 'Een onderdeel is een speltak of groep met een eigen beheeraccount. Elk onderdeel maakt en beheert zijn eigen droppings en ziet die van anderen niet. Het onderdeel logt op deze beheerpagina in met het wachtwoord dat je hier instelt; het hoofdaccount ziet alles.',
    '＋ Nieuwe dropping': 'Een dropping is één complete tocht met eigen punten, routes, teams en scores. Je kunt meerdere droppings naast elkaar hebben, bijvoorbeeld voor verschillende avonden. Een nieuwe dropping krijgt de verboden zones en Team 1 (wachtwoord 1111). Met 📄 Kopie bij een bestaande dropping neem je route, zones, teams en schatten over, zonder scores.',
    '⬆️ Back-up terugzetten': 'Zet een eerder gedownloade back-up terug als nieuwe dropping, inclusief punten, routes, zones, teams, schatten en instellingen. Een back-up bevat geen scores en geen foto’s. Maak er een met ⬇️ Back-up bij een dropping, zodat je alles kunt terugzetten als de database ooit verdwijnt.',
    '🔑 Wachtwoorden': 'Hier wijzig je het wachtwoord van het account waarmee je nu bent ingelogd: met het hoofdaccount is dat het hoofdwachtwoord, met een onderdeel het beheerwachtwoord van dat onderdeel. Het wachtwoord geldt voor het beheer en het tv-scherm. Wachtwoorden van onderdelen stel je in bij 👑 Hoofd. Daaronder zie je de wachtwoorden van de teams; bij het inloggen van teams tellen hoofdletters en spaties niet mee. Elk wachtwoord moet uniek zijn.',
    'Noodknop': 'Alleen gebruiken als het spel opnieuw moet beginnen, bijvoorbeeld na een proefronde. Alle voortgang en scores worden gewist.',
    'Automatisch langs de looproute': 'Verstopt schatten op willekeurige plekken langs de opgeslagen looproute.',
  };

  // ---- uitleg per tabblad ----
  const TABS = {
    teams: ['👥 Teams', 'Hier maak je de teams aan die meedoen. Elk team heeft een eigen naam, kleur, wachtwoord en startpunt. Meerdere telefoons kunnen met hetzelfde team inloggen en spelen dan samen. Tik op een team om de gegevens te wijzigen. Met Start bij punt laat je teams op verschillende punten beginnen, zodat ze niet achter elkaar aan lopen.'],
    live: ['📡 Live', 'Volg de teams tijdens het spel: hun positie, voortgang en score. Je kunt een team een punt laten overslaan als een punt onbereikbaar blijkt, of een team opnieuw laten beginnen.'],
    fotos: ['📸 Foto\'s', 'Ingestuurde foto-opdrachten. Keur een foto goed of af en bepaal hoeveel punten het team krijgt. Goedgekeurde foto\'s verschijnen in het album en op het tv-scherm. Alle foto\'s blijven hier bewaard en kun je in één keer downloaden.'],
    droppings: ['🗂️ Droppings', 'Alle droppings van dit onderdeel. Maak een nieuwe dropping, kopieer of hernoem een bestaande, download een back-up of zet een dropping actief zodat spelers hem kunnen kiezen.'],
    hoofd: ['👑 Hoofdbeheer', 'Overzicht van alle onderdelen met hun droppings, teams en recente activiteit. Hier maak je onderdelen aan, stel je hun wachtwoorden in en open je hun beheer.'],
  };

  // ---- knopje plaatsen ----
  function place(el, text) {
    if (el.dataset.infoDone) return;
    el.dataset.infoDone = '1';
    const icon = document.createRange().createContextualFragment(info(text)).firstChild;
    if (/^(INPUT|SELECT|TEXTAREA)$/.test(el.tagName)) {
      const own = el.closest('label');
      const label = own || (el.parentElement && el.parentElement.querySelector(':scope > label'));
      if (label) { if (!label.querySelector('.info-i')) label.appendChild(icon); return; }
      if (el.type === 'file') { el.parentElement.after(icon); return; }
      el.after(icon); return;
    }
    if (el.tagName === 'SUMMARY' || /^H[1-4]$/.test(el.tagName) || el.tagName === 'B') { if (!el.querySelector('.info-i')) el.appendChild(icon); return; }
    el.after(icon);
  }

  function decorate(root = document) {
    for (const [sel, text] of Object.entries(BY_SELECTOR)) root.querySelectorAll(sel).forEach(el => place(el, text));
    root.querySelectorAll('h2.step-title, h3, summary, .card > b:first-child').forEach(el => {
      if (el.dataset.infoDone || el.querySelector('.info-i')) return;
      const t = el.textContent.trim();
      const key = Object.keys(BY_HEADING).find(k => t.includes(k));
      if (key) place(el, BY_HEADING[key]);
    });
  }

  function tabHeader(tab) {
    const t = TABS[tab];
    return t ? `<div class="tab-head"><b>${t[0]}</b>${info(t[1])}</div>` : '';
  }

  // ---- uitlegvenster ----
  let tip = null, pinned = null;
  function show(icon) {
    if (!tip) { tip = document.createElement('div'); tip.className = 'info-tip'; tip.setAttribute('role', 'tooltip'); document.body.appendChild(tip); }
    tip.textContent = icon.dataset.tip;
    tip.style.display = 'block';
    const r = icon.getBoundingClientRect(), w = Math.min(320, window.innerWidth - 16);
    tip.style.width = w + 'px';
    const left = Math.max(8, Math.min(window.innerWidth - w - 8, r.left + r.width / 2 - w / 2));
    tip.style.left = left + 'px';
    const h = tip.offsetHeight;
    const below = r.bottom + 8 + h < window.innerHeight;
    tip.style.top = (below ? r.bottom + 8 : Math.max(8, r.top - h - 8)) + 'px';
  }
  function hide() { if (tip) tip.style.display = 'none'; pinned = null; }

  const hover = window.matchMedia('(hover: hover) and (pointer: fine)');
  document.addEventListener('mouseover', e => { const i = e.target.closest && e.target.closest('.info-i'); if (i && hover.matches && !pinned) show(i); });
  document.addEventListener('mouseout', e => { const i = e.target.closest && e.target.closest('.info-i'); if (i && hover.matches && !pinned) hide(); });
  document.addEventListener('click', e => {
    const i = e.target.closest && e.target.closest('.info-i');
    if (i) {
      // Niet ook de knop, het vinkje of het uitklapblok eronder bedienen
      e.preventDefault(); e.stopPropagation();
      if (pinned === i) return hide();
      show(i); pinned = i; return;
    }
    if (pinned && !(tip && tip.contains(e.target))) hide();
  }, true);
  document.addEventListener('keydown', e => {
    const i = e.target.closest && e.target.closest('.info-i');
    if (i && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); show(i); pinned = i; }
    if (e.key === 'Escape') hide();
  });
  window.addEventListener('scroll', () => { if (tip && tip.style.display === 'block') hide(); }, true);

  // Nieuwe schermen automatisch voorzien van uitleg
  let queued = false;
  new MutationObserver(() => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => { queued = false; decorate(); });
  }).observe(document.documentElement, { childList: true, subtree: true });

  window.Uitleg = { info, decorate, tabHeader };
})();
