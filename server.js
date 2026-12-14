const express = require('express');
const http = require('http');
const path = require('path');
const crypto = require('crypto');
const { Server } = require('socket.io');
const store = require('./store');
const game = require('./game');
const routegen = require('./routegen');
const tasks = require('./tasks');

const PORT = process.env.PORT || 3000;
const ADMIN_PIN = process.env.ADMIN_PIN || 'beheer';

const app = express();
const server = http.createServer(app);
const io = new Server(server);
let db; // { droppings: [...], sessions: {} }

// Zolang de database niet bereikbaar is: een nette melding in plaats van een crash
const DOWN_PAGE = `<!doctype html><html lang="nl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="refresh" content="30"><title>Dropping</title></head>
<body style="margin:0;min-height:100vh;display:grid;place-items:center;background:#070b18;color:#e8ecff;font:17px/1.5 system-ui,sans-serif;text-align:center;padding:24px">
<div><div style="font-size:3rem">🔦</div><h1 style="margin:.2em 0">Even geduld</h1>
<p>De dropping kan de database nu niet bereiken. De pagina probeert het elke 30 seconden opnieuw.</p>
<p style="color:#8d97c4;font-size:.9em">Blijft dit zo? Kijk in het Render-dashboard of de database nog bestaat.</p></div></body></html>`;
app.use((req, res, next) => {
  if (db) return next();
  if (req.path.startsWith('/api/')) return res.status(503).json({ error: 'De database is even niet bereikbaar. Probeer het zo opnieuw.' });
  if (req.path === '/' || !path.extname(req.path)) return res.status(503).type('html').send(DOWN_PAGE);
  next();
});

const smallJson = express.json({ limit: '200kb' });
const BIG_BODY = ['/api/photo', '/api/admin/import', '/api/admin/routegen/preview', '/api/admin/routegen/tour'];
app.use((req, res, next) => (BIG_BODY.includes(req.path) ? next() : smallJson(req, res, next)));
// Altijd de nieuwste versie laten ophalen, ook op telefoons die agressief cachen.
app.use(express.static(path.join(__dirname, 'public'), { extensions: ['html'], setHeaders: res => res.setHeader('Cache-Control', 'no-cache') }));
app.use('/vendor/leaflet', express.static(path.join(__dirname, 'node_modules/leaflet/dist'), { maxAge: '7d' }));
app.use('/vendor/three', express.static(path.join(__dirname, 'node_modules/three/build'), { maxAge: '7d' }));

// ---- hulpfuncties ----

const findDropping = id => (id && db.droppings.find(d => d.id === id)) || null;
// Onderdelen (bijv. De Wilde Vaart): elk met een eigen beheerwachtwoord en eigen droppings.
const findOrg = id => (id && db.orgs.find(o => o.id === id)) || null;
const orgDroppings = orgId => db.droppings.filter(d => d.org === orgId);
const orgName = id => (findOrg(id) || {}).name || '';

// Logboek voor het hoofdaccount: wie deed wat (laatste 400 regels)
function logAct(orgId, what) {
  db.activity = db.activity || [];
  db.activity.push({ t: Date.now(), org: orgId || null, what: String(what).slice(0, 160) });
  if (db.activity.length > 400) db.activity.splice(0, db.activity.length - 400);
  const o = findOrg(orgId);
  if (o) o.lastActivity = Date.now();
}
const firstActive = () => db.droppings.find(d => d.active) || db.droppings[0];

function changed(d) {
  store.save(db);
  broadcast(d);
}

function broadcast(d) {
  io.to('admin:' + d.id).emit('admin', adminView(d));
  io.to('tv:' + d.id).emit('tv', game.tvView(d));
  io.to('score:' + d.id).emit('score', publicScore(d));
  for (const t of d.teams) io.to('team:' + t.id).emit('view', game.teamView(d, t));
}

// Na het aanmaken, hernoemen of (de)activeren van een dropping
function broadcastAll() {
  store.save(db);
  for (const d of db.droppings) broadcast(d);
  io.emit('droppings', publicDroppings());
}

// Doelgroep voor de automatische opdrachten. Zonder instelling: waterscouting voor een
// onderdeel met "vaart" in de naam, anders algemeen; de groepsnaam is de naam van het onderdeel.
function audienceOf(d) {
  const name = orgName(d.org) || '';
  const base = d.settings.audience || { age: 4, theme: /vaart|water|zee/i.test(name) ? 'water' : 'algemeen', dark: true };
  return tasks.normAudience({ ...base, name: base.name || name });
}

function adminView(d) {
  return {
    ...game.adminView(d),
    audience: audienceOf(d),
    dropping: { id: d.id, active: !!d.active },
    droppings: orgDroppings(d.org).map(x => ({ id: x.id, name: x.settings.title, active: !!x.active, teams: x.teams.length, points: x.points.length })),
    org: { id: d.org, name: orgName(d.org) },
    orgs: db.orgs.map(o => ({ id: o.id, name: o.name })),
  };
}

function publicScore(d) {
  return {
    title: d.settings.title,
    rows: game.scoreboard(d).map(({ pos, ...r }) => r),
  };
}

function publicDroppings() {
  return db.droppings.filter(d => d.active).map(d => ({
    id: d.id, name: d.settings.title, started: !!d.settings.started, org: orgName(d.org),
    teams: d.teams.map(t => ({ id: t.id, name: t.name, color: t.color })),
  }));
}

function newToken(session) {
  const token = crypto.randomBytes(18).toString('base64url');
  db.sessions[token] = { ...session, at: Date.now() };
  store.save(db);
  return token;
}

function session(req) {
  const token = (req.headers.authorization || '').replace(/^Bearer /, '');
  return token && db.sessions[token];
}

function teamAuth(req, res, next) {
  const s = session(req);
  const d = s && s.type === 'team' && findDropping(s.droppingId);
  const team = d && d.teams.find(t => t.id === s.teamId);
  if (!team) return res.status(401).json({ error: 'Log opnieuw in.' });
  req.d = d;
  req.team = team;
  next();
}

// Beheerders kiezen zelf welke dropping ze bewerken (header x-dropping).
// Hoofdaccount: role 'hoofd' (of een oude sessie zonder role) mag bij alle onderdelen.
// Onderdeel-beheerder: role 'org', alleen bij de droppings van het eigen onderdeel.
const isHoofd = s => s && s.type === 'admin' && s.role !== 'org';
function sessionOrg(s, wantOrg, wantDropping) {
  if (!isHoofd(s)) return findOrg(s.org);
  const d = findDropping(wantDropping);
  return findOrg(wantOrg) || (d && findOrg(d.org)) || db.orgs[0];
}
function droppingFor(org, wantDropping) {
  const d = findDropping(wantDropping);
  if (d && d.org === org.id) return d;
  const list = orgDroppings(org.id);
  if (list.length) return list[0];
  const n = emptyDropping('Eerste dropping', null);
  n.org = org.id;
  db.droppings.push(n);
  store.save(db);
  return n;
}
function adminAuth(req, res, next) {
  const s = session(req);
  if (!s || s.type !== 'admin') return res.status(401).json({ error: 'Alleen voor beheerders.' });
  req.org = sessionOrg(s, req.headers['x-org'], req.headers['x-dropping']);
  if (!req.org) return res.status(401).json({ error: 'Dit onderdeel bestaat niet meer. Log opnieuw in.' });
  req.hoofd = isHoofd(s);
  req.d = droppingFor(req.org, req.headers['x-dropping']);
  next();
}
function hoofdAuth(req, res, next) {
  const s = session(req);
  if (!isHoofd(s)) return res.status(403).json({ error: 'Alleen voor het hoofdaccount.' });
  next();
}

