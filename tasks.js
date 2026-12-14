// Opdrachten bij plekken langs de route, afgestemd op de doelgroep.
//
// Elke opdracht heeft kenmerken:
//   age:   [van, tot] in leeftijdsgroepen 1 = 6–9 jaar, 2 = 10–12, 3 = 13–15, 4 = 16–18, 5 = 18+ (standaard [3, 5])
//   water: alleen bij het thema waterscouting / zee en water
//   scout: bij een scoutingthema (water of land)
//   dark:  alleen in het donker;  day: alleen bij daglicht
// {naam} wordt vervangen door de naam van de groep, {NAAM} door dezelfde naam in hoofdletters.
// Zonder ingevuld antwoord telt elk antwoord goed (tellen, schatten, observeren).
//
// type: vraag (open), keuze (meerkeuze), opdracht (gedaan-knop) of foto.

const T = (type, question, extra = {}) => ({ type, question, answers: '', hint: '', options: [], correct: 0, age: [3, 5], ...extra });
const KIDS = [1, 2], ALL = [1, 5], TEEN = [3, 5], OLDER = [4, 5];

const BY_KIND = {
  viewpoint: [
    T('vraag', 'Kijk vanaf hier rond. Hoeveel lichtjes van boten, schepen of bakens zien jullie op of bij het water? Geen water in zicht? Tel dan de rode lampjes op masten en torens in de verte.', { hint: 'Elke eerlijke telling is goed.', dark: true }),
    T('opdracht', 'Zoek vanaf dit punt de Poolster. Wijs hem met z\'n allen tegelijk aan en leg elkaar uit hoe je hem vindt via de Grote Beer. Bewolkt? Wijs dan het noorden aan zonder telefoon en controleer het daarna met een kompas.', { dark: true }),
    T('foto', 'Maak een panoramafoto van het uitzicht in het donker, met jullie silhouetten ervoor. Zet de telefoon in nachtmodus en houd hem stil.', { dark: true }),
    T('vraag', 'Wat is het verste dat jullie vanaf hier kunnen zien? Schrijf op wat het is en schat hoe ver weg het is.', { hint: 'Een gebouw, toren, schip of boom: alles telt.', age: ALL, day: true }),
    T('vraag', 'Kijk goed om je heen. Hoeveel kerktorens, molens of hoge torens kunnen jullie vanaf hier zien?', { hint: 'Elke eerlijke telling is goed.', age: ALL }),
    T('foto', 'Maak een foto van het uitzicht met jullie allemaal ervoor, iedereen wijst naar iets anders dat hij of zij ziet.', { age: ALL, day: true }),
  ],
  tower: [
    T('keuze', 'Zeemansvraag nu jullie bij een toren staan: een vuurtoren heeft een eigen lichtkarakter. Wat betekent "Fl(2) 10s" op een zeekaart?', { options: ['Twee flitsen, elke 10 seconden herhaald', 'Twee minuten licht, 10 seconden donker', 'Zichtbaar tot 2 zeemijl, 10 meter hoog', 'Twee kleuren die elke 10 seconden wisselen'], correct: 0, water: true, age: OLDER }),
    T('vraag', 'Schat de hoogte van deze toren in meters. Trucje: hoe vaak past de langste van jullie erin?', { hint: 'Elke onderbouwde schatting telt.', age: [2, 5] }),
    T('foto', 'Fotografeer de toren van zo laag mogelijk, met één van jullie ervoor alsof je hem met één hand vasthoudt.', { age: ALL }),
    T('vraag', 'Hoe hoog is deze toren? Is hij hoger dan 5 giraffen op elkaar? Schrijf jullie gok op.', { hint: 'Een giraf is ongeveer 5 meter.', age: KIDS }),
  ],
  lighthouse: [
    T('keuze', 'Wat betekent "Fl(2) 10s" bij een vuurtoren op de zeekaart?', { options: ['Twee flitsen, elke 10 seconden herhaald', 'Twee minuten licht, 10 seconden donker', 'Zichtbaar tot 2 zeemijl, 10 meter hoog', 'Twee kleuren die elke 10 seconden wisselen'], correct: 0, age: OLDER }),
    T('vraag', 'Tel hoeveel seconden er tussen twee lichtflitsen zitten. Brandt de vuurtoren niet? Schat dan hoe ver je hem op zee zou zien, in zeemijl.', { hint: 'Tel rustig: eenentwintig, tweeëntwintig…', dark: true, age: [3, 5] }),
    T('keuze', 'Waarvoor is een vuurtoren?', { options: ['Om schepen \'s nachts de weg te wijzen', 'Om vuur te maken', 'Om vissen te lokken', 'Om de zon te laten schijnen'], correct: 0, age: KIDS }),
    T('vraag', 'Welke kleuren heeft deze vuurtoren? Schrijf ze allemaal op.', { age: [1, 3], day: true }),
    T('foto', 'Maak een foto waarop het lijkt alsof één van jullie de vuurtoren als zaklamp vasthoudt.', { age: ALL }),
  ],
  historic: [
    T('vraag', 'Lees met een zaklamp wat er op of bij dit monument staat. Welk jaartal staat erop?', { hint: 'Geen jaartal? Schrijf dan het eerste woord op dat er staat.', dark: true, age: [2, 5] }),
    T('vraag', 'Lees wat er op of bij dit monument staat. Welk jaartal staat erop?', { hint: 'Geen jaartal? Schrijf dan het eerste woord op dat er staat.', day: true, age: [2, 5] }),
    T('opdracht', 'Bedenk samen in één minuut een verzonnen, spannend verhaal over wat hier ooit is gebeurd, met een schip erin. Vertel het met een zaklamp onder je kin.', { dark: true, water: true }),
    T('opdracht', 'Bedenk samen in één minuut een verzonnen verhaal over wat hier vroeger is gebeurd. Ieder vertelt om de beurt één zin.', { age: ALL }),
    T('foto', 'Stel een historische scène na bij dit monument, alsof het een schilderij uit de Gouden Eeuw is. Iedereen bevriest in een houding.', { age: ALL }),
    T('vraag', 'Waar denken jullie dat dit monument aan herinnert? Schrijf het in één zin op.', { age: KIDS }),
  ],
  artwork: [
    T('foto', 'Doe met de hele groep het kunstwerk na en fotografeer jullie ernaast.', { age: ALL }),
    T('vraag', 'Bedenk een betere titel voor dit kunstwerk. Wat is jullie titel?', { age: ALL }),
    T('vraag', 'Welke kleuren zie je in dit kunstwerk? Noem er zoveel mogelijk.', { age: KIDS, day: true }),
  ],
  picnic: [
    T('opdracht', 'Rustpunt: iedereen één minuut doodstil, lampen uit. Wat horen jullie allemaal? Bespreek het daarna en druk op gedaan.', { dark: true, age: ALL }),
    T('opdracht', 'Rustpunt: iedereen één minuut stil met de ogen dicht. Wat horen jullie allemaal? Bespreek het daarna en druk op gedaan.', { day: true, age: ALL }),
    T('vraag', 'Leg om de beurt in 30 seconden een paalsteek (veter of touw mag). Hoeveel van jullie lukt het binnen de tijd?', { hint: 'Het konijn komt uit zijn hol, rond de boom en terug in zijn hol.', scout: true }),
    T('opdracht', 'Picknickpauze: deel iets lekkers of drink wat water. Wie vertelt de leukste mop? Druk op gedaan.', { age: KIDS }),
  ],
  shelter: [
    T('opdracht', 'Schuilhut-check: stel je voor dat jullie hier de nacht moeten doorbrengen. Noem samen vijf dingen die je nodig hebt en waar je die in de buurt zou vinden. Druk op gedaan.', { scout: true }),
    T('foto', 'Fotografeer jullie groep in de schuilhut alsof jullie schipbreukelingen zijn die net aan land zijn gespoeld.', { age: ALL, water: true }),
    T('foto', 'Fotografeer jullie groep in de schuilhut alsof jullie ontdekkingsreizigers zijn die schuilen voor een storm.', { age: ALL }),
  ],
  information: [
    T('vraag', 'Lees het informatiebord. Noem één dier, plant of naam die erop staat.', { hint: 'In het donker: zaklamp erbij.', age: [2, 5] }),
    T('vraag', 'Welk jaartal of getal staat er als eerste op dit bord?', { hint: 'Geen getal? Schrijf het eerste woord van de titel op.', age: [2, 5] }),
    T('vraag', 'Zoek op het bord een plaatje van een dier. Welk dier is het?', { age: KIDS }),
  ],
  bench: [
    T('vraag', 'Op of bij dit bankje staat soms een plaatje of tekst. Wat staat er? Niets te vinden? Tel dan de latten van de zitting.', { age: ALL }),
    T('foto', 'Zet de hele groep op en rond het bankje in een "zeilfoto": één roept land in zicht, de rest hijst denkbeeldige zeilen.', { water: true, age: ALL }),
    T('foto', 'Maak een groepsfoto op het bankje alsof jullie in een achtbaan zitten, net op het hoogste punt.', { age: ALL }),
  ],
  beach: [
    T('foto', 'Schrijf met voeten of een stok "{NAAM}" zo groot mogelijk in het zand en fotografeer het met jullie lampen erop gericht.', { dark: true, age: ALL }),
    T('foto', 'Schrijf met voeten of een stok "{NAAM}" zo groot mogelijk in het zand en fotografeer het.', { day: true, age: ALL }),
    T('keuze', 'Hoe lang duurt het ongeveer van hoogwater tot het volgende hoogwater?', { options: ['Ruim 12 uur', 'Precies 24 uur', 'Ongeveer 6 uur', 'Ongeveer 3 uur'], correct: 0, age: [3, 5] }),
    T('vraag', 'Kijk naar de branding. Komt het water nu op of gaat het af? Schrijf "opkomend" of "afgaand" en waaraan jullie het zien.', { hint: 'Let op de natte rand in het zand.', age: [3, 5] }),
    T('opdracht', 'Bouw in drie minuten samen een zandsculptuur van een boot of anker. Groot hoeft niet, herkenbaar wel. Druk op gedaan.', { age: ALL }),
    T('vraag', 'Zoek drie verschillende schelpen. Hoeveel verschillende soorten hebben jullie gevonden?', { age: KIDS, day: true }),
    T('keuze', 'Waarom is zeewater zout?', { options: ['Er zit opgelost zout in uit stenen en de bodem', 'Vissen maken het zout', 'Er wordt zout in gestrooid', 'Door de zon'], correct: 0, age: KIDS }),
  ],
  water: [
    T('keuze', 'Welke kleur heeft het boordlicht aan stuurboord?', { options: ['Groen', 'Rood', 'Wit', 'Geel'], correct: 0, hint: 'Stuurboord = rechts. Denk aan "port wine is red".', water: true }),
    T('vraag', 'Welke knoop gebruik je voor een lus die niet aantrekt, bijvoorbeeld om iemand uit het water te halen?', { answers: 'paalsteek|paalsteken|bowline', hint: 'Het konijn en zijn hol…', scout: true }),
    T('keuze', 'Je ziet \'s nachts op het water een rood en een groen licht naast elkaar recht voor je. Wat betekent dat?', { options: ['Een schip vaart recht op je af', 'Een schip ligt voor anker', 'Een schip vaart van je weg', 'Een boei markeert de vaargeul'], correct: 0, water: true }),
    T('vraag', 'Kijk naar het water. Welke dieren (vogels, vissen, eenden) zien of horen jullie hier?', { age: ALL }),
    T('keuze', 'Wat moet je doen als iemand in het water valt?', { options: ['Hulp roepen en iets toewerpen dat drijft', 'Er meteen achteraan springen', 'Weglopen', 'Niets, hij komt er zelf wel uit'], correct: 0, age: [1, 3] }),
  ],
  harbour: [
    T('vraag', 'Tel de boten die je vanaf hier kunt zien liggen. Hoeveel zijn het ongeveer?', { hint: 'Een eerlijke schatting telt.', age: ALL }),
    T('foto', 'Fotografeer de mooiste bootnaam die jullie hier kunnen vinden (vanaf de kade, niet aan boord gaan).', { age: ALL }),
    T('keuze', 'Wat zeg je over de marifoon als er levensgevaar is?', { options: ['Mayday', 'Pan-pan', 'Sécurité', 'Roger'], correct: 0, water: true }),
    T('keuze', 'Hoe heet de voorkant van een boot?', { options: ['De boeg', 'De kont', 'De neus', 'Het stuur'], correct: 0, age: KIDS }),
  ],
  church: [
    T('vraag', 'Kijk naar het gebouw. Hoeveel ramen tellen jullie aan deze kant?', { age: ALL }),
    T('keuze', 'Op veel kerktorens staat een windhaan. Waar wijst de kop van de haan naartoe?', { options: ['Naar waar de wind vandaan komt', 'Naar waar de wind heen gaat', 'Altijd naar het oosten', 'Naar de zee'], correct: 0, age: [2, 5] }),
    T('vraag', 'Staat er een klok op de toren? Hoe laat is het volgens die klok?', { hint: 'Geen klok? Schrijf "geen klok".', age: ALL, day: true }),
  ],
  windmill: [
    T('keuze', 'Molenaars zetten de wieken in een bepaalde stand als teken. Wat betekent de "rouwstand" (wieken net vóór de verticale stand)?', { options: ['Er is iemand overleden', 'Er is feest', 'De molen is te koop', 'Er komt storm'], correct: 0, age: [3, 5] }),
    T('foto', 'Fotografeer de molen in het donker met jullie zaklampen op de wieken gericht.', { dark: true, age: ALL }),
    T('foto', 'Ga in een rij staan en doe met jullie armen de wieken van de molen na. Fotografeer het met de molen erachter.', { age: ALL }),
    T('vraag', 'Hoeveel wieken heeft deze molen?', { answers: '4|vier', age: KIDS }),
  ],
  playground: [
    T('foto', 'Groepsfoto in of op een speeltoestel, alsof het jullie schip is. Voorzichtig in het donker!', { age: ALL }),
    T('opdracht', 'Eén persoon zingt een zeemanslied (of alleen het refrein) bovenop het hoogste punt van een speeltoestel. Druk op gedaan.', { water: true }),
    T('opdracht', 'Iedereen gaat één keer van de glijbaan of over het klimrek. Druk op gedaan als iedereen geweest is.', { age: KIDS }),
    T('opdracht', 'Eén persoon doet bovenop het hoogste speeltoestel een overwinningsdans. De rest moedigt aan. Druk op gedaan.', { age: [2, 5] }),
  ],
  tree: [
    T('vraag', 'Schat met z\'n allen hoeveel armlengtes de stam van deze boom dik is. Meet het daarna na door de boom te omarmen. Hoeveel armen waren nodig?', { age: ALL }),
    T('foto', 'Fotografeer de boom van onderaf met een zaklamp in de kruin, zodat hij er spookachtig uitziet.', { dark: true, age: ALL }),
    T('vraag', 'Zoek een blad of naald van deze boom. Wat voor boom denken jullie dat het is?', { hint: 'Elke goede gok telt.', age: ALL, day: true }),
  ],
  bridge: [
    T('vraag', 'Hoeveel stappen is deze brug lang? Tel ze met z\'n allen hardop.', { age: ALL }),
    T('opdracht', 'Bruggenbouwers: maak met jullie lichamen een "brug" waar één van jullie onder door kruipt. Druk op gedaan.', { age: ALL }),
    T('vraag', 'Wat gaat er onder deze brug door: water, een weg, een spoor of iets anders?', { age: KIDS }),
  ],
};

