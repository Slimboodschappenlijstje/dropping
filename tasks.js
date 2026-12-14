// Opdrachten voor een avonddropping van de Wilde Vaart (waterscouting, ongeveer 17 jaar, één groep).
// Per soort plek een paar opdrachten die met die plek te maken hebben, plus algemene opdrachten
// en foto-opdrachten. Zonder ingevuld antwoord telt elk antwoord goed (tellen, schatten, observeren).
//
// type: vraag (open), keuze (meerkeuze), opdracht (gedaan-knop) of foto.

const T = (type, question, extra = {}) => ({ type, question, answers: '', hint: '', options: [], correct: 0, ...extra });

const BY_KIND = {
  viewpoint: [
    T('vraag', 'Kijk vanaf hier rond. Hoeveel lichtjes van boten, schepen of bakens zien jullie op of bij het water? Geen water te zien? Tel dan alle rode lampjes (masten, torens) in de verte.', { hint: 'Elke eerlijke telling is goed.' }),
    T('opdracht', 'Zoek vanaf dit punt de Poolster. Wijs hem met z\'n allen tegelijk aan en leg elkaar uit hoe je hem vindt via de Grote Beer. Bewolkt? Wijs dan het noorden aan zonder telefoon en check daarna met een kompas.'),
    T('foto', 'Maak een panoramafoto van het uitzicht in het donker, met jullie silhouetten ervoor. Zet de telefoon in nachtmodus en houd hem stil.'),
  ],
  tower: [
    T('keuze', 'Zeemansvraag nu jullie bij een toren staan: een vuurtoren heeft een eigen lichtkarakter. Wat betekent "Fl(2) 10s" op een zeekaart?', { options: ['Twee flitsen, elke 10 seconden herhaald', 'Twee minuten licht, 10 seconden donker', 'Zichtbaar tot 2 zeemijl, 10 meter hoog', 'Twee kleuren die elke 10 seconden wisselen'], correct: 0 }),
    T('vraag', 'Schat de hoogte van deze toren in meters. Gebruik een trucje: hoe vaak past de langste van jullie erin?', { hint: 'Elke onderbouwde schatting telt.' }),
    T('foto', 'Fotografeer de toren van zo laag mogelijk, met één van jullie ervoor alsof je hem met één hand vasthoudt.'),
  ],
  lighthouse: [
    T('keuze', 'Wat betekent "Fl(2) 10s" bij een vuurtoren op de zeekaart?', { options: ['Twee flitsen, elke 10 seconden herhaald', 'Twee minuten licht, 10 seconden donker', 'Zichtbaar tot 2 zeemijl, 10 meter hoog', 'Twee kleuren die elke 10 seconden wisselen'], correct: 0 }),
    T('vraag', 'Tel hoeveel seconden er tussen twee lichtflitsen zitten (als de vuurtoren brandt). Geen licht? Schat dan hoe ver je hem op zee zou zien, in zeemijl.', { hint: 'Tel rustig: eenentwintig, tweeëntwintig…' }),
  ],
  historic: [
    T('vraag', 'Lees met een zaklamp wat er op of bij dit monument staat. Welk jaartal staat erop?', { hint: 'Geen jaartal? Schrijf dan het eerste woord op dat er staat.' }),
    T('opdracht', 'Bedenk samen in één minuut een (verzonnen) spannend verhaal over wat hier ooit is gebeurd, met een schip erin. Vertel het aan elkaar met een zaklamp onder je kin.'),
    T('foto', 'Stel een historische scène na bij dit monument, alsof het een schilderij uit de Gouden Eeuw is. Iedereen bevriest in een houding.'),
  ],
  artwork: [
    T('foto', 'Doe met de hele groep het kunstwerk na en fotografeer jullie ernaast.'),
    T('vraag', 'Bedenk een betere titel voor dit kunstwerk. Wat is jullie titel?'),
  ],
  picnic: [
    T('opdracht', 'Rustpunt: iedereen één minuut doodstil, lampen uit. Wat horen jullie allemaal? Bespreek het daarna en druk op gedaan.'),
    T('vraag', 'Leg om de beurt in 30 seconden een paalsteek (veter of touw mag). Hoeveel van jullie lukt het binnen de tijd?', { hint: 'Het konijn komt uit zijn hol, rond de boom en terug in zijn hol.' }),
  ],
  shelter: [
    T('opdracht', 'Schuilhut-check: stel je voor dat jullie hier de nacht moeten doorbrengen. Noem samen vijf dingen die je nodig hebt en waar je die in de buurt zou vinden. Druk op gedaan.'),
    T('foto', 'Fotografeer jullie groep in de schuilhut alsof jullie schipbreukelingen zijn die net aan land zijn gespoeld.'),
  ],
  information: [
    T('vraag', 'Lees het informatiebord. Noem één dier, plant of naam die erop staat.', { hint: 'Zaklamp erbij!' }),
    T('vraag', 'Welk jaartal of getal staat er als eerste op dit bord?', { hint: 'Geen getal? Schrijf het eerste woord van de titel op.' }),
  ],
  bench: [
    T('vraag', 'Op of bij dit bankje staat soms een plaatje of tekst. Wat staat er? Niets te vinden? Tel dan de latten van de zitting.'),
    T('foto', 'Zet de hele groep op en rond het bankje in een "zeilfoto": één roept land in zicht, de rest hijst denkbeeldige zeilen.'),
  ],
  beach: [
    T('foto', 'Schrijf met voeten of een stok "WILDE VAART" zo groot mogelijk in het zand en fotografeer het met jullie lampen erop gericht.'),
    T('keuze', 'Hoe lang duurt het ongeveer van hoogwater tot het volgende hoogwater?', { options: ['Ruim 12 uur', 'Precies 24 uur', 'Ongeveer 6 uur', 'Ongeveer 3 uur'], correct: 0 }),
    T('vraag', 'Kijk naar de branding. Komt het water nu op of gaat het af? Schrijf "opkomend" of "afgaand" en waaraan jullie het zien.', { hint: 'Let op de natte rand in het zand.' }),
    T('opdracht', 'Bouw in drie minuten samen een zandsculptuur van een boot of anker. Groot hoeft niet, herkenbaar wel. Druk op gedaan.'),
  ],
  water: [
    T('keuze', 'Welke kleur heeft het boordlicht aan stuurboord?', { options: ['Groen', 'Rood', 'Wit', 'Geel'], correct: 0, hint: 'Stuurboord = rechts. Denk aan "port wine is red".' }),
    T('vraag', 'Welke knoop gebruik je voor een lus die niet aantrekt, bijvoorbeeld om iemand uit het water te halen?', { answers: 'paalsteek|paalsteken|bowline', hint: 'Het konijn en zijn hol…' }),
    T('keuze', 'Je ziet \'s nachts op het water een rood en een groen licht naast elkaar recht voor je. Wat betekent dat?', { options: ['Een schip vaart recht op je af', 'Een schip ligt voor anker', 'Een schip vaart van je weg', 'Een boei markeert de vaargeul'], correct: 0 }),
  ],
  harbour: [
    T('vraag', 'Tel de boten die je vanaf hier kunt zien liggen. Hoeveel zijn het ongeveer?', { hint: 'Een eerlijke schatting telt.' }),
    T('foto', 'Fotografeer de mooiste bootnaam die jullie hier kunnen vinden (vanaf de kade, niet aan boord gaan).'),
    T('keuze', 'Wat zeg je over de marifoon als er levensgevaar is?', { options: ['Mayday', 'Pan-pan', 'Sécurité', 'Roger'], correct: 0 }),
  ],
  church: [
    T('vraag', 'Kijk naar het gebouw. Hoeveel ramen tellen jullie aan deze kant?'),
    T('keuze', 'Op veel kerktorens staat een windhaan. Waar wijst de kop van de haan naartoe?', { options: ['Naar waar de wind vandaan komt', 'Naar waar de wind heen gaat', 'Altijd naar het oosten', 'Naar de zee'], correct: 0 }),
  ],
  windmill: [
    T('keuze', 'Molenaars zetten de wieken in een bepaalde stand als teken. Wat betekent de "rouwstand" (wieken net vóór de verticale stand)?', { options: ['Er is iemand overleden', 'Er is feest', 'De molen is te koop', 'Er komt storm'], correct: 0 }),
    T('foto', 'Fotografeer de molen in het donker met jullie zaklampen op de wieken gericht.'),
  ],
  playground: [
    T('foto', 'Groepsfoto in of op een speeltoestel, alsof het jullie schip is. Voorzichtig, het is donker!'),
    T('opdracht', 'Wip, glijbaan of klimrek: één persoon van jullie zingt een zeemanslied (of het refrein ervan) bovenop het hoogste punt. Druk op gedaan.'),
  ],
  tree: [
    T('vraag', 'Schat met z\'n allen hoeveel armlengtes de stam van deze boom dik is. Meet het daarna na door de boom te omarmen. Hoeveel armen waren nodig?'),
    T('foto', 'Fotografeer de boom van onderaf met een zaklamp in de kruin, zodat hij er spookachtig uitziet.'),
  ],
  bridge: [
    T('vraag', 'Hoeveel stappen is deze brug lang? Tel ze met z\'n allen hardop (zacht, mensen slapen).'),
    T('opdracht', 'Bruggenbouwers: maak met jullie lichamen een "brug" waar één van jullie onder door kruipt. Druk op gedaan.'),
  ],
};