// Openbare pagina's: ?d=<id> of droppingId in de body, anders de eerste actieve.
function pickDropping(req, res, next) {
  req.d = findDropping(req.query.d || (req.body && req.body.droppingId)) || firstActive();
  next();
}

// Logische standaardpincode: team 1 = 1111, team 2 = 2222, ... team 10 = 1010
function defaultPin(d) {
  const used = new Set(d.teams.map(t => String(t.pin)));
  for (let n = 1; n < 100; n++) {
    const pin = n < 10 ? String(n).repeat(4) : String(n).repeat(2);
    if (!used.has(pin)) return pin;
  }
  return String(Math.floor(1000 + Math.random() * 9000));
}

// Hoofdletters en spaties tellen niet mee, zodat ook een teamnaam als wachtwoord werkt.
const samePin = (a, b) => String(a ?? '').replace(/\s+/g, '').toLowerCase() === String(b ?? '').replace(/\s+/g, '').toLowerCase();
const clean = (v, max = 500) => String(v ?? '').slice(0, max);
const num = (v, d) => (Number.isFinite(Number(v)) ? Number(v) : d);

app.use(['/api/teams', '/api/scoreboard', '/api/login', '/api/album'], pickDropping);

app.get('/api/droppings', (req, res) => res.json(publicDroppings()));

// ---- openbaar ----

app.get('/api/teams', (req, res) => {
  res.json({ title: req.d.settings.title, teams: req.d.teams.map(t => ({ id: t.id, name: t.name, color: t.color })) });
});

app.get('/api/scoreboard', (req, res) => res.json(publicScore(req.d)));

app.post('/api/login', (req, res) => {
  const team = req.d.teams.find(t => t.id === req.body.teamId);
  if (!team || !samePin(team.pin, req.body.pin)) return res.status(401).json({ error: 'Pincode klopt niet.' });
  logAct(req.d.org, `${team.name} logt in bij ${req.d.settings.title}`);
  res.json({ token: newToken({ type: 'team', teamId: team.id, droppingId: req.d.id }), team: { id: team.id, name: team.name }, dropping: { id: req.d.id, name: req.d.settings.title } });
});

// Beheerwachtwoord: zelf gekozen (versleuteld opgeslagen) of anders ADMIN_PIN van Render.
const hashPin = (pin, salt) => crypto.scryptSync(String(pin).trim().toLowerCase(), salt, 32).toString('hex');
const checkHash = (p, acc) => {
  if (!acc || !acc.hash) return false;
  const h = Buffer.from(hashPin(p, acc.salt), 'hex'), want = Buffer.from(acc.hash, 'hex');
  return h.length === want.length && crypto.timingSafeEqual(h, want);
};
const orgPinOk = (o, pin) => { const p = String(pin || '').trim(); return !!p && checkHash(p, o); };
const newHash = pin => { const salt = crypto.randomBytes(16).toString('hex'); return { salt, hash: hashPin(String(pin).trim(), salt) }; };
// Een wachtwoord mag maar bij één account horen, anders weet de site niet wie er inlogt.
const pinTaken = (pin, exceptOrg, exceptHoofd) => (!exceptHoofd && adminPinOk(pin)) || db.orgs.some(o => o.id !== exceptOrg && orgPinOk(o, pin));
function adminPinOk(pin) {
  const p = String(pin || '').trim();
  if (!p) return false;
  if (db.admin && db.admin.hash) {
    const h = Buffer.from(hashPin(p, db.admin.salt), 'hex'), want = Buffer.from(db.admin.hash, 'hex');
    return h.length === want.length && crypto.timingSafeEqual(h, want);
  }
  return p.toLowerCase() === ADMIN_PIN.toLowerCase();
}

// Maximaal 8 foute pogingen per 5 minuten per adres, zodat het wachtwoord niet te raden valt
const loginTries = new Map();
app.post('/api/admin/login', (req, res) => {
  const ip = req.ip, now = Date.now();
  const t = loginTries.get(ip) && loginTries.get(ip).until > now ? loginTries.get(ip) : { count: 0, until: now + 5 * 60000 };
  if (t.count >= 8) return res.status(429).json({ error: 'Te vaak geprobeerd. Wacht een paar minuten.' });
  const org = !adminPinOk(req.body.pin) && db.orgs.find(o => orgPinOk(o, req.body.pin));
  if (!org && !adminPinOk(req.body.pin)) {
    t.count++; loginTries.set(ip, t);
    return res.status(401).json({ error: 'Wachtwoord klopt niet.' });
  }
  loginTries.delete(ip);
  if (org) {
    org.lastLogin = Date.now();
    logAct(org.id, 'Beheer ingelogd' + (req.body.tv ? ' (tv)' : ''));
    return res.json({ token: newToken({ type: 'admin', role: 'org', org: org.id }), role: 'org' });
  }
  db.adminLastLogin = Date.now();
  logAct(null, 'Hoofdaccount ingelogd' + (req.body.tv ? ' (tv)' : ''));
  res.json({ token: newToken({ type: 'admin', role: 'hoofd' }), role: 'hoofd' });
});

// Eigen wachtwoord wijzigen: het hoofdaccount wijzigt het hoofdwachtwoord, een onderdeel dat van het onderdeel.
app.post('/api/admin/password', adminAuth, (req, res) => {
  const me = session(req), hoofd = isHoofd(me), org = !hoofd && findOrg(me.org);
  const ok = hoofd ? adminPinOk(req.body.current) : orgPinOk(org, req.body.current);
  if (!ok) return res.status(401).json({ error: 'Het huidige wachtwoord klopt niet.' });
  const next = String(req.body.next || '').trim();
  if (next.length < 6) return res.status(400).json({ error: 'Kies een wachtwoord van minstens 6 tekens.' });
  if (pinTaken(next, hoofd ? null : org.id, hoofd)) return res.status(400).json({ error: 'Dit wachtwoord is al van een ander account. Kies een ander.' });
  if (hoofd) db.admin = { ...newHash(next), at: Date.now() };
  else Object.assign(org, newHash(next));
  // Andere ingelogde beheerders (en tv's) van hetzelfde account moeten opnieuw inloggen
  const mine = (req.headers.authorization || '').replace(/^Bearer /, '');
  for (const [k, v] of Object.entries(db.sessions)) {
    if (v.type !== 'admin' || k === mine) continue;
    if (hoofd ? isHoofd(v) : v.org === org.id) delete db.sessions[k];
  }
  logAct(hoofd ? null : org.id, 'Beheerwachtwoord gewijzigd');
  store.save(db);
  res.json({ ok: true });
});

// ---- hoofdaccount: onderdelen en overzicht ----

function orgStats(o) {
  const ds = orgDroppings(o.id), now = Date.now();
  let online = 0, teams = 0, finished = 0, photos = 0;
  for (const d of ds) {
    teams += d.teams.length;
    photos += (d.photos || []).length;
    for (const t of d.teams) {
      const pr = d.progress && d.progress[t.id];
      if (pr && pr.pos && now - pr.pos.ts < 240000) online++;
      if (pr && pr.finishedAt) finished++;
    }
  }
  return {
    id: o.id, name: o.name, hasPassword: !!o.hash, created: o.created, lastLogin: o.lastLogin || null, lastActivity: o.lastActivity || null,
    droppings: ds.map(d => ({ id: d.id, name: d.settings.title, active: !!d.active, started: !!d.settings.started, teams: d.teams.length, points: d.points.length })),
    teams, online, finished, photos,
  };
}