const GENERIC = [
  T('keuze', 'Welke kant van een schip is bakboord?', { options: ['Links, als je naar voren kijkt', 'Rechts, als je naar voren kijkt', 'Achter', 'Voor'], correct: 0, water: true, age: [2, 5] }),
  T('vraag', 'Morse: ···· · ·−·· ·−−· — welk woord is dit?', { answers: 'help', hint: '· = kort, − = lang. ···· is een H.', scout: true }),
  T('keuze', 'Hoeveel is 1 knoop (snelheid)?', { options: ['1 zeemijl per uur (1,852 km/u)', '1 kilometer per uur', '1 meter per seconde', '1 mijl per minuut'], correct: 0, water: true, age: OLDER }),
  T('keuze', 'Wat betekent SOS in morse?', { options: ['··· −−− ···', '−−− ··· −−−', '·−·· ·−·· ·−··', '···· ····'], correct: 0, age: [2, 5] }),
  T('vraag', 'Raadsel: hoe meer je ervan neemt, hoe meer je er achterlaat. Wat is het?', { answers: 'voetstappen|voetstap|stappen', hint: 'Kijk achter je.', age: ALL }),
  T('vraag', 'Hoeveel sterren heeft het steelpannetje van de Grote Beer?', { answers: '7|zeven', hint: 'Vier voor de pan, drie voor de steel.', age: [2, 5] }),
  T('keuze', 'Waar komt een zuidwesterwind vandaan?', { options: ['Uit het zuidwesten', 'Naar het zuidwesten', 'Uit het noordoosten', 'Dat is een hoed, geen wind'], correct: 0, age: [2, 5] }),
  T('vraag', 'Kompascheck: in welke richting lopen jullie nu (N, NO, O, ZO, Z, ZW, W of NW)?', { hint: 'Kompas-app, zon of sterren: alles is goed.', age: [2, 5] }),
  T('opdracht', 'Stille tocht: loop de volgende 100 meter zonder te praten en zonder lampen. Wie praat, doet 10 push-ups bij het volgende punt. Druk op gedaan als jullie het geprobeerd hebben.', { dark: true }),
  T('opdracht', 'Blind vertrouwen: één van jullie doet de ogen dicht en wordt door de rest alleen met stemmen 50 meter geleid. Wissel één keer. Druk op gedaan.', { age: [2, 5] }),
  T('opdracht', 'Bedenk een yell met de woorden "nacht", "{naam}" en "peddel". Doe hem twee keer, niet te hard: mensen slapen.', { dark: true, water: true }),
  T('opdracht', 'Bedenk een yell met de naam "{naam}" erin. Doe hem twee keer met z\'n allen.', { age: ALL }),
  T('keuze', 'Welke knoop gebruik je om een lijn snel aan een paal of reling vast te maken?', { options: ['Mastworp', 'Platte knoop', 'Achtknoop', 'Schootsteek'], correct: 0, scout: true }),
  T('vraag', 'Kijk omhoog. Hoeveel sterren kunnen jullie in 30 seconden tellen in een stuk hemel zo groot als je vuist op armlengte?', { hint: 'Elk eerlijk getal is goed.', dark: true, age: [2, 5] }),
  T('keuze', 'Je raakt je groep kwijt in het donker. Wat is het slimst?', { options: ['Blijven staan en bellen of roepen', 'De andere kant op rennen', 'Alleen verder lopen naar de finish', 'Je telefoon uitzetten om batterij te sparen'], correct: 0, dark: true, age: ALL }),
  T('keuze', 'Je raakt je groep kwijt. Wat is het slimst?', { options: ['Blijven staan en bellen of roepen', 'Gaan rennen om ze te zoeken', 'Alleen naar huis lopen', 'Je verstoppen'], correct: 0, day: true, age: KIDS }),
  T('vraag', 'Hoeveel minuten lopen jullie al sinds het vorige punt? Schat eerst zonder te kijken en controleer het daarna. Wat was jullie schatting?', { age: [2, 5] }),
  T('keuze', 'Welke kleur heeft het toplicht van een varende motorboot, gezien van voren?', { options: ['Wit', 'Rood', 'Groen', 'Blauw'], correct: 0, water: true }),
  T('opdracht', 'Ieder vertelt in één zin het mooiste moment dat hij of zij ooit op het water had. Druk op gedaan als iedereen geweest is.', { water: true, age: ALL }),
  T('opdracht', 'Ieder vertelt in één zin het leukste moment van dit jaar. Druk op gedaan als iedereen geweest is.', { age: ALL }),
  T('vraag', 'Raadsel: ik heb een hals maar geen hoofd, en draag soms een kurk. Wat ben ik?', { answers: 'fles|een fles', hint: 'Er kan een briefje in.', age: [2, 5] }),
  T('vraag', 'Raadsel: wat wordt natter naarmate het meer droogt?', { answers: 'handdoek|een handdoek', hint: 'Na het douchen.', age: ALL }),
  T('vraag', 'Raadsel: ik heb sleutels maar geen sloten, en toetsen maar geen deur. Wat ben ik?', { answers: 'piano|toetsenbord|een piano', hint: 'Je kunt erop spelen.', age: [2, 5] }),
  T('vraag', 'Hoeveel poten hebben een spin, een mier en een eend samen?', { answers: '16|zestien', hint: '8 + 6 + 2', age: KIDS }),
  T('opdracht', 'Doe tot het volgende punt een spel: wie het eerst iets roods ziet, roept "rood!". Druk op gedaan.', { age: KIDS, day: true }),
  T('opdracht', 'Loop de volgende 50 meter als een dier naar keuze. De anderen raden welk dier. Druk op gedaan.', { age: KIDS }),
  T('opdracht', 'Ga in een kring staan en tel om de beurt door. Wie bij een getal met een 3 erin (of een drievoud) "boem" vergeet, begint opnieuw. Haal samen 30. Druk op gedaan.', { age: [2, 5] }),
  T('keuze', 'Welk teken gebruik je bij scouting om "ga deze kant op" aan te geven met stokjes of krijt?', { options: ['Een pijl', 'Een cirkel met een punt', 'Een kruis', 'Een driehoek'], correct: 0, scout: true, age: [1, 4] }),
  T('keuze', 'Wat betekent een cirkel met een stip erin als spoorteken?', { options: ['Ik ben naar huis gegaan / einde van het spoor', 'Hier is water', 'Gevaar', 'Ga rechtdoor'], correct: 0, scout: true, age: [2, 4] }),
  T('keuze', 'Hoe kun je overdag zonder kompas ongeveer het zuiden vinden?', { options: ['Rond 13:30 uur staat de zon ongeveer in het zuiden', 'Mos groeit altijd aan de zuidkant', 'De wind komt altijd uit het zuiden', 'Dat kan niet'], correct: 0, day: true, age: [2, 5] }),
];

