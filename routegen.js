// Automatische route: haalt wandelpaden en leuke plekken uit OpenStreetMap (Overpass),
// zoekt een route over die paden buiten de verboden zones, en verdeelt punten langs de route.
const { distance, inZone } = require('./game');

const OVERPASS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
];

// Welke wegen mogen, en hoe prettig ze zijn om in het donker te lopen (lager = liever).
const WAY_COST = {
  footway: 1, path: 1, track: 1, bridleway: 1.1, cycleway: 1.15, pedestrian: 1, living_street: 1.1,
  residential: 1.25, unclassified: 1.3, service: 1.35, tertiary: 1.8, steps: 2,
};

// Leuke plekken. key verwijst naar de opdrachten in tasks.js.
const POI_KINDS = [
  { key: 'lighthouse', test: t => t.man_made === 'lighthouse' || /light/.test(t['seamark:type'] || ''), label: 'Vuurtoren', score: 5, intro: 'Zoek het licht.' },
  { key: 'viewpoint', test: t => t.tourism === 'viewpoint', label: 'Uitkijkpunt', score: 4, intro: 'Zoek het uitkijkpunt.' },
  { key: 'tower', test: t => t.man_made === 'tower' || t.man_made === 'beacon' || /beacon/.test(t['seamark:type'] || ''), label: 'Toren', score: 4, intro: 'Zoek de toren.' },
  { key: 'beach', test: t => t.natural === 'beach' || t.emergency === 'lifeguard' || t.leisure === 'beach_resort', label: 'Strand', score: 4, intro: 'Ga naar het strand.' },
  { key: 'harbour', test: t => t.leisure === 'marina' || t.leisure === 'slipway' || !!t.harbour, label: 'Haven', score: 4, intro: 'Zoek de boten.' },
  { key: 'windmill', test: t => t.man_made === 'windmill' || t.man_made === 'watermill', label: 'Molen', score: 4, intro: 'Zoek de molen.' },
  { key: 'historic', test: t => !!t.historic, label: 'Monument', score: 3, intro: 'Hier staat iets historisch. Zoek het!' },
  { key: 'artwork', test: t => t.tourism === 'artwork', label: 'Kunstwerk', score: 3, intro: 'Zoek het kunstwerk.' },
  { key: 'bridge', test: t => t.bridge === 'yes' && !!t.highway, label: 'Brug', score: 2.5, intro: 'Zoek de brug.' },
  { key: 'church', test: t => t.amenity === 'place_of_worship', label: 'Kerk', score: 2.5, intro: 'Zoek de toren of het gebouw.' },
  { key: 'picnic', test: t => t.tourism === 'picnic_site' || t.leisure === 'picnic_table', label: 'Picknickplek', score: 2, intro: 'Zoek de picknickplek.' },
  { key: 'shelter', test: t => t.amenity === 'shelter', label: 'Schuilhut', score: 2, intro: 'Zoek de schuilhut.' },
  { key: 'playground', test: t => t.leisure === 'playground', label: 'Speeltuin', score: 1.5, intro: 'Zoek de speeltuin.' },
  { key: 'tree', test: t => t.natural === 'tree' && !!(t.name || t.denotation === 'natural_monument'), label: 'Bijzondere boom', score: 2, intro: 'Zoek de bijzondere boom.' },
  { key: 'information', test: t => t.tourism === 'information', label: 'Informatiebord', score: 1.5, intro: 'Zoek het bord langs het pad.' },
  { key: 'bench', test: t => t.amenity === 'bench', label: 'Bankje', score: 1, intro: 'Zoek het bankje langs het pad.' },
];

let cache = null; // { key, graph, pois }