app.get('/api/hoofd/overview', hoofdAuth, (req, res) => {
  const orgs = db.orgs.map(orgStats);
  res.json({
    orgs,
    totals: { orgs: orgs.length, droppings: db.droppings.length, active: db.droppings.filter(d => d.active).length, teams: orgs.reduce((a, o) => a + o.teams, 0), online: orgs.reduce((a, o) => a + o.online, 0) },
    activity: (db.activity || []).slice(-150).reverse().map(a => ({ ...a, orgName: a.org ? orgName(a.org) || '(verwijderd)' : 'Hoofdaccount' })),
  });
});

app.post('/api/hoofd/org', hoofdAuth, (req, res) => {
  const name = clean(req.body.name, 60).trim();
  if (!name) return res.status(400).json({ error: 'Geef het onderdeel een naam.' });
  const pin = String(req.body.password || '').trim();
  if (pin && pin.length < 6) return res.status(400).json({ error: 'Kies een wachtwoord van minstens 6 tekens.' });
  if (pin && pinTaken(pin)) return res.status(400).json({ error: 'Dit wachtwoord is al van een ander account. Kies een ander.' });
  const o = { id: game.id('o'), name, created: Date.now(), ...(pin ? newHash(pin) : {}) };
  db.orgs.push(o);
  const d = emptyDropping('Eerste dropping', null);
  d.org = o.id;
  db.droppings.push(d);
  logAct(o.id, 'Onderdeel aangemaakt door het hoofdaccount');
  store.save(db);
  res.json(orgStats(o));
});

app.post('/api/hoofd/org/:id', hoofdAuth, (req, res) => {
  const o = findOrg(req.params.id);
  if (!o) return res.status(404).json({ error: 'Dit onderdeel bestaat niet meer.' });
  if (req.body.name !== undefined) o.name = clean(req.body.name, 60).trim() || o.name;
  if (req.body.password !== undefined) {
    const pin = String(req.body.password || '').trim();
    if (pin.length < 6) return res.status(400).json({ error: 'Kies een wachtwoord van minstens 6 tekens.' });
    if (pinTaken(pin, o.id)) return res.status(400).json({ error: 'Dit wachtwoord is al van een ander account. Kies een ander.' });
    Object.assign(o, newHash(pin));
    for (const [k, v] of Object.entries(db.sessions)) if (v.type === 'admin' && v.role === 'org' && v.org === o.id) delete db.sessions[k];
    logAct(o.id, 'Wachtwoord ingesteld door het hoofdaccount');
  }
  store.save(db);
  io.emit('droppings', publicDroppings());
  res.json(orgStats(o));
});

app.delete('/api/hoofd/org/:id', hoofdAuth, (req, res) => {
  const o = findOrg(req.params.id);
  if (!o) return res.status(404).json({ error: 'Dit onderdeel bestaat niet meer.' });
  if (db.orgs.length <= 1) return res.status(400).json({ error: 'Het laatste onderdeel kan niet weg.' });
  const gone = new Set(orgDroppings(o.id).map(d => d.id));
  db.droppings = db.droppings.filter(d => !gone.has(d.id));
  db.orgs = db.orgs.filter(x => x !== o);
  for (const [k, v] of Object.entries(db.sessions)) if (gone.has(v.droppingId) || v.org === o.id) delete db.sessions[k];
  logAct(null, `Onderdeel "${o.name}" verwijderd (${gone.size} droppings)`);
  broadcastAll();
  res.json({ ok: true });
});

// Foutmeldingen van telefoons, alleen naar het logboek
let clientLogs = 0;
setInterval(() => { clientLogs = 0; }, 60000);
app.post('/api/clientlog', (req, res) => {
  if (clientLogs++ < 60) console.log('[telefoon]', clean(req.body.msg, 300), '|', clean(req.body.ua, 160));
  res.json({ ok: true });
});

// ---- team ----

app.get('/api/me', teamAuth, (req, res) => res.json(game.teamView(req.d, req.team)));

function teamAction(fn, finishDelay = 0) {
  return [teamAuth, (req, res) => {
    const wasDone = !!game.progressOf(req.d, req.team.id).finishedAt;
    const out = fn(req);
    if (out.error) return res.status(400).json(out);
    changed(req.d);
    setTimeout(() => finishCheck(req.d, req.team, wasDone), finishDelay);
    res.json(out);
  }];
}

// Team net binnen: het scorebord als grote pop-up op de tv
function finishCheck(d, team, wasDone) {
  if (wasDone || !game.progressOf(d, team.id).finishedAt) return;
  const rows = game.scoreboard(d).map(({ pos, ...r }) => r);
  logAct(d.org, `${team.name} is binnen bij ${d.settings.title}`);
  tvLive(d, team, { kind: 'finish', rows, rank: (rows.find(r => r.id === team.id) || {}).rank });
}

// Live meekijken op het tv-scherm: opdracht, antwoord, punten en foto's
function tvLive(d, team, ev) {
  io.to('tv:' + d.id).emit('live', { ...ev, team: { id: team.id, name: team.name, color: team.color }, ts: Date.now() });
}
const tvPoint = p => ({ name: p.name, type: p.type, question: p.question || '', options: p.type === 'keuze' ? p.options || [] : [], points: Number(p.points) || 100 });

app.post('/api/checkin', ...teamAction(req => {
  const p = game.currentPoint(req.d, req.team);
  const out = game.checkin(req.d, req.team, { lat: num(req.body.lat, null), lng: num(req.body.lng, null), acc: num(req.body.acc, 0) });
  if (out.ok && out.rank && p) tvLive(req.d, req.team, { kind: p.type === 'checkin' ? 'aangekomen' : 'opdracht', point: tvPoint(p), rank: out.rank });
  return out;
}));
app.post('/api/answer', ...teamAction(req => {
  const p = game.currentPoint(req.d, req.team);
  const value = clean(req.body.answer, 200);
  const out = game.answer(req.d, req.team, value);
  if (out.ok && p) {
    const r = game.progressOf(req.d, req.team.id).results[p.id] || {};
    const shown = p.type === 'keuze' ? (p.options || [])[Number(value)] || value : p.type === 'opdracht' ? 'Opdracht gedaan ✅' : value;
    tvLive(req.d, req.team, { kind: 'antwoord', point: tvPoint(p), answer: shown, correct: !!out.correct, out: !!out.out,
      triesLeft: out.triesLeft, points: out.correct || out.out ? r.answerPoints || 0 : null });
  }
  return out;
}));
// Codewoord bij de finish; het scorebord komt pas na 15 seconden op de tv
app.post('/api/codeword', ...teamAction(req => {
  const out = game.solveCodeword(req.d, req.team, clean(req.body.guess, 40));
  if (out.ok) tvLive(req.d, req.team, { kind: 'codewoord', word: out.word, board: out.board, guess: out.guess, whole: out.whole, points: out.points, parts: out.parts });
  return out;
}, 15000));
app.post('/api/hint', ...teamAction(req => game.useHint(req.d, req.team)));
app.post('/api/mist', ...teamAction(req => {
  const out = game.sendMist(req.d, req.team, req.body.teamId);
  if (out.ok) {
    io.to('team:' + out.target.id).emit('mist', { from: req.team.name });
    game.event(req.d, `🌫️ ${req.team.name} stuurde mist naar ${out.target.name}`, req.team.id);
  }
  return out.ok ? { ok: true } : out;
}));

// Meerdere telefoons in één team: van hun recente posities wordt één gemiddelde gemaakt,
// zodat het team als één punt op de kaart staat.
const devicePos = {}; // teamId -> { token: { lat, lng, acc, ts } }