const PHOTOS = [
  T('foto', 'Lichtschilderen: zet de telefoon in nachtmodus (of lange sluitertijd) en schrijf met zaklampen een letter van {naam} in de lucht.', { dark: true }),
  T('foto', 'Maak een foto van iets dat hier staat maar \'s nachts heel anders lijkt dan overdag.', { dark: true }),
  T('foto', 'Groepsfoto als bemanning: één schipper, één stuurman en de rest aan de denkbeeldige lijnen. Gebruik wat je om je heen vindt.', { water: true, age: ALL }),
  T('foto', 'Fotografeer de sterrenhemel (of de wolken) met iets uit de omgeving op de voorgrond.', { dark: true }),
  T('foto', 'Schaduwtheater: maak met een zaklamp en jullie handen een dier op een muur, boom of bord, en fotografeer het.', { dark: true, age: ALL }),
  T('foto', 'Ga met de hele groep in de vorm van een anker liggen of staan en fotografeer het zo goed mogelijk van bovenaf.', { water: true, age: ALL }),
  T('foto', 'Ga met de hele groep in de vorm van een letter of cijfer staan of liggen en fotografeer het van zo hoog mogelijk.', { age: ALL }),
  T('foto', 'Fotografeer het gekste bord of opschrift dat jullie tussen het vorige punt en hier tegenkwamen.', { age: [2, 5] }),
  T('foto', 'Maak een groepsfoto waarop iedereen springt. Lukt het pas na een paar keer? Geen probleem.', { age: ALL, day: true }),
  T('foto', 'Zoek iets in de natuur dat op een gezicht lijkt (een boom, steen of wolk) en fotografeer het.', { age: ALL, day: true }),
  T('foto', 'Maak een selfie met de hele groep en trek allemaal je gekste gezicht.', { age: KIDS }),
  T('foto', 'Fotografeer iets dat groen, iets dat rood en iets dat blauw is, samen op één foto.', { age: KIDS, day: true }),
];