// Het gebied rond start en finish. Verboden zones tellen alleen mee als ze in de buurt liggen,
// anders wordt het gebied (en de hoeveelheid kaartgegevens) onnodig groot.
function bboxFor(state, start, end, via = []) {
  const pad = 0.012; // ongeveer 1,3 km
  // Ook de tussenpunten moeten erin passen, anders loopt een aangepast rondje vast
  const stops = [start, end, ...via];
  const core = {
    s: Math.min(...stops.map(p => p.lat)) - pad, n: Math.max(...stops.map(p => p.lat)) + pad,
    w: Math.min(...stops.map(p => p.lng)) - pad * 1.6, e: Math.max(...stops.map(p => p.lng)) + pad * 1.6,
  };
  const pts = stops.slice();
  for (const z of state.zones) {
    const zp = z.polygon.map(c => ({ lat: c[0], lng: c[1] }));
    // Alleen het stuk van de zone dicht bij de route telt mee (om eromheen te kunnen lopen).
    // Een grote zone zoals een heel stadscentrum maakt het gebied anders veel te groot.
    const ext = core;
    pts.push(...zp.filter(p => p.lat > ext.s && p.lat < ext.n && p.lng > ext.w && p.lng < ext.e));
  }
  // Met tussenpunten ligt de vorm al vast: dan is een kleinere rand genoeg
  const p2 = via.length ? pad * 0.6 : pad;
  const b = {
    s: Math.min(...pts.map(p => p.lat)) - p2, n: Math.max(...pts.map(p => p.lat)) + p2,
    w: Math.min(...pts.map(p => p.lng)) - p2 * 1.6, e: Math.max(...pts.map(p => p.lng)) + p2 * 1.6,
  };
  b.km = { h: (b.n - b.s) * 111, w: (b.e - b.w) * 111 * Math.cos(start.lat * Math.PI / 180) };
  return b;
}
const MAX_KM = 7;
const tooBig = b => b.km.h > MAX_KM || b.km.w > MAX_KM;

function overpassQuery(b) {
  const box = `${b.s},${b.w},${b.n},${b.e}`;
  const q = `[out:json][timeout:90];
(
  way["highway"~"^(${Object.keys(WAY_COST).join('|')})$"](${box});
  node["tourism"~"^(viewpoint|picnic_site|artwork|information)$"](${box});
  node["amenity"~"^(bench|shelter|place_of_worship)$"](${box});
  node["historic"](${box});
  node["man_made"~"^(tower|lighthouse|windmill|watermill|beacon)$"](${box});
  node["leisure"~"^(picnic_table|playground|slipway|marina|beach_resort)$"](${box});
  node["emergency"="lifeguard"](${box});
  node["natural"="tree"]["name"](${box});
);
out geom qt;
(
  way["natural"="beach"](${box});
  way["leisure"~"^(marina|playground)$"](${box});
  way["amenity"="place_of_worship"](${box});
  way["man_made"~"^(lighthouse|windmill|tower)$"](${box});
);
out center qt;`;
  return q;
}

// Probeert de Overpass-servers een voor een. Een server die een foutpagina (XML/HTML) stuurt telt als mislukt.
async function fetchOverpass(b) {
  const q = overpassQuery(b);
  const errs = [];
  // Twee rondes langs alle servers: bij drukte lukt het vaak na een paar seconden wel
  for (let round = 0; round < 2; round++) for (const url of OVERPASS) {
    if (round === 1 && url === OVERPASS[0]) await new Promise(r => setTimeout(r, 6000));
    try {
      const r = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': 'dropping-familieweekend/1.0 (Node)', Accept: 'application/json' },
        body: 'data=' + encodeURIComponent(q),
        signal: AbortSignal.timeout(60000),
      });
      const type = r.headers.get('content-type') || '';
      if (!r.ok || !type.includes('json')) {
        const text = (await r.text()).slice(0, 2000);
        throw new Error(r.status + ' ' + type + ' ' + text.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').slice(0, 160));
      }
      const json = await r.json();
      if (!Array.isArray(json.elements)) throw new Error('onverwacht antwoord');
      if (json.remark && !json.elements.length) throw new Error('melding: ' + json.remark.slice(0, 160));
      return json;
    } catch (e) { errs.push(new URL(url).host + ': ' + e.message); }
  }
  throw new Error(errs.join(' | '));
}

function blocked(tags) {
  return ['private', 'no'].includes(tags.access) || tags.foot === 'no' || tags.foot === 'private';
}