function teamPos(teamId, token, pos) {
  const devs = devicePos[teamId] || (devicePos[teamId] = {});
  devs[token] = { ...pos, ts: Date.now() };
  for (const [k, p] of Object.entries(devs)) if (Date.now() - p.ts > 30000) delete devs[k];
  const recent = Object.values(devs);
  const avg = k => recent.reduce((s, p) => s + p[k], 0) / recent.length;
  return { lat: avg('lat'), lng: avg('lng'), acc: Math.min(...recent.map(p => p.acc)) };
}

// Spelers kunnen tijdens het testen zelf opnieuw beginnen.
app.post('/api/restart', teamAuth, (req, res) => {
  if (!req.d.settings.testMode) return res.status(400).json({ error: 'Opnieuw beginnen kan alleen in testmodus. Vraag het beheer.' });
  delete req.d.progress[req.team.id];
  for (const t of req.d.treasures) if (t.claims) delete t.claims[req.team.id];
  req.d.photos = req.d.photos.filter(p => p.teamId !== req.team.id);
  changed(req.d);
  res.json({ ok: true });
});

app.post('/api/pos', teamAuth, (req, res) => {
  const lat = num(req.body.lat, null), lng = num(req.body.lng, null);
  if (lat === null || lng === null) return res.status(400).json({ error: 'Ongeldige positie.' });
  const pos = teamPos(req.team.id, req.headers.authorization || '', { lat, lng, acc: num(req.body.acc, 0) });
  const newTreasure = game.recordPos(req.d, req.team, pos);
  if (newTreasure) changed(req.d);
  else {
    store.save(db);
    io.to('admin:' + req.d.id).emit('pos', { teamId: req.team.id, lat: pos.lat, lng: pos.lng, ts: Date.now() });
    io.to('tv:' + req.d.id).emit('pos', { teamId: req.team.id, lat: pos.lat, lng: pos.lng, ts: Date.now() });
  }
  res.json({ ok: true });
});

app.post('/api/treasure/:id', ...teamAction(req => {
  const out = game.claimTreasure(req.d, req.team, req.params.id, { lat: num(req.body.lat, null), lng: num(req.body.lng, null), acc: num(req.body.acc, 0) });
  if (out.ok) tvLive(req.d, req.team, { kind: 'schat', points: out.points, first: out.first });
  return out;
}));

app.post('/api/photo', express.json({ limit: '6mb' }), teamAuth, async (req, res) => {
  const p = game.currentPoint(req.d, req.team);
  const r = p && game.progressOf(req.d, req.team.id).results[p.id];
  if (!p || p.type !== 'foto' || !r || !r.arrivedAt) return res.status(400).json({ error: 'Hier hoort geen foto bij.' });
  const m = /^data:image\/jpeg;base64,(.+)$/.exec(String(req.body.data || ''));
  const buf = m && Buffer.from(m[1], 'base64');
  if (!buf || buf.length < 1000 || buf[0] !== 0xff || buf[1] !== 0xd8) return res.status(400).json({ error: 'Dat is geen goede foto.' });
  const photoId = crypto.randomBytes(12).toString('hex');
  try { await store.savePhoto(photoId, buf); }
  catch (e) { console.error('Foto opslaan mislukt:', e.message); return res.status(500).json({ error: 'Foto opslaan mislukt, probeer opnieuw.' }); }
  const wasDone = !!game.progressOf(req.d, req.team.id).finishedAt;
  const out = game.submitPhoto(req.d, req.team, photoId);
  if (out.error) return res.status(400).json(out);
  changed(req.d);
  setTimeout(() => finishCheck(req.d, req.team, wasDone), 1500);
  // Meteen een venster in het beheer om de foto te beoordelen
  io.to('admin:' + req.d.id).emit('newPhoto', { ...out.photo, teamName: req.team.name });
  tvLive(req.d, req.team, { kind: 'foto', photoId: out.photo.id, point: { name: out.photo.pointName }, max: out.photo.max });
  res.json({ ok: true, letter: out.letter });
});

app.get('/foto/:id', async (req, res) => {
  if (!/^[0-9a-f]{24}$/.test(req.params.id)) return res.sendStatus(404);
  const buf = await store.getPhoto(req.params.id).catch(() => null);
  if (!buf) return res.sendStatus(404);
  res.set({ 'Content-Type': 'image/jpeg', 'Cache-Control': 'public, max-age=604800' }).send(buf);
});

app.get('/api/album', (req, res) => {
  res.json({ title: req.d.settings.title, photos: req.d.photos.filter(p => p.status === 'goed').map(p => ({ ...p, team: req.d.teams.find(t => t.id === p.teamId) || null })) });
});

// ---- beheer ----

// Locaties zoeken via OpenStreetMap (Nominatim), met voorkeur voor de buurt van Lunteren.
const searchCache = new Map();
let lastSearch = 0;
app.get('/api/admin/zoek', adminAuth, async (req, res) => {
  const q = clean(req.query.q, 120).trim();
  if (q.length < 2) return res.json([]);
  if (searchCache.has(q)) return res.json(searchCache.get(q));
  // Nominatim staat maximaal 1 verzoek per seconde toe
  const wait = lastSearch + 1100 - Date.now();
  if (wait > 0) await new Promise(r => setTimeout(r, wait));
  lastSearch = Date.now();
  try {
    const url = 'https://nominatim.openstreetmap.org/search?' + new URLSearchParams({
      q, format: 'jsonv2', limit: '7', countrycodes: 'nl', 'accept-language': 'nl',
    });
    const r = await fetch(url, { headers: { 'User-Agent': 'dropping-familieweekend/1.0 (https://dropping.onrender.com)' } });
    if (!r.ok) throw new Error('status ' + r.status);
    const out = (await r.json()).map(x => ({ name: x.display_name, lat: Number(x.lat), lng: Number(x.lon), type: x.type }));
    searchCache.set(q, out);
    res.json(out);
  } catch (e) {
    console.error('Zoeken mislukt:', e.message);
    res.status(502).json({ error: 'Zoeken lukt nu even niet.' });
  }
});

// Een gebied (wijk, centrum, park, strand) opzoeken met zijn omtrek, om als verboden zone te gebruiken.
const areaCache = new Map();
async function searchArea(q) {
  if (areaCache.has(q)) return areaCache.get(q);
  const wait = lastSearch + 1100 - Date.now();
  if (wait > 0) await new Promise(r => setTimeout(r, wait));
  lastSearch = Date.now();
  {
    const url = 'https://nominatim.openstreetmap.org/search?' + new URLSearchParams({
      q, format: 'jsonv2', limit: '8', countrycodes: 'nl', 'accept-language': 'nl', polygon_geojson: '1', polygon_threshold: '0.0002',
    });
    const r = await fetch(url, { headers: { 'User-Agent': 'dropping-familieweekend/1.0 (https://dropping.onrender.com)' } });
    if (!r.ok) throw new Error('status ' + r.status);
    const ring = g => {
      if (!g) return null;
      const rings = g.type === 'Polygon' ? [g.coordinates[0]] : g.type === 'MultiPolygon' ? g.coordinates.map(p => p[0]) : [];
      const best = rings.sort((a, b) => b.length - a.length)[0];
      return best && best.length >= 4 ? best.slice(0, -1).map(([lng, lat]) => [Number(lat.toFixed(6)), Number(lng.toFixed(6))]) : null;
    };
    const out = (await r.json()).map(x => ({ name: x.display_name, kind: x.type, polygon: ring(x.geojson) }))
      .filter(x => x.polygon && x.polygon.length <= 400);
    areaCache.set(q, out);
    return out;
  }
}

app.get('/api/admin/gebied', adminAuth, async (req, res) => {
  const q = clean(req.query.q, 120).trim();
  if (q.length < 2) return res.json([]);
  try {
    res.json(await searchArea(q));
  } catch (e) {
    console.error('Gebied zoeken mislukt:', e.message);
    res.status(502).json({ error: 'Zoeken lukt nu even niet.' });
  }
});

