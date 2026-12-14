(() => {
  const $ = id => document.getElementById(id);
  const esc = App.esc;
  const info = Uitleg.info;
  const api = (path, body, method) => App.api(path, body, 'adminToken', method);
  const TYPES = { checkin: 'Alleen inchecken', vraag: 'Open vraag', keuze: 'Meerkeuze', opdracht: 'Opdracht (gedaan-knop)', foto: 'Foto-opdracht' };

  const mapReadyFns = [];
  const map_ready = f => (map ? f() : mapReadyFns.push(f));
  let state = null, tab = 'stappen', selected = null, mode = null, draft = [], map, socket;
  const layers = {};

  // Iets veranderd maar nog niet opgeslagen? Dan tekent een update van de server het tabblad niet opnieuw.
  // Een klik op een knop in het tabblad (opslaan, annuleren, verwijderen) of een ander tabblad maakt het weer vrij.
  let dirty = false;
  const isTyping = () => { const a = document.activeElement; return a && $('tab').contains(a) && /INPUT|TEXTAREA|SELECT/.test(a.tagName); };

  // ---- inloggen ----
  async function start() {
    try { state = await api('/api/admin/state'); }
    catch {
      App.store.set('adminToken', null);
      $('login').style.display = 'flex';
      $('adminPin').focus();
      return;
    }
    App.store.set('adminDropping', state.dropping.id);
    App.store.set('adminOrg', state.org.id);
    if (state.role === 'hoofd') { $('hoofdTab').hidden = false; $('tabs').classList.add('six'); }
    $('login').style.display = 'none';
    $('admin').style.display = 'grid';
    initMap();
    socket = io({ auth: { token: App.store.get('adminToken'), dropping: state.dropping.id, org: state.org.id } });
    socket.on('admin', s => { state = { ...s, role: state.role }; draw(); if (!(selected && tab === 'stappen' && step === 2) && !isTyping() && !dirty) renderTab(); });
    socket.on('newPhoto', ph => { App.buzz([80, 40, 80]); showPhotoModal(ph); });
    socket.on('pos', ({ teamId, lat, lng, ts }) => {
      const pr = state.progress[teamId] || (state.progress[teamId] = { results: {} });
      pr.pos = { lat, lng, ts };
      (pr.trail = pr.trail || []).push([lat, lng, ts]);
      drawTeams();
    });
    draw();
    renderTab();
  }
  $('adminGo').onclick = async () => {
    try {
      const { token } = await App.api('/api/admin/login', { pin: $('adminPin').value });
      App.store.set('adminToken', token);
      App.store.set('adminOrg', null); App.store.set('adminDropping', null);
      start();
    } catch (e) { App.toast(e.message, 'bad'); }
  };
  $('adminPin').onkeydown = e => { if (e.key === 'Enter') $('adminGo').click(); };
  $('logout').onclick = () => { App.store.set('adminToken', null); location.reload(); };

  // ---- kaart ----
  function initMap() {
    map = L.map('map').setView([52.06, 5.665], 14);
    const tiles = App.tileLayers();
    tiles['Kaart'].addTo(map);
    L.control.layers(tiles, null, { position: 'topright' }).addTo(map);
    layers.zones = L.layerGroup().addTo(map);
    layers.points = L.layerGroup().addTo(map);
    layers.teams = L.layerGroup().addTo(map);
    layers.draft = L.layerGroup().addTo(map);
    layers.paths = L.layerGroup().addTo(map);
    layers.gen = L.layerGroup().addTo(map);
    layers.treasures = L.layerGroup().addTo(map);
    layers.focus = L.layerGroup().addTo(map);
    map.on('click', onMapClick);
    mapReadyFns.forEach(f => f());
    if (state.points.length) map.fitBounds(L.latLngBounds(state.points.map(p => [p.lat, p.lng])).pad(0.2));
    setTimeout(() => map.invalidateSize(), 100);
  }

  function setMode(m, text) {
    mode = m;
    $('banner').style.display = m ? 'block' : 'none';
    $('banner').innerHTML = text || '';
    map.getContainer().style.cursor = m ? 'crosshair' : '';
  }

  async function onMapClick(e) {
    if (e.forced) { setMode(e.forced); if (searchMarker) searchMarker.remove(); }
    if (mode === 'point') {
      setMode(null);
      try {
        const ll = snapToRoute({ lat: e.latlng.lat, lng: e.latlng.lng });
        const p = await api('/api/admin/point', { lat: ll.lat, lng: ll.lng, name: `Punt ${state.points.length + 1}`, type: 'vraag' });
        selected = p.id;
        // Zelfde plek als op de server: voor de finish (de update van de server kan al binnen zijn)
        if (!state.points.some(x => x.id === p.id)) {
          state.points.splice(state.settings.lastIsFinish && state.points.length >= 2 ? state.points.length - 1 : state.points.length, 0, p);
        }
        if (tab === 'stappen') step = 2; else tab = 'punten';
        renderTab();
        draw();
      } catch (err) { App.toast(err.message, 'bad'); }
    } else if (mode === 'treasure') {
      setMode(null);
      try {
        await api('/api/admin/treasure', { lat: e.latlng.lat, lng: e.latlng.lng, name: `Schat ${state.treasures.length + 1}`, points: 50 });
        App.toast('💎 Schat geplaatst', 'good');
      } catch (err) { App.toast(err.message, 'bad'); }
    } else if (mode === 'pickStart' || mode === 'pickEnd') {
      if (state.zones.some(z => App.inPolygon([e.latlng.lat, e.latlng.lng], z.polygon))) return App.toast('Die plek ligt in het verboden gebied. Kies een plek erbuiten.', 'bad');
      gen[mode === 'pickStart' ? 'start' : 'end'] = { lat: e.latlng.lat, lng: e.latlng.lng };
      gen.options = null;
      setMode(null);
      if (tab !== 'stappen') tab = 'route';
      renderTab();
      drawGen();
    } else if (mode === 'zone' || mode === 'path') {
      draft.push([e.latlng.lat, e.latlng.lng]);
      drawDraft();
    }
  }

  function draw() {
    renderDropSel();
    layers.zones.clearLayers();
    for (const z of state.zones) {
      L.polygon(z.polygon, { color: '#ff5470', weight: 2, fillOpacity: 0.2, dashArray: '6 6' })
        .bindTooltip(esc(z.name) + ' · tik om de vorm aan te passen')
        .on('click', () => { if (!mode) { tab = 'zones'; renderTab(); editZoneShape(z); } })
        .addTo(layers.zones);
    }
    layers.points.clearLayers();
    const pts = state.points;
    if (pts.length > 1) L.polyline(pts.map(p => [p.lat, p.lng]), { color: '#b06bff', weight: 3, opacity: 0.7, dashArray: '8 8' }).addTo(layers.points);
    pts.forEach((p, i) => {
      const finish = state.settings.lastIsFinish && i === pts.length - 1 && pts.length > 2;
      const color = p.id === selected ? '#4dd2ff' : finish ? '#3ee08f' : '#b06bff';
      L.circle([p.lat, p.lng], { radius: p.radius || state.settings.radius, color, weight: 1, fillOpacity: 0.08, interactive: false }).addTo(layers.points);
      const m = L.marker([p.lat, p.lng], {
        draggable: true,
        icon: L.divIcon({ className: '', html: `<div class="pin-marker" style="background:${color}"><span>${finish ? '🏁' : i + 1}</span></div>`, iconSize: [34, 34], iconAnchor: [17, 34] }),
      }).addTo(layers.points);
      m.bindTooltip(esc(p.name));
      m.on('click', () => { selected = p.id; if (tab === 'stappen') step = 2; else tab = 'punten'; renderTab(); draw(); });
      m.on('dragend', async () => {
        const ll = m.getLatLng();
        try { await api('/api/admin/point', { ...p, lat: ll.lat, lng: ll.lng }); App.toast('Punt verplaatst', 'good'); }
        catch (e) { App.toast(e.message, 'bad'); draw(); }
      });
    });
    layers.paths.clearLayers();
    for (const r of state.paths) {
      const bad = lineCrossesZone(r.line);
      L.polyline(r.line, { color: bad ? '#ff5470' : '#ffc44d', weight: 4, opacity: 0.85 }).bindTooltip(esc(r.name) + (bad ? ' ⚠️ door verboden gebied!' : '')).addTo(layers.paths);
    }
    layers.treasures.clearLayers();
    for (const t of state.treasures) {
      const found = Object.keys(t.claims || {}).length;
      const m = L.marker([t.lat, t.lng], {
        draggable: true,
        icon: L.divIcon({ className: '', html: `<div class="treasure-marker ${found ? 'claimed' : ''}">💎</div>`, iconSize: [34, 34], iconAnchor: [17, 17] }),
      }).bindTooltip(`${esc(t.name)} · ${t.points} pt · ${found}× gevonden`).addTo(layers.treasures);
      m.on('dragend', async () => {
        const ll = m.getLatLng();
        try { await api('/api/admin/treasure', { ...t, lat: ll.lat, lng: ll.lng }); }
        catch (e) { App.toast(e.message, 'bad'); draw(); }
      });
    }
    drawTeams();
    drawFocus();
  }

  // ---- verboden gebied controleren ----
  function segCross(p1, p2, q1, q2) {
    const o = (a, b, c) => Math.sign((b[1] - a[1]) * (c[0] - b[0]) - (b[0] - a[0]) * (c[1] - b[1]));
    return o(p1, p2, q1) !== o(p1, p2, q2) && o(q1, q2, p1) !== o(q1, q2, p2);
  }
  function segmentHitsZone(a, b) {
    return state.zones.some(z => App.inPolygon(a, z.polygon) || App.inPolygon(b, z.polygon) ||
      z.polygon.some((c, i) => segCross(a, b, c, z.polygon[(i + 1) % z.polygon.length])));
  }
  function lineCrossesZone(line) {
    for (let i = 1; i < line.length; i++) if (segmentHitsZone(line[i - 1], line[i])) return true;
    return false;
  }

  function drawTeams() {
    layers.teams.clearLayers();
    for (const t of state.teams) {
      const pr = state.progress[t.id];
      const pos = pr?.pos;
      if (!pos) continue;
      // Gelopen spoor, zodat je ziet waar het team langs is gekomen
      if (pr.trail?.length > 1) L.polyline(pr.trail.map(c => [c[0], c[1]]), { color: t.color, weight: 3, opacity: 0.7 }).addTo(layers.teams);
      const ago = Math.round((Date.now() - pos.ts) / 60000);
      L.marker([pos.lat, pos.lng], {
        icon: L.divIcon({ className: '', html: `<div class="team-marker" style="background:${esc(t.color)};color:${esc(t.color)}"></div>`, iconSize: [22, 22], iconAnchor: [11, 11] }),
        zIndexOffset: 1000,
      }).bindTooltip(`${esc(t.name)} · ${ago} min geleden`, { permanent: true, direction: 'right' }).addTo(layers.teams);
    }
  }

  function drawDraft() {
    layers.draft.clearLayers();
    if (draft.length) L.polyline(mode === 'path' ? draft : [...draft, draft[0]], { color: mode === 'path' && lineCrossesZone(draft) ? '#ff5470' : '#ffc44d', weight: 3, dashArray: '4 6' }).addTo(layers.draft);
    draft.forEach(c => L.circleMarker(c, { radius: 5, color: '#ffc44d' }).addTo(layers.draft));
  }

  // ---- zoeken ----
  let searchTimer, searchMarker;
  $('search').oninput = () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(doSearch, 450);
  };
  $('search').onkeydown = e => { if (e.key === 'Enter') { clearTimeout(searchTimer); doSearch(); } if (e.key === 'Escape') hideResults(); };
  const hideResults = () => { $('results').style.display = 'none'; };
  map_ready(() => map.on('click', hideResults));

  async function doSearch() {
    const q = $('search').value.trim();
    const box = $('results');
    if (q.length < 2) return hideResults();
    // Coördinaten direct invullen, bijvoorbeeld "52.0601, 5.6612"
    const m = /^(-?\d+[.,]\d+)\s*[,; ]\s*(-?\d+[.,]\d+)$/.exec(q);
    if (m) return goTo(Number(m[1].replace(',', '.')), Number(m[2].replace(',', '.')), 'Coördinaten');
    box.style.display = 'block';
    box.innerHTML = '<button disabled>Zoeken…</button>';
    try {
      const res = await api('/api/admin/zoek?q=' + encodeURIComponent(q));
      box.innerHTML = res.map((r, i) => `<button data-i="${i}">${esc(r.name)}</button>`).join('') || '<button disabled>Niets gevonden</button>';
      box.querySelectorAll('[data-i]').forEach(b => { b.onclick = () => { const r = res[b.dataset.i]; goTo(r.lat, r.lng, r.name.split(',').slice(0, 2).join(',')); }; });
    } catch (e) { box.innerHTML = `<button disabled>${esc(e.message)}</button>`; }
  }

  function goTo(lat, lng, name) {
    hideResults();
    map.setView([lat, lng], 17);
    if (searchMarker) searchMarker.remove();
    searchMarker = L.marker([lat, lng], { icon: L.divIcon({ className: '', html: '<div class="search-pin">📌</div>', iconSize: [30, 30], iconAnchor: [8, 30] }) }).addTo(map);
    const html = `<b>${esc(name)}</b><div class="row wrap" style="margin-top:8px">
      <button class="btn small" id="spPoint">📍 Punt hier</button><button class="btn small" id="spTreasure">💎 Schat hier</button></div>`;
    searchMarker.bindPopup(html, { autoPanPaddingTopLeft: [20, 90] }).openPopup();
    searchMarker.on('popupopen', bindPopup);
    bindPopup();
    function bindPopup() {
      const p = $('spPoint'), t = $('spTreasure');
      if (p) p.onclick = () => onMapClick({ latlng: { lat, lng }, forced: 'point' });
      if (t) t.onclick = () => onMapClick({ latlng: { lat, lng }, forced: 'treasure' });
    }
  }

  // ---- tabbladen ----
  $('tabs').onclick = e => {
    const b = e.target.closest('button');
    if (!b) return;
    tab = b.dataset.tab;
    selected = null;
    layers.gen.clearLayers();
    setMode(null);
    renderTab();
    draw();
  };

  // Oude tabbladen bestaan nog als stap in het stappenplan.
  const ALIAS = { punten: 2, route: 1, zones: 1, schatten: 3, instellingen: 4 };
  function renderTab() {
    dirty = false;
    if (tab in ALIAS) { step = ALIAS[tab]; tab = 'stappen'; }
    document.querySelectorAll('#tabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === tab));
    if (tab !== 'hoofd') clearInterval(hoofdTimer);
    ({ hoofd: renderHoofd, stappen: renderSteps, droppings: renderDroppings, punten: renderPoints, teams: renderTeams, zones: renderZones, route: renderPaths, schatten: renderTreasures, fotos: renderPhotos, live: renderLive, instellingen: renderSettings })[tab]();
    $('tab').insertAdjacentHTML('afterbegin', Uitleg.tabHeader(tab));
    const pending = state.photos.filter(p => p.status === 'wacht').length;
    document.querySelector('[data-tab=fotos]').innerHTML = `<i>📸</i>Foto's${pending ? `<b class="badge">${pending}</b>` : ''}`;
    const live = (state.teams || []).filter(t => { const pos = state.progress && state.progress[t.id] && state.progress[t.id].pos; return pos && Date.now() - pos.ts < 240000; }).length;
    document.querySelector('[data-tab=live]').innerHTML = `<i>📡</i>Live${live ? `<b class="badge good">${live}</b>` : ''}`;
  }

  // Punten
  function renderPoints() {
    const el = $('tab');
    const p = state.points.find(x => x.id === selected);
    if (p) return renderPointForm(p);
    el.innerHTML = `
      <button class="btn block" id="addPoint">➕ Punt op de kaart zetten</button>
      ${legWarnings()}
      <p class="muted" style="font-size:.85em">De volgorde hieronder is de route. ${state.settings.lastIsFinish ? 'Het laatste punt is de finish.' : ''} Sleep een pin op de kaart om hem te verplaatsen.</p>
      <div id="plist">${state.points.map((x, i) => `
        <div class="list-item" data-id="${x.id}">
          <div class="num">${i + 1}</div>
          <div class="grow"><b>${esc(x.name)}</b><div class="muted" style="font-size:.8em">${TYPES[x.type]}${x.kompas ? ' · 🧭' : ''}${x.letter ? ' · letter ' + esc(x.letter) : ''} · ${x.points} pt</div></div>
          <button class="btn ghost small" data-up="${i}" ${i === 0 ? 'disabled' : ''}>↑</button>
          <button class="btn ghost small" data-down="${i}" ${i === state.points.length - 1 ? 'disabled' : ''}>↓</button>
        </div>`).join('') || '<p class="muted">Nog geen punten.</p>'}</div>`;
    $('addPoint').onclick = () => setMode('point', 'Tik op de kaart waar het punt moet komen');
    el.querySelectorAll('.list-item').forEach(li => {
      li.onclick = e => {
        if (e.target.closest('button')) return;
        selected = li.dataset.id;
        const q = state.points.find(x => x.id === selected);
        map.setView([q.lat, q.lng], Math.max(map.getZoom(), 16));
        renderTab();
        draw();
      };
    });
    el.querySelectorAll('[data-up],[data-down]').forEach(b => {
      b.onclick = async () => {
        const ids = state.points.map(x => x.id);
        const i = Number(b.dataset.up ?? b.dataset.down), j = b.dataset.up != null ? i - 1 : i + 1;
        [ids[i], ids[j]] = [ids[j], ids[i]];
        try { await api('/api/admin/order', { ids }); } catch (e) { App.toast(e.message, 'bad'); }
      };
    });
  }

  function legWarnings() {
    const pts = state.points, legs = [];
    for (let i = 1; i < pts.length; i++) {
      if (segmentHitsZone([pts[i - 1].lat, pts[i - 1].lng], [pts[i].lat, pts[i].lng])) legs.push(`${i} → ${i + 1}`);
    }
    if (!legs.length) return '';
    return `<div class="card" style="padding:12px;border-color:var(--warn);background:rgba(255,196,77,.1);font-size:.9em">
      ⚠️ De rechte lijn tussen punt ${legs.join(', ')} gaat door het verboden gebied. Teams lopen hier waarschijnlijk dwars door het bos.
      Zet er een tussenpunt buiten het bos bij, of teken onder 🛤️ Route de echte looproute en zet "route tonen" aan.</div>`;
  }

  // ---- automatische route ----
  const gen = { start: null, end: null, options: null, chosen: 0, count: 6, replace: false, busy: false, via: [], free: false, editPath: null, replacePaths: true, drawFree: false, minutes: 120, loop: true, fill: true, photoEvery: 3, replaceMid: true, tour: null };
  const GEN_COLORS = ['#4dd2ff', '#3ee08f'];

  function drawGen() {
    layers.gen.clearLayers();
    const pin = (p, txt, color, onMove) => {
      const m = L.marker([p.lat, p.lng], { zIndexOffset: 3000, draggable: !!onMove,
        icon: L.divIcon({ className: '', html: `<div class="pin-marker" style="background:${color}"><span>${txt}</span></div>`, iconSize: [34, 34], iconAnchor: [17, 34] }) }).addTo(layers.gen);
      if (onMove) m.on('dragend', () => { const ll = m.getLatLng(); onMove({ lat: ll.lat, lng: ll.lng }); });
      return m;
    };
    (gen.options || []).forEach((o, i) => {
      L.polyline(o.line, { color: GEN_COLORS[i], weight: i === gen.chosen ? 7 : 4, opacity: i === gen.chosen ? 0.95 : 0.45 })
        .bindTooltip(`${o.side} · ${App.fmtDist(o.length)}`, { sticky: true })
        .on('click', () => { gen.chosen = i; renderTab(); drawGen(); })
        .addTo(layers.gen);
    });
    const o = gen.options && gen.options[gen.chosen];
    const editable = o && !gen.busy;
    if (gen.start) pin(gen.start, 'S', '#ff7a3d', editable ? ll => { gen.start = ll; reroute(); } : null);
    if (gen.end) pin(gen.end, '🏁', '#3ee08f', editable ? ll => { gen.end = ll; reroute(); } : null);
    if (!editable) return;
    // Blauwe bolletjes: punten waar de route langs moet. Slepen = verplaatsen, tikken = weghalen.
    gen.via.forEach((v, i) => {
      const m = L.marker([v.lat, v.lng], { draggable: true, zIndexOffset: 2500,
        icon: L.divIcon({ className: '', html: `<div class="via-dot ${v.free && !gen.free ? 'free' : ''}"></div>`, iconSize: [22, 22], iconAnchor: [11, 11] }) }).addTo(layers.gen);
      m.bindTooltip(v.free && !gen.free ? 'Vrij getekend stuk (recht, zonder pad) · tik voor opties' : 'Sleep om de route te verleggen · tik voor opties');
      m.on('dragend', () => { const ll = m.getLatLng(); const old = gen.via.slice(); gen.via[i] = { ...v, lat: ll.lat, lng: ll.lng }; reroute(old); });
      m.bindPopup(`<div class="stack" style="gap:6px;min-width:190px">
        ${gen.free ? '' : `<button class="btn small" data-vfree>${v.free ? '🛤️ Stuk hiernaartoe over paden' : '📏 Stuk hiernaartoe vrij (recht, bijv. over het strand)'}</button>`}
        <button class="btn danger small" data-vdel>🗑️ Bolletje weghalen</button></div>`);
      m.on('popupopen', e => {
        const el = e.popup.getElement();
        const f = el.querySelector('[data-vfree]');
        if (f) f.onclick = () => { map.closePopup(); const old = gen.via.slice(); gen.via[i] = { ...v, free: !v.free }; reroute(old); };
        el.querySelector('[data-vdel]').onclick = () => { map.closePopup(); const old = gen.via.slice(); gen.via.splice(i, 1); reroute(old); };
      });
    });
    // Witte bolletjes op de lijn: sleep er een weg om de route daarlangs te laten lopen.
    const ghosts = [];
    if (gen.free) {
      const pts = [gen.start, ...gen.via, gen.end];
      for (let i = 1; i < pts.length; i++) ghosts.push({ ll: { lat: (pts[i - 1].lat + pts[i].lat) / 2, lng: (pts[i - 1].lng + pts[i].lng) / 2 }, idx: i - 1 });
    } else {
      const total = lineLength(o.line), step = Math.max(120, total / 14);
      const vias = viaPositions(o.line, gen.via);
      for (let at = step; at < total - step / 2; at += step) {
        if (vias.some(x => Math.abs(x - at) < step / 4)) continue;
        ghosts.push({ ll: pointAt(o.line, at), at });
      }
    }
    ghosts.forEach(g => {
      const m = L.marker([g.ll.lat, g.ll.lng], { draggable: true, zIndexOffset: 2000,
        icon: L.divIcon({ className: '', html: '<div class="ghost-dot"></div>', iconSize: [18, 18], iconAnchor: [9, 9] }) }).addTo(layers.gen);
      m.bindTooltip('Sleep mij om de route te verleggen');
      m.on('dragend', () => {
        const ll = m.getLatLng(), nv = { lat: ll.lat, lng: ll.lng, free: !!gen.drawFree }, old = gen.via.slice();
        if (gen.free) gen.via.splice(g.idx, 0, nv);
        else {
          const pos = viaPositions(o.line, gen.via);
          let k = pos.findIndex(x => x > g.at); if (k < 0) k = gen.via.length;
          gen.via.splice(k, 0, nv);
        }
        reroute(old);
      });
    });
  }

  function pointAt(line, at) {
    let cum = 0;
    for (let i = 1; i < line.length; i++) {
      const a = { lat: line[i - 1][0], lng: line[i - 1][1] }, b = { lat: line[i][0], lng: line[i][1] };
      const len = App.distance(a, b);
      if (cum + len >= at) { const t = len ? (at - cum) / len : 0; return { lat: a.lat + (b.lat - a.lat) * t, lng: a.lng + (b.lng - a.lng) * t }; }
      cum += len;
    }
    const l = line[line.length - 1]; return { lat: l[0], lng: l[1] };
  }

  // Lijn vereenvoudigen tot de belangrijke hoeken (Douglas-Peucker, ongeveer in meters).
  function simplify(line, tol = 15) {
    if (line.length < 3) return line.slice();
    const k = Math.cos(line[0][0] * Math.PI / 180) * 111320, m = 111320;
    const off = (p, a, b) => {
      const ax = a[1] * k, ay = a[0] * m, bx = b[1] * k - ax, by = b[0] * m - ay, px = p[1] * k - ax, py = p[0] * m - ay;
      const L2 = bx * bx + by * by, t = L2 ? Math.max(0, Math.min(1, (px * bx + py * by) / L2)) : 0;
      return Math.hypot(px - t * bx, py - t * by);
    };
    const keep = new Array(line.length).fill(false); keep[0] = keep[line.length - 1] = true;
    const stack = [[0, line.length - 1]];
    while (stack.length) {
      const [i, j] = stack.pop(); let best = -1, bd = tol;
      for (let x = i + 1; x < j; x++) { const d = off(line[x], line[i], line[j]); if (d > bd) { bd = d; best = x; } }
      if (best > 0) { keep[best] = true; stack.push([i, best], [best, j]); }
    }
    return line.filter((_, i) => keep[i]);
  }

  // Route opnieuw maken na slepen. Vrij: rechte lijnen door de bolletjes. Anders: over de paden.
  async function reroute(oldVia) {
    const prev = { via: oldVia || gen.via.slice() };
    if (gen.free) {
      const line = [gen.start, ...gen.via, gen.end].map(p => [p.lat, p.lng]);
      gen.options = [{ line, length: Math.round(lineLength(line)), side: gen.options[gen.chosen].side }]; gen.chosen = 0;
      renderTab(); drawGen(); return;
    }
    gen.busy = true; renderTab(); drawGen();
    try {
      const r = await previewRoute(gen.via);
      gen.options = r.options; gen.chosen = 0;
    } catch (e) { App.toast(e.message, 'bad'); gen.via = prev.via; }
    gen.busy = false; renderTab(); drawGen();
  }

  async function previewRoute(via) {
    const body = { start: gen.start, end: gen.end, via };
    try { return await api('/api/admin/routegen/preview', body); }
    catch (e) {
      // De server kan niet bij OpenStreetMap: dan haalt deze browser de paden zelf op.
      if (!(e.data && e.data.overpass)) throw e;
      App.toast('Server kan niet bij de kaart, ik haal de paden zelf op…');
      const osm = await browserOverpass(e.data.overpass);
      return await api('/api/admin/routegen/preview', { ...body, osm });
    }
  }

  // ---- hele tocht van een bepaalde duur ----
  // ---- doelgroep voor de automatische opdrachten ----
  const AGES = [[1, '6 – 9 jaar'], [2, '10 – 12 jaar'], [3, '13 – 15 jaar'], [4, '16 – 18 jaar'], [5, 'Volwassenen'], ['gemengd', 'Gemengd (families)']];
  const THEMES = [['water', 'Waterscouting / zee en water'], ['scouting', 'Scouting (land)'], ['algemeen', 'Algemeen, zonder thema']];
  const aud = () => state.audience || { age: 4, theme: 'algemeen', dark: true, name: '' };
  function audienceText() {
    const a = aud(), age = (AGES.find(x => String(x[0]) === String(a.age)) || AGES[3])[1];
    const theme = { water: 'waterscouting', scouting: 'scouting', algemeen: 'algemeen' }[a.theme];
    return `${a.name ? a.name + ', ' : ''}${age.toLowerCase()}, ${theme}, ${a.dark ? 'in het donker' : 'overdag'}`;
  }
  function audienceBlock() {
    const a = aud();
    return `<details class="section" id="audBox" style="margin:0" ${gen.audOpen ? 'open' : ''}><summary>🎯 Doelgroep: <span class="muted">${App.esc(audienceText())}</span></summary>
      <div class="stack" style="margin-top:8px">
        <div class="grid2">
          <div><label>Leeftijd ${info('Bepaalt de moeilijkheid en de toon van de opdrachten. Bij Gemengd worden alleen opdrachten gekozen die zowel voor kinderen vanaf ongeveer 10 jaar als voor volwassenen geschikt zijn.')}</label><select id="aAge">${AGES.map(([v, t]) => `<option value="${v}" ${String(v) === String(a.age) ? 'selected' : ''}>${t}</option>`).join('')}</select></div>
          <div><label>Moment ${info('In het donker komen opdrachten met zaklampen, sterren en nachtfoto\'s. Overdag worden die overgeslagen en komen er opdrachten voor die daglicht nodig hebben.')}</label><select id="aDark"><option value="1" ${a.dark ? 'selected' : ''}>In het donker</option><option value="0" ${a.dark ? '' : 'selected'}>Overdag</option></select></div>
        </div>
        <div><label>Thema ${info('Waterscouting voegt vragen toe over varen, knopen en zeemanskennis. Scouting voegt spoortekens, knopen en kampvaardigheden toe. Algemeen laat alle themavragen weg.')}</label><select id="aTheme">${THEMES.map(([v, t]) => `<option value="${v}" ${v === a.theme ? 'selected' : ''}>${t}</option>`).join('')}</select></div>
        <div><label>Groepsnaam ${info('Deze naam wordt in sommige opdrachten gebruikt, bijvoorbeeld bij een yell of als tekst in het zand. Leeg laten gebruikt de naam van het onderdeel.')}</label><input id="aName" maxlength="40" value="${App.esc(a.name || '')}" placeholder="Bijvoorbeeld De Wilde Vaart"></div>
        <p class="muted" style="font-size:.8em;margin:0">Wordt bewaard voor deze dropping en geldt ook voor de knop 💡 bij een punt. Bestaande opdrachten veranderen niet.</p>
      </div></details>`;
  }
  function bindAudience() {
    if (!$('audBox')) return;
    $('audBox').ontoggle = e => { gen.audOpen = e.target.open; };
    const save = async () => {
      const audience = { age: $('aAge').value === 'gemengd' ? 'gemengd' : Number($('aAge').value), dark: $('aDark').value === '1', theme: $('aTheme').value, name: $('aName').value.trim() };
      try { await api('/api/admin/settings', { audience }); state.audience = audience; App.toast('🎯 Doelgroep opgeslagen', 'good'); renderTab(); }
      catch (e) { App.toast(e.message, 'bad'); }
    };
    for (const id of ['aAge', 'aDark', 'aTheme', 'aName']) $(id).onchange = save;
  }

  function tourCard() {
    const km = m => { const count = Math.min(16, Math.max(4, Math.round(m / 12))); return { count, km: Math.max(1.5, (m - count * 5) / 60 * 4.5) }; };
    const est = km(gen.minutes);
    const hasFinish = gen.end && gen.start && App.distance(gen.start, gen.end) > 300;
    return `<div class="section stack">
      <h3>🧭 Hele tocht maken</h3>
      <div class="muted" style="font-size:.85em">Stelt vanaf de start een complete tocht samen over bestaande paden, langs bezienswaardigheden in de omgeving en buiten de verboden gebieden. Bij elk punt staat een opdracht klaar die past bij de plek en bij de doelgroep hieronder.</div>
      ${audienceBlock()}
      <div class="grid2">
        <div><label>Duur</label><select id="tMin">${[60, 90, 120, 150, 180, 210, 240].map(m => `<option value="${m}" ${m === gen.minutes ? 'selected' : ''}>${m >= 60 ? (m / 60).toString().replace('.', ',') + ' uur' : m + ' min'}</option>`).join('')}</select></div>
        <div><label>Foto-opdracht</label><select id="tPhoto">${[[0, 'nooit'], [2, 'om de 2 punten'], [3, 'om de 3 punten'], [4, 'om de 4 punten']].map(([v, t]) => `<option value="${v}" ${v === gen.photoEvery ? 'selected' : ''}>${t}</option>`).join('')}</select></div>
      </div>
      ${hasFinish ? `<label style="display:flex;gap:8px;align-items:center;color:var(--text);font-size:.85em"><input type="checkbox" id="tLoop" ${gen.loop ? 'checked' : ''}> Rondje terug naar de start (uit: met een omweg naar de finish)</label>` : ''}
      <p class="hint">≈ ${est.km.toFixed(1).replace('.', ',')} km lopen en ${est.count} punten met opdrachten (±5 min per punt). Opdrachten voor: ${audienceText()}.</p>
      <button class="btn" id="tGo" ${gen.start && !gen.busy ? '' : 'disabled'}>${gen.busy ? '⏳ Tocht bedenken… (kan 30 sec duren)' : '🪄 Maak tocht'}</button>
      ${gen.start ? '' : '<p class="muted" style="font-size:.8em;margin:0">Kies eerst de start bij stap 1.</p>'}
    </div>`;
  }

  async function tourRoute(body) {
    try { return await api('/api/admin/routegen/tour', body); }
    catch (e) {
      if (!(e.data && e.data.overpass)) throw e;
      App.toast('Server kan niet bij de kaart, ik haal de paden zelf op…');
      const osm = await browserOverpass(e.data.overpass);
      return await api('/api/admin/routegen/tour', { ...body, osm });
    }
  }

  function bindTour() {
    bindAudience();
    if (!$('tGo')) return;
    $('tMin').onchange = e => { gen.minutes = Number(e.target.value); renderTab(); };
    $('tPhoto').onchange = e => { gen.photoEvery = Number(e.target.value); };
    if ($('tLoop')) $('tLoop').onchange = e => { gen.loop = e.target.checked; };
    $('tGo').onclick = async () => {
      const hasFinish = gen.end && App.distance(gen.start, gen.end) > 300;
      const loop = !hasFinish || gen.loop;
      gen.busy = true; renderTab();
      try {
        const r = await tourRoute({ start: gen.start, end: loop ? null : gen.end, minutes: gen.minutes });
        if (loop) gen.end = { ...gen.start };
        gen.options = r.options; gen.chosen = 0; gen.via = r.via || []; gen.free = false;
        gen.count = r.plan.count; gen.fill = true; gen.replaceMid = true; gen.tour = { minutes: r.minutes, loop };
        map.fitBounds(L.latLngBounds(r.options[0].line).pad(0.1));
        App.toast(`🧭 Tocht van ${App.fmtDist(r.options[0].length)}, ongeveer ${Math.round(r.minutes / 6) / 10} uur. Sleep de bolletjes om hem aan te passen.`, 'good');
      } catch (e) { App.toast(e.message, 'bad'); }
      gen.busy = false; renderTab(); drawGen();
    };
  }

  // Een opgeslagen route aanpassen door te slepen
  function editPath(r) {
    const line = r.line;
    gen.start = { lat: line[0][0], lng: line[0][1] };
    gen.end = { lat: line[line.length - 1][0], lng: line[line.length - 1][1] };
    gen.editPath = r.id; gen.tour = null;
    const total = lineLength(line);
    // Een gemaakte route (of een route met bewaarde tussenpunten) blijft over de paden lopen.
    // Een zelf getekende route zonder tussenpunten blijft vrij (rechte lijnen).
    gen.free = !(r.via && r.via.length) && !/^Automatische route/.test(r.name || '');
    if (r.via && r.via.length) gen.via = r.via.map(v => ({ ...v }));
    else if (!gen.free) {
      const step = Math.max(250, total / 12);
      gen.via = [];
      for (let at = step; at < total - step / 2; at += step) gen.via.push(pointAt(line, at));
    } else gen.via = simplify(line, 12).slice(1, -1).slice(0, 40).map(c => ({ lat: c[0], lng: c[1] }));
    // Eerst precies de opgeslagen lijn laten zien; pas na slepen wordt er opnieuw gerekend
    gen.options = [{ line: gen.free ? [gen.start, ...gen.via, gen.end].map(p => [p.lat, p.lng]) : line, length: Math.round(total), side: '' }]; gen.chosen = 0;
    map.fitBounds(L.latLngBounds(line).pad(0.15));
    renderTab(); drawGen();
  }

  // Plaats (in meters langs de lijn) van elk tussenpunt, op volgorde. Bij een rondje dat
  // twee keer door dezelfde straat gaat, pakt dit steeds de eerstvolgende passage.
  function viaPositions(line, vias) {
    const out = []; let from = 0;
    for (const v of vias) {
      const k = Math.cos(v.lat * Math.PI / 180);
      let best = null, cum = 0;
      for (let i = 1; i < line.length; i++) {
        const a = { lat: line[i - 1][0], lng: line[i - 1][1] }, b = { lat: line[i][0], lng: line[i][1] };
        const len = App.distance(a, b), dx = (b.lng - a.lng) * k, dy = b.lat - a.lat;
        const t = dx || dy ? Math.min(1, Math.max(0, (((v.lng - a.lng) * k) * dx + (v.lat - a.lat) * dy) / (dx * dx + dy * dy))) : 0;
        const at = cum + len * t;
        cum += len;
        if (at < from - 1) continue;
        const off = App.distance(v, { lat: a.lat + (b.lat - a.lat) * t, lng: a.lng + (b.lng - a.lng) * t });
        if (!best || off < best.off - 5) best = { at, off };
      }
      const at = best ? best.at : from;
      out.push(at); from = at;
    }
    return out;
  }

  function genCard(inSteps) {
    const p = c => c ? `${c.lat.toFixed(4)}, ${c.lng.toFixed(4)}` : 'nog niet gekozen';
    const opts = gen.options ? gen.options.map((o, i) => `
      <label class="list-item ${i === gen.chosen ? 'sel' : ''}" style="cursor:pointer;display:flex;color:var(--text);font-size:1em;margin:0 0 6px"><input type="radio" name="genOpt" value="${i}" ${i === gen.chosen ? 'checked' : ''}>
        <span class="dot" style="background:${GEN_COLORS[i]}"></span><b style="flex:1">${o.side === 'linksom' ? '↺ Linksom' : '↻ Rechtsom'}${gen.via.length && i === gen.chosen ? ' · aangepast' : ''}</b><span>${App.fmtDist(o.length)}</span></label>`).join('') : '';
    const hide = inSteps ? ' style="display:none"' : '';
    return `<div class="section stack">
      <h3>🪄 Route automatisch maken</h3>
      <div class="muted" style="font-size:.85em">Berekent een route van start naar finish over bestaande wegen en paden uit OpenStreetMap, buiten de verboden gebieden. Onderweg komen de punten bij bezienswaardigheden zoals uitkijkpunten, monumenten en kunstwerken.</div>
      <div class="row"${hide}><div class="grow" style="font-size:.9em">🟠 Start (dropplek): <span class="muted">${p(gen.start)}</span></div><button class="btn ghost small" id="pickStart">Kies op kaart</button></div>
      <div class="row"${hide}><div class="grow" style="font-size:.9em">🏁 Finish: <span class="muted">${p(gen.end)}</span></div><button class="btn ghost small" id="pickEnd">Kies op kaart</button></div>
      ${gen.editPath ? '' : `<button class="btn" id="genPreview" ${gen.start && gen.end && !gen.busy ? '' : 'disabled'}>${gen.busy ? '⏳ Paden ophalen… (kan 30 sec duren)' : gen.options ? '🔄 Opnieuw berekenen' : '🔍 Bereken routes'}</button>`}
      ${opts ? `<div>${gen.editPath ? `<div class="list-item sel"><b class="grow">✏️ Route aanpassen</b><span>${App.fmtDist(gen.options[0].length)}</span></div>` : opts}</div>
        <p class="hint">${gen.busy ? '⏳ Route wordt opnieuw berekend…' : 'Sleep een <b>wit bolletje</b> op de lijn naar een andere weg: de route loopt daar dan langs. Tik op een <b>blauw bolletje</b> om het weg te halen of om het stuk ernaartoe vrij te tekenen (oranje = recht, van de weg af). Start en finish kun je ook verslepen.'}</p>
        <label style="display:flex;gap:8px;align-items:center;color:var(--text);font-size:.85em"><input type="checkbox" id="genFree" ${gen.free ? '' : 'checked'}> Route over echte paden laten lopen ${gen.free ? '<span class="muted">(uit: rechte lijnen tussen de bolletjes)</span>' : ''}</label>
        ${gen.free ? '' : `<label style="display:flex;gap:8px;align-items:center;color:var(--text);font-size:.85em"><input type="checkbox" id="genDrawFree" ${gen.drawFree ? 'checked' : ''}> 📏 Vrij tekenen: gesleepte bolletjes maken een recht stuk, van de weg af (strand, veld)</label>`}
        ${gen.editPath ? '' : `<div class="grid2"><div><label>Punten onderweg</label><input id="genCount" type="number" min="0" max="20" value="${gen.count}"></div>
        <label style="display:flex;gap:8px;align-items:center;color:var(--text);font-size:.85em"><input type="checkbox" id="genReplace" ${gen.replace ? 'checked' : ''}> Alle punten vervangen (ook start en finish)</label></div>
        <label style="display:flex;gap:8px;align-items:center;color:var(--text);font-size:.85em"><input type="checkbox" id="genFill" ${gen.fill ? 'checked' : ''}> Opdrachten alvast invullen, passend bij de plek en de doelgroep (${audienceText()})</label>
        ${state.points.length >= 2 ? `<label style="display:flex;gap:8px;align-items:center;color:var(--text);font-size:.85em"><input type="checkbox" id="genReplaceMid" ${gen.replaceMid ? 'checked' : ''}> Huidige tussenpunten vervangen (start en finish blijven)</label>` : ''}
        ${gen.tour ? `<p class="hint">≈ ${Math.round(gen.options[gen.chosen].length / 4500 * 60 + gen.count * 5)} minuten met ${gen.count} punten.</p>` : ''}
        ${state.paths.length ? `<label style="display:flex;gap:8px;align-items:center;color:var(--text);font-size:.85em"><input type="checkbox" id="genReplacePaths" ${gen.replacePaths ? 'checked' : ''}> Oude route weghalen</label>` : ''}`}
        <div class="row"><button class="btn grow" id="genApply" ${gen.busy ? 'disabled' : ''}>${gen.editPath ? '💾 Route opslaan' : '✅ Deze route gebruiken'}</button><button class="btn ghost" id="genCancel">Annuleren</button></div>` : ''}
    </div>`;
  }

  // Paden ophalen vanuit de browser en klein maken (alleen wat de routeberekening nodig heeft).
  async function browserOverpass({ query, urls }) {
    let last;
    for (const url of urls) {
      try {
        const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'data=' + encodeURIComponent(query) });
        if (!r.ok) throw new Error('status ' + r.status);
        const j = JSON.parse(await r.text());
        if (!Array.isArray(j.elements)) throw new Error('leeg');
        const keep = ['highway', 'access', 'foot', 'name', 'tourism', 'amenity', 'historic', 'man_made', 'tower', 'leisure', 'natural', 'emergency', 'harbour', 'seamark:type', 'bridge', 'denotation'];
        const tags = t => { if (!t) return undefined; const o = {}; keep.forEach(k => { if (t[k] != null) o[k] = t[k]; }); return o; };
        return { elements: j.elements.map(el => el.type === 'way'
          ? (el.center ? { type: 'way', tags: tags(el.tags), center: el.center }
            : { type: 'way', nodes: el.nodes, tags: tags(el.tags), geometry: (el.geometry || []).map(g => g && { lat: +g.lat.toFixed(6), lon: +g.lon.toFixed(6) }) })
          : { type: el.type, lat: el.lat, lon: el.lon, tags: tags(el.tags) }) };
      } catch (err) { last = err; }
    }
    throw new Error('De kaartgegevens zijn nu nergens bereikbaar (' + (last && last.message) + '). Teken de route zelf met ✏️ of probeer het later.');
  }

  function bindGen() {
    $('pickStart').onclick = () => setMode('pickStart', 'Tik op de kaart waar de teams gedropt worden');
    $('pickEnd').onclick = () => setMode('pickEnd', 'Tik op de kaart waar de finish is');
    if ($('genPreview')) $('genPreview').onclick = async () => {
      gen.busy = true; gen.via = []; gen.free = false; gen.tour = null; gen.replaceMid = false; renderTab();
      try {
        const r = await previewRoute([]);
        gen.options = r.options; gen.chosen = 0;
        map.fitBounds(L.latLngBounds(r.options.flatMap(o => o.line)).pad(0.1));
        App.toast(r.options.length > 1 ? 'Twee routes gevonden: kies er een, en sleep de bolletjes om hem aan te passen' : 'Route gevonden. Sleep de bolletjes om hem aan te passen', 'good');
      } catch (e) { App.toast(e.message, 'bad'); }
      gen.busy = false; renderTab(); drawGen();
    };
    document.querySelectorAll('[name=genOpt]').forEach(r => { r.onchange = () => { gen.chosen = Number(r.value); gen.via = []; renderTab(); drawGen(); }; });
    if ($('genCount')) $('genCount').onchange = e => { gen.count = Number(e.target.value); };
    if ($('genReplace')) $('genReplace').onchange = e => { gen.replace = e.target.checked; };
    if ($('genReplacePaths')) $('genReplacePaths').onchange = e => { gen.replacePaths = e.target.checked; };
    if ($('genFree')) $('genFree').onchange = e => {
      const o = gen.options[gen.chosen];
      gen.free = !e.target.checked;
      if (gen.free) { gen.via = simplify(o.line, 15).slice(1, -1).slice(0, 60).map(c => ({ lat: c[0], lng: c[1] })); reroute(); }
      else {
        // Vorm van de getekende route aanhouden: tussenpunten langs de lijn, daartussen over de paden
        const total = lineLength(o.line), step = Math.max(250, total / 12);
        gen.via = [];
        for (let at = step; at < total - step / 2; at += step) gen.via.push(pointAt(o.line, at));
        reroute();
      }
    };
    if ($('genFill')) $('genFill').onchange = e => { gen.fill = e.target.checked; };
    if ($('genReplaceMid')) $('genReplaceMid').onchange = e => { gen.replaceMid = e.target.checked; };
    if ($('genDrawFree')) $('genDrawFree').onchange = e => { gen.drawFree = e.target.checked; };
    if ($('genCancel')) $('genCancel').onclick = () => { gen.tour = null; gen.options = null; gen.via = []; gen.editPath = null; gen.free = false; renderTab(); drawGen(); };
    if ($('genApply')) $('genApply').onclick = async () => {
      const o = gen.options[gen.chosen];
      if (lineCrossesZone(o.line) && !confirm('Deze route gaat door een verboden gebied. Toch opslaan?')) return;
      try {
        if (gen.editPath) {
          const r = state.paths.find(x => x.id === gen.editPath);
          await api('/api/admin/path', { id: gen.editPath, name: (r && r.name) || 'Route', line: o.line, via: gen.free ? [] : gen.via });
          App.toast('💾 Route opgeslagen', 'good');
        } else {
          if (gen.replace && !confirm('Alle huidige punten (met hun vragen) worden vervangen. Doorgaan?')) return;
          const old = gen.replacePaths ? state.paths.map(p => p.id) : [];
          const r = await api('/api/admin/routegen/apply', { line: o.line, via: gen.free ? [] : gen.via, side: o.side, count: Number($('genCount').value), replace: gen.replace,
            replaceMid: gen.replaceMid && !gen.replace, fill: gen.fill, photoEvery: gen.photoEvery });
          for (const id of old) await api('/api/admin/path/' + id, null, 'DELETE');
          // Start of finish versleept? Dan verhuizen de start- en finishpunten mee.
          const first = state.points[0], fin = finishPoint(), a = o.line[0], z = o.line[o.line.length - 1];
          if (!gen.replace && first && App.distance(first, { lat: a[0], lng: a[1] }) > 5) await api('/api/admin/point', { ...first, lat: a[0], lng: a[1] });
          if (!gen.replace && fin && App.distance(fin, { lat: z[0], lng: z[1] }) > 5) await api('/api/admin/point', { ...fin, lat: z[0], lng: z[1] });
          App.toast(r.added ? `✅ Route opgeslagen, ${r.added} punten${gen.fill ? ' met opdrachten' : ''} toegevoegd. Bekijk ze bij stap 3.` : '✅ Route opgeslagen', 'good');
          gen.tour = null;
        }
        gen.options = null; gen.via = []; gen.editPath = null; gen.free = false; layers.gen.clearLayers(); renderTab(); drawGen();
      } catch (e) { App.toast(e.message, 'bad'); }
    };
  }

  // Looproutes (de echte weg om het bos heen)
  function renderPaths() {
    const el = $('tab');
    if (!gen.start && state.points.length) gen.start = { lat: state.points[0].lat, lng: state.points[0].lng };
    if (!gen.end && state.points.length > 1) { const l = state.points[state.points.length - 1]; gen.end = { lat: l.lat, lng: l.lng }; }
    el.innerHTML = genCard() + `<p class="muted" style="font-size:.85em">Leg vast welke wegen de teams lopen. Verstopte schatten worden langs deze routes geplaatst. Een route die door een verboden gebied loopt, wordt rood weergegeven.</p>
      ${state.paths.map(r => `<div class="list-item" data-path="${r.id}"><div class="grow"><b>${esc(r.name)}</b>
        <div class="muted" style="font-size:.8em">${r.line.length} punten · ${App.fmtDist(lineLength(r.line))}${lineCrossesZone(r.line) ? ' · <span style="color:var(--bad)">⚠️ door verboden gebied</span>' : ' · ✅ buiten het bos'}</div></div>
        <button class="btn danger small">Verwijderen</button></div>`).join('')}
      <button class="btn block" id="addPath">✏️ Looproute tekenen</button>
      <label style="display:flex;gap:8px;color:var(--text);margin-top:12px"><input type="checkbox" id="showPath" ${state.settings.showPath ? 'checked' : ''}> Route ook aan de teams laten zien</label>`;
    el.querySelectorAll('[data-path]').forEach(li => {
      li.querySelector('button').onclick = async () => { if (confirm('Route verwijderen?')) await api('/api/admin/path/' + li.dataset.path, null, 'DELETE'); };
      li.onclick = e => { if (!e.target.closest('button')) map.fitBounds(state.paths.find(r => r.id === li.dataset.path).line); };
    });
    $('showPath').onchange = e => api('/api/admin/settings', { showPath: e.target.checked });
    bindGen();
    drawGen();
    $('addPath').onclick = () => {
      draft = [];
      drawDraft();
      setMode('path', 'Tik langs de weg, bocht voor bocht · <button class="btn small" id="pathUndo">↶</button> <button class="btn small" id="pathDone">Klaar</button> <button class="btn ghost small" id="pathCancel">Stop</button>');
      $('pathUndo').onclick = e => { e.stopPropagation(); draft.pop(); drawDraft(); };
      $('pathDone').onclick = async e => {
        e.stopPropagation();
        if (draft.length < 2) return App.toast('Minstens 2 punten nodig', 'bad');
        if (lineCrossesZone(draft) && !confirm('Deze route gaat door een verboden gebied. Toch opslaan?')) return;
        const name = prompt('Naam van de route', 'Route linksom');
        if (name === null) return;
        try { await api('/api/admin/path', { name, line: draft }); } catch (err) { App.toast(err.message, 'bad'); }
        draft = []; drawDraft(); setMode(null);
      };
      $('pathCancel').onclick = e => { e.stopPropagation(); draft = []; drawDraft(); setMode(null); };
    };
  }

  function lineLength(line) {
    let m = 0;
    for (let i = 1; i < line.length; i++) m += App.distance({ lat: line[i - 1][0], lng: line[i - 1][1] }, { lat: line[i][0], lng: line[i][1] });
    return m;
  }

  // Verborgen schatten
  function renderTreasures(el = $('tab')) {
    el.innerHTML = `<p class="muted" style="font-size:.85em">Schatten zijn onzichtbaar tot een team er binnen ${state.settings.treasureReveal} m langs loopt. Wie hem als eerste pakt krijgt alle punten, latere teams de helft. In een verboden gebied kun je geen schat leggen.</p>
      <div class="card stack" style="padding:14px">
        <b>Automatisch langs de looproute</b>
        <div class="grid2"><div><label>Aantal</label><input id="scCount" type="number" value="5" min="1" max="30"></div>
        <div><label>Punten per schat</label><input id="scPts" type="number" value="50" min="0"></div></div>
        <button class="btn" id="scatter" ${state.paths.length ? '' : 'disabled'}>💎 Verstop langs de route</button>
        ${state.paths.length ? '' : '<div class="muted" style="font-size:.8em">Teken eerst een looproute onder 🛤️ Route.</div>'}
      </div>
      <button class="btn ghost block" id="addTreasure" style="margin:12px 0">➕ Zelf een schat op de kaart zetten</button>
      ${state.treasures.map(t => `<div class="list-item" data-tr="${t.id}">
        <div style="font-size:1.4em">💎</div>
        <div class="grow"><input data-f="name" value="${esc(t.name)}" style="padding:.4em .6em"><div class="muted" style="font-size:.8em;margin-top:4px">${Object.keys(t.claims || {}).length}× gevonden</div></div>
        <input data-f="points" type="number" value="${t.points}" style="width:70px;padding:.4em">
        <button class="btn small" data-save>✓</button><button class="btn danger small" data-del>✕</button></div>`).join('')}`;
    $('addTreasure').onclick = () => setMode('treasure', 'Tik op de kaart waar de schat moet liggen');
    $('scatter').onclick = async () => {
      try {
        const r = await api('/api/admin/scatter', { count: Number($('scCount').value), points: Number($('scPts').value) });
        App.toast(`💎 ${r.made} schatten verstopt. Sleep ze eventueel precies op de weg.`, 'good');
      } catch (e) { App.toast(e.message, 'bad'); }
    };
    el.querySelectorAll('[data-tr]').forEach(li => {
      const t = state.treasures.find(x => x.id === li.dataset.tr);
      li.onclick = e => { if (!e.target.closest('button,input')) map.setView([t.lat, t.lng], 17); };
      li.querySelector('[data-save]').onclick = async () => {
        try { await api('/api/admin/treasure', { ...t, name: li.querySelector('[data-f=name]').value, points: Number(li.querySelector('[data-f=points]').value) }); App.toast('Opgeslagen', 'good'); }
        catch (e) { App.toast(e.message, 'bad'); }
      };
      li.querySelector('[data-del]').onclick = async () => { if (confirm('Schat verwijderen?')) await api('/api/admin/treasure/' + t.id, null, 'DELETE'); };
    });
  }

  // Foto's beoordelen
  // ---- foto's beoordelen ----
  const teamName = id => (state.teams.find(t => t.id === id) || {}).name || '?';
  const fileName = p => `${teamName(p.teamId)} - ${p.pointName}.jpg`.replace(/[\\/:*?"<>|]/g, '');

  // Schuifje van 0 tot het maximum van het punt, met goed- en afkeurknop
  function judgeHtml(p) {
    const max = p.max ?? 100;
    const val = p.status === 'goed' ? p.points ?? max : max;
    return `<div><label>Punten: <b data-val="${p.id}">${val}</b> van ${max}</label>
      <input type="range" min="0" max="${max}" step="5" value="${val}" data-slider="${p.id}" style="width:100%"></div>
      <div class="row" style="gap:8px">
        <button class="btn grow" data-ok="${p.id}">✅ ${p.status === 'goed' ? 'Punten aanpassen' : 'Goedkeuren'}</button>
        <button class="btn danger" data-no="${p.id}">❌ Afkeuren</button></div>`;
  }

  function bindJudge(root, done) {
    root.querySelectorAll('[data-slider]').forEach(s => { s.oninput = () => { root.querySelector(`[data-val="${s.dataset.slider}"]`).textContent = s.value; }; });
    root.querySelectorAll('[data-ok],[data-no]').forEach(b => {
      b.onclick = async () => {
        const id = b.dataset.ok || b.dataset.no;
        const slider = root.querySelector(`[data-slider="${id}"]`);
        try {
          const r = await api('/api/admin/photo/' + id, { approve: !!b.dataset.ok, points: slider ? Number(slider.value) : undefined });
          App.toast(r.approve ? `✅ Goedgekeurd: +${r.points} punten` : '❌ Afgekeurd', r.approve ? 'good' : 'bad');
          if (done) done();
        } catch (e) { App.toast(e.message, 'bad'); }
      };
    });
  }

  function showPhotoModal(ph) {
    const m = $('photoModal'), c = $('photoModalCard');
    c.innerHTML = `<h3>📸 Nieuwe foto van ${esc(ph.teamName || teamName(ph.teamId))}</h3>
      <div class="muted">${esc(ph.pointName)}</div>
      <img src="/foto/${ph.id}" style="width:100%;max-height:50vh;object-fit:contain;border-radius:10px;background:#000">
      ${judgeHtml(ph)}
      <button class="btn ghost block" id="pmLater">Later beoordelen (staat bij Foto's)</button>`;
    const close = () => m.classList.remove('show');
    bindJudge(c, close);
    $('pmLater').onclick = close;
    m.onclick = e => { if (e.target === m) close(); };
    m.classList.add('show');
  }

  function renderPhotos() {
    const el = $('tab');
    const label = { wacht: '⏳ wacht op beoordeling', goed: '✅ goedgekeurd', afgekeurd: '❌ afgekeurd' };
    el.innerHTML = `<p class="muted" style="font-size:.85em">Goedgekeurde foto's komen in het <a href="/album" target="_blank">album</a> en op het tv-scherm. Alle foto's blijven hier bewaard om te downloaden.</p>
      ${state.photos.length ? '<button class="btn ghost block" id="dlAll">⬇️ Alle foto\'s downloaden</button>' : ''}
      ${[...state.photos].sort((a, b) => (a.status === 'wacht' ? 0 : 1) - (b.status === 'wacht' ? 0 : 1)).map(p => `
        <div class="card stack" style="padding:10px;margin:10px 0">
          <a href="/foto/${p.id}" target="_blank"><img src="/foto/${p.id}" loading="lazy" style="width:100%;border-radius:10px;display:block;max-height:260px;object-fit:cover"></a>
          <div class="row"><div class="grow"><b>${esc(teamName(p.teamId))}</b> · ${esc(p.pointName)}
            <div class="muted" style="font-size:.8em">${label[p.status]}${p.status === 'goed' ? ` · ${p.points ?? p.max} pt` : ''}</div></div>
            <a class="btn ghost small" href="/foto/${p.id}" download="${esc(fileName(p))}">⬇️</a></div>
          ${judgeHtml(p)}
        </div>`).join('') || '<p class="muted">Nog geen foto\'s.</p>'}`;
    bindJudge(el);
    if ($('dlAll')) $('dlAll').onclick = () => state.photos.forEach((p, i) => setTimeout(() => {
      const a = document.createElement('a');
      a.href = '/foto/' + p.id; a.download = fileName(p);
      document.body.appendChild(a); a.click(); a.remove();
    }, i * 600));
  }

  function renderPointForm(p, el = $('tab')) {
    el.innerHTML = `
      <button class="btn ghost small" id="back">← Alle punten</button>
      <div class="stack" style="margin-top:12px">
        <div class="muted" style="font-size:.85em">Het stuk route naar dit punt licht op de kaart <b style="color:var(--accent)">blauw</b> op.</div>
        <div><label>Naam</label><input id="f_name" value="${esc(p.name)}"></div>
        <div><label>Soort</label><select id="f_type">${Object.entries(TYPES).map(([k, v]) => `<option value="${k}" ${p.type === k ? 'selected' : ''}>${v}</option>`).join('')}</select></div>
        <div><label>Aanwijzing bij onthullen (zien ze onderweg)</label><textarea id="f_intro">${esc(p.intro)}</textarea></div>
        <div data-show="vraag keuze opdracht foto"><label>Vraag of opdracht (zien ze pas bij het punt)</label><textarea id="f_question">${esc(p.question)}</textarea>
          <button class="btn ghost small" id="idea" style="margin-top:6px">💡 Verzin een opdracht voor mij</button></div>
        <div data-show="vraag"><label>Goede antwoorden, scheiden met | (leeg = elk antwoord goed)</label><input id="f_answers" value="${esc(p.answers)}" placeholder="bijv. 12|twaalf"></div>
        <div data-show="keuze"><label>Antwoordopties (één per regel)</label><textarea id="f_options">${esc((p.options || []).join('\n'))}</textarea></div>
        <div data-show="keuze"><label>Nummer van het goede antwoord (1 = eerste)</label><input id="f_correct" type="number" min="1" value="${(Number(p.correct) || 0) + 1}"></div>
        <div data-show="vraag keuze opdracht foto"><label>Hint (kost ${state.settings.hintCost} pt)</label><input id="f_hint" value="${esc(p.hint)}"></div>
        <div class="grid2">
          <div><label>Punten</label><input id="f_points" type="number" min="0" value="${p.points}"></div>
          <div><label>Straal (m)</label><input id="f_radius" type="number" min="5" value="${p.radius}"></div>
          <div><label>Letter voor codewoord</label><input id="f_letter" maxlength="3" value="${esc(p.letter)}"></div>
        </div>
        <div class="card" style="padding:12px;background:rgba(77,210,255,.06)">
          <b style="font-size:.9em">🛤️ Dit stuk route (van het vorige punt hiernaartoe)</b>
          <label style="display:flex;gap:8px;align-items:center;color:var(--text);margin:8px 0 0"><input type="checkbox" id="f_kompas" ${p.kompas ? 'checked' : ''}> 🧭 Alleen kompas: geen lijn of kaart op dit stuk</label>
        </div>
        <div class="muted" style="font-size:.8em">Positie: ${p.lat.toFixed(5)}, ${p.lng.toFixed(5)} · <a href="https://www.google.com/maps/search/?api=1&query=${p.lat},${p.lng}" target="_blank">open in Google Maps</a></div>
        <div class="row"><button class="btn grow" id="save">Opslaan</button><button class="btn danger" id="del">Verwijderen</button></div>
      </div>`;
    const syncType = () => el.querySelectorAll('[data-show]').forEach(d => { d.style.display = d.dataset.show.split(' ').includes($('f_type').value) ? '' : 'none'; });
    $('f_type').onchange = syncType;
    syncType();
    // Hulp: vult een passend idee in voor het gekozen soort punt; pas daarna nog aan en sla op
    $('idea').onclick = async () => {
      if ($('f_type').value === 'checkin') { $('f_type').value = 'vraag'; syncType(); }
      // Eerst een idee passend bij de ingestelde doelgroep; lukt dat niet, dan een idee uit de vaste lijst
      let idea;
      try { idea = await api('/api/admin/idea?type=' + encodeURIComponent($('f_type').value)); } catch { idea = pickIdea($('f_type').value); }
      $('f_question').value = idea.question;
      $('f_hint').value = idea.hint || '';
      if (idea.answers !== undefined) $('f_answers').value = idea.answers;
      if (idea.options) { $('f_options').value = idea.options.join('\n'); $('f_correct').value = idea.correct + 1; }
      dirty = true;
      App.toast('💡 Idee ingevuld. Pas het gerust aan en druk op Opslaan.', 'good');
    };
    $('back').onclick = () => { selected = null; renderTab(); draw(); };
    $('save').onclick = async () => {
      const cur = state.points.find(x => x.id === p.id) || p;
      try {
        await api('/api/admin/point', {
          id: p.id, lat: cur.lat, lng: cur.lng,
          name: $('f_name').value, type: $('f_type').value, intro: $('f_intro').value, question: $('f_question').value,
          answers: $('f_answers').value, options: $('f_options').value.split('\n').map(s => s.trim()).filter(Boolean),
          correct: Number($('f_correct').value) - 1, hint: $('f_hint').value, points: Number($('f_points').value),
          radius: Number($('f_radius').value), letter: $('f_letter').value.trim().toUpperCase(), kompas: $('f_kompas').checked,
        });
        App.toast('Opgeslagen', 'good');
        selected = null;
        renderTab();
      } catch (e) { App.toast(e.message, 'bad'); }
    };
    $('del').onclick = async () => {
      if (!confirm(`"${p.name}" verwijderen?`)) return;
      await api('/api/admin/point/' + p.id, null, 'DELETE');
      selected = null;
      renderTab();
    };
  }

  // Teams
  let openTeam = null;
  function renderTeams() {
    const el = $('tab');
    el.innerHTML = `<p class="hint">Tik op een team om naam, pincode of kleur te veranderen. Met "start bij punt" laat je teams op een ander punt beginnen, zodat ze niet achter elkaar aan lopen.</p>
      <div class="stack" style="margin-top:12px">${state.teams.map(t => `
        <details class="section team-row" data-team="${t.id}" ${openTeam === t.id ? 'open' : ''}>
          <summary><span class="dot" style="background:${esc(t.color)}"></span><b class="grow">${esc(t.name)}</b><span class="muted" style="font-size:.85em">🔑 ${esc(t.pin)} · start ${(t.offset || 0) + 1}</span></summary>
          <div class="grid2">
            <div><label>Naam</label><input data-f="name" value="${esc(t.name)}"></div>
            <div><label>Pincode of wachtwoord</label><input data-f="pin" value="${esc(t.pin)}"></div>
            <div><label>Kleur</label><input data-f="color" type="color" value="${esc(t.color)}"></div>
            <div><label>Start bij punt</label><input data-f="offset" type="number" min="1" value="${(t.offset || 0) + 1}"></div>
          </div>
          <div class="row" style="margin-top:10px"><button class="btn small grow" data-save>Opslaan</button><button class="btn danger small" data-del>Verwijderen</button></div>
        </details>`).join('') || '<p class="muted">Nog geen teams.</p>'}</div>
      <button class="btn block" id="addTeam" style="margin-top:12px">➕ Team toevoegen</button>`;
    el.querySelectorAll('details[data-team]').forEach(d => { d.ontoggle = () => { if (d.open) openTeam = d.dataset.team; else if (openTeam === d.dataset.team) openTeam = null; }; });
    $('addTeam').onclick = async () => {
      const colors = ['#ff7a3d', '#3ee08f', '#4dd2ff', '#ffc44d', '#ff5ec4', '#b06bff'];
      const t = await api('/api/admin/team', { name: `Team ${state.teams.length + 1}`, color: colors[state.teams.length % colors.length], offset: state.teams.length });
      if (t && t.id) { openTeam = t.id; if (!state.teams.some(x => x.id === t.id)) state.teams.push(t); renderTab(); }
    };
    el.querySelectorAll('[data-team]').forEach(card => {
      const f = k => card.querySelector(`[data-f=${k}]`).value;
      card.querySelector('[data-save]').onclick = async () => {
        try { await api('/api/admin/team', { id: card.dataset.team, name: f('name'), pin: f('pin'), color: f('color'), offset: Number(f('offset')) - 1 }); App.toast('Team opgeslagen', 'good'); }
        catch (e) { App.toast(e.message, 'bad'); }
      };
      card.querySelector('[data-del]').onclick = async () => {
        if (confirm('Team en zijn voortgang verwijderen?')) await api('/api/admin/team/' + card.dataset.team, null, 'DELETE');
      };
    });
  }

  // Verboden zones
  function renderZones(el = $('tab')) {
    el.innerHTML = `<p class="muted" style="font-size:.85em;margin:0">Teams krijgen een rode waarschuwing en trilling als ze in een verboden zone lopen, bijvoorbeeld het bos na zonsondergang.</p>
      ${state.zones.map(z => `<div class="list-item" data-zone="${z.id}"><div class="grow"><b>${esc(z.name)}</b><div class="muted" style="font-size:.8em">${z.polygon.length} hoeken</div></div><button class="btn small" data-edit>✏️ Vorm</button><button class="btn danger small" data-del>✕</button></div>`).join('')}
      <button class="btn block" id="addZone">✏️ Zone tekenen</button>
      <div class="row" style="margin-top:8px"><input id="areaQ" placeholder="Of zoek een gebied, bijv. Centrum, Den Haag" enterkeyhint="search"><button class="btn ghost small" id="areaGo">🔍</button></div>
      <div id="areaRes"></div>`;
    const areaSearch = async () => {
      const q = $('areaQ').value.trim(), box = $('areaRes');
      if (q.length < 2) return;
      box.innerHTML = '<p class="muted" style="font-size:.85em">Zoeken…</p>';
      try {
        const res = await api('/api/admin/gebied?q=' + encodeURIComponent(q));
        box.innerHTML = res.length ? res.map((r, i) => `<div class="list-item" data-area="${i}"><div class="grow" style="font-size:.85em"><b>${esc(r.name.split(',').slice(0, 2).join(','))}</b><div class="muted">${esc(r.name.split(',').slice(2, 4).join(','))} · ${r.polygon.length} hoeken</div></div><button class="btn small">⛔ Verbieden</button></div>`).join('')
          : '<p class="muted" style="font-size:.85em">Geen gebied met een omtrek gevonden. Probeer een wijk, park of plaatsnaam, of teken de zone zelf.</p>';
        box.querySelectorAll('[data-area]').forEach(li => {
          const r = res[li.dataset.area];
          const show = () => { layers.draft.clearLayers(); L.polygon(r.polygon, { color: '#ffc44d', weight: 3, fillOpacity: 0.2 }).addTo(layers.draft); map.fitBounds(r.polygon, { padding: [30, 30] }); };
          li.onclick = e => { if (!e.target.closest('button')) show(); };
          li.querySelector('button').onclick = async () => {
            show();
            const name = prompt('Naam van het verboden gebied', r.name.split(',')[0] + ' (verboden)');
            if (name === null) return layers.draft.clearLayers();
            try { await api('/api/admin/zone', { name, polygon: r.polygon }); App.toast('⛔ Verboden gebied toegevoegd', 'good'); }
            catch (err) { App.toast(err.message, 'bad'); }
            layers.draft.clearLayers();
          };
        });
      } catch (e) { box.innerHTML = `<p class="muted">${esc(e.message)}</p>`; }
    };
    $('areaGo').onclick = areaSearch;
    $('areaQ').onkeydown = e => { if (e.key === 'Enter') areaSearch(); };
    el.querySelectorAll('[data-zone]').forEach(li => {
      li.querySelector('[data-del]').onclick = async () => { if (confirm('Zone verwijderen?')) await api('/api/admin/zone/' + li.dataset.zone, null, 'DELETE'); };
      li.querySelector('[data-edit]').onclick = () => editZoneShape(state.zones.find(z => z.id === li.dataset.zone));
      li.onclick = e => { if (!e.target.closest('button')) map.fitBounds(state.zones.find(z => z.id === li.dataset.zone).polygon); };
    });
    $('addZone').onclick = () => {
      draft = [];
      drawDraft();
      setMode('zone', 'Tik de hoeken van de zone aan · <button class="btn small" id="zoneDone">Klaar</button> <button class="btn ghost small" id="zoneCancel">Stop</button>');
      $('zoneDone').onclick = async e => {
        e.stopPropagation();
        if (draft.length < 3) return App.toast('Minstens 3 hoeken nodig', 'bad');
        const name = prompt('Naam van de zone', 'Bos (na zonsondergang verboden)');
        if (name === null) return;
        try { await api('/api/admin/zone', { name, polygon: draft }); } catch (err) { App.toast(err.message, 'bad'); }
        draft = []; drawDraft(); setMode(null);
      };
      $('zoneCancel').onclick = e => { e.stopPropagation(); draft = []; drawDraft(); setMode(null); };
    };
  }

  // Vorm van een zone aanpassen: hoeken slepen, plusjes voor extra hoeken, gekozen hoek weghalen
  function editZoneShape(zone) {
    const poly = zone.polygon.map(c => [...c]);
    let sel = null;
    document.body.classList.add('editing');
    scrollTo(0, 0);
    map.invalidateSize();
    setMode('zoneEdit', '<div style="font-size:.85em;margin-bottom:6px">Sleep de gele bolletjes · tik ＋ voor een extra hoek</div><button class="btn small" id="zDel">Hoek weg</button> <button class="btn small" id="zSave">Opslaan</button> <button class="btn ghost small" id="zCancel">Stop</button>');
    map.fitBounds(poly, { paddingTopLeft: [30, 30], paddingBottomRight: [30, 110], animate: false });
    const shape = L.polygon(poly, { color: '#ffc44d', weight: 3, fillOpacity: 0.15, interactive: false });
    function redraw() {
      layers.draft.clearLayers();
      shape.setLatLngs(poly).addTo(layers.draft);
      poly.forEach((c, i) => {
        const m = L.marker(c, { draggable: true, zIndexOffset: 2000,
          icon: L.divIcon({ className: '', html: `<div class="vtx ${sel === i ? 'sel' : ''}"></div>`, iconSize: [24, 24], iconAnchor: [12, 12] }) }).addTo(layers.draft);
        m.on('drag', () => { const ll = m.getLatLng(); poly[i] = [ll.lat, ll.lng]; shape.setLatLngs(poly); });
        m.on('dragend', redraw);
        m.on('click', () => { sel = i; redraw(); });
        const n = poly[(i + 1) % poly.length];
        const mid = L.marker([(c[0] + n[0]) / 2, (c[1] + n[1]) / 2], { zIndexOffset: 1500,
          icon: L.divIcon({ className: '', html: '<div class="mid">＋</div>', iconSize: [22, 22], iconAnchor: [11, 11] }) }).addTo(layers.draft);
        mid.on('click', () => { poly.splice(i + 1, 0, [(c[0] + n[0]) / 2, (c[1] + n[1]) / 2]); sel = i + 1; redraw(); });
      });
    }
    redraw();
    const stop = () => { layers.draft.clearLayers(); setMode(null); document.body.classList.remove('editing'); map.invalidateSize(); };
    $('zDel').onclick = e => {
      e.stopPropagation();
      if (sel == null) return App.toast('Tik eerst een hoek aan');
      if (poly.length <= 3) return App.toast('Een zone heeft minstens 3 hoeken', 'bad');
      poly.splice(sel, 1); sel = null; redraw();
    };
    $('zSave').onclick = async e => {
      e.stopPropagation();
      try { await api('/api/admin/zone', { id: zone.id, name: zone.name, polygon: poly }); App.toast('Zone opgeslagen', 'good'); stop(); }
      catch (err) { App.toast(err.message, 'bad'); }
    };
    $('zCancel').onclick = e => { e.stopPropagation(); stop(); };
  }

  // Live volgen
  function renderLive() {
    const el = $('tab');
    const rows = state.scoreboard;
    el.innerHTML = rows.map(r => {
      const t = state.teams.find(x => x.id === r.id);
      const pr = state.progress[r.id];
      const route = routeFor(t);
      const cur = route.find(p => !(pr && pr.results[p.id] && pr.results[p.id].done));
      const pos = pr && pr.pos;
      return `<div class="section" style="margin-bottom:8px">
        <div class="row"><span class="dot" style="background:${esc(r.color)}"></span><b class="grow">${esc(r.name)}</b><b>${r.score} pt</b></div>
        <div class="bar"><div style="width:${r.total ? (r.done / r.total) * 100 : 0}%"></div></div>
        <div class="muted" style="font-size:.85em;margin:6px 0">${r.done}/${r.total} · nu: ${cur ? esc(cur.name) + (pr?.results[cur.id]?.arrivedAt ? ' (ingecheckt)' : ' (onderweg)') : '🏁 binnen'}
          ${pos ? `· gezien ${Math.round((Date.now() - pos.ts) / 60000)} min geleden` : '· nog geen gps'}</div>
        <div class="row wrap">
          ${pos ? `<button class="btn ghost small" data-find="${r.id}">📍 Toon</button>` : ''}
          ${cur ? `<button class="btn ghost small" data-skip="${r.id}">⏭️ Punt overslaan</button>` : ''}
          <button class="btn ghost small" data-reset="${r.id}">🔄 Team resetten</button>
        </div></div>`;
    }).join('') || '<p class="muted">Nog geen teams.</p>';
    el.insertAdjacentHTML('beforeend', '<details class="section" style="margin-top:18px"><summary class="muted">Noodknop</summary><button class="btn danger small" id="liveReset">🔄 Hele spel resetten (alle scores op 0)</button></details>');
    $('liveReset').onclick = resetAll;
    el.querySelectorAll('[data-find]').forEach(b => { b.onclick = () => { const p = state.progress[b.dataset.find].pos; map.setView([p.lat, p.lng], 17); }; });
    el.querySelectorAll('[data-skip]').forEach(b => { b.onclick = async () => { if (confirm('Dit team naar het volgende punt zetten?')) await api('/api/admin/skip/' + b.dataset.skip, {}); }; });
    el.querySelectorAll('[data-reset]').forEach(b => { b.onclick = async () => { if (confirm('Alle voortgang van dit team wissen?')) await api('/api/admin/reset', { teamId: b.dataset.reset }); }; });
  }

  function routeFor(team) {
    const pts = state.points;
    const rot = arr => { const k = arr.length ? ((team.offset || 0) % arr.length) : 0; return [...arr.slice(k), ...arr.slice(0, k)]; };
    if (!state.settings.lastIsFinish || pts.length < 3) return rot(pts);
    return [...rot(pts.slice(0, -1)), pts[pts.length - 1]];
  }

  // ---- stappenplan: een dropping maken in vaste volgorde ----
  const STEPS = [
    { icon: '🏁', name: 'Start & finish', short: 'Start' },
    { icon: '🛤️', name: 'Route & verboden gebied', short: 'Route' },
    { icon: '📍', name: 'Punten & opdrachten', short: 'Punten' },
    { icon: '💎', name: 'Schatten', short: 'Schatten' },
    { icon: '⚙️', name: 'Instellingen', short: 'Klaar' },
  ];
  let step = 0;
  const finishPoint = () => (state.settings.lastIsFinish && state.points.length > 1 ? state.points[state.points.length - 1] : null);
  const stepDone = i => [
    () => state.points.length >= 2,
    () => state.paths.length > 0,
    () => state.points.length > 2 && state.points.every(p => p.type === 'checkin' || p.question),
    () => state.treasures.length > 0,
    () => !state.settings.testMode,
  ][i]();

  function renderSteps() {
    const el = $('tab');
    if (step === 2 && state.points.find(x => x.id === selected)) {
      el.innerHTML = stepHeader() + '<div id="stepBody"></div>';
      bindStepHeader();
      renderPointForm(state.points.find(x => x.id === selected), $('stepBody'));
      drawFocus();
      return;
    }
    el.innerHTML = stepHeader() + '<div id="stepBody" class="stack"></div>' + `
      <div class="row" style="margin-top:16px">
        <button class="btn ghost" id="stepPrev" ${step === 0 ? 'disabled' : ''}>← Vorige</button>
        <div class="grow"></div>
        ${step < STEPS.length - 1 ? `<button class="btn" id="stepNext">${STEPS[step + 1].short} →</button>` : ''}
      </div>`;
    bindStepHeader();
    $('stepPrev').onclick = () => { step--; selected = null; renderTab(); draw(); };
    if ($('stepNext')) $('stepNext').onclick = () => { step++; selected = null; renderTab(); draw(); };
    [stepStartFinish, stepRoute, stepPoints, stepTreasures, stepSettings][step]($('stepBody'));
    if (step === 1) drawGen(); else layers.gen.clearLayers();
    drawFocus();
  }

  function stepHeader() {
    return `<div class="stepper">${STEPS.map((s, i) => `<button class="${i === step ? 'on' : ''} ${stepDone(i) ? 'done' : ''}" data-step="${i}" title="${s.name}">
      <span class="step-nr">${stepDone(i) ? '✓' : s.icon}</span><span class="step-name">${s.short}</span></button>`).join('')}</div>
      <h2 class="step-title"><small>Stap ${step + 1} van ${STEPS.length}</small>${STEPS[step].icon} ${STEPS[step].name}</h2>`;
  }
  function bindStepHeader() {
    document.querySelectorAll('[data-step]').forEach(b => { b.onclick = () => { step = Number(b.dataset.step); selected = null; renderTab(); draw(); }; });
  }
  const hint = html => `<p class="hint">${html}</p>`;

  // Stap 1: start en finish
  function stepStartFinish(el) {
    const first = state.points[0], fin = finishPoint();
    if (!gen.start && first) gen.start = { lat: first.lat, lng: first.lng };
    if (!gen.end && fin) gen.end = { lat: fin.lat, lng: fin.lng };
    const at = c => (c ? `<span style="color:var(--good)">✓ gekozen</span>` : '<span class="muted">nog niet gekozen</span>');
    el.innerHTML = hint('Bepaal waar de teams worden afgezet en waar de tocht eindigt. Kies een knop en klik daarna op de kaart. Voor een rondwandeling kies je voor de finish dezelfde plek als de start.') + `
      <div class="list-item"><span class="dot" style="background:#ff7a3d"></span><div class="grow"><b>Start (dropplek)</b><div style="font-size:.85em">${at(gen.start)}</div></div><button class="btn ghost small" id="pickStart">📍 Kies op kaart</button></div>
      <div class="list-item"><span class="dot" style="background:#3ee08f"></span><div class="grow"><b>Finish</b><div style="font-size:.85em">${at(gen.end)}</div></div><button class="btn ghost small" id="pickEnd">🏁 Kies op kaart</button></div>
      <button class="btn block" id="sfSave" ${gen.start && gen.end ? '' : 'disabled'}>✅ Start en finish vastzetten</button>
      ${hint(first ? 'Vastzetten verplaatst het eerste punt naar de start en het laatste punt (de finish) naar de finish.' : 'Vastzetten maakt een startpunt en een finishpunt met het codewoord aan.')}`;
    $('pickStart').onclick = () => setMode('pickStart', 'Tik op de kaart waar de teams gedropt worden');
    $('pickEnd').onclick = () => setMode('pickEnd', 'Tik op de kaart waar de finish is');
    $('sfSave').onclick = async () => {
      try {
        const base = { radius: state.settings.radius };
        if (state.points.length >= 2) {
          await api('/api/admin/point', { ...state.points[0], ...gen.start });
          await api('/api/admin/point', { ...state.points[state.points.length - 1], ...gen.end });
        } else {
          for (const p of [...state.points]) await api('/api/admin/point/' + p.id, null, 'DELETE');
          await api('/api/admin/point', { ...base, ...gen.start, name: 'Start', type: 'checkin', points: 50, intro: 'Welkom bij de dropping! Check hier in om te beginnen.' });
          await api('/api/admin/point', { ...base, ...gen.end, name: 'Finish', type: 'vraag', points: 150, intro: 'De laatste etappe!',
            question: 'Welk woord vormen alle verzamelde letters?', answers: state.settings.codeword || 'drop' });
        }
        App.toast('✅ Start en finish staan vast', 'good');
        step = 1; renderTab(); draw();
      } catch (e) { App.toast(e.message, 'bad'); }
    };
  }

  // Stap 2: de route tussen start en finish
  function stepRoute(el) {
    if (!gen.start && state.points.length) gen.start = { lat: state.points[0].lat, lng: state.points[0].lng };
    const fp = finishPoint();
    if (!gen.end && fp) gen.end = { lat: fp.lat, lng: fp.lng };
    el.innerHTML = hint('Leg de route vast waarover de teams lopen. Stel eerst de verboden gebieden in; alle automatisch berekende routes lopen daar omheen. Kies daarna een complete tocht van een vaste duur, een route tussen start en finish, of teken de route zelf.') +
      `<details class="section" ${state.zones.length ? '' : 'open'}><summary>⛔ Verboden gebied <span class="muted">(${state.zones.length})</span></summary><div id="zoneBox" class="stack"></div></details>` +
      (gen.options ? '' : tourCard()) +
      genCard(true).replace('Route automatisch maken', 'Automatisch over paden') + `
      ${state.paths.map(r => `<div class="list-item" data-path="${r.id}"><div class="grow"><b>${esc(r.name)}</b>
        <div class="muted" style="font-size:.8em">${App.fmtDist(lineLength(r.line))}${lineCrossesZone(r.line) ? ' · <span style="color:var(--bad)">⚠️ door verboden gebied</span>' : ' · ✅ buiten het bos'}</div></div>
        <button class="btn ghost small" data-editpath>✏️ Verslepen</button><button class="btn danger small" data-delpath>✕</button></div>`).join('')}
      <button class="btn ghost block" id="drawPath">✏️ Zelf een route tekenen</button>`;
    bindGen();
    bindTour();
    renderZones($('zoneBox'));
    el.querySelectorAll('[data-path]').forEach(li => {
      li.querySelector('[data-delpath]').onclick = async () => { if (confirm('Route verwijderen?')) await api('/api/admin/path/' + li.dataset.path, null, 'DELETE'); };
      li.querySelector('[data-editpath]').onclick = () => editPath(state.paths.find(r => r.id === li.dataset.path));
      li.onclick = e => { if (!e.target.closest('button')) map.fitBounds(state.paths.find(r => r.id === li.dataset.path).line); };
    });
    $('drawPath').onclick = () => {
      draft = gen.start ? [[gen.start.lat, gen.start.lng]] : [];
      drawDraft();
      setMode('path', 'Tik langs de weg naar de finish · <button class="btn small" id="pathUndo">↶</button> <button class="btn small" id="pathDone">Klaar</button> <button class="btn ghost small" id="pathCancel">Stop</button>');
      $('pathUndo').onclick = e => { e.stopPropagation(); draft.pop(); drawDraft(); };
      $('pathDone').onclick = async e => {
        e.stopPropagation();
        if (gen.end) draft.push([gen.end.lat, gen.end.lng]);
        if (draft.length < 2) return App.toast('Tik minstens één punt aan', 'bad');
        if (lineCrossesZone(draft) && !confirm('Deze route gaat door een verboden gebied. Toch opslaan?')) return;
        try { await api('/api/admin/path', { name: 'Route', line: draft }); App.toast('🛤️ Route opgeslagen', 'good'); }
        catch (err) { App.toast(err.message, 'bad'); }
        draft = []; drawDraft(); setMode(null);
      };
      $('pathCancel').onclick = e => { e.stopPropagation(); draft = []; drawDraft(); setMode(null); };
    };
    // In het stappenplan alleen de route, punten zet je in de volgende stap zelf
    if ($('genCount') && !gen.tour) { $('genCount').value = 0; $('genCount').min = 0; gen.count = 0; }
  }

  // Stap 3: punten op of naast de route
  function stepPoints(el) {
    const fin = finishPoint();
    el.innerHTML = hint(`Plaats de punten langs de route en geef elk punt een opdracht. Een punt dat je vlak bij de route zet, komt automatisch op de route en op de juiste plek in de volgorde. Klik op een punt in de lijst om de opdracht te bewerken; de knop 💡 vult een passend voorbeeld in.`) + `
      <button class="btn block" id="addPoint">➕ Punt op de route zetten</button>
      ${legWarnings()}
      <div>${state.points.map((x, i) => `
        <div class="list-item" data-id="${x.id}">
          <div class="num">${x === fin ? '🏁' : i + 1}</div>
          <div class="grow"><b>${esc(x.name)}</b><div class="muted" style="font-size:.8em">${TYPES[x.type]}${x.kompas ? ' · 🧭 kompas' : ''}${x.letter ? ' · letter ' + esc(x.letter) : ''} · ${x.points} pt
            ${x.type !== 'checkin' && !x.question ? ' · <span style="color:var(--warn)">nog geen opdracht</span>' : ''}</div></div>
          <button class="btn ghost small" data-up="${i}" ${i === 0 ? 'disabled' : ''}>↑</button>
          <button class="btn ghost small" data-down="${i}" ${i === state.points.length - 1 ? 'disabled' : ''}>↓</button>
        </div>`).join('') || '<p class="muted">Nog geen punten.</p>'}</div>`;
    $('addPoint').onclick = () => setMode('point', 'Tik op of naast de route waar het punt moet komen');
    el.querySelectorAll('.list-item').forEach(li => {
      li.onclick = e => {
        if (e.target.closest('button')) return;
        selected = li.dataset.id;
        const q = state.points.find(x => x.id === selected);
        map.setView([q.lat, q.lng], Math.max(map.getZoom(), 16));
        renderTab(); draw();
      };
    });
    el.querySelectorAll('[data-up],[data-down]').forEach(b => {
      b.onclick = async () => {
        const ids = state.points.map(x => x.id);
        const i = Number(b.dataset.up ?? b.dataset.down), j = b.dataset.up != null ? i - 1 : i + 1;
        [ids[i], ids[j]] = [ids[j], ids[i]];
        try { await api('/api/admin/order', { ids }); } catch (e) { App.toast(e.message, 'bad'); }
      };
    });
  }

  // Stap 4: schatten verstoppen
  function stepTreasures(el) {
    renderTreasures(el);
  }

  // Stap 5: instellingen van de dropping
  function stepSettings(el) {
    renderSettings(el);
    el.insertAdjacentHTML('afterbegin', hint('Stel de naam, het codewoord en de spelregels in. Controleer voor de start dat de testmodus uit staat. De straal en de kompasmodus stel je per punt in bij stap 3.'));
  }

  // ---- markeren op de kaart wat je aan het doen bent ----
  function drawFocus() {
    if (!map) return;
    layers.focus.clearLayers();
    const glow = (line, color) => {
      L.polyline(line, { color, weight: 16, opacity: 0.25, interactive: false }).addTo(layers.focus);
      L.polyline(line, { color, weight: 6, opacity: 0.95, interactive: false }).addTo(layers.focus);
    };
    const ring = (ll, color) => L.marker(ll, { interactive: false, zIndexOffset: -10,
      icon: L.divIcon({ className: '', html: `<div class="focus-ring" style="color:${color}"></div>`, iconSize: [60, 60], iconAnchor: [30, 30] }) }).addTo(layers.focus);
    const p = state.points.find(x => x.id === selected);
    if (p) {
      // Het stuk route naar dit punt licht op: daar gelden de kompasmodus en de straal van dit punt
      const i = state.points.indexOf(p);
      if (i > 0) glow(legBetween(state.points[i - 1], p), '#4dd2ff');
      ring([p.lat, p.lng], '#4dd2ff');
      return;
    }
    if (tab !== 'stappen') return;
    if (step === 0) { if (gen.start) ring([gen.start.lat, gen.start.lng], '#ff7a3d'); if (gen.end) ring([gen.end.lat, gen.end.lng], '#3ee08f'); }
    if (step === 1) state.paths.forEach(r => glow(r.line, '#ffc44d'));
    if (step === 3) state.treasures.forEach(t => ring([t.lat, t.lng], '#ffc44d'));
  }

  // Stuk van de getekende route tussen twee punten (zelfde rekenwijze als bij de spelers)
  function along(line, p) {
    const k = Math.cos(p.lat * Math.PI / 180);
    let best = { at: 0, off: Infinity, ll: null }, cum = 0;
    for (let i = 1; i < line.length; i++) {
      const a = { lat: line[i - 1][0], lng: line[i - 1][1] }, b = { lat: line[i][0], lng: line[i][1] };
      const len = App.distance(a, b), dx = (b.lng - a.lng) * k, dy = b.lat - a.lat;
      const t = dx || dy ? Math.min(1, Math.max(0, (((p.lng - a.lng) * k) * dx + (p.lat - a.lat) * dy) / (dx * dx + dy * dy))) : 0;
      const q = { lat: a.lat + (b.lat - a.lat) * t, lng: a.lng + (b.lng - a.lng) * t };
      const off = App.distance(p, q);
      if (off < best.off) best = { at: cum + len * t, off, ll: q };
      cum += len;
    }
    return best;
  }
  function legBetween(from, to) {
    let best = null;
    for (const r of state.paths) {
      if (r.line.length < 2) continue;
      const a = along(r.line, from), b = along(r.line, to);
      if (!best || a.off + b.off < best.off) best = { line: r.line, a: a.at, b: b.at, off: a.off + b.off };
    }
    if (!best || best.off > 600) return [[from.lat, from.lng], [to.lat, to.lng]];
    const lo = Math.min(best.a, best.b), hi = Math.max(best.a, best.b), out = [];
    let cum = 0;
    for (let i = 0; i < best.line.length; i++) {
      if (i) cum += App.distance({ lat: best.line[i - 1][0], lng: best.line[i - 1][1] }, { lat: best.line[i][0], lng: best.line[i][1] });
      if (cum >= lo && cum <= hi) out.push(best.line[i]);
    }
    if (best.a > best.b) out.reverse();
    return [[from.lat, from.lng], ...out, [to.lat, to.lng]];
  }
  // Een nieuw punt dicht bij de route springt op de route
  function snapToRoute(ll) {
    let best = null;
    for (const r of state.paths) { const a = along(r.line, ll); if (a.ll && (!best || a.off < best.off)) best = a; }
    return best && best.off <= 80 ? best.ll : ll;
  }

  // ---- hulp bij het verzinnen van opdrachten ----
  const IDEAS = {
    vraag: [
      { question: 'Lampen uit en 30 seconden doodstil. Hoeveel verschillende geluiden hoorden jullie?', answers: '', hint: 'Elk antwoord telt, als jullie maar echt stil waren.' },
      { question: 'Hoe meer je ervan weghaalt, hoe groter het wordt. Wat is het?', answers: 'gat|een gat|kuil', hint: 'Denk aan graven.' },
      { question: 'Wat heeft een hals maar geen hoofd, en draagt een kurk?', answers: 'fles|een fles', hint: 'Je drinkt eruit.' },
      { question: 'Ik heb steden zonder huizen en rivieren zonder water. Wat ben ik?', answers: 'kaart|landkaart|een kaart|plattegrond', hint: 'Jullie hebben er vanavond geen.' },
      { question: 'Tel de bomen binnen 10 meter van dit punt. Hoeveel zijn het?', answers: '', hint: 'Ook de kleine tellen mee.' },
      { question: 'Verzin een strijdkreet van precies vier woorden en roep hem drie keer samen. Typ hem hier.', answers: '', hint: 'Vier woorden, niet meer en niet minder.' },
      { question: 'Wat wordt natter naarmate het meer droogt?', answers: 'handdoek|een handdoek', hint: 'Na het douchen.' },
      { question: 'Welk getal krijg je als je alle cijfers van 1 tot en met 9 optelt?', answers: '45|vijfenveertig', hint: '1+9, 2+8, 3+7...' },
      { question: 'Hoe heet het sterrenbeeld dat lijkt op een steelpan?', answers: 'grote beer|de grote beer|steelpan|grote wagen', hint: 'Een groot dier.' },
    ],
    keuze: [
      { question: 'Welke ster wijst (bijna) altijd het noorden aan?', options: ['Sirius', 'De Poolster', 'Venus', 'Betelgeuze'], correct: 1, hint: 'Volg de Steelpan.' },
      { question: 'Hoe lang duurt het voordat je ogen helemaal aan het donker gewend zijn?', options: ['10 seconden', '2 minuten', '20 tot 30 minuten', '2 uur'], correct: 2, hint: 'Langer dan je denkt.' },
      { question: 'Welk dier kan het best in het donker zien?', options: ['Kat', 'Uil', 'Spookdiertje', 'Vos'], correct: 2, hint: 'Het heeft enorme ogen voor zijn formaat.' },
      { question: 'Hoe vliegen vleermuizen in het donker zonder te botsen?', options: ['Met hun ogen', 'Met echo’s van geluid', 'Op de geur', 'Ze botsen gewoon'], correct: 1, hint: 'Denk aan een sonar.' },
      { question: 'Welke kant komt de zon op?', options: ['Noord', 'Oost', 'Zuid', 'West'], correct: 1, hint: 'Ex oriente lux.' },
      { question: 'Hoeveel stappen zet een volwassene ongeveer op één kilometer?', options: ['Zo’n 400', 'Zo’n 1.300', 'Zo’n 5.000', 'Zo’n 10.000'], correct: 1, hint: 'Een stap is ongeveer 75 cm.' },
      { question: 'Wat is de snelste manier om warm te blijven op een koude avond?', options: ['Stilstaan', 'Muts op', 'IJsje eten', 'Jas open'], correct: 1, hint: 'Veel warmte gaat via je hoofd weg.' },
      { question: 'Welk van deze dieren hoor je ’s nachts het vaakst in het bos?', options: ['Bosuil', 'Merel', 'Koekoek', 'Specht'], correct: 0, hint: 'Hoe-hoe.' },
    ],
    opdracht: [
      { question: 'Blinde mol: één van jullie loopt met de ogen dicht 20 meter, de rest mag alleen geluiden maken. Gelukt? Druk op gedaan.' },
      { question: 'Maak een menselijke piramide van minstens drie mensen en houd hem 5 seconden vast.' },
      { question: 'Zing samen het refrein van een liedje dat iedereen kent, zo zacht als je kunt.' },
      { question: 'Doe 20 seconden lang alsof jullie een standbeeld zijn. Wie beweegt, begint opnieuw.' },
      { question: 'Vind iets in de natuur in elke kleur van het stoplicht en laat het aan elkaar zien.' },
      { question: 'Iedereen vertelt in één zin het engste wat hij ooit in het donker meemaakte.' },
      { question: 'Loop 30 meter in een rij, met je handen op de schouders van je voorganger en je ogen dicht. Alleen de achterste mag kijken.' },
    ],
    foto: [
      { question: 'Lichtkunst: maak met telefoonlampjes samen een letter of vorm en fotografeer het (nachtmodus helpt).' },
      { question: 'Maak de poster van jullie eigen horrorfilm: de engste groepsfoto, alleen met telefoonlampjes als licht.' },
      { question: 'Maak een groepsfoto waarop niemand met zijn voeten de grond raakt.' },
      { question: 'Fotografeer iets op dit punt dat op een gezicht lijkt.' },
      { question: 'Maak een foto waarop het lijkt alsof jullie de maan vasthouden.' },
      { question: 'Albumhoes: maak de hoes van jullie eerste album, met een bandnaam in de foto (op papier of met licht).' },
      { question: 'Silhouet-foto: iedereen voor één lamp, alleen jullie schaduwen zijn te zien.' },
    ],
  };
  const usedIdeas = new Set();
  function pickIdea(type) {
    const list = IDEAS[type] || IDEAS.vraag;
    const fresh = list.filter(x => !usedIdeas.has(x.question) && !state.points.some(p => p.question === x.question));
    const pick = (fresh.length ? fresh : list)[Math.floor(Math.random() * (fresh.length || list.length))];
    usedIdeas.add(pick.question);
    return pick;
  }

  // ---- droppings: meerdere routes naast elkaar ----
  function switchOrg(id) {
    App.store.set('adminOrg', id);
    App.store.set('adminDropping', null);
    location.reload();
  }

  function switchDropping(id) {
    App.store.set('adminDropping', id);
    location.reload();
  }

  function renderDropSel() {
    const sel = $('dropSel');
    sel.innerHTML = state.droppings.map(d => `<option value="${esc(d.id)}" ${d.id === state.dropping.id ? 'selected' : ''}>${d.active ? '🟢' : '⚪'} ${esc(d.name)}</option>`).join('')
      + '<option value="__new">＋ Nieuwe dropping…</option>';
    sel.onchange = () => {
      if (sel.value === '__new') { sel.value = state.dropping.id; tab = 'droppings'; renderTab(); return; }
      switchDropping(sel.value);
    };
    const bar = $('orgBar');
    if (state.role === 'hoofd') {
      bar.innerHTML = `<span>👑 Hoofdaccount · onderdeel</span><select id="orgSel">${state.orgs.map(o => `<option value="${esc(o.id)}" ${o.id === state.org.id ? 'selected' : ''}>${esc(o.name)}</option>`).join('')}</select>`;
      $('orgSel').onchange = e => switchOrg(e.target.value);
    } else bar.innerHTML = `<span>🏕️ ${esc(state.org.name)}</span>`;
    $('scoreLink').href = '/scorebord?d=' + state.dropping.id;
    $('tvLink').href = '/tv?d=' + state.dropping.id;
    document.title = state.settings.title + ' · Beheer';
  }

  // ---- hoofdaccount: alle onderdelen, wie wat doet ----
  let hoofdTimer = null, hoofdData = null, actFilter = '';
  const ago = t => {
    if (!t) return 'nooit';
    const m = Math.round((Date.now() - t) / 60000);
    if (m < 1) return 'net';
    if (m < 60) return m + ' min geleden';
    if (m < 48 * 60) return Math.round(m / 60) + ' uur geleden';
    return Math.round(m / 1440) + ' dagen geleden';
  };
  async function renderHoofd() {
    const el = $('tab');
    if (!hoofdData) el.innerHTML = '<p class="muted">Overzicht laden…</p>';
    try { hoofdData = await api('/api/hoofd/overview'); } catch (e) { el.innerHTML = `<p class="hint">${esc(e.message)}</p>`; return; }
    if (tab !== 'hoofd' || dirty) return;
    clearInterval(hoofdTimer);
    hoofdTimer = setInterval(() => { if (tab === 'hoofd' && !dirty && !isTyping()) renderHoofd(); }, 20000);
    const h = hoofdData, T = h.totals;
    el.innerHTML = `<div class="stack">
      <div class="tiles">
        <div><b>${T.orgs}</b><span>onderdelen</span></div>
        <div><b>${T.droppings}</b><span>droppings (${T.active} actief)</span></div>
        <div><b>${T.teams}</b><span>teams</span></div>
        <div class="${T.online ? 'live' : ''}"><b>${T.online}</b><span>nu onderweg</span></div>
      </div>
      ${h.orgs.map(o => `<div class="section ${o.id === state.org.id ? 'current' : ''}" data-org="${esc(o.id)}">
        <div class="row"><b class="grow">${esc(o.name)}</b>${o.online ? `<span class="pill" style="background:var(--good);color:#062">${o.online} onderweg</span>` : ''}
          <button class="btn small" data-open>Beheer openen</button></div>
        <div class="muted" style="font-size:.82em;margin-top:6px">${o.droppings.length} droppings (${o.droppings.filter(d => d.active).length} actief) · ${o.teams} teams · ${o.finished} binnen · ${o.photos} foto's</div>
        <div class="muted" style="font-size:.82em">Laatst ingelogd: ${ago(o.lastLogin)} · laatste activiteit: ${ago(o.lastActivity)}</div>
        ${o.hasPassword ? '' : '<div style="font-size:.82em;color:var(--warn);margin-top:4px">⚠️ Nog geen eigen wachtwoord: alleen het hoofdaccount kan erin.</div>'}
        <div class="row mini-actions">
          <button data-pw>🔑 ${o.hasPassword ? 'Nieuw wachtwoord' : 'Wachtwoord instellen'}</button>
          <button data-rename>✏️ Naam</button>
          <button data-log>📜 Logboek</button>
          <button class="bad" data-del>🗑️</button>
        </div></div>`).join('')}
      <div class="section stack">
        <h3>＋ Nieuw onderdeel</h3>
        <input id="o_name" placeholder="Naam, bijv. De Bevers of Scouting Lunteren">
        <input id="o_pw" placeholder="Wachtwoord voor hun beheer (min. 6 tekens)" autocomplete="off">
        <button class="btn" id="o_new">Onderdeel maken</button>
        <p class="muted" style="font-size:.8em;margin:0">Een onderdeel logt in op deze beheerpagina met zijn eigen wachtwoord en ziet dan alleen zijn eigen droppings. Het hoofdaccount ziet alles.</p>
      </div>
      <div class="section">
        <div class="row" style="margin-bottom:8px"><h3 class="grow">📜 Wat er gebeurt</h3>
          <select id="actOrg" style="width:auto;padding:6px 8px;font-size:.85em"><option value="">Alles</option><option value="-" ${actFilter === '-' ? 'selected' : ''}>Hoofdaccount</option>${h.orgs.map(o => `<option value="${esc(o.id)}" ${actFilter === o.id ? 'selected' : ''}>${esc(o.name)}</option>`).join('')}</select></div>
        <div class="act-log">${h.activity.filter(a => !actFilter || (actFilter === '-' ? !a.org : a.org === actFilter)).slice(0, 80).map(a => `<div><time>${new Date(a.t).toLocaleString('nl-NL', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</time><b>${esc(a.orgName)}</b><span>${esc(a.what)}</span></div>`).join('') || '<p class="muted" style="margin:0">Nog niets gebeurd.</p>'}</div>
      </div>
    </div>`;
    $('actOrg').onchange = e => { actFilter = e.target.value; renderHoofd(); };
    $('o_new').onclick = async () => {
      try {
        await api('/api/hoofd/org', { name: $('o_name').value, password: $('o_pw').value });
        App.toast('✅ Onderdeel gemaakt', 'good'); dirty = false; renderHoofd();
      } catch (e) { App.toast(e.message, 'bad'); }
    };
    el.querySelectorAll('[data-org]').forEach(card => {
      const id = card.dataset.org, o = h.orgs.find(x => x.id === id);
      card.querySelector('[data-open]').onclick = () => switchOrg(id);
      card.querySelector('[data-log]').onclick = () => { actFilter = id; renderHoofd(); };
      card.querySelector('[data-rename]').onclick = async () => {
        const name = prompt('Nieuwe naam', o.name);
        if (!name) return;
        try { await api('/api/hoofd/org/' + id, { name }); renderHoofd(); } catch (e) { App.toast(e.message, 'bad'); }
      };
      card.querySelector('[data-pw]').onclick = async () => {
        const pw = prompt(`Nieuw beheerwachtwoord voor ${o.name} (min. 6 tekens). Wie nu ingelogd is bij dit onderdeel, moet opnieuw inloggen.`);
        if (pw === null) return;
        try { await api('/api/hoofd/org/' + id, { password: pw }); App.toast('🔑 Wachtwoord ingesteld', 'good'); renderHoofd(); } catch (e) { App.toast(e.message, 'bad'); }
      };
      card.querySelector('[data-del]').onclick = async () => {
        if (!confirm(`Onderdeel "${o.name}" verwijderen, met al zijn ${o.droppings.length} droppings, teams en scores? Dit kan niet terug.`)) return;
        if (prompt(`Typ de naam van het onderdeel om te bevestigen: ${o.name}`) !== o.name) return App.toast('Niet verwijderd', 'bad');
        try { await api('/api/hoofd/org/' + id, null, 'DELETE'); App.toast('Onderdeel verwijderd', 'good'); if (id === state.org.id) switchOrg(''); else renderHoofd(); } catch (e) { App.toast(e.message, 'bad'); }
      };
    });
  }

  function renderDroppings() {
    const el = $('tab');
    el.innerHTML = `<div class="stack">
      <p class="hint">Elke dropping heeft een eigen route, teams en scores. Spelers zien op de startpagina alleen de droppings die op <b>actief</b> staan.</p>
      ${state.droppings.map(d => `<div class="section ${d.id === state.dropping.id ? 'current' : ''}">
        <div class="row"><b class="grow">${esc(d.name)}</b>${d.id === state.dropping.id ? '<span class="pill">je bewerkt deze</span>' : `<button class="btn small" data-open="${esc(d.id)}">✏️ Bewerken</button>`}</div>
        <div class="row" style="margin-top:6px;font-size:.85em">
          <span class="muted grow">${d.points} punten · ${d.teams} teams</span>
          <label style="display:flex;gap:6px;align-items:center;color:var(--text);margin:0"><input type="checkbox" data-active="${esc(d.id)}" ${d.active ? 'checked' : ''}> Actief</label>
        </div>
        <div class="row mini-actions">
          <button data-rename="${esc(d.id)}">✏️ Naam</button>
          <button data-copy="${esc(d.id)}">📄 Kopie</button>
          <button data-export="${esc(d.id)}">⬇️ Back-up</button>
          <button class="bad" data-del="${esc(d.id)}">🗑️</button>
        </div></div>`).join('')}
      <div class="section stack">
        <h3>＋ Nieuwe dropping</h3>
        <input id="d_name" placeholder="Naam, bijv. Kinderroute of Rondje Lunteren">
        <button class="btn" id="d_new">Lege dropping maken</button>
        <p class="muted" style="font-size:.8em;margin:0">Krijgt de verboden zones en Team 1 (pincode 1111). Met 📄 Kopie neem je route, zones, teams en schatten over, zonder scores.</p>
      </div>
      <div class="section stack">
        <h3>⬆️ Back-up terugzetten</h3>
        <label class="btn ghost block" style="cursor:pointer;color:var(--text)">Back-upbestand kiezen…<input type="file" id="d_import" accept=".json,application/json" style="display:none"></label>
        <p class="muted" style="font-size:.8em;margin:0">Met ⬇️ Back-up bewaar je route, punten, zones, teams en schatten als bestand (zonder scores en foto's). Verdwijnt de database, dan zet je hier alles terug als nieuwe dropping.</p>
      </div>
    </div>`;
    const byId = id => state.droppings.find(d => d.id === id);
    el.querySelectorAll('[data-active]').forEach(c => { c.onchange = () => api('/api/admin/dropping/' + c.dataset.active, { active: c.checked }).catch(e => App.toast(e.message, 'bad')); });
    el.querySelectorAll('[data-open]').forEach(b => { b.onclick = () => switchDropping(b.dataset.open); });
    el.querySelectorAll('[data-rename]').forEach(b => {
      b.onclick = async () => {
        const name = prompt('Nieuwe naam', byId(b.dataset.rename).name);
        if (name) await api('/api/admin/dropping/' + b.dataset.rename, { name });
      };
    });
    el.querySelectorAll('[data-copy]').forEach(b => {
      b.onclick = async () => {
        const name = prompt('Naam van de kopie', byId(b.dataset.copy).name + ' (kopie)');
        if (!name) return;
        const { id } = await api('/api/admin/dropping', { name, copyFrom: b.dataset.copy });
        switchDropping(id);
      };
    });
    el.querySelectorAll('[data-del]').forEach(b => {
      b.onclick = async () => {
        const d = byId(b.dataset.del);
        if (!confirm(`"${d.name}" met alle punten, teams en scores verwijderen?`)) return;
        try { await api('/api/admin/dropping/' + d.id, null, 'DELETE'); }
        catch (e) { return App.toast(e.message, 'bad'); }
        if (d.id === state.dropping.id) switchDropping(state.droppings.find(x => x.id !== d.id).id);
      };
    });
    el.querySelectorAll('[data-export]').forEach(btn => {
      btn.onclick = async () => {
        try {
          const res = await fetch('/api/admin/export', { headers: { Authorization: 'Bearer ' + App.store.get('adminToken'), 'x-dropping': btn.dataset.export } });
          if (!res.ok) throw new Error('Back-up maken mislukt');
          const name = (res.headers.get('Content-Disposition') || '').match(/filename="?([^"]+)"?/);
          const a = document.createElement('a');
          a.href = URL.createObjectURL(await res.blob());
          a.download = name ? name[1] : 'dropping-backup.json';
          document.body.appendChild(a); a.click(); a.remove();
          App.toast('⬇️ Back-up gedownload', 'good');
        } catch (e) { App.toast(e.message, 'bad'); }
      };
    });
    $('d_import').onchange = async e => {
      const file = e.target.files[0];
      if (!file) return;
      try {
        const data = JSON.parse(await file.text());
        const r = await api('/api/admin/import', data);
        App.toast(`⬆️ Teruggezet: ${r.points} punten en ${r.teams} teams, als nieuwe dropping (nog niet actief)`, 'good');
      } catch (err) { App.toast(err instanceof SyntaxError ? 'Dit bestand is geen back-up.' : err.message, 'bad'); }
      e.target.value = '';
    };
    $('d_new').onclick = async () => {
      const { id } = await api('/api/admin/dropping', { name: $('d_name').value || 'Nieuwe dropping' });
      switchDropping(id);
    };
  }

  async function resetAll() {
    if (!confirm('Het hele spel resetten? Alle teams beginnen opnieuw bij het eerste punt en alle scores, foto\'s en gevonden schatten worden gewist. Route, punten en teams blijven staan.')) return;
    await api('/api/admin/reset', {});
    App.toast('🔄 Spel gereset', 'good');
  }

  // Instellingen
  function renderSettings(el = $('tab')) {
    const s = state.settings;
    el.innerHTML = `<div class="stack">
      <div><label>Naam van deze dropping</label><input id="s_title" value="${esc(s.title)}"></div>
      <div class="grid2">
        <div><label>Standaard straal (m)</label><input id="s_radius" type="number" value="${s.radius}"></div>
        <div><label>Kosten hint (pt)</label><input id="s_hint" type="number" value="${s.hintCost}"></div>
      </div>
      <label style="display:flex;gap:8px;color:var(--text)"><input type="checkbox" id="s_test" ${s.testMode ? 'checked' : ''}> Testmodus: inchecken kan overal (zet uit tijdens het echte spel!)</label>
      <label style="display:flex;gap:8px;color:var(--text)"><input type="checkbox" id="s_map" ${s.showMap ? 'checked' : ''}> Kaart tonen aan spelers (uit = alleen kompaspijl en afstand)</label>
      <label style="display:flex;gap:8px;color:var(--text)"><input type="checkbox" id="s_finish" ${s.lastIsFinish ? 'checked' : ''}> Laatste punt is voor iedereen de finish</label>
      <div><label>Schatten zichtbaar vanaf (m)</label><input id="s_reveal" type="number" value="${s.treasureReveal}"></div>
      <div><label>Codewoord (bij de finish in te vullen; leeg = eerste antwoord van de finishvraag)</label><input id="s_code" value="${esc(s.codeword || '')}" placeholder="VLEERMUIS"></div>
      <a class="btn ghost" href="/tv?d=${esc(state.dropping.id)}" target="_blank">📺 Tv-scherm openen</a>
      <button class="btn" id="s_save">Opslaan</button>
      <div class="section stack" id="pwBox">
        <h3>🔑 Wachtwoorden</h3>
        <p class="muted" style="font-size:.82em;margin:0">${state.role === 'hoofd' ? 'Je bent ingelogd met het <b>hoofdaccount</b>: hieronder wijzig je het hoofdwachtwoord. Wachtwoorden van onderdelen stel je in bij 👑 Hoofd.' : `Hieronder wijzig je het beheerwachtwoord van <b>${esc(state.org.name)}</b>.`} Het geldt voor het beheer en het tv-scherm. Teams loggen in met hun eigen wachtwoord; hoofdletters en spaties tellen daarbij niet mee.</p>
        <div class="sub-h">${state.role === 'hoofd' ? 'Hoofdaccount' : 'Beheer en tv van ' + esc(state.org.name)}</div>
        <input id="pw_cur" type="password" autocomplete="current-password" placeholder="Huidig wachtwoord">
        <div class="grid2">
          <input id="pw_new" type="password" autocomplete="new-password" placeholder="Nieuw (min. 6 tekens)">
          <input id="pw_rep" type="password" autocomplete="new-password" placeholder="Nieuw, nog een keer">
        </div>
        <label style="display:flex;gap:8px;color:var(--text);font-size:.85em"><input type="checkbox" id="pw_show"> Wachtwoorden laten zien</label>
        <button class="btn ghost block" id="pw_save">Beheerwachtwoord wijzigen</button>
        <div class="sub-h" style="margin-top:8px">Teams in deze dropping</div>
        ${state.teams.map(t => `<div class="row" data-pw="${t.id}"><span class="dot" style="background:${esc(t.color)}"></span><span class="grow" style="font-size:.9em">${esc(t.name)}</span>
          <input data-f="pin" value="${esc(t.pin)}" style="width:150px" aria-label="Wachtwoord van ${esc(t.name)}"><button class="btn ghost small" data-pwsave>Opslaan</button></div>`).join('') || '<p class="muted" style="margin:0">Nog geen teams.</p>'}
      </div>
      <details class="section"><summary class="muted">Noodknop</summary>
        <button class="btn danger small" id="s_reset">🔄 Spel resetten: alle voortgang en scores wissen</button></details>
    </div>`;
    $('pw_show').onchange = e => ['pw_cur', 'pw_new', 'pw_rep'].forEach(id => { $(id).type = e.target.checked ? 'text' : 'password'; });
    $('pw_save').onclick = async () => {
      const cur = $('pw_cur').value, nw = $('pw_new').value.trim();
      if (nw.length < 6) return App.toast('Kies een wachtwoord van minstens 6 tekens', 'bad');
      if (nw !== $('pw_rep').value.trim()) return App.toast('De twee nieuwe wachtwoorden zijn niet hetzelfde', 'bad');
      try {
        await api('/api/admin/password', { current: cur, next: nw });
        ['pw_cur', 'pw_new', 'pw_rep'].forEach(id => { $(id).value = ''; });
        App.toast('🔑 Beheerwachtwoord gewijzigd. Andere beheerders en tv\'s moeten opnieuw inloggen.', 'good');
      } catch (e) { App.toast(e.message, 'bad'); }
    };
    el.querySelectorAll('[data-pw]').forEach(row => {
      row.querySelector('[data-pwsave]').onclick = async () => {
        const t = state.teams.find(x => x.id === row.dataset.pw), pin = row.querySelector('input').value.trim();
        if (!pin) return App.toast('Het wachtwoord mag niet leeg zijn', 'bad');
        try { await api('/api/admin/team', { id: t.id, name: t.name, pin, color: t.color, offset: t.offset || 0 }); App.toast(`Wachtwoord van ${t.name} opgeslagen`, 'good'); }
        catch (e) { App.toast(e.message, 'bad'); }
      };
    });
    $('s_save').onclick = async () => {
      await api('/api/admin/settings', { title: $('s_title').value, radius: Number($('s_radius').value), hintCost: Number($('s_hint').value), testMode: $('s_test').checked, showMap: $('s_map').checked, lastIsFinish: $('s_finish').checked, treasureReveal: Number($('s_reveal').value), codeword: $('s_code').value });
      App.toast('Instellingen opgeslagen', 'good');
    };
    $('s_reset').onclick = resetAll;
  }

  $('tab').addEventListener('input', e => { if (!e.target.dataset.active && e.target.type !== 'file') dirty = true; });
  $('tab').addEventListener('click', e => { if (e.target.closest('button')) dirty = false; }, true);

  start();
})();