function buildGraph(state, osm) {
  const nodes = new Map(); // id -> { lat, lng, edges: [[id, cost, len]] }
  const pois = [];
  for (const el of osm.elements || []) {
    if (el.type === 'node' && el.tags) {
      const kind = POI_KINDS.find(k => k.test(el.tags));
      if (kind && !inZone(state, el.lat, el.lon)) {
        pois.push({ lat: el.lat, lng: el.lon, name: el.tags.name || kind.label, kind });
      }
      continue;
    }
    if (el.type === 'way' && el.center && el.tags) {
      const kind = POI_KINDS.find(k => k.test(el.tags));
      if (kind && !inZone(state, el.center.lat, el.center.lon)) pois.push({ lat: el.center.lat, lng: el.center.lon, name: el.tags.name || kind.label, kind });
      continue;
    }
    if (el.type !== 'way' || !el.geometry || !el.nodes) continue;
    const tags = el.tags || {};
    if (tags.bridge === 'yes' && el.geometry.length > 1) {
      const g = el.geometry[Math.floor(el.geometry.length / 2)];
      if (g && !inZone(state, g.lat, g.lon)) pois.push({ lat: g.lat, lng: g.lon, name: tags.name || 'Brug', kind: POI_KINDS.find(k => k.key === 'bridge') });
    }
    const factor = WAY_COST[tags.highway];
    if (!factor || blocked(tags)) continue;
    for (let i = 0; i < el.nodes.length; i++) {
      const g = el.geometry[i];
      if (!g) continue;
      if (!nodes.has(el.nodes[i])) nodes.set(el.nodes[i], { lat: g.lat, lng: g.lon, edges: [] });
    }
    for (let i = 1; i < el.nodes.length; i++) {
      const a = nodes.get(el.nodes[i - 1]), b = nodes.get(el.nodes[i]);
      if (!a || !b) continue;
      const mid = { lat: (a.lat + b.lat) / 2, lng: (a.lng + b.lng) / 2 };
      if (inZone(state, a.lat, a.lng) || inZone(state, b.lat, b.lng) || inZone(state, mid.lat, mid.lng)) continue;
      const len = distance(a, b);
      a.edges.push([el.nodes[i], len * factor, len]);
      b.edges.push([el.nodes[i - 1], len * factor, len]);
    }
  }
  return { nodes, pois, main: mainComponent(nodes) };
}

// Het grootste samenhangende stuk van het padennetwerk. Losse eilandjes (een paadje dat
// alleen via het verboden gebied bereikbaar is) worden zo niet als start of tussenpunt gekozen.
function mainComponent(nodes) {
  const comp = new Map(); let best = null, bestSize = 0, c = 0;
  for (const [id, n] of nodes) {
    if (comp.has(id) || !n.edges.length) continue;
    c++; let size = 0; const stack = [id]; comp.set(id, c);
    while (stack.length) {
      const x = stack.pop(); size++;
      for (const [to] of nodes.get(x).edges) if (!comp.has(to)) { comp.set(to, c); stack.push(to); }
    }
    if (size > bestSize) { bestSize = size; best = c; }
  }
  const out = new Set();
  for (const [id, k] of comp) if (k === best) out.add(id);
  return out;
}

function nearestNode(graph, p) {
  let best = null, bd = Infinity;
  for (const [id, n] of graph.nodes) {
    if (!n.edges.length || (graph.main && !graph.main.has(id))) continue;
    const d = distance(p, n);
    if (d < bd) { bd = d; best = id; }
  }
  return { id: best, dist: bd };
}

// Dijkstra met een kleine binaire heap. penalty: Map van "a|b" -> extra factor.
function shortest(graph, from, to, penalty) {
  const dist = new Map([[from, 0]]), prev = new Map(), heap = [[0, from]];
  const push = x => { heap.push(x); let i = heap.length - 1; while (i) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; } };
  const pop = () => {
    const top = heap[0], last = heap.pop();
    if (heap.length) {
      heap[0] = last;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1, r = l + 1;
        let m = i;
        if (l < heap.length && heap[l][0] < heap[m][0]) m = l;
        if (r < heap.length && heap[r][0] < heap[m][0]) m = r;
        if (m === i) break;
        [heap[m], heap[i]] = [heap[i], heap[m]];
        i = m;
      }
    }
    return top;
  };
  while (heap.length) {
    const [d, u] = pop();
    if (u === to) break;
    if (d > dist.get(u)) continue;
    for (const [v, cost] of graph.nodes.get(u).edges) {
      const extra = penalty ? penalty.get(u + '|' + v) || 1 : 1;
      const nd = d + cost * extra;
      if (nd < (dist.has(v) ? dist.get(v) : Infinity)) { dist.set(v, nd); prev.set(v, u); push([nd, v]); }
    }
  }
  if (!dist.has(to)) return null;
  const ids = [to];
  while (ids[0] !== from) ids.unshift(prev.get(ids[0]));
  return ids;
}