app.get('/api/admin/state', adminAuth, (req, res) => res.json({ ...adminView(req.d), role: req.hoofd ? 'hoofd' : 'org' }));

const POINT_TYPES = ['checkin', 'vraag', 'keuze', 'opdracht', 'foto'];
const ZONE_ERROR = { error: 'Dit ligt in een verboden gebied. Kies een plek erbuiten.' };

app.post('/api/admin/point', adminAuth, (req, res) => {
  const b = req.body;
  const lat = num(b.lat, null), lng = num(b.lng, null);
  if (lat === null || lng === null) return res.status(400).json({ error: 'Positie ontbreekt.' });
  if (game.inZone(req.d, lat, lng)) return res.status(400).json(ZONE_ERROR);
  const point = {
    id: b.id && req.d.points.some(p => p.id === b.id) ? b.id : game.id('p'),
    name: clean(b.name, 80) || 'Nieuw punt',
    lat, lng,
    radius: Math.min(Math.max(num(b.radius, req.d.settings.radius), 5), 500),
    type: POINT_TYPES.includes(b.type) ? b.type : 'checkin',
    intro: clean(b.intro), question: clean(b.question), answers: clean(b.answers, 300),
    options: Array.isArray(b.options) ? b.options.map(o => clean(o, 120)).filter(Boolean).slice(0, 6) : [],
    correct: num(b.correct, 0), hint: clean(b.hint, 300),
    points: Math.min(Math.max(num(b.points, 100), 0), 1000),
    letter: clean(b.letter, 3), kompas: !!b.kompas,
  };
  const i = req.d.points.findIndex(p => p.id === point.id);
  if (i >= 0) req.d.points[i] = point;
  // Een nieuw punt komt voor de finish, zodat de finish de laatste blijft
  else if (req.d.settings.lastIsFinish && req.d.points.length >= 2) req.d.points.splice(req.d.points.length - 1, 0, point);
  else req.d.points.push(point);
  changed(req.d);
  res.json(point);
});

app.delete('/api/admin/point/:id', adminAuth, (req, res) => {
  req.d.points = req.d.points.filter(p => p.id !== req.params.id);
  changed(req.d);
  res.json({ ok: true });
});

app.post('/api/admin/order', adminAuth, (req, res) => {
  const ids = Array.isArray(req.body.ids) ? req.body.ids : [];
  const byId = new Map(req.d.points.map(p => [p.id, p]));
  const ordered = ids.map(i => byId.get(i)).filter(Boolean);
  req.d.points = [...ordered, ...req.d.points.filter(p => !ids.includes(p.id))];
  changed(req.d);
  res.json({ ok: true });
});

app.post('/api/admin/treasure', adminAuth, (req, res) => {
  const b = req.body;
  const lat = num(b.lat, null), lng = num(b.lng, null);
  if (lat === null || lng === null) return res.status(400).json({ error: 'Positie ontbreekt.' });
  if (game.inZone(req.d, lat, lng)) return res.status(400).json(ZONE_ERROR);
  const old = req.d.treasures.find(t => t.id === b.id);
  const t = { id: old ? old.id : game.id('s'), name: clean(b.name, 60) || 'Schat', lat, lng,
    points: Math.min(Math.max(num(b.points, 50), 0), 1000), claims: old ? old.claims : {} };
  if (old) Object.assign(old, t); else req.d.treasures.push(t);
  changed(req.d);
  res.json(t);
});

app.delete('/api/admin/treasure/:id', adminAuth, (req, res) => {
  req.d.treasures = req.d.treasures.filter(t => t.id !== req.params.id);
  changed(req.d);
  res.json({ ok: true });
});

app.post('/api/admin/scatter', adminAuth, (req, res) => {
  const out = game.scatterTreasures(req.d, Math.min(Math.max(Math.floor(num(req.body.count, 5)), 1), 30), Math.min(Math.max(num(req.body.points, 50), 0), 1000));
  if (out.error) return res.status(400).json(out);
  changed(req.d);
  res.json(out);
});

app.post('/api/admin/path', adminAuth, (req, res) => {
  const b = req.body;
  const line = (Array.isArray(b.line) ? b.line : [])
    .map(c => [num(c[0], null), num(c[1], null)]).filter(c => c[0] !== null && c[1] !== null);
  if (line.length < 2) return res.status(400).json({ error: 'Een route heeft minstens 2 punten nodig.' });
  const path_ = { id: b.id && req.d.paths.some(p => p.id === b.id) ? b.id : game.id('r'), name: clean(b.name, 80) || 'Looproute', line };
  const via = viaList(b.via);
  if (via.length) path_.via = via;
  const i = req.d.paths.findIndex(p => p.id === path_.id);
  if (i >= 0) req.d.paths[i] = path_; else req.d.paths.push(path_);
  changed(req.d);
  res.json(path_);
});

app.delete('/api/admin/path/:id', adminAuth, (req, res) => {
  req.d.paths = req.d.paths.filter(p => p.id !== req.params.id);
  changed(req.d);
  res.json({ ok: true });
});

// ---- automatische route ----

const latlng = p => (p && Number.isFinite(Number(p.lat)) && Number.isFinite(Number(p.lng)) ? { lat: Number(p.lat), lng: Number(p.lng) } : null);

const viaList = list => (Array.isArray(list) ? list : []).map(v => { const p = latlng(v); return p && { ...p, free: !!v.free }; }).filter(Boolean).slice(0, 40);

app.post('/api/admin/routegen/preview', express.json({ limit: '25mb' }), adminAuth, async (req, res) => {
  const start = latlng(req.body.start), end = latlng(req.body.end);
  if (!start || !end) return res.status(400).json({ error: 'Kies een start en een finish.' });
  const via = viaList(req.body.via);
  try {
    const out = await routegen.preview(req.d, start, end, req.body.osm, via);
    if (out.error) return res.status(400).json(out);
    res.json(out);
  } catch (e) {
    console.error('Route maken mislukt:', e.message);
    // De browser kan het daarna zelf proberen: geef de vraag en de servers mee.
    res.status(502).json({
      error: 'De kaartgegevens van OpenStreetMap zijn nu niet bereikbaar. Probeer het over een minuut opnieuw, of teken de route zelf.',
      overpass: { query: routegen.queryFor(req.d, start, end, via), urls: routegen.OVERPASS },
    });
  }
});

// Hele tocht van een bepaalde duur vanaf de start (rondje, of naar de finish met een omweg)
app.post('/api/admin/routegen/tour', express.json({ limit: '25mb' }), adminAuth, async (req, res) => {
  const start = latlng(req.body.start), end = latlng(req.body.end);
  if (!start) return res.status(400).json({ error: 'Kies eerst een start.' });
  const minutes = Math.min(Math.max(num(req.body.minutes, 120), 30), 300);
  try {
    const out = await routegen.tour(req.d, start, end, minutes, req.body.osm);
    if (out.error) {
      console.log(`Tocht lukt niet voor "${req.d.settings.title}": ${out.error} (start ${start.lat.toFixed(4)},${start.lng.toFixed(4)}, finish ${end ? end.lat.toFixed(4) + ',' + end.lng.toFixed(4) : 'rondje'}, zones: ${req.d.zones.map(z => z.name).join('; ') || 'geen'})`);
      return res.status(400).json(out);
    }
    res.json(out);
  } catch (e) {
    if (e.user) return res.status(400).json({ error: e.user });
    console.error('Tocht maken mislukt:', e.message);
    res.status(502).json({
      error: 'De kaartgegevens van OpenStreetMap zijn nu niet bereikbaar. Probeer het over een minuut opnieuw.',
      overpass: { query: routegen.tourQuery(req.d, start, end, minutes), urls: routegen.OVERPASS },
    });
  }
});