const POINTS = { vraag: 100, keuze: 100, opdracht: 75, foto: 150 };

// ---- doelgroep ----
const AGE_GROUPS = [
  { v: 1, label: '6 – 9 jaar' }, { v: 2, label: '10 – 12 jaar' }, { v: 3, label: '13 – 15 jaar' },
  { v: 4, label: '16 – 18 jaar' }, { v: 5, label: 'Volwassenen' }, { v: 'gemengd', label: 'Gemengd (families)' },
];
const THEMES = [
  { v: 'water', label: 'Waterscouting / zee en water' }, { v: 'scouting', label: 'Scouting (land)' }, { v: 'algemeen', label: 'Algemeen, zonder thema' },
];
const DEFAULT_AUDIENCE = { age: 4, theme: 'algemeen', dark: true, name: '' };

function normAudience(a = {}) {
  const age = a.age === 'gemengd' ? 'gemengd' : [1, 2, 3, 4, 5].includes(Number(a.age)) ? Number(a.age) : DEFAULT_AUDIENCE.age;
  const theme = THEMES.some(t => t.v === a.theme) ? a.theme : DEFAULT_AUDIENCE.theme;
  return { age, theme, dark: a.dark === undefined ? DEFAULT_AUDIENCE.dark : !!a.dark, name: String(a.name || '').slice(0, 40) };
}