function lineOf(graph, ids) {
  return ids.map(id => { const n = graph.nodes.get(id); return [n.lat, n.lng]; });
}

function lengthOf(line) {
  let m = 0;
  for (let i = 1; i < line.length; i++) m += distance({ lat: line[i - 1][0], lng: line[i - 1][1] }, { lat: line[i][0], lng: line[i][1] });
  return m;
}

// Links of rechts van de rechte lijn start -> finish (gezien in looprichting)
function sideOf(line, start, end) {
  const dx = end.lng - start.lng, dy = end.lat - start.lat;
  let sum = 0;
  for (const [lat, lng] of line) sum += dx * (lat - start.lat) - dy * (lng - start.lng);
  return sum > 0 ? 'linksom' : 'rechtsom';
}

// osm: kaartgegevens die de browser zelf heeft opgehaald (als de server er niet bij kan).
// via: tussenpunten waar de route langs moet (versleept op de kaart).
async function preview(state, start, end, osm, via = []) {
  const b = bboxFor(state, start, end, via);
  if (tooBig(b)) return { error: `De route beslaat een te groot gebied (gebied ${b.km.w.toFixed(1).replace('.', ',')} × ${b.km.h.toFixed(1).replace('.', ',')} km). Kies ze dichter bij elkaar, of teken de route zelf.` };
  const key = JSON.stringify([b, state.zones]);
  // Gegevens van een eerder opgehaald (groter) gebied hergebruiken als alles erin past, bijvoorbeeld na een hele tocht
  const covers = cache && cache.bbox && cache.zones === JSON.stringify(state.zones)
    && [start, end, ...via].every(p => p.lat > cache.bbox.s && p.lat < cache.bbox.n && p.lng > cache.bbox.w && p.lng < cache.bbox.e);
  if (osm && Array.isArray(osm.elements)) cache = { key, bbox: b, zones: JSON.stringify(state.zones), ...buildGraph(state, osm) };
  else if (covers) { /* bestaande gegevens gebruiken */ }
  else if (!cache || cache.key !== key) {
    cache = null; // oude gegevens eerst loslaten, dan past het beter in het geheugen
    console.log(`Paden ophalen: ${b.km.w.toFixed(1)} x ${b.km.h.toFixed(1)} km`);
    cache = { key, bbox: b, zones: JSON.stringify(state.zones), ...buildGraph(state, await fetchOverpass(b)) };
    console.log(`Paden geladen: ${cache.nodes.size} knooppunten`);
  }
  const graph = cache;
  const s = nearestNode(graph, start), e = nearestNode(graph, end);
  if (s.id == null || e.id == null) return { error: 'Geen paden gevonden in dit gebied.' };
  if (s.dist > 800 || e.dist > 800) return { error: 'Start of finish ligt te ver van een pad (meer dan 800 m). Zet ze dichter bij een weg.' };
  if (via.length) {
    const line = routeVia(graph, start, end, via);
    if (line.error) return line;
    return { ok: true, options: [{ line, length: Math.round(lengthOf(line)), side: sideOf(line, start, end) }], pois: graph.pois.length };
  }
  const a = shortest(graph, s.id, e.id);
  if (!a) return { error: 'Geen route gevonden buiten het verboden gebied.' };
  // Tweede route: maak de paden van de eerste route duur, zodat de andere kant van het bos gekozen wordt.
  const penalty = new Map();
  for (let i = 1; i < a.length; i++) { penalty.set(a[i - 1] + '|' + a[i], 6); penalty.set(a[i] + '|' + a[i - 1], 6); }
  const bIds = shortest(graph, s.id, e.id, penalty);
  const options = [a, bIds].filter(Boolean).map(ids => {
    const line = lineOf(graph, ids);
    return { line, length: Math.round(lengthOf(line)), side: sideOf(line, start, end) };
  });
  // Tweede optie weglaten als hij bijna gelijk is aan de eerste
  if (options.length === 2) {
    const setA = new Set(a);
    const overlap = bIds.filter(id => setA.has(id)).length / bIds.length;
    if (overlap > 0.8 || options[0].side === options[1].side && overlap > 0.5) options.pop();
  }
  return { ok: true, options, pois: graph.pois.length };
}