function applyRoute(d, body) {
  const line = (Array.isArray(body.line) ? body.line : [])
    .map(c => [num(c[0], null), num(c[1], null)]).filter(c => c[0] !== null && c[1] !== null);
  if (line.length < 2) return { error: 'Geen route ontvangen.' };
  const count = Math.min(Math.max(Math.floor(num(body.count, 6)), 0), 20);
  const side = body.side === 'rechtsom' ? 'rechtsom' : 'linksom';
  const { points, total } = routegen.placePoints(d, line, count);
  const mk = (p, extra = {}) => ({
    id: game.id('p'), name: clean(p.name, 80), lat: p.lat, lng: p.lng, radius: d.settings.radius, type: 'checkin',
    intro: p.intro || '', question: '', answers: '', options: [], correct: 0, hint: '', points: 50, letter: '', kompas: false, ...extra,
  });
  let mid = points.filter(p => !game.inZone(d, p.lat, p.lng)).map(p => mk(p));
  if (body.fill) {
    // Opdrachten alvast invullen, passend bij de plek, met af en toe een foto-opdracht
    if (body.audience) d.settings.audience = tasks.normAudience(body.audience);
    const audience = audienceOf(d);
    const filled = tasks.fillTasks(points.filter(p => !game.inZone(d, p.lat, p.lng)), { photoEvery: Math.max(0, Math.floor(num(body.photoEvery, 3))), audience });
    mid = filled.map(p => mk(p, { type: p.type, question: p.question, answers: p.answers, hint: p.hint, options: p.options, correct: p.correct, points: p.points }));
    if (!d.settings.codeword) d.settings.codeword = tasks.wordFor(mid.length, audience);
    const word = d.settings.codeword;
    // Letters van het codewoord verdelen over de punten
    for (let i = 0; i < word.length && i < mid.length; i++) mid[Math.floor(i * mid.length / word.length)].letter = word[i];
  }
  if (body.replaceMid && !body.replace && d.points.length >= 2) {
    const first = d.points[0], last = d.points[d.points.length - 1];
    d.points = d.settings.lastIsFinish ? [first, ...mid, last] : [first, ...mid];
  } else if (body.replace) {
    const [sLat, sLng] = line[0], [eLat, eLng] = line[line.length - 1];
    d.points = [
      mk({ name: 'Start', lat: sLat, lng: sLng, intro: 'Welkom bij de dropping! Check hier in om te beginnen.' }),
      ...mid,
      mk({ name: 'Finish', lat: eLat, lng: eLng, intro: 'De laatste etappe, naar huis!' }, { points: 100 }),
    ];
  } else if (d.settings.lastIsFinish && d.points.length) {
    d.points.splice(d.points.length - 1, 0, ...mid);
  } else {
    d.points.push(...mid);
  }
  const via = viaList(body.via);
  d.paths.push({ id: game.id('r'), name: `Automatische route ${side} (${(total / 1000).toFixed(1).replace('.', ',')} km)`, line, ...(via.length ? { via } : {}) });
  changed(d);
  if (body.fill) logAct(d.org, `${d.settings.title}: tocht gemaakt (${(total / 1000).toFixed(1)} km, ${mid.length} punten)`);
  return { ok: true, added: mid.length, poi: points.filter(p => p.poi).length, total };
}

app.post('/api/admin/routegen/apply', adminAuth, (req, res) => {
  const out = applyRoute(req.d, req.body);
  if (out.error) return res.status(400).json(out);
  res.json(out);
});

app.post('/api/admin/photo/:id', adminAuth, (req, res) => {
  const out = game.judgePhoto(req.d, req.params.id, !!req.body.approve, req.body.points === undefined ? undefined : num(req.body.points, 0));
  if (out.error) return res.status(400).json(out);
  changed(req.d);
  io.to('team:' + out.teamId).emit('photoJudged', out);
  const team = req.d.teams.find(t => t.id === out.teamId);
  if (team) tvLive(req.d, team, { kind: 'fotoBeoordeeld', photoId: req.params.id, point: { name: out.pointName }, approve: out.approve, points: out.points, max: out.max });
  res.json(out);
});

app.post('/api/admin/team', adminAuth, (req, res) => {
  const b = req.body;
  const team = {
    id: b.id && req.d.teams.some(t => t.id === b.id) ? b.id : game.id('t'),
    name: clean(b.name, 40) || 'Team',
    pin: clean(b.pin, 40).trim() || req.d.teams.find(t => t.id === b.id)?.pin || defaultPin(req.d),
    color: /^#[0-9a-f]{6}$/i.test(b.color) ? b.color : '#4dd2ff',
    offset: Math.max(0, Math.floor(num(b.offset, 0))),
  };
  const i = req.d.teams.findIndex(t => t.id === team.id);
  if (i >= 0) req.d.teams[i] = team; else req.d.teams.push(team);
  changed(req.d);
  res.json(team);
});

app.delete('/api/admin/team/:id', adminAuth, (req, res) => {
  req.d.teams = req.d.teams.filter(t => t.id !== req.params.id);
  delete req.d.progress[req.params.id];
  for (const [k, s] of Object.entries(db.sessions)) if (s.teamId === req.params.id) delete db.sessions[k];
  changed(req.d);
  res.json({ ok: true });
});

app.post('/api/admin/zone', adminAuth, (req, res) => {
  const b = req.body;
  const polygon = (Array.isArray(b.polygon) ? b.polygon : [])
    .map(c => [num(c[0], null), num(c[1], null)]).filter(c => c[0] !== null && c[1] !== null);
  if (polygon.length < 3) return res.status(400).json({ error: 'Een zone heeft minstens 3 hoeken nodig.' });
  const zone = { id: b.id && req.d.zones.some(z => z.id === b.id) ? b.id : game.id('z'), name: clean(b.name, 80) || 'Verboden gebied', polygon };
  const i = req.d.zones.findIndex(z => z.id === zone.id);
  if (i >= 0) req.d.zones[i] = zone; else req.d.zones.push(zone);
  changed(req.d);
  res.json(zone);
});

app.delete('/api/admin/zone/:id', adminAuth, (req, res) => {
  req.d.zones = req.d.zones.filter(z => z.id !== req.params.id);
  changed(req.d);
  res.json({ ok: true });
});

app.get('/api/admin/idea', adminAuth, (req, res) => {
  const type = POINT_TYPES.includes(req.query.type) && req.query.type !== 'checkin' ? req.query.type : 'vraag';
  const idea = tasks.ideaFor(type, audienceOf(req.d), req.d.points.map(p => p.question));
  if (!idea) return res.status(404).json({ error: 'Geen idee gevonden voor deze doelgroep.' });
  res.json(idea);
});

app.post('/api/admin/settings', adminAuth, (req, res) => {
  const b = req.body, s = req.d.settings;
  if (b.title !== undefined) s.title = clean(b.title, 80);
  if (b.radius !== undefined) s.radius = Math.min(Math.max(num(b.radius, 30), 5), 500);
  if (b.hintCost !== undefined) s.hintCost = Math.max(0, num(b.hintCost, 20));
  if (b.testMode !== undefined) s.testMode = !!b.testMode;
  if (b.started !== undefined && !!b.started !== !!s.started) logAct(req.d.org, `${s.title}: spel ${b.started ? 'gestart' : 'gestopt'}`);
  if (b.started !== undefined) s.started = !!b.started;
  if (b.lastIsFinish !== undefined) s.lastIsFinish = !!b.lastIsFinish;
  if (b.treasureReveal !== undefined) s.treasureReveal = Math.min(Math.max(num(b.treasureReveal, 100), 20), 1000);
  if (b.showPath !== undefined) s.showPath = !!b.showPath;
  if (b.showMap !== undefined) s.showMap = !!b.showMap;
  if (b.codeword !== undefined) s.codeword = clean(b.codeword, 30).toUpperCase().replace(/[^A-Z]/g, '');
  if (b.audience !== undefined) s.audience = tasks.normAudience(b.audience);
  changed(req.d);
  res.json(s);
});