const GENERIC = [
  T('keuze', 'Welke kant van een schip is bakboord?', { options: ['Links, als je naar voren kijkt', 'Rechts, als je naar voren kijkt', 'Achter', 'Voor'], correct: 0 }),
  T('vraag', 'Morse: ···· · ·−·· ·−−· — welk woord is dit?', { answers: 'help', hint: '· = kort, − = lang. ···· is een H.' }),
  T('keuze', 'Hoeveel is 1 knoop (snelheid)?', { options: ['1 zeemijl per uur (1,852 km/u)', '1 kilometer per uur', '1 meter per seconde', '1 mijl per minuut'], correct: 0 }),
  T('keuze', 'Wat betekent SOS in morse?', { options: ['··· −−− ···', '−−− ··· −−−', '·−·· ·−·· ·−··', '···· ····'], correct: 0 }),
  T('vraag', 'Raadsel: hoe meer je ervan neemt, hoe meer je er achterlaat. Wat is het?', { answers: 'voetstappen|voetstap|stappen', hint: 'Kijk achter je.' }),
  T('vraag', 'Hoeveel sterren heeft het steelpannetje van de Grote Beer?', { answers: '7|zeven', hint: 'Vier voor de pan, drie voor de steel.' }),
  T('keuze', 'Waar komt een zuidwesterwind vandaan?', { options: ['Uit het zuidwesten', 'Naar het zuidwesten', 'Uit het noordoosten', 'Dat is een hoed, geen wind'], correct: 0 }),
  T('vraag', 'Kompascheck: in welke richting lopen jullie nu (N, NO, O, ZO, Z, ZW, W of NW)?', { hint: 'Kompas-app of sterren, allebei goed.' }),
  T('opdracht', 'Stille tocht: loop de volgende 100 meter zonder te praten en zonder lampen. Wie praat, doet 10 push-ups bij het volgende punt. Druk op gedaan als jullie het geprobeerd hebben.'),
  T('opdracht', 'Blind vertrouwen: één van jullie doet de ogen dicht en wordt door de rest alleen met stemmen 50 meter geleid. Wissel één keer. Druk op gedaan.'),
  T('opdracht', 'Bedenk een yell met de woorden "nacht", "Wilde Vaart" en "peddel". Doe hem twee keer, niet te hard: mensen slapen.'),
  T('keuze', 'Welke knoop gebruik je om een lijn snel aan een paal of reling vast te maken?', { options: ['Mastworp', 'Platte knoop', 'Achtknoop', 'Schootsteek'], correct: 0 }),
  T('vraag', 'Kijk omhoog. Hoeveel sterren kunnen jullie in 30 seconden tellen in één stuk hemel ter grootte van je vuist op armlengte?', { hint: 'Elk eerlijk getal is goed.' }),
  T('keuze', 'Je raakt je groep kwijt in het donker. Wat is het slimst?', { options: ['Blijven staan en bellen of roepen', 'De andere kant op rennen', 'Alleen verder lopen naar de finish', 'Je telefoon uitzetten om batterij te sparen'], correct: 0 }),
  T('vraag', 'Hoeveel minuten lopen jullie al sinds het vorige punt? Schat eerst zonder te kijken en check daarna. Wat was jullie schatting?'),
  T('keuze', 'Welke kleur heeft het toplicht van een motorboot die vaart (gezien van voren)?', { options: ['Wit', 'Rood', 'Groen', 'Blauw'], correct: 0 }),
  T('opdracht', 'Ieder vertelt in één zin het mooiste moment dat hij of zij ooit op het water had. Druk op gedaan als iedereen geweest is.'),
  T('vraag', 'Raadsel: ik heb een hals maar geen hoofd, en draag soms een kurk. Wat ben ik?', { answers: 'fles|een fles', hint: 'Er kan een briefje in.' }),
];