// Past een opdracht bij de doelgroep?
function fits(t, a) {
  if (a.age === 'gemengd') { if (t.age[0] > 2) return false; }   // geschikt voor kinderen vanaf ongeveer 10 en ouders
  else if (a.age < t.age[0] || a.age > t.age[1]) return false;
  if (t.water && a.theme !== 'water') return false;
  if (t.scout && a.theme === 'algemeen') return false;
  if (t.dark && !a.dark) return false;
  if (t.day && a.dark) return false;
  return true;
}

// Kiest per punt een opdracht. Elke `photoEvery`-ste wordt een foto-opdracht.
// Bij een bekende plek eerst een opdracht die bij die plek past, anders een algemene.
function fillTasks(points, { photoEvery = 3, audience } = {}) {
  const a = normAudience(audience);
  const name = a.name || 'onze groep';
  const used = new Set();
  const take = list => {
    const free = list.filter(t => !used.has(t) && fits(t, a));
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
    if (!t) t = take(kind.filter(x => x.type !== 'foto' && x.type !== lastType)) || take(kind.filter(x => x.type !== 'foto'))
      || take(GENERIC.filter(x => x.type !== lastType)) || take(GENERIC) || take(PHOTOS);
    if (!t) t = T('opdracht', 'Bedenk samen een opdracht voor de groep na jullie en voer hem zelf uit. Druk op gedaan.');
    lastType = t.type;
    const fill = s => s.replace(/\{naam\}/g, name).replace(/\{NAAM\}/g, name.toUpperCase());
    return { ...p, type: t.type, question: fill(t.question), answers: t.answers, hint: t.hint, options: t.options.slice(), correct: t.correct, points: POINTS[t.type] };
  });
}