// Zet een team een punt verder (bijvoorbeeld als een punt onbereikbaar blijkt).
app.post('/api/admin/skip/:teamId', adminAuth, (req, res) => {
  const team = req.d.teams.find(t => t.id === req.params.teamId);
  const p = team && game.currentPoint(req.d, team);
  if (!p) return res.status(400).json({ error: 'Niets om over te slaan.' });
  const pr = game.progressOf(req.d, team.id);
  pr.results[p.id] = { ...(pr.results[p.id] || {}), arrivedAt: pr.results[p.id]?.arrivedAt || Date.now(), done: true, correct: false, doneAt: Date.now(), answerPoints: 0, skipped: true };
  if (!game.currentPoint(req.d, team)) pr.finishedAt = Date.now();
  changed(req.d);
  res.json({ ok: true });
});

app.post('/api/admin/reset', adminAuth, (req, res) => {
  const teamId = req.body.teamId;
  if (teamId) {
    delete req.d.progress[teamId];
    for (const t of req.d.treasures) if (t.claims) delete t.claims[teamId];
    req.d.photos = req.d.photos.filter(p => p.teamId !== teamId);
  } else {
    req.d.progress = {};
    for (const t of req.d.treasures) t.claims = {};
    req.d.photos = [];
    req.d.events = [];
  }
  changed(req.d);
  res.json({ ok: true });
});

// ---- back-up: route, punten, zones, teams en schatten als bestand ----

app.get('/api/admin/export', adminAuth, (req, res) => {
  const d = req.d;
  const dropping = JSON.parse(JSON.stringify({ settings: d.settings, points: d.points, zones: d.zones, paths: d.paths, teams: d.teams, treasures: d.treasures }));
  for (const t of dropping.treasures) t.claims = {};
  const name = (d.settings.title || 'dropping').replace(/[^a-z0-9]+/gi, '-').toLowerCase();
  res.attachment(`${name}-${new Date().toISOString().slice(0, 10)}.json`);
  res.json({ app: 'dropping', version: 1, exportedAt: new Date().toISOString(), dropping });
});

app.post('/api/admin/import', express.json({ limit: '5mb' }), adminAuth, (req, res) => {
  const src = req.body && req.body.dropping;
  const arr = k => Array.isArray(src && src[k]);
  if (!src || !src.settings || !['points', 'zones', 'paths', 'teams', 'treasures'].every(arr)) {
    return res.status(400).json({ error: 'Dit is geen back-up van de dropping.' });
  }
  const d = game.migrate({ ...JSON.parse(JSON.stringify(src)), id: game.id('d'), active: false, progress: {}, photos: [], events: [] });
  delete d.sessions;
  d.settings.title = clean(d.settings.title || 'Dropping', 60) + ' (teruggezet)';
  d.settings.started = false;
  for (const t of d.teams) t.id = game.id('t');
  for (const t of d.treasures) t.claims = {};
  d.org = req.org.id;
  db.droppings.push(d);
  logAct(d.org, `Back-up teruggezet: ${d.settings.title}`);
  broadcastAll();
  res.json({ id: d.id, points: d.points.length, teams: d.teams.length });
});

// ---- droppings beheren ----

const TEAM_COLORS = ['#ff7a3d', '#4dd2ff', '#3ee08f', '#b06bff', '#ffc44d', '#ff5470'];

function emptyDropping(name, from) {
  const d = game.seed();
  d.id = game.id('d');
  d.active = false;
  d.settings.title = name;
  d.points = [];
  d.treasures = [];
  d.paths = [];
  d.zones = from ? JSON.parse(JSON.stringify(from.zones)) : [];
  d.teams = [];
  d.teams.push({ id: game.id('t'), name: 'Team 1', pin: defaultPin(d), color: TEAM_COLORS[0], offset: 0 });
  delete d.sessions;
  return d;
}

app.post('/api/admin/dropping', adminAuth, (req, res) => {
  const name = clean(req.body.name, 80).trim() || 'Nieuwe dropping';
  const from0 = findDropping(req.body.copyFrom);
  const from = from0 && from0.org === req.org.id ? from0 : null;
  let d;
  if (from) {
    // Kopie: route, zones, teams en schatten mee, maar zonder voortgang
    d = JSON.parse(JSON.stringify({ settings: from.settings, points: from.points, zones: from.zones, paths: from.paths, teams: from.teams, treasures: from.treasures }));
    d = game.migrate({ ...d, id: game.id('d'), active: false, progress: {}, photos: [], events: [] });
    delete d.sessions;
    d.settings.title = name;
    d.settings.started = false;
    for (const t of d.teams) t.id = game.id('t');
    for (const t of d.treasures) t.claims = {};
  } else {
    d = emptyDropping(name, orgDroppings(req.org.id)[0]);
  }
  d.org = req.org.id;
  db.droppings.push(d);
  logAct(d.org, `${from ? 'Kopie gemaakt' : 'Nieuwe dropping'}: ${name}`);
  broadcastAll();
  res.json({ id: d.id });
});

app.post('/api/admin/dropping/:id', adminAuth, (req, res) => {
  const d = findDropping(req.params.id);
  if (!d || d.org !== req.org.id) return res.status(404).json({ error: 'Deze dropping bestaat niet meer.' });
  if (req.body.name !== undefined) d.settings.title = clean(req.body.name, 80).trim() || d.settings.title;
  if (req.body.active !== undefined) d.active = !!req.body.active;
  broadcastAll();
  res.json({ ok: true });
});

app.delete('/api/admin/dropping/:id', adminAuth, (req, res) => {
  if (orgDroppings(req.org.id).length <= 1) return res.status(400).json({ error: 'De laatste dropping kan niet weg. Maak eerst een nieuwe aan.' });
  const d = findDropping(req.params.id);
  if (!d || d.org !== req.org.id) return res.status(404).json({ error: 'Deze dropping bestaat niet meer.' });
  db.droppings = db.droppings.filter(x => x !== d);
  for (const [k, s] of Object.entries(db.sessions)) if (s.droppingId === d.id) delete db.sessions[k];
  logAct(d.org, `Dropping verwijderd: ${d.settings.title}`);
  broadcastAll();
  res.json({ ok: true });
});

// ---- live verbindingen ----

io.on('connection', socket => {
  if (!db) return socket.disconnect(true);
  const auth = socket.handshake.auth || {};
  const s = auth.token && db.sessions[auth.token];
  let d = findDropping(auth.dropping) || firstActive();
  if (s && s.type === 'admin') {
    const org = sessionOrg(s, auth.org, auth.dropping);
    if (!org) return socket.disconnect(true);
    d = droppingFor(org, auth.dropping);
  }
  if (s && s.type === 'admin' && auth.tv) {
    socket.join('tv:' + d.id);
    socket.emit('tv', game.tvView(d));
  } else if (s && s.type === 'admin') {
    socket.join('admin:' + d.id);
    socket.emit('admin', adminView(d));
  } else if (s && s.type === 'team' && findDropping(s.droppingId)?.teams.some(t => t.id === s.teamId)) {
    d = findDropping(s.droppingId);
    socket.join('team:' + s.teamId);
    socket.emit('view', game.teamView(d, d.teams.find(t => t.id === s.teamId)));
  }
  socket.join('score:' + d.id);
  socket.emit('score', publicScore(d));
});