// Route langs tussenpunten. Een tussenpunt met free: true wordt met een rechte lijn bereikt
// (bijvoorbeeld over het strand of een veld zonder paden); de rest gaat over de paden.
// penalize: al gebruikte stukken duurder maken, zodat een rondje niet dezelfde weg terug neemt.
function routeVia(graph, start, end, via, penalize) {
  const stops = [start, ...via, end];
  const node = p => nearestNode(graph, p);
  const line = [[start.lat, start.lng]];
  const push = c => { const l = line[line.length - 1]; if (!l || l[0] !== c[0] || l[1] !== c[1]) line.push(c); };
  const penalty = penalize ? new Map() : null;
  for (let i = 1; i < stops.length; i++) {
    const a = stops[i - 1], b = stops[i];
    if (b.free) { push([b.lat, b.lng]); continue; }
    const na = node(a), nb = node(b);
    if (na.id == null || nb.id == null) return { error: 'Geen paden gevonden in dit gebied.' };
    if (nb.dist > (i === stops.length - 1 ? 800 : 300)) return { error: 'Daar ligt geen pad in de buurt. Sleep het punt naar een weg of pad, of zet dat stuk op "vrij tekenen".' };
    const ids = na.id === nb.id ? [na.id] : shortest(graph, na.id, nb.id, penalty);
    if (!ids) return { error: 'Langs dat punt is geen route buiten het verboden gebied.' };
    if (penalty) for (let k = 1; k < ids.length; k++) { penalty.set(ids[k - 1] + '|' + ids[k], 5); penalty.set(ids[k] + '|' + ids[k - 1], 5); }
    for (const c of lineOf(graph, ids)) push(c);
    if (nb.dist > 15) push([b.lat, b.lng]);
  }
  return line;
}

// Verdeel `count` punten gelijkmatig langs de lijn, liefst bij een leuke plek in de buurt.
function placePoints(state, line, count) {
  const cum = [0];
  for (let i = 1; i < line.length; i++) cum.push(cum[i - 1] + distance({ lat: line[i - 1][0], lng: line[i - 1][1] }, { lat: line[i][0], lng: line[i][1] }));
  const total = cum[cum.length - 1];
  const spacing = total / (count + 1);
  const pois = (cache ? cache.pois : []).map(p => {
    let bi = 0, bd = Infinity;
    for (let i = 0; i < line.length; i++) {
      const d = distance(p, { lat: line[i][0], lng: line[i][1] });
      if (d < bd) { bd = d; bi = i; }
    }
    return { ...p, off: bd, at: cum[bi] };
  }).filter(p => p.off <= 120);
  const used = new Set();
  const out = [];
  for (let k = 1; k <= count; k++) {
    const target = spacing * k;
    let best = null, bestScore = -Infinity;
    pois.forEach((p, i) => {
      if (used.has(i) || Math.abs(p.at - target) > spacing * 0.35) return;
      // Liever afwisseling: zelfde soort of naam vlak na elkaar kost punten
      const prev = out[out.length - 1];
      const same = out.filter(o => o.kind === p.kind.key).length;
      const dup = out.some(o => o.name === p.name) ? 3 : 0;
      const score = p.kind.score - p.off / 60 - Math.abs(p.at - target) / spacing - same * 0.6 - (prev && prev.kind === p.kind.key ? 1 : 0) - dup;
      if (score > bestScore) { bestScore = score; best = i; }
    });
    if (best != null) {
      used.add(best);
      const p = pois[best];
      out.push({ name: p.name, lat: p.lat, lng: p.lng, intro: p.kind.intro, poi: true, kind: p.kind.key });
    } else {
      const i = cum.findIndex(c => c >= target);
      out.push({ name: `Punt onderweg ${k}`, lat: line[i][0], lng: line[i][1], intro: 'Volg de route.', poi: false, kind: '' });
    }
  }
  return { points: out, total: Math.round(total) };
}

// ---- hele tocht van een bepaalde duur ----
// Lopen in het donker met een groep: ongeveer 4,5 km per uur, plus ongeveer 5 minuten per punt.
const WALK_KMH = 4.5, MIN_PER_POINT = 5;
function tourPlan(minutes) {
  const count = Math.min(16, Math.max(4, Math.round(minutes / 12)));
  // iets ruimer plannen zodat de tocht zeker de gevraagde duur haalt
  const walkKm = Math.max(1.5, (minutes - count * MIN_PER_POINT) / 60 * WALK_KMH * 1.08);
  return { count, walkKm };
}