const PHOTOS = [
  T('foto', 'Lichtschilderen: zet de telefoon in nachtmodus (of lange sluitertijd) en schrijf met zaklampen "WV" in de lucht.'),
  T('foto', 'Maak een foto van iets dat hier staat maar \'s nachts heel anders lijkt dan overdag.'),
  T('foto', 'Groepsfoto als bemanning: één schipper, één stuurman en de rest aan de denkbeeldige lijnen. Gebruik wat je om je heen vindt.'),
  T('foto', 'Fotografeer de sterrenhemel (of de wolken) met iets uit de omgeving op de voorgrond.'),
  T('foto', 'Schaduwtheater: maak met een zaklamp en jullie handen een boot of zeedier op een muur, boom of bord, en fotografeer het.'),
  T('foto', 'Ga met de hele groep in de vorm van een anker liggen of staan en fotografeer het zo goed mogelijk van bovenaf.'),
  T('foto', 'Fotografeer het gekste bord of opschrift dat jullie tussen het vorige punt en hier tegenkwamen.'),
];

const POINTS = { vraag: 100, keuze: 100, opdracht: 75, foto: 150 };

// Kiest per punt een opdracht. Elke `photoEvery`-ste wordt een foto-opdracht.
// Bij een bekende plek eerst een opdracht die bij die plek past, anders een algemene.
function fillTasks(points, { photoEvery = 3 } = {}) {
  const used = new Set();
  const take = list => {
    const free = list.filter(t => !used.has(t));
    if (!free.length) return null;
    const t = free[Math.floor(Math.random() * free.length)];
    used.add(t);
    return t;
  };
  let lastType = '';
  return points.map((p, i) => {
    const wantPhoto = photoEvery > 0 && (i + 1) % photoEvery === 0;
    const kind = BY_KIND[p.kind] || [];
    let t;
    if (wantPhoto) t = take(kind.filter(x => x.type === 'foto')) || take(PHOTOS);
    else t = take(kind.filter(x => x.type !== 'foto' && x.type !== lastType)) || take(kind.filter(x => x.type !== 'foto'))
      || take(GENERIC.filter(x => x.type !== lastType)) || take(GENERIC);
    if (!t) t = T('opdracht', 'Bedenk samen een opdracht voor de groep na jullie en voer hem zelf uit. Druk op gedaan.');
    lastType = t.type;
    return { ...p, type: t.type, question: t.question, answers: t.answers, hint: t.hint, options: t.options.slice(), correct: t.correct, points: POINTS[t.type] };
  });
}

// Een codewoord dat past bij het aantal punten, als er nog geen is.
const WORDS = ['ANKER', 'KOMPAS', 'KAJUIT', 'BRANDING', 'GETIJDEN', 'BAKBOORD', 'LANTAARN', 'MARIFOON', 'VUURTOREN', 'STUURBOORD', 'ZEEMANSKIST'];
function wordFor(count) {
  const fit = WORDS.filter(w => w.length <= count);
  return fit.length ? fit[fit.length - 1] : 'ANKER'.slice(0, Math.max(3, count));
}

module.exports = { fillTasks, wordFor, BY_KIND };