// Ververs elke 30 s zodat aflopende mist en tijden bijgewerkt worden.
setInterval(() => db && db.droppings.forEach(broadcast), 30000);

// Oude opslag (één spel) omzetten naar een lijst droppings.
// Alles van voor de onderdelen hoort bij De Wilde Vaart.
function migrateOrgs(db) {
  db.orgs = Array.isArray(db.orgs) ? db.orgs : [];
  db.activity = Array.isArray(db.activity) ? db.activity : [];
  if (!db.orgs.length) {
    db.orgs.push({ id: game.id('o'), name: 'De Wilde Vaart', created: Date.now() });
    console.log('Onderdeel De Wilde Vaart aangemaakt voor de bestaande droppings');
  }
  for (const d of db.droppings) if (!findOrgIn(db, d.org)) d.org = db.orgs[0].id;
  return db;
}
const findOrgIn = (db, id) => db.orgs.find(o => o.id === id);

function migrateDb(raw) {
  return migrateOrgs(migrateDbOld(raw));
}
function migrateDbOld(raw) {
  if (raw && Array.isArray(raw.droppings)) {
    raw.sessions = raw.sessions || {};
    raw.droppings = raw.droppings.map(d => { const m = game.migrate(d); delete m.sessions; return m; });
    return raw;
  }
  const old = game.migrate(raw || game.seed());
  const { sessions, ...d } = old;
  d.id = game.id('d');
  d.active = true;
  if (d.settings.title === 'Dropping Familieweekend') d.settings.title = 'Familieweekend 2026';
  // Logische pincodes: team 1 = 1111, team 2 = 2222, ...
  const pins = d.teams.map(t => t.pin);
  d.teams.forEach(t => { t.pin = null; });
  d.teams.forEach(t => { t.pin = defaultPin(d); });
  // Sessies blijven geldig, maar weten nu bij welke dropping ze horen
  for (const s of Object.values(sessions)) if (s.type === 'team') s.droppingId = d.id;
  console.log('Opslag omgezet naar meerdere droppings; pincodes', pins.join(','), '->', d.teams.map(t => t.pin).join(','));
  return { droppings: [d], sessions };
}

// Opstarten: lukt de database niet, dan blijft de site draaien met een melding en probeert hij het opnieuw.
async function boot() {
  try {
    db = migrateDb(await store.init());
    store.save(db);
    console.log(`Opslag geladen (${store.usesDatabase() ? 'Postgres' : 'bestand'})`);
    setTimeout(autoWildeVaart, 15000);
  } catch (e) {
    console.error('Database niet bereikbaar, opnieuw over 30 seconden:', e.message);
    setTimeout(boot, 30000);
  }
}
// Eenmalig: voor De Wilde Vaart een tocht van 2 uur programmeren tussen hun eigen start en finish
// (Scheveningen), met Den Haag centrum (uitgaansgebied) als verboden gebied. De oude punten en
// routes worden bewaard in d.backup, zodat het terug te zetten is.
const AUTO_TOUR = 'wildevaart-tocht-2';
async function autoWildeVaart(tries = 0) {
  try {
    db.autoDone = db.autoDone || {};
    if (db.autoDone[AUTO_TOUR]) return;
    // Niet eindeloos opnieuw proberen (bijv. als de server er steeds bij vastloopt)
    const triesKey = AUTO_TOUR + '-pogingen';
    if ((db.autoDone[triesKey] || 0) >= 4) return console.log('Auto-tocht: na 4 pogingen gestopt');
    db.autoDone[triesKey] = (db.autoDone[triesKey] || 0) + 1; store.save(db);
    const org = db.orgs.find(o => /wilde\s*vaart/i.test(o.name));
    if (!org) return console.log('Auto-tocht: geen onderdeel De Wilde Vaart');
    const near = p => p && p.lat > 51.95 && p.lat < 52.2 && p.lng > 4.1 && p.lng < 4.45;
    const list = db.droppings.filter(d => d.org === org.id && d.points.length >= 2 && near(d.points[0]));
    if (!list.length) {
      db.autoDone[triesKey]--; store.save(db);
      console.log('Auto-tocht: geen dropping van De Wilde Vaart met start bij Den Haag/Scheveningen. Droppings:');
      for (const x of db.droppings) {
        const a = x.points[0], z = x.points[x.points.length - 1];
        console.log(`  - "${x.settings.title}" (${orgName(x.org)}${x.active ? ', actief' : ''}): ${x.points.length} punten, ${x.paths.length} routes, ${x.zones.length} zones, start ${a ? a.lat.toFixed(5) + ',' + a.lng.toFixed(5) + ' ' + a.name : '-'}, eind ${z ? z.lat.toFixed(5) + ',' + z.lng.toFixed(5) + ' ' + z.name : '-'}`);
      }
      return;
    }
    // De meest recent gebruikte (anders de eerste) dropping met een start daar
    const d = list.find(x => x.active) || list[list.length - 1];
    const start = { lat: d.points[0].lat, lng: d.points[0].lng };
    const lastP = d.points[d.points.length - 1];
    const end = d.settings.lastIsFinish ? { lat: lastP.lat, lng: lastP.lng } : null;
    console.log(`Auto-tocht voor "${d.settings.title}" vanaf ${start.lat.toFixed(4)},${start.lng.toFixed(4)} naar ${end ? end.lat.toFixed(4) + ',' + end.lng.toFixed(4) : 'start (rondje)'}, ${d.points.length} punten, zones: ${d.zones.map(z => z.name + ' (' + z.polygon.length + ')').join('; ') || 'geen'}`);
    // Verboden gebied: Den Haag centrum met het uitgaansgebied
    if (!d.zones.some(z => /centrum/i.test(z.name))) {
      const area = (await searchArea('Centrum, Den Haag')).find(a => /Centrum/.test(a.name));
      if (!area) throw new Error('gebied Centrum, Den Haag niet gevonden');
      d.zones.push({ id: game.id('z'), name: 'Den Haag centrum (uitgaansgebied, verboden)', polygon: area.polygon });
    }
    const r = await routegen.tour(d, start, end, 120);
    if (r.error) throw new Error(r.error);
    d.backup = { at: Date.now(), reason: 'voor de automatische tocht', points: JSON.parse(JSON.stringify(d.points)), paths: JSON.parse(JSON.stringify(d.paths)) };
    d.paths = [];
    const o = r.options[0];
    const out = applyRoute(d, { line: o.line, via: r.via, side: o.side, count: r.plan.count, replaceMid: true, fill: true, photoEvery: 3 });
    if (out.error) throw new Error(out.error);
    db.autoDone[AUTO_TOUR] = { at: Date.now(), dropping: d.id, km: out.total / 1000, minutes: r.minutes, points: out.added };
    changed(d);
    logAct(org.id, `${d.settings.title}: tocht van 2 uur automatisch geprogrammeerd (${(out.total / 1000).toFixed(1)} km, ${out.added} punten, Den Haag centrum verboden)`);
    console.log(`Auto-tocht klaar: ${(out.total / 1000).toFixed(1)} km, ~${r.minutes} min, ${out.added} punten`);
  } catch (e) {
    console.error('Auto-tocht mislukt:', e.message);
    if (tries < 3) setTimeout(() => autoWildeVaart(tries + 1), 120000);
  }
}

server.listen(PORT, () => console.log(`Dropping draait op poort ${PORT}`));
boot();

for (const sig of ['SIGTERM', 'SIGINT']) {
  process.on(sig, async () => { await store.flush(); process.exit(0); });
}