// Graaf voor een gebied rond een middelpunt met straal r (meter)
async function graphAround(state, center, rMeters, osm) {
  const dLat = rMeters / 111000, dLng = rMeters / (111000 * Math.cos(center.lat * Math.PI / 180));
  const corner1 = { lat: center.lat - dLat, lng: center.lng - dLng }, corner2 = { lat: center.lat + dLat, lng: center.lng + dLng };
  const b = { s: corner1.lat, n: corner2.lat, w: corner1.lng, e: corner2.lng };
  b.km = { h: (b.n - b.s) * 111, w: (b.e - b.w) * 111 * Math.cos(center.lat * Math.PI / 180) };
  if (b.km.h > 9.5 || b.km.w > 9.5) throw Object.assign(new Error('Te groot gebied'), { user: 'De tocht wordt te lang voor de kaartgegevens. Kies een kortere duur.' });
  const key = JSON.stringify([b, state.zones]);
  if (osm && Array.isArray(osm.elements)) cache = { key, bbox: b, zones: JSON.stringify(state.zones), ...buildGraph(state, osm) };
  else if (!cache || cache.key !== key) {
    cache = null;
    console.log(`Paden ophalen (tocht): ${b.km.w.toFixed(1)} x ${b.km.h.toFixed(1)} km`);
    cache = { key, bbox: b, zones: JSON.stringify(state.zones), ...buildGraph(state, await fetchOverpass(b)) };
    console.log(`Paden geladen: ${cache.nodes.size} knooppunten`);
  }
  return { graph: cache, bbox: b };
}

