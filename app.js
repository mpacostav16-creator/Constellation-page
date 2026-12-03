(function () {
  const D = window.DDF_DATA;
  const COLORS = D.areaColors;
  const byId = Object.fromEntries(D.programs.map(p => [p.id, p]));
  const years = D.links.map(l => l.y);
  const MIN = Math.min(...years), MAX = Math.max(...years);
  const state = { program: 'all', from: MIN, to: MAX };
  const $ = id => document.getElementById(id);
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const AREA_ORDER = ['Arts', 'Child Well-being', 'Environment', 'Medical Research', 'Cross-program'];

  // ---------- controls ----------
  const sel = $('program');
  sel.innerHTML = '<option value="all">All programs (' + D.programs.length + ')</option>' +
    [...D.programs].sort((a, b) => AREA_ORDER.indexOf(a.area) - AREA_ORDER.indexOf(b.area) || a.name.localeCompare(b.name))
      .map(p => `<option value="${p.id}">${esc(p.area)}: ${esc(p.name)}</option>`).join('');
  for (const id of ['from', 'to']) { $(id).min = MIN; $(id).max = MAX; }
  $('from').value = MIN; $('to').value = MAX;
  $('legend').innerHTML = AREA_ORDER.map(k => `<span><i class="dot" style="background:${COLORS[k]}"></i>${k}</span>`).join('');

  // ---------- svg ----------
  const svg = d3.select('#chart');
  const g = svg.append('g');
  const linkG = g.append('g'), nodeG = g.append('g'), hubG = g.append('g');
  let W = 800, H = 600;
  const zoom = d3.zoom().scaleExtent([0.4, 8]).on('zoom', e => {
    g.attr('transform', e.transform);
    svg.classed('zoomed', e.transform.k > 1.8);
  });
  svg.call(zoom);
  const hub = { id: '__hub', fx: 0, fy: 0, x: 0, y: 0, r: 30 };
  hubG.append('circle').attr('r', hub.r).attr('fill', '#f5f1e6').attr('stroke', '#f5c451').attr('stroke-width', 3);
  hubG.append('text').attr('class', 'hublabel').attr('dy', '.35em').text('DDF');

  function size() {
    const r = $('graph').getBoundingClientRect();
    W = r.width; H = r.height;
    svg.attr('viewBox', [-W / 2, -H / 2, W, H]);
    zoom.extent([[-W / 2, -H / 2], [W / 2, H / 2]]);
  }

  const ANGLE = { 'Arts': 195, 'Child Well-being': 300, 'Environment': 15, 'Medical Research': 105, 'Cross-program': 60 };
  function anchor(n) {
    const R = 0.36 * Math.min(W, H);
    let x = 0, y = 0, k = 0;
    for (const a of n.areas) { const t = ANGLE[a] * Math.PI / 180; x += Math.cos(t); y += Math.sin(t); k++; }
    return { x: R * x / k, y: R * y / k };
  }
  // node radius from endowment (billions USD), square-root scale; unknown = small fixed size
  const radius = name => { const f = D.funders[name]; return f ? 6 + 3.4 * Math.sqrt(f.endow) : 4.5; };

  const sim = d3.forceSimulation().alphaDecay(0.03)
    .force('charge', d3.forceManyBody().strength(-40))
    .force('collide', d3.forceCollide(n => n.r + 1.5))
    .force('x', d3.forceX(n => n.id === '__hub' ? 0 : anchor(n).x).strength(0.07))
    .force('y', d3.forceY(n => n.id === '__hub' ? 0 : anchor(n).y).strength(0.07))
    .force('link', d3.forceLink().id(d => d.id).distance(l => Math.max(70, 190 - 20 * l.target.progs.size)).strength(0.5));

  const pie = d3.pie().value(1).sort(null);
  const arc = d3.arc().innerRadius(0);
  const pos = new Map();
  let nodes = [], nodeMap = new Map(), linkSel, nodeSel, lblSel, hovered = null;
  let panel = null; // {view:'funders'|'funder'|'programs'|'program', id}

  const visible = () => D.links.filter(l => (state.program === 'all' || l.p === state.program) && l.y >= state.from && l.y <= state.to);

  function update() {
    const links = visible();
    const m = new Map();
    for (const l of links) {
      let n = m.get(l.f);
      if (!n) { n = { id: l.f, progs: new Map(), areas: new Set() }; m.set(l.f, n); }
      n.progs.set(l.p, l.y);
      n.areas.add(byId[l.p].area);
    }
    nodes = [...m.values()];
    nodeMap = m;
    for (const n of nodes) {
      n.r = radius(n.id);
      const old = pos.get(n.id);
      if (old) { n.x = old.x; n.y = old.y; }
      else { const a = anchor(n); n.x = a.x + (Math.random() - .5) * 60; n.y = a.y + (Math.random() - .5) * 60; }
    }
    const all = [hub, ...nodes];
    const edges = nodes.map(n => ({ source: hub, target: n }));

    state.progCount = new Set(links.map(l => l.p)).size;
    $('b-funders').textContent = nodes.length + (nodes.length === 1 ? ' funder' : ' funders');
    $('b-programs').textContent = state.progCount + (state.progCount === 1 ? ' program' : ' programs');
    $('empty').hidden = nodes.length > 0;
    $('from-out').textContent = state.from; $('to-out').textContent = state.to;

    linkSel = linkG.selectAll('line.link').data(edges, d => d.target.id)
      .join(e => e.append('line').attr('class', 'link'), u => u, x => x.remove());
    nodeSel = nodeG.selectAll('g.node').data(nodes, d => d.id).join(
      e => {
        const gg = e.append('g').attr('class', 'node').attr('tabindex', 0)
          .on('mouseenter', (ev, d) => { hovered = d.id; fade(); showTip(ev, d); })
          .on('mousemove', (ev, d) => showTip(ev, d))
          .on('mouseleave', () => { hovered = null; fade(); $('tip').hidden = true; })
          .on('click', (ev, d) => { ev.stopPropagation(); openPanel('funder', d.id); })
          .on('keydown', (ev, d) => { if (ev.key === 'Enter') openPanel('funder', d.id); })
          .call(d3.drag()
            .on('start', (ev, d) => { if (!ev.active) sim.alphaTarget(.2).restart(); d.fx = d.x; d.fy = d.y; })
            .on('drag', (ev, d) => { d.fx = ev.x; d.fy = ev.y; })
            .on('end', (ev, d) => { if (!ev.active) sim.alphaTarget(0); d.fx = null; d.fy = null; }));
        gg.append('title');
        return gg;
      }, u => u, x => x.remove());
    nodeSel.attr('aria-label', d => `${d.id}: ${d.progs.size} program(s)`);
    nodeSel.select('title').text(d => d.id);
    nodeSel.each(function (d) {
      const slices = pie([...d.areas].sort());
      d3.select(this).selectAll('path').data(slices, s => s.data)
        .join('path').attr('fill', s => COLORS[s.data]).attr('d', s => arc.outerRadius(d.r)(s));
    });
    lblSel = nodeG.selectAll('text.lbl').data(nodes.filter(n => D.funders[n.id] && D.funders[n.id].endow >= 3.5), d => d.id)
      .join('text').attr('class', 'lbl big').attr('dy', d => -d.r - 3).text(d => d.id);
    sim.nodes(all);
    sim.force('link').links(edges);
    sim.alpha(.8).restart();
    fade();
    if (panel) renderPanel();
  }

  sim.on('tick', () => {
    for (const n of nodes) pos.set(n.id, { x: n.x, y: n.y });
    linkSel.attr('x1', 0).attr('y1', 0).attr('x2', d => d.target.x).attr('y2', d => d.target.y);
    nodeSel.attr('transform', d => `translate(${d.x},${d.y})`);
    lblSel.attr('x', d => d.x).attr('y', d => d.y);
  });

  // highlight set: hovered node, or the open funder / program
  function highlightSet() {
    if (hovered) return new Set([hovered]);
    if (panel && panel.view === 'funder') return new Set([panel.id]);
    if (panel && panel.view === 'program') return new Set(D.links.filter(l => l.p === panel.id).map(l => l.f));
    return null;
  }
  function fade() {
    const s = highlightSet();
    nodeSel.classed('faded', d => s && !s.has(d.id));
    linkSel.classed('faded', d => s && !s.has(d.target.id));
  }

  // ---------- tooltip ----------
  const fmtEndow = f => f ? `$${f.endow >= 10 ? f.endow.toFixed(1) : f.endow}B (${f.year})` : 'not found';
  function progItems(d) {
    return [...d.progs].map(([pid, y]) => {
      const p = byId[pid];
      return `<li><i class="dot" style="background:${COLORS[p.area]}"></i>${esc(p.name)} <small>(${y})</small></li>`;
    }).join('');
  }
  function showTip(ev, d) {
    const t = $('tip'), r = $('graph').getBoundingClientRect();
    t.innerHTML = `<b>${esc(d.id)}</b><small>Endowment: ${fmtEndow(D.funders[d.id])}</small><ul style="margin:4px 0 0;padding:0;list-style:none">${progItems(d)}</ul>`;
    t.hidden = false;
    let x = ev.clientX - r.left + 14, y = ev.clientY - r.top + 14;
    if (x > r.width - 270) x = ev.clientX - r.left - 270;
    if (y > r.height - 140) y = ev.clientY - r.top - 120;
    t.style.left = Math.max(4, x) + 'px'; t.style.top = Math.max(4, y) + 'px';
  }

  // ---------- side panel ----------
  const sortedFunders = ids => ids.sort((a, b) => b.progs.size - a.progs.size || a.id.localeCompare(b.id));
  function dotsFor(n) { return `<span class="dots">${[...n.areas].sort().map(a => `<i class="dot" style="background:${COLORS[a]};margin:0"></i>`).join('')}</span>`; }
  function funderRows(list) {
    return '<ul>' + list.map(n => `<li><button class="row" data-funder="${esc(n.id)}">${dotsFor(n)}<span>${esc(n.id)}</span><span class="n">${n.progs.size} program${n.progs.size > 1 ? 's' : ''}</span></button></li>`).join('') + '</ul>';
  }
  function openPanel(view, id) { panel = { view, id }; renderPanel(); }
  function closePanel() { panel = null; $('panel').hidden = true; fade(); resizeSoon(); }
  function renderPanel() {
    const el = $('panel'); const wasHidden = el.hidden; el.hidden = false;
    const close = '<button class="close" aria-label="Close panel">×</button>';
    let html = '';
    if (panel.view === 'funders') {
      html = `${close}<h2>${nodes.length} funder${nodes.length === 1 ? '' : 's'}</h2><p class="meta">Ordered by number of pooled programs, then A–Z. Respects the current filters.</p>` + funderRows(sortedFunders([...nodes]));
    } else if (panel.view === 'funder') {
      const n = nodeMap.get(panel.id);
      if (!n) { panel = { view: 'funders' }; return renderPanel(); }
      const f = D.funders[n.id];
      const progs = [...n.progs].map(([pid, y]) => { const p = byId[pid]; return `<li><button class="row" data-program="${pid}"><i class="dot" style="background:${COLORS[p.area]};margin:0"></i><span>${esc(p.name)}</span><span class="n">${y}</span></button></li>`; }).join('');
      html = `${close}<button class="back" data-back="funders">← Back to funders list</button><h2>${esc(n.id)}</h2>
        <p class="meta">Shares ${n.progs.size} program${n.progs.size > 1 ? 's' : ''} with DDF</p>
        <h3>Endowment</h3><p class="meta">${f ? `<b style="color:var(--text)">${fmtEndow(f)}</b> · <a href="${f.src}" target="_blank" rel="noopener">source</a>` : 'Not found in the sources checked (drawn at minimum size).'}</p>
        <h3>Programs</h3><ul>${progs}</ul>`;
    } else if (panel.view === 'programs') {
      const counts = {}; for (const [id] of [...nodes.flatMap(n => [...n.progs])]) counts[id] = (counts[id] || 0) + 1;
      const rows = D.programs.filter(p => counts[p.id]).sort((a, b) => AREA_ORDER.indexOf(a.area) - AREA_ORDER.indexOf(b.area) || a.name.localeCompare(b.name))
        .map(p => `<li><button class="row" data-program="${p.id}"><i class="dot" style="background:${COLORS[p.area]};margin:0"></i><span>${esc(p.name)}</span><span class="n">${counts[p.id]} funders</span></button></li>`).join('');
      html = `${close}<h2>${state.progCount} program${state.progCount === 1 ? '' : 's'}</h2><p class="meta">Grouped by DDF national program. Respects the current filters.</p><ul>${rows}</ul>`;
    } else {
      const p = byId[panel.id];
      const fl = sortedFunders(nodes.filter(n => n.progs.has(p.id)));
      html = `${close}<button class="back" data-back="programs">← Back to programs list</button><h2>${esc(p.name)}</h2>
        <p class="meta"><i class="dot" style="background:${COLORS[p.area]}"></i>${esc(p.area)}${p.area === 'Cross-program' ? ' (not a DDF national program)' : ' · DDF national program'}</p>
        <p class="meta">Launched ${p.year} · ${esc(p.structure)} · confidence: ${esc(p.confidence)}</p>
        ${p.note ? `<p class="meta">${esc(p.note)}</p>` : ''}${p.source ? `<p class="meta"><a href="${p.source}" target="_blank" rel="noopener">Source</a></p>` : ''}
        <h3>${fl.length} funders (excluding DDF)</h3>${funderRows(fl)}`;
    }
    el.innerHTML = html;
    el.scrollTop = 0;
    el.querySelector('.close').onclick = closePanel;
    el.querySelectorAll('[data-funder]').forEach(b => b.onclick = () => openPanel('funder', b.dataset.funder));
    el.querySelectorAll('[data-program]').forEach(b => b.onclick = () => openPanel('program', b.dataset.program));
    el.querySelectorAll('[data-back]').forEach(b => b.onclick = () => openPanel(b.dataset.back));
    $('b-funders').classList.toggle('on', panel.view === 'funders' || panel.view === 'funder');
    $('b-programs').classList.toggle('on', panel.view === 'programs' || panel.view === 'program');
    fade();
    if (wasHidden) resizeSoon();
  }
  $('b-funders').onclick = () => openPanel('funders');
  $('b-programs').onclick = () => openPanel('programs');
  svg.on('click', () => { if (panel && (panel.view === 'funder' || panel.view === 'program')) { hovered = null; } });

  // ---------- events ----------
  sel.onchange = () => { state.program = sel.value; stop(); update(); };
  $('from').oninput = e => { state.from = +e.target.value; if (state.from > state.to) { state.to = state.from; $('to').value = state.to; } stop(); update(); };
  $('to').oninput = e => { state.to = +e.target.value; if (state.to < state.from) { state.from = state.to; $('from').value = state.from; } stop(); update(); };
  $('zin').onclick = () => svg.transition().call(zoom.scaleBy, 1.5);
  $('zout').onclick = () => svg.transition().call(zoom.scaleBy, 1 / 1.5);
  const home = () => d3.zoomIdentity.scale(W < 600 ? 0.68 : 1);
  $('reset').onclick = () => svg.transition().call(zoom.transform, home());

  let timer = null;
  function stop() { if (timer) { clearInterval(timer); timer = null; } $('play').textContent = '▶ Play'; $('year').textContent = ''; }
  $('play').onclick = () => {
    if (timer) return stop();
    state.from = MIN; $('from').value = MIN;
    state.to = MIN; $('to').value = MIN; update();
    $('play').textContent = '⏸ Pause';
    $('year').textContent = state.to;
    timer = setInterval(() => {
      if (state.to >= MAX) return stop();
      state.to++; $('to').value = state.to; $('year').textContent = state.to; update();
    }, 450);
  };

  let rs;
  function resizeSoon() { clearTimeout(rs); rs = setTimeout(() => { size(); sim.alpha(.3).restart(); }, 60); }
  window.addEventListener('resize', resizeSoon);
  size(); svg.call(zoom.transform, home()); update();
})();