// Eén losse opdracht van een bepaald soort voor de doelgroep (voor de knop 💡 in het beheer).
function ideaFor(type, audience, exclude = []) {
  const a = normAudience(audience);
  const name = a.name || 'onze groep';
  const all = [...Object.values(BY_KIND).flat(), ...GENERIC, ...PHOTOS].filter(t => t.type === type && fits(t, a));
  const fill = s => s.replace(/\{naam\}/g, name).replace(/\{NAAM\}/g, name.toUpperCase());
  const fresh = all.filter(t => !exclude.includes(fill(t.question)));
  const list = fresh.length ? fresh : all;
  if (!list.length) return null;
  const t = list[Math.floor(Math.random() * list.length)];
  return { question: fill(t.question), answers: t.answers, hint: t.hint, options: t.options.slice(), correct: t.correct };
}

// Een codewoord dat past bij het aantal punten en het thema, als er nog geen is.
const WORDS = {
  water: ['ANKER', 'KOMPAS', 'KAJUIT', 'BRANDING', 'GETIJDEN', 'BAKBOORD', 'LANTAARN', 'MARIFOON', 'VUURTOREN', 'STUURBOORD', 'ZEEMANSKIST'],
  scouting: ['TOTEM', 'KOMPAS', 'KAMPVUUR', 'SPOORZOEK', 'PATROUILLE', 'TREKTOCHTEN', 'KAMPVUURKRING'],
  algemeen: ['SCHAT', 'RAADSEL', 'AVONTUUR', 'ONTDEKKER', 'SPEURNEUZEN', 'SCHATKAARTEN'],
};
function wordFor(count, audience) {
  const list = WORDS[normAudience(audience).theme] || WORDS.algemeen;
  const fit = list.filter(w => w.length <= count);
  return fit.length ? fit[fit.length - 1] : list[0].slice(0, Math.max(3, count));
}

module.exports = { fillTasks, wordFor, ideaFor, normAudience, AGE_GROUPS, THEMES, DEFAULT_AUDIENCE, BY_KIND };