// Bedenkt een tocht van ongeveer `minutes` minuten: een rondje terug naar de start, of van start naar finish
// met een omweg. Probeert verschillende richtingen en groottes en kiest de tocht die het best past:
// juiste lengte, weinig dubbel lopen en veel leuke plekken onderweg.
async function tour(state, start, end, minutes, osm) {
  const plan = tourPlan(minutes);
  const L = plan.walkKm * 1000;
  const loop = !end || distance(start, end) < 300;
  const finish = loop ? start : end;
  const mid = loop ? start : { lat: (start.lat + end.lat) / 2, lng: (start.lng + end.lng) / 2 };
  const reach = loop ? L / Math.PI * 0.75 : Math.max(L / 2.4, distance(start, end) / 2 + 300);
  const { graph, bbox } = await graphAround(state, mid, reach + 600, osm);
  if (!graph.nodes.size) return { error: 'Geen paden gevonden rond de start.' };
  const s = nearestNode(graph, start);
  if (inZone(state, start.lat, start.lng)) return { error: 'De start ligt in een verboden gebied. Verplaats de start of het verboden gebied.' };
  if (!loop && inZone(state, end.lat, end.lng)) return { error: 'De finish ligt in een verboden gebied. Verplaats de finish of het verboden gebied.' };
  if (s.dist > 800) return { error: 'De start ligt te ver van een pad (meer dan 800 m).' };
  if (!loop) {
    const f = nearestNode(graph, end);
    if (f.dist > 800) return { error: 'De finish ligt te ver van een pad (meer dan 800 m).' };
    if (!shortest(graph, s.id, f.id)) return { error: 'De finish is niet te bereiken zonder door een verboden gebied te lopen. Verplaats de finish of maak het verboden gebied kleiner.' };
  }
  const kLng = 1 / Math.cos(start.lat * Math.PI / 180);
  const offset = (p, meters, ang) => ({ lat: p.lat + Math.cos(ang) * meters / 111000, lng: p.lng + Math.sin(ang) * meters / 111000 * kLng });
  // Tussenpunt naar een leuke plek in de buurt trekken als die er is
  const nice = p => {
    let best = null, bd = 260;
    for (const q of graph.pois) { const d = distance(p, q); if (d < bd && q.kind.score >= 2) { bd = d; best = q; } }
    return best ? { lat: best.lat, lng: best.lng } : p;
  };
  const inBox = p => p.lat > bbox.s && p.lat < bbox.n && p.lng > bbox.w && p.lng < bbox.e;
  const candidate = (scale, ang) => {
    let via;
    if (loop) {
      // Cirkel die door de start gaat, middelpunt in richting `ang`
      const r = L / (2 * Math.PI) * scale;
      const c = offset(start, r, ang);
      via = [ang + Math.PI * 1.5, ang, ang + Math.PI / 2].map(a => offset(c, r, a + Math.PI));
    } else {
      // Omweg: twee punten opzij van de rechte lijn start-finish
      const D = distance(start, end), dirAng = Math.atan2((end.lng - start.lng) / kLng, end.lat - start.lat);
      const h = Math.sqrt(Math.max(0, (L * scale / 2) ** 2 - (D / 2) ** 2)) * 0.8;
      const side = ang > Math.PI ? -1 : 1;
      via = [1 / 3, 2 / 3].map(f => offset(offset(start, D * f, dirAng), h, dirAng + side * Math.PI / 2));
    }
    // Tussenpunten in zee of in een verboden gebied naar het dichtstbijzijnde pad trekken
    via = via.map(nice).filter(inBox).map(p => {
      const n = nearestNode(graph, p);
      return n.id != null && n.dist < 2500 ? (n.dist > 40 ? { lat: graph.nodes.get(n.id).lat, lng: graph.nodes.get(n.id).lng } : p) : null;
    }).filter(Boolean);
    let line = routeVia(graph, start, finish, via, true);
    // Lukt het niet, dan steeds een tussenpunt minder
    while ((line.error || line.length < 3) && via.length) { via = via.slice(0, -1); line = routeVia(graph, start, finish, via, true); }
    if (line.error || line.length < 3) return null;
    const len = lengthOf(line);
    // Dubbel gelopen stukken tellen
    const seen = new Set(); let dup = 0;
    for (let i = 1; i < line.length; i++) {
      const k1 = line[i - 1].join() + '|' + line[i].join(), k2 = line[i].join() + '|' + line[i - 1].join();
      if (seen.has(k1) || seen.has(k2)) dup += distance({ lat: line[i - 1][0], lng: line[i - 1][1] }, { lat: line[i][0], lng: line[i][1] });
      seen.add(k1);
    }
    const poiNear = graph.pois.filter(p => p.kind.score >= 2 && line.some((c, i) => i % 3 === 0 && distance(p, { lat: c[0], lng: c[1] }) < 80)).length;
    const score = -Math.abs(len - L) / L * 3 - dup / len * 4 + Math.min(poiNear, 12) * 0.08;
    return { line, len, via, score };
  };
  let best = null;
  const dirs = loop ? 8 : 4;
  for (let d = 0; d < dirs; d++) {
    const ang = loop ? d * Math.PI * 2 / dirs : (d % 2) * Math.PI + 0.5 + (d >> 1) * 0.3;
    let scale = loop ? 1 : 1 + (d >> 1) * 0.3;
    for (let it = 0; it < 3; it++) {
      const c = candidate(scale, ang);
      if (!c) break;
      if (!best || c.score > best.score) best = c;
      const ratio = L / c.len;
      if (Math.abs(1 - ratio) < 0.1) break;
      scale *= Math.min(1.8, Math.max(0.55, ratio));
    }
  }
  if (!best) return { error: 'Geen tocht gevonden buiten het verboden gebied. Teken de route zelf of kies een andere start.' };
  return {
    ok: true, loop, plan,
    options: [{ line: best.line, length: Math.round(best.len), side: sideOf(best.line, start, finish) }],
    via: best.via,
    minutes: Math.round(best.len / 1000 / WALK_KMH * 60 + plan.count * MIN_PER_POINT),
  };
}

function queryFor(state, start, end, via) { return overpassQuery(bboxFor(state, start, end, via)); }

function tourQuery(state, start, end, minutes) {
  const L = tourPlan(minutes).walkKm * 1000;
  const loop = !end || distance(start, end) < 300;
  const mid = loop ? start : { lat: (start.lat + end.lat) / 2, lng: (start.lng + end.lng) / 2 };
  const reach = (loop ? L / Math.PI * 0.75 : Math.max(L / 2.4, distance(start, end) / 2 + 300)) + 600;
  const dLat = reach / 111000, dLng = reach / (111000 * Math.cos(mid.lat * Math.PI / 180));
  return overpassQuery({ s: mid.lat - dLat, n: mid.lat + dLat, w: mid.lng - dLng, e: mid.lng + dLng });
}

module.exports = { preview, placePoints, lengthOf, queryFor, tour, tourQuery, tourPlan, OVERPASS };
