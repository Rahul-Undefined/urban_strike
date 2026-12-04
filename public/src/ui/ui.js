/* UI — owns every DOM element. Menu flow + HUD updates.
   Game logic never touches the DOM directly; it calls these functions. */
var UI = (function () {
  function $(id) { return document.getElementById(id); }

  var els = {};
  var feedTimers = [];

  function cache() {
    ['menu-layer', 'hud-layer', 'screen-main', 'screen-lobby',
      /* v11.0: the create/join screens are gone — creation is one click and
         every match setting lives in the lobby config column. The old ids are
         simply absent; anything still guarded on them resolves null. */
      'profile-name', 'btn-play', 'btn-howto', 'btn-howto-close', 'howto-overlay',
      'deploy-panel', 'btn-deploy-close', 'btn-create-quick', 'join-code', 'btn-join', 'deploy-hint',
      'wave-banner', 'wave-title', 'wave-sub',
      'reclaim-overlay', 'reclaim-body', 'btn-reclaim-yes', 'btn-reclaim-fresh',
      'lobby-cat', 'lobby-mode', 'lobby-var-field', 'lobby-map', 'lobby-time', 'lobby-intel', 'lobby-dress', 'lobby-dress-field', 'lobby-dress-reset',
      'lobby-summary', 'cfg-role', 'intel-map-name', 'intel-map-meta',
      'btn-shuffle', 'loading-label', 'live-board', 'team-score', 'armor-badge', 'armor-row',
      'lobby-code', 'btn-copy-code', 'lobby-players', 'lobby-count',
      'lobby-team-a', 'lobby-team-b', 'team-name-row',
      'mode-brief', 'lobby-hint', 'btn-start', 'btn-leave',
      'compass', 'compass-strip', 'compass-deg',
      'crosshair', 'scope-overlay', 'match-timer', 'kill-target', 'killfeed',
      'hp-fill', 'hp-num', 'armor-fill', 'armor-num',
      'weapon-name', 'ammo-mag', 'ammo-reserve', 'tc-frag', 'tc-smoke', 'tc-flash', 'reload-hint',
      'scoreboard', 'sb-code', 'sb-body',
      'death-overlay', 'death-info', 'death-timer', 'death-title',
      'end-overlay', 'end-title', 'end-sub', 'end-mvp', 'end-body', 'end-ins-left', 'end-ins-right', 'btn-back-lobby', 'end-hint', 'mn-ticker',   /* v2.5: end-mvp, mn-ticker */
      'ops-brief', 'ops-level', 'ops-meter', 'ops-hostiles', 'ops-scale', 'ops-pips', 'ops-rows', 'ops-tag', 'ops-tag-text', 'end-ops',   /* v2.19: the Bot Ops staging area and debrief */
      'pause-overlay', 'sens-range', 'sens-val', 'vol-range', 'vol-val', 'quality-shadows',
      'btn-resume', 'btn-quit', 'click-to-play', 'toasts', 'loading',
      'announce', 'cook-bar', 'cook-fill', 'att-list',
      'tc-mine', 'tc-molotov', 'countdown', 'btn-ready',
      'ready-fill', 'ready-text', 'stat-maps', 'stat-weapons', 'stat-attach', 'stat-seats', 'brand-ver'
    ].forEach(function (id) { els[id] = $(id); });
  }

  /* ---------- CFG-driven option lists ----------
     Every dropdown in the menu is built from CFG here. v7.3 hardcoded these in
     index.html, which is the sole reason Metro City shipped complete but could
     never be selected. Adding a map or mode now needs no markup change. */
  function fillSelect(el, items, selected) {
    if (!el) return;
    el.innerHTML = '';
    items.forEach(function (it) {
      var o = document.createElement('option');
      o.value = String(it.v);
      o.textContent = it.t;
      if (String(it.v) === String(selected)) o.selected = true;
      el.appendChild(o);
    });
  }
  function mapItems() {
    return Object.keys(CFG.MAPS)
      .filter(function (k) { return CFG.MAPS[k].ready !== false; })
      .map(function (k) { return { v: k, t: CFG.MAPS[k].label }; });
  }
  /* v8.37 TWO-STEP MODE PICKER.

     Thirteen modes in one dropdown was a wall of text — Rahul: "it is becoming
     confusing". Category first, then the setup within it. The flat CFG.MODES
     table is untouched and still what goes on the wire; this is only a view. */
  function catItems() {
    return CFG.MODE_CATS.map(function (c) { return { v: c.id, t: c.label }; });
  }
  function variantItems(catId) {
    return CFG.modesInCat(catId).map(function (k) {
      return { v: k, t: CFG.MODES[k].vlabel + '  (' + CFG.MODES[k].maxPlayers + ')' };
    });
  }
  /* v8.37: rename ONE side. The server merges rather than replaces, so sending
     a single key never blanks the others. */
  function pushTeamName(t, name) {
    if (!t) return;
    var tn = {}; tn[t] = name;
    Net.updateSettings({ teamNames: tn });
  }
  function catOf(modeId) { return (CFG.MODES[modeId] || {}).cat || 'ffa'; }
  /* A category with one setup has nothing to choose, so the second dropdown is
     hidden rather than shown holding a single option. */
  function syncVariants(catSel, varSel, fieldEl, modeId) {
    if (!catSel || !varSel) return;
    var cat = catSel.value || catOf(modeId);
    var items = variantItems(cat);
    fillSelect(varSel, items, items.some(function (i) { return i.v === modeId; }) ? modeId : items[0].v);
    if (fieldEl) fieldEl.style.display = items.length > 1 ? '' : 'none';
  }
  function killItems() {
    // v8.30: 0 is the UNLIMITED sentinel — the clock ends the match instead.
    return CFG.MATCH.killOptions.map(function (n) {
      return { v: n, t: n > 0 ? (String(n) + ' kills') : 'Unlimited kills' };
    });
  }
  /* v2.5: the durations the CURRENT mode on the CURRENT map may run — 15 only
     for a zone mode or an arena, 15/30 on Urban and Urban Small. Read from the
     same resolver the server clamps by, so the select never offers a value the
     room would refuse. */
  function timeItems(modeId, mapId) {
    var opts = CFG.timeOptionsFor ? CFG.timeOptionsFor(modeId || CFG.MATCH.defaultMode, mapId || 'urban') : CFG.MATCH.timeOptions;
    return opts.map(function (n) { return { v: n, t: n + ' min' }; });
  }
  function populateSelects() {
    var M = CFG.MATCH;
    /* v11.0: the lobby config column is the ONLY writer of match settings —
       the create screen is gone, so these four selects are the whole surface.
       Values are seeded to the defaults; updateLobby then keeps them mirroring
       the server payload for everyone and editable for the host. */
    fillSelect(els['lobby-cat'], catItems(), catOf(M.defaultMode));
    syncVariants(els['lobby-cat'], els['lobby-mode'], els['lobby-var-field'], M.defaultMode);
    fillSelect(els['lobby-map'], mapItems(), 'urban');
    fillSelect(els['lobby-time'], timeItems(M.defaultMode, 'urban'), M.defaultMinutes);
    /* v10.12: the build number on the menu comes from the same /version the
       cache stamp uses. A hardcoded one on a screen whose whole job is to say
       which build you are running would be the worst possible thing to let go
       stale. */
    if (els['brand-ver'] && !els['brand-ver'].dataset.set) {
      els['brand-ver'].dataset.set = '1';
      try {
        fetch('/version').then(function (r) { return r.text(); })
          .then(function (v) { els['brand-ver'].textContent = (v || '').trim() || '\u2014'; })
          .catch(function () { });
      } catch (e) { }
    }
    /* v11.0: the four computed counters moved from the welcome strip to the
       lobby intel column — same ids, same CFG-derived values, so the
       verify-menu invariant (a number on screen is COMPUTED, never typed)
       carries over unchanged. They are useful where a player is choosing a
       map; on the welcome screen they were furniture. */
    if (els['stat-maps']) els['stat-maps'].textContent = String(mapItems().length);
    /* v2.5: the theatre ticker under the masthead — every theatre, then every
       mode category, from CFG (the same rule as the selects: nothing about
       maps or modes is typed into index.html). Doubled so the conveyor loops
       seamlessly. */
    if (els['mn-ticker']) {
      var tkItems = mapItems().map(function (m) { return m.t; })
        .concat(CFG.MODE_CATS.map(function (c) { return c.label; }));
      var tkHtml = tkItems.map(function (t) { return '<span>' + t + '</span>'; }).join('<i></i>');
      els['mn-ticker'].innerHTML = tkHtml + '<i></i>' + tkHtml + '<i></i>';
    }
    if (els['stat-weapons']) {
      var playable = CFG.WEAPON_ORDER.filter(function (w) {
        var it = CFG.LOOT_ITEMS['wpn_' + w];
        return !(it && it.retired);
      }).length;
      els['stat-weapons'].textContent = String(playable);
    }
    if (els['stat-attach']) els['stat-attach'].textContent = String(Object.keys(CFG.ATTACH).length);
    if (els['stat-seats']) {
      var seats = 0;
      for (var mk in CFG.MODES) {
        if (CFG.MODES[mk].hidden) continue;
        seats = Math.max(seats, CFG.MODES[mk].maxPlayers | 0);
      }
      els['stat-seats'].textContent = String(seats);
    }
  }

  // ---------- screens ----------
  function showScreen(id) {
    document.querySelectorAll('#menu-layer .screen').forEach(function (s) {
      s.classList.toggle('active', s.id === id);
    });
    /* v2.23: the staging area coming on screen (after a match, say) puts the line-up back up; any other screen takes it down */
    try { if (window.Lineup) { if (id === 'screen-lobby' && lastLobby) window.Lineup.sync(lastLobby, lastLobbyMe); else if (id !== 'screen-lobby') window.Lineup.stop(); } } catch (eLn) { }
  }
  function showMenu() {
    els['menu-layer'].classList.remove('hidden');
    els['hud-layer'].classList.add('hidden');
  }
  function showHUD() {
    els['menu-layer'].classList.add('hidden');
    els['hud-layer'].classList.remove('hidden');
  }
  function setLoading(on) {
    els['loading'].classList.toggle('hidden', !on);
    try { if (window.MapArt) MapArt.loading(!!on); } catch (e) { /* v2.13: the picture is paint, never a blocker */ }
  }

  // ---------- lobby ----------
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]; }); }

  /* ===== v2.25 - NUDGE =====
     Rahul: "uska avatar pe double click karne se uske screen pe mere taraf se notification bubble dikhe ki to press
     ready ... windows notification nahi chahiye, game mei hi msg cloud jaisa bubble bana ke usmei text likh."
     tryNudge: I double-clicked somebody (their avatar or their row). nudge: the server says somebody nudged somebody —
     everybody in the room draws the cloud over the one who was nudged; the one who was nudged also gets it by the
     READY button, with the button beating, and hears two notes. Nothing here touches the system's notifications. */
  var nudgeSent = {}, nudgeCall = null, nudgeTimer = 0;
  function lobbyPlayer(id) { var r = null; if (lastLobby && lastLobby.players) lastLobby.players.forEach(function (q) { if (q.id === id) r = q; }); return r; }
  function tryNudge(pid) {
    var p = lobbyPlayer(pid);
    if (!p || pid === lastLobbyMe || p.bot || p.ready || lastLobby.state !== 'lobby' || lastLobby.counting) return false;
    var t = Date.now();
    if (t - (nudgeSent[pid] || 0) < 4000) return false;       // the server holds the same brake; this only saves the round trip
    nudgeSent[pid] = t;
    if (typeof Net !== 'undefined' && Net.nudge) Net.nudge(pid);
    return true;
  }
  function nudgeClear() {
    if (nudgeTimer) { clearTimeout(nudgeTimer); nudgeTimer = 0; }
    if (nudgeCall && nudgeCall.parentNode) nudgeCall.parentNode.removeChild(nudgeCall);
    nudgeCall = null;
    var b = document.getElementById('btn-ready'); if (b) b.classList.remove('nudged');
  }
  function nudgeCloud(d, big, toName) {
    /* built from text nodes: a callsign is somebody else's typing */
    var el = document.createElement('div'); el.className = 'nudge-cloud' + (big ? ' me' : '');
    var who = document.createElement('i'); who.textContent = d.name || 'Somebody'; if (d.color) who.style.color = d.color;
    var say = document.createElement('b'); say.textContent = toName ? toName + ' \u2014 press READY!' : 'Press READY!';
    el.appendChild(who); el.appendChild(say);
    return el;
  }
  function nudge(d, myId) {
    if (!d || !d.to || !d.from) return;
    var scr = document.getElementById('screen-lobby'), stage = document.getElementById('lineup-stage');
    if (!scr || !scr.classList.contains('active') || !stage) return;
    var mine = d.to === myId, to = lobbyPlayer(d.to);
    /* over their avatar, if the stage is up; otherwise a cloud at the head of the roster that says who it is for */
    var el = nudgeCloud(d, mine, null);
    if (!(window.Lineup && window.Lineup.isLive && window.Lineup.isLive() && window.Lineup.bubble && window.Lineup.bubble(d.to, el))) {
      el = nudgeCloud(d, mine, mine ? null : (to ? to.name : null)); el.classList.add('loose');
      stage.appendChild(el);
      setTimeout(function () { el.classList.add('out'); }, 3300);
      setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el); }, 3800);
    }
    if (!mine) return;
    /* it is ME they are waiting for: say so where the answer is */
    nudgeClear();
    var btn = document.getElementById('btn-ready');
    if (btn && btn.parentNode) {
      btn.classList.add('nudged');
      nudgeCall = nudgeCloud(d, true, null); nudgeCall.classList.add('at-ready');
      btn.parentNode.appendChild(nudgeCall);
      nudgeTimer = setTimeout(nudgeClear, 6000);
    }
    try { if (typeof AudioSys !== 'undefined' && AudioSys.nudge) AudioSys.nudge(); } catch (eA) { }
  }
  function renderBoard(d) {
    var el = els['live-board'];
    if (!el || !d || !d.players) return;
    function score(p) { return (p.kills | 0) * 200 + (p.assists | 0) * 50 + Math.round((p.damage || 0) * 0.5); }
    var mode = d.settings && CFG.MODES[d.settings.mode];
    var grouped = !!(mode && mode.teams && d.settings.mode !== 'ffa');
    var html = '<div class="lb-title">' + esc(currentMapLabel).toUpperCase() + '</div>';
    if (!grouped) {
      /* Free-for-all keeps the flat top-10 it always had. */
      var rows = d.players.slice().map(function (p) {
        return { n: p.name, k: p.kills | 0, dd: p.deaths | 0, a: p.assists | 0, s: score(p) };
      }).sort(function (a, b) { return b.s - a.s || b.k - a.k; }).slice(0, 10);
      el.innerHTML = html +
        '<div class="lb-row lb-h"><span>PLAYER</span><b>K</b><b>D</b><b>A</b><b>S</b></div>' +
        rows.map(function (r) {
          return '<div class="lb-row"><span>' + esc(r.n) + '</span><b>' + r.k + '</b><b>' + r.dd + '</b><b>' + r.a + '</b><b>' + r.s + '</b></div>';
        }).join('');
      return;
    }
    /* ===== v12.0 - THE MINI BOARD SPEAKS TEAM FIRST (brief item 4) =====
       The screenshot shows the truth of the old one: a TEAM match rendered a
       flat individual list under a bare "A 0 — 0 B" line — the shape of the
       answer was free-for-all with a hat on. Grouped now: sides ordered by
       TEAM KILLS descending (the mode's own win condition, same number the
       top-center A—B line and the end screen use), leader flagged, members
       ranked inside their side. Squads get the same treatment with the SQUAD
       label — ten tiny groups is still a readable answer to "who is winning
       and where am I". Capped at 4 rows per side so a 10v10 does not paper
       the screen; the TAB board is the full ledger. */
    var tk = (Net.getTeamKills && Net.getTeamKills()) || d.teams || {};
    var isSquads = (mode.cat === 'squads' || /^sq/.test(d.settings.mode));
    var sides = CFG.activeTeams(d.settings.mode).filter(function (t) {
      return d.players.some(function (p) { return p.team === t; });
    }).sort(function (x, y) { return (tk[y] | 0) - (tk[x] | 0); });
    var lead = sides.length ? (tk[sides[0]] | 0) : 0;
    sides.forEach(function (t, ti) {
      var members = d.players.filter(function (p) { return p.team === t; })
        .sort(function (a, b) { return (b.kills | 0) - (a.kills | 0); });
      var col = (CFG.TEAMS[t] && CFG.TEAMS[t].color) || '#888';
      var tag = (isSquads ? 'SQUAD ' : '') + teamName(t);
      var crown = (ti === 0 && lead > 0) ? ' <em class="lb-lead">LEAD</em>' : '';
      html += '<div class="lb-side" style="border-left-color:' + col + '">' +
        '<div class="lb-side-h"><span>' + esc(tag).toUpperCase() + crown + '</span><b>' + (tk[t] | 0) + '</b></div>' +
        members.slice(0, 4).map(function (p) {
          return '<div class="lb-row"><span>' + esc(p.name) + '</span><b>' + (p.kills | 0) + '</b><b>' + (p.deaths | 0) + '</b><b>' + (p.assists | 0) + '</b><b>' + score(p) + '</b></div>';
        }).join('') +
        (members.length > 4 ? '<div class="lb-more">+' + (members.length - 4) + ' more \u00b7 TAB</div>' : '') +
        '</div>';
    });
    el.innerHTML = html;
  }
  function updateLobby(d, myId) {
    lastLobby = d;              // v10.22: pushSettings echoes map/mode from here
    renderBoard(d);
    var mode = CFG.MODES[d.settings.mode] || CFG.MODES.ffa;
    els['lobby-code'].textContent = d.code;
    els['lobby-count'].textContent = d.players.length + '/' + mode.maxPlayers;
    els['lobby-players'].innerHTML = '';

    function row(p) {
      var li = document.createElement('li');
      li.setAttribute('data-pid', p.id);   /* v2.23: the line-up finds each operator's row by this */
      if (!p.ready && !p.bot && p.id !== myId && d.state === 'lobby') { li.title = 'Double-click to nudge: \u201cpress READY\u201d'; li.setAttribute('data-nudge', '1'); }   /* v2.25 */
      var host = p.id === d.hostId ? ' <em class="host-tag">HOST</em>' : '';
      var you = p.id === myId ? ' <em class="you-tag">YOU</em>' : '';
      var rdy = p.ready ? ' <em class="rdy-tag">READY</em>' : '';
      var botTag = p.bot ? ' <em class="bot-tag">BOT</em>' : '';   // v8.38
      var vc = '';
      li.className = p.ready ? 'is-ready' : '';
      /* v8.28: the host gets a A/B switch on every row in a team mode. Shown
         only to the host and only in the lobby, because the server refuses it
         anywhere else and a button that silently does nothing is worse than no
         button. The arrow points at the team the click MOVES them to. */
      /* v8.34: with two sides this is still a straight A/B toggle. With ten it
         CYCLES to the next squad, so the host walks a player round the ring
         with repeated clicks — no dropdown, no new UI, and the arrow still
         names exactly where the click sends them. Team sizes are never
         enforced, which is what allows "4 in one squad and 2 in another". */
      /* v8.37: two sides keeps the one-click toggle it always had. Beyond two,
         cycling would be up to nine clicks to reach the far squad, so the host
         gets a direct picker instead. */
      var swap = '';
      var sides = CFG.activeTeams(d.settings.mode);
      if (mode.teams && !mode.bots && d.hostId === myId && sides.indexOf(p.team) >= 0) {   /* v2.12: no side-swapping in Bot Ops */
        if (sides.length <= 2) {
          var to = sides[(sides.indexOf(p.team) + 1) % sides.length];
          swap = ' <button class="team-swap" data-id="' + p.id + '" data-to="' + to +
                 '" title="Move to ' + teamName(to) + '">&#8644; ' + teamName(to) + '</button>';
        } else {
          swap = ' <select class="team-pick" data-id="' + p.id + '">' +
            sides.map(function (t) {
              return '<option value="' + t + '"' + (t === p.team ? ' selected' : '') + '>' +
                esc(teamName(t)) + '</option>';
            }).join('') + '</select>';
        }
      }
      /* v2.9: the host's KICK, on every other player's row, staging area only */
      var kick = (d.hostId === myId && p.id !== myId && d.state === 'lobby' && !d.counting)
        ? ' <button class="kick-btn" data-id="' + p.id + '" title="Remove ' + esc(p.name) + ' from the room">&#10005; KICK</button>' : '';
      li.innerHTML = '<i class="dot" style="background:' + p.color + '"></i><b>' + p.name + '</b>' + host + you + botTag + vc + rdy + swap + kick;
      els['lobby-players'].appendChild(li);
    }
    if (!els['lobby-players'].__teamSwapBound) {
      /* v2.25 NUDGE: a double-click on somebody's row (their plate, on the stage) who has not readied */
      els['lobby-players'].addEventListener('dblclick', function (e) {
        if (e.target.closest && e.target.closest('button, input, select, a')) return;
        var liN = e.target.closest && e.target.closest('li[data-pid]');
        if (liN) tryNudge(liN.getAttribute('data-pid'));
      });
      els['lobby-players'].__teamSwapBound = true;
      els['lobby-players'].addEventListener('click', function (e) {
        var kb = e.target.closest && e.target.closest('.kick-btn');   /* v2.9 */
        if (kb) {
          var nm = (kb.parentNode && kb.parentNode.querySelector('b')) ? kb.parentNode.querySelector('b').textContent : 'this player';
          if (window.confirm('Remove ' + nm + ' from the room?')) Net.kickPlayer(kb.getAttribute('data-id'));
          return;
        }
        var b = e.target.closest && e.target.closest('.team-swap');
        if (!b) return;
        Net.setPlayerTeam(b.getAttribute('data-id'), b.getAttribute('data-to'));
      });
      /* v8.37: the picker used beyond two sides. Delegated on the same list so
         a re-render never needs to rebind anything. */
      els['lobby-players'].addEventListener('change', function (e) {
        var sel = e.target.closest && e.target.closest('.team-pick');
        if (sel) { Net.setPlayerTeam(sel.getAttribute('data-id'), sel.value); return; }
        var inp = e.target.closest && e.target.closest('.team-rename');
        if (inp) pushTeamName(inp.getAttribute('data-team'), inp.value);
        var col = e.target.closest && e.target.closest('.team-dress');   /* v1.0r */
        if (col) { var dc = {}; dc[col.getAttribute('data-team')] = col.value; Net.updateSettings({ dressColors: dc }); }
      });
      els['lobby-players'].addEventListener('keydown', function (e) {
        var inp = e.target.closest && e.target.closest('.team-rename');
        if (inp && e.key === 'Enter') inp.blur();
      });
      els['lobby-players'].addEventListener('focusout', function (e) {
        var inp = e.target.closest && e.target.closest('.team-rename');
        if (inp) pushTeamName(inp.getAttribute('data-team'), inp.value);
      });
    }
    /* v9.4 STRIKE TEAM IS NOT A TEAM PICKER.
       `mode.teams` is true for Strike Team because it IS a two-sided match —
       that is what keeps friendly fire off and the team kill target working.
       But the second side is machines. Showing the side headers meant the
       staging area invited the host to arrange operators across two teams, one
       of which no human can ever join, and offered a rename box for the bots.
       Rahul: "it is asking me to select team members but this is just human vs
       bot as one team of human vs one team of bot."

       So a vsBots mode renders ONE roster, flat, exactly like free-for-all —
       because from the players' point of view that is what it is. The bot side
       is described by the Strike Team panel further down, not by an empty team
       header nobody can fill. */
    if (mode.teams) {
      /* v8.37: EVERY side the mode fields, not just a and b. Rahul: "All teams
         are currently not showing in the staging area just amber and cobalt."
         Empty squads are still listed, because a host needs to see the empty
         slot in order to drag someone into it. */
      var opsRoster = mode.cat === 'bots';
      CFG.activeTeams(d.settings.mode).forEach(function (t) {
        /* v2.19: in Bot Ops the other side is the server's — it is in the threat briefing, not an empty team here */
        if (opsRoster && t !== 'a') return;
        var hdr = document.createElement('li');
        hdr.className = 'hdr t' + t;
        hdr.setAttribute('data-team', t);   /* v2.23 */
        var members = d.players.filter(function (p) { return p.team === t; });
        var tint = (CFG.TEAMS[t] || {}).color || '';
        if (opsRoster) {
          hdr.innerHTML = '<span class="ops-squad">STRIKE TEAM</span><em class="tcount">' + members.length + ' / ' + mode.maxPlayers + '</em>';
        } else if (d.hostId === myId) {
          /* Renaming happens IN PLACE on the team header. Ten sides would need
             ten inputs in the rules panel; here each one sits exactly where it
             already reads, and there is nothing extra to find. */
          /* v1.0r: the DRESS COLOUR picker sits beside the name — the host's pick
             for this side, or the side's default colour. */
          var dress = ((d.settings && d.settings.dressColors) || {})[t] || tint;
          hdr.innerHTML = '<input type="color" class="team-dress" data-team="' + t + '" value="' + dress + '" title="Dress colour">' +
            '<input class="team-rename" data-team="' + t +
            '" maxlength="12" value="' + esc(teamName(t)) +
            '" style="color:' + dress + '"><em class="tcount">' + members.length + '</em>';
        } else {
          var dress2 = ((d.settings && d.settings.dressColors) || {})[t] || tint;
          hdr.innerHTML = '<span style="color:' + dress2 + '">' + esc(teamName(t)) +
            '</span><em class="tcount">' + members.length + '</em>';
        }
        els['lobby-players'].appendChild(hdr);
        members.forEach(row);
      });
    } else {
      d.players.forEach(row);
    }

    var meL = d.players.find(function (p) { return p.id === myId; });
    if (els['btn-ready']) {
      var r = !!(meL && meL.ready);
      els['btn-ready'].dataset.r = r ? '1' : '0';
      els['btn-ready'].textContent = r ? 'UNREADY' : 'READY UP';
      els['btn-ready'].classList.toggle('is-ready', r);
      if (r) nudgeClear();   /* v2.25: readied — whoever was waiting has their answer */
    }
    /* ---- START gate (v7.4) ----
       Every fact below comes from the server payload, never recomputed here, so
       the greyed button and the server's own refusal can never disagree. */
    var isHost = d.hostId === myId;
    var total = d.players.length;
    var notReady = (typeof d.notReady === 'number')
      ? d.notReady
      : d.players.filter(function (p) { return !p.ready; }).length;
    var allReady = (typeof d.allReady === 'boolean') ? d.allReady : (total > 0 && notReady === 0);
    var counting = !!d.counting;

    if (els['ready-fill']) {
      var pct = total ? Math.round(((total - notReady) / total) * 100) : 0;
      els['ready-fill'].style.width = pct + '%';
      els['ready-fill'].parentNode.classList.toggle('all', allReady);
    }
    if (els['ready-text']) {
      els['ready-text'].textContent = (total - notReady) + ' of ' + total + ' ready';
    }

    els['btn-start'].style.display = isHost ? '' : 'none';
    var canStart = isHost && allReady && !counting;
    els['btn-start'].disabled = !canStart;
    els['btn-start'].classList.toggle('is-disabled', !canStart);
    els['btn-start'].classList.toggle('is-armed', canStart);
    els['btn-start'].textContent = counting ? 'LAUNCHING\u2026' : (mode.cat === 'bots' ? 'LAUNCH OPERATION' : 'START MATCH');

    var hint;
    if (counting) hint = 'Launch sequence started. Standing by\u2026';
    else if (!isHost) hint = allReady
      ? 'All operators ready. Waiting for the host to launch.'
      : 'Waiting for ' + notReady + ' operator' + (notReady === 1 ? '' : 's') + ' to ready up.';
    else if (allReady) hint = 'All operators ready \u2014 you may launch.';
    else hint = 'START MATCH is locked: waiting for ' + notReady +
      ' operator' + (notReady === 1 ? '' : 's') + ' to ready up.';
    els['lobby-hint'].textContent = hint;

    if (els['btn-shuffle']) {
      els['btn-shuffle'].style.display =
        (isHost && mode.cat !== 'bots' && CFG.activeTeams(d.settings.mode).length >= 2) ? '' : 'none';   /* v2.19: nothing to shuffle in Bot Ops */
    }
    /* v11.0: the bot/backfill rows are gone from the markup along with the
       bot modes (off since v10.9); their guarded sync blocks went with them.
       CFG.botsAllowed still gates the server side, so re-enabling bots later
       is a markup + one-flag job, exactly as the v10.9 note promises. */
    var isPractice = (CFG.MODES[d.settings.mode] || {}).cat === 'practice';
    /* v8.33: only meaningful in team modes, and only the host may edit. Skip
       writing the value back while the host is mid-typing, otherwise every
       lobby push would yank the caret to the end of the field. */
    /* v8.34: the two rename boxes only make sense head-to-head. Squad modes
       field up to ten sides and ten text inputs would swamp the panel, so they
       keep the palette names — which are already distinct and colour-matched. */
    /* ============ v9.4 — THE STAGING AREA ANSWERS THE MODE ==============

       Rahul: "it is very default for any mode, i need the staging area to be
       active for the mode selected by the host, only necessary information or
       questions in the staging area."

       Every mode was shown the same panel: kills, duration, two team-name
       boxes, and a bot row. In free-for-all the team boxes were dead controls.
       In Last Stand the KILLS field was worse than dead — that mode ends when
       one side is left standing, so a kill target is not a setting, it is a
       misleading one. In Strike Team the host was asked to name the machines.

       So the panel is now assembled per mode from three questions:
         - does this mode END on kills?      (Last Stand does not)
         - does it have sides a human picks? (vsBots does not)
         - does it field bots?
       Anything a mode cannot use is hidden rather than disabled, because a
       greyed-out control still asks the host to think about it.

       The briefing line above it exists for the same reason. A host choosing
       "Squads 5 x 4" had to already know what that meant; now the panel says
       so, together with the one rule that mode changes. */
    var mBrief = CFG.MODES[d.settings.mode] || CFG.MODES.ffa;
    var isElim = !!CFG.isElimination(d.settings.mode);
    var livesN = CFG.livesFor(d.settings.mode);
    if (els['mode-brief']) {
      var tag, line;
      if (mBrief.cat === 'bots') {
        /* v2.19: it said "Team Battle · 3 v 3" — it is one squad against the server's operators */
        tag = 'Bot Ops';
        line = '<b>One squad, up to ' + mBrief.maxPlayers + ', against the server\u2019s operators.</b> ' +
          'More kills than them when the clock runs out wins. Nobody on your side can hurt you.';
      } else if (isElim) {
        tag = 'Last Stand';
        line = '<b>' + (livesN === 1 ? 'One life' : livesN + ' lives') + '.</b> ' +
          (mBrief.squads ? mBrief.teamCount + ' squads of ' + mBrief.squadSize : 'Everyone for themselves') +
          ' \u2014 the match ends when one side is left standing, so there is no kill target.';
      } else if (mBrief.squads) {
        tag = 'Squads';
        line = '<b>' + mBrief.teamCount + ' squads of ' + mBrief.squadSize +
          '.</b> First squad to the kill target wins. Friendly fire is off.';
      } else if (mBrief.teams) {
        tag = 'Team Battle';
        line = '<b>' + mBrief.maxPlayers / 2 + ' v ' + mBrief.maxPlayers / 2 +
          '.</b> Team kills are pooled. Friendly fire is off.';
      } else {
        tag = 'Free For All';
        line = '<b>Everyone for themselves.</b> First to the kill target wins.';
      }
      els['mode-brief'].innerHTML = '<span class="brief-tag">' + tag + '</span>' + line;
    }
    /* KILLS is meaningless in an elimination mode. Hidden, not disabled — a
       greyed control is still a question. DURATION stays, because a time limit
       is a real backstop in every mode including Last Stand. */
    /* v11.0: the kills readout row is gone with the readout panel — scoring
       is a static chip in the config column (always UNLIMITED, v10.22 rule). */
    var sidesN = CFG.activeTeams(d.settings.mode).length;
    /* v9.4: and NOT in a vsBots mode. Strike Team fields two sides, so this
       used to offer the host two rename boxes — one for their squad and one for
       the machines. Renaming the bot team is not a setting anybody wants; it is
       a control that exists only because the mode happens to satisfy an old
       shape test. */
    var teamsOn = !!(CFG.MODES[d.settings.mode] && CFG.MODES[d.settings.mode].teams)
      && sidesN === 2 && mBrief.cat !== 'bots';   /* v2.19: Bot Ops has one side to name, and it is named */
    try { opsStage(d, mBrief, total); } catch (eOps) { /* the briefing is dressing; the lobby works without it */ }
    if (els['team-name-row']) els['team-name-row'].style.display = teamsOn ? '' : 'none';
    ['a', 'b'].forEach(function (t) {
      var el = els['lobby-team-' + t];
      if (!el) return;
      el.disabled = !isHost;
      if (document.activeElement !== el) el.value = teamName(t);
    });
    /* ===== v11.0 - THE CONFIG COLUMN MIRRORS THE ROOM, HOST EDITS IT =====
       One writer (these selects), one reader (this sync). Values are written
       back only when the control is not focused, so a host mid-choice never
       has the caret yanked; non-hosts see the same controls locked, which is
       clearer than a second read-only rendering of the same facts — the exact
       two-sources-of-truth split v10.22 documented. Counting-down locks the
       host out too: the server refuses changes then, so a live control would
       be a lie. */
    ['lobby-cat', 'lobby-mode', 'lobby-map', 'lobby-time', 'lobby-intel'].forEach(function (id) {
      if (els[id]) els[id].disabled = !isHost || counting;
    });
    if (els['cfg-role']) els['cfg-role'].textContent = isHost ? 'YOU ARE HOST' : 'HOST CONTROLS';
    if (els['lobby-cat'] && document.activeElement !== els['lobby-cat'] &&
        document.activeElement !== els['lobby-mode']) {
      var wantCat = catOf(d.settings.mode);
      if (els['lobby-cat'].value !== wantCat) fillSelect(els['lobby-cat'], catItems(), wantCat);
      syncVariants(els['lobby-cat'], els['lobby-mode'], els['lobby-var-field'], d.settings.mode);
    }
    if (els['lobby-map'] && document.activeElement !== els['lobby-map'])
      els['lobby-map'].value = d.settings.map || 'urban';
      /* v1.0j: a mode with mapLock owns the map — the select shows it and is
         disabled so the host cannot pick what the server would refuse. */
      var mlMode = CFG.MODES[d.settings.mode] || {};
      els['lobby-map'].disabled = !!mlMode.mapLock || !isHost || counting;
      /* v2.12: a mapAllow mode (Bot Ops) offers only its own maps */
      for (var oi = 0; oi < els['lobby-map'].options.length; oi++) {
        var op = els['lobby-map'].options[oi], okMap = !mlMode.mapAllow || mlMode.mapAllow.indexOf(op.value) >= 0;
        op.disabled = !okMap; op.hidden = !okMap;
      }
      els['lobby-map'].title = mlMode.mapLock ? 'This mode is played on ' + ((CFG.MAPS[mlMode.mapLock] || {}).label || mlMode.mapLock) : '';   /* v2.4: Urban or Urban Small */
    if (els['lobby-time'] && document.activeElement !== els['lobby-time']) {
      /* v2.5: the option list follows the mode + map; one option renders locked */
      var tItems = timeItems(d.settings.mode, d.settings.map);
      var tKey = tItems.map(function (i) { return i.v; }).join(',');
      if (els['lobby-time'].dataset.opts !== tKey) { fillSelect(els['lobby-time'], tItems, d.settings.minutes); els['lobby-time'].dataset.opts = tKey; }
      els['lobby-time'].value = String(d.settings.minutes);
      if (tItems.length <= 1) { els['lobby-time'].disabled = true; els['lobby-time'].title = (CFG.MODES[d.settings.mode] || {}).zone ? 'Zone matches are always 15 minutes' : 'This theatre runs 15 minutes'; }
      else if (isHost && !counting) { els['lobby-time'].disabled = false; els['lobby-time'].title = ''; }
    }
    /* v1.0r: in a mode without sides the one dress colour applies to everyone */
    if (els['lobby-dress'] && els['lobby-dress-field']) {
      var mdT = (CFG.MODES[d.settings.mode] || {}).teams;
      els['lobby-dress-field'].style.display = mdT ? 'none' : '';
      els['lobby-dress'].disabled = !isHost || counting;
      if (document.activeElement !== els['lobby-dress']) els['lobby-dress'].value = ((d.settings && d.settings.dressColors) || {}).all || CFG.COLORS[0];
    }
    if (els['lobby-intel'] && document.activeElement !== els['lobby-intel'])
      els['lobby-intel'].value = d.settings.enemyIntel ? '1' : '0';   // v12.0 (item 10)
    /* v12.0 (item 7): a bot mode is Urban-only. The map select is forced to
       the lock and disabled FOR THE HOST TOO — the server coerces anyway, so
       an enabled select here would be a control that lies. The title says why
       instead of leaving a mysteriously dead dropdown. */
    var lockedMap = (CFG.MODES[d.settings.mode] || {}).mapLock;
    if (els['lobby-map']) {
      if (lockedMap) {
        els['lobby-map'].value = lockedMap;
        els['lobby-map'].disabled = true;
        els['lobby-map'].title = 'This mode is locked to ' + ((CFG.MAPS[lockedMap] || {}).label || lockedMap);
      } else if (isHost && !counting) {
        els['lobby-map'].disabled = false;   // un-stick after leaving a locked mode
        els['lobby-map'].title = '';
      }
    }

    setTeamNames(d.settings && d.settings.teamNames);      // v8.33
    _mode = d.settings.mode || 'ffa';                     // v8.34
    /* v2.23 THE LINE-UP: the list above is built; whoever is on it stands on the stage (ui/lineup.js reads the rows back). Dressing: the room works without it. */
    lastLobbyMe = myId;
    try { if (window.Lineup) window.Lineup.sync(d, myId); } catch (eLn) { /* the list is still the list */ }
    var mapCfg = CFG.MAPS[d.settings.map] || CFG.MAPS.urban;
    try { if (window.MapArt) MapArt.setMatch(d.settings.map || 'urban', mapCfg ? mapCfg.label : d.settings.map, (CFG.MODES[d.settings.mode] || {}).label || ''); } catch (e) { /* v2.13 */ }
    /* Header summary + intel card: the at-a-glance facts the old three-panel
       info list carried, without the acreage. */
    if (els['lobby-summary']) els['lobby-summary'].textContent =
      (mapCfg ? mapCfg.label : d.settings.map) + ' \u00b7 ' + mode.label +
      ' \u00b7 ' + d.settings.minutes + ' min \u00b7 ' + total + '/' + mode.maxPlayers;
    if (els['intel-map-name']) els['intel-map-name'].textContent = (mapCfg ? mapCfg.label : d.settings.map).toUpperCase();
    if (els['intel-map-meta']) els['intel-map-meta'].textContent =
      'up to ' + mode.maxPlayers + ' operators \u00b7 ' +
      (mapCfg && mapCfg.bound ? (mapCfg.bound * 2) + ' m across' : '') +
      (CFG.isArena && CFG.isArena(d.settings.map) ? ' \u00b7 arena rules' : '');
  }

  // ---------- HUD ----------
  /* v2.14.1: what the player is wearing right now, for their own body in third
     person (game.js). The HUD is the one place both levels already arrive. */
  var worn = { h: 0, a: 0 };
  function setVitals(hp, lv, du) {
    hp = Math.max(0, Math.round(hp)); lv = lv | 0; du = Math.max(0, Math.round(du || 0));
    worn.a = lv;
    els['hp-fill'].style.width = hp + '%';
    els['hp-num'].textContent = hp;
    els['hp-fill'].classList.toggle('low', hp <= 30);
    if (lv > 0 && CFG.ARMOR[lv]) {
      els['armor-badge'].textContent = CFG.ARMOR[lv].label;
      els['armor-badge'].className = 'stat-label lv' + lv;
      els['armor-fill'].style.width = Math.min(100, du / CFG.ARMOR[lv].dur * 100) + '%';
      els['armor-num'].textContent = du;
      els['armor-row'].classList.remove('empty');
    } else {
      els['armor-badge'].textContent = 'AR';
      els['armor-badge'].className = 'stat-label';
      els['armor-fill'].style.width = '0%';
      els['armor-num'].textContent = 0;
      els['armor-row'].classList.add('empty');
    }
  }
  function setTeamScore(tk, myTeam, show) {
    if (!show) { els['team-score'].classList.add('hidden'); return; }
    els['team-score'].classList.remove('hidden');
    var ids = CFG.activeTeams(_mode);
    /* v8.34: two sides keep the exact head-to-head readout they always had.
       Ten sides cannot fit that shape, so squads get a compact form instead:
       your own squad, then whoever is leading. That is the only information
       that changes a decision mid-match — a ten-column ladder on the HUD would
       be unreadable at a glance and is what the TAB scoreboard is for. */
    if (ids.length <= 2) {
      els['team-score'].innerHTML =
        '<span class="ta">' + teamName('a') + ' ' + (tk.a | 0) + '</span>' +
        '<span class="tdash">-</span>' +
        '<span class="tb">' + (tk.b | 0) + ' ' + teamName('b') + '</span>';
      return;
    }
    var lead = null, leadN = -1;
    ids.forEach(function (t) { var v = tk[t] | 0; if (v > leadN) { leadN = v; lead = t; } });
    var mine = myTeam && ids.indexOf(myTeam) >= 0 ? myTeam : null;
    var html = '';
    if (mine) html += '<span class="ta" style="color:' + (CFG.TEAMS[mine] || {}).color + '">' +
      teamName(mine) + ' ' + (tk[mine] | 0) + '</span>';
    if (lead && lead !== mine) {
      html += '<span class="tdash">\u00b7</span><span class="tb" style="color:' +
        (CFG.TEAMS[lead] || {}).color + '">LEAD ' + teamName(lead) + ' ' + leadN + '</span>';
    } else if (lead === mine) {
      html += '<span class="tdash">\u00b7</span><span class="tb">LEADING</span>';
    }
    els['team-score'].innerHTML = html;
  }

  /* v8.33 HOST-EDITABLE TEAM NAMES.

     Six places used to hardcode CFG.TEAMS[t].name. They now all route through
     here, so a rename lands everywhere at once — lobby roster, live scoreboard,
     in-match team score, and the end screen — instead of drifting apart. The
     config value is the fallback, never the source, and the server has already
     stripped anything dangerous before it reaches this point. */
  var _teamNames = null;
  var _mode = 'ffa';                 // v8.34: drives how many sides to render
  function setTeamNames(tn) { _teamNames = tn || null; }
  function teamName(t) {
    if (_teamNames && _teamNames[t]) return _teamNames[t];
    return (CFG.TEAMS[t] || {}).name || String(t).toUpperCase();
  }

  function setWeapon(label, mag, reserve, throwsLeft) {
    els['weapon-name'].textContent = label;
    if (label === 'Knife') { els['ammo-mag'].textContent = '\u2014'; els['ammo-reserve'].textContent = ''; }
    else if (label === 'Flamethrower') { els['ammo-mag'].textContent = mag; els['ammo-reserve'].textContent = 'FUEL'; }   /* v2.22: a tank, not magazines — there is no reserve */
    else { els['ammo-mag'].textContent = mag; els['ammo-reserve'].textContent = reserve; }
    if (throwsLeft) {
      els['tc-frag'].textContent = 'G \u00d7' + throwsLeft.frag;
      els['tc-smoke'].textContent = 'B \u00d7' + throwsLeft.smoke;
      els['tc-flash'].textContent = 'F \u00d7' + throwsLeft.flash;
      els['tc-frag'].classList.toggle('spent', throwsLeft.frag <= 0);
      els['tc-smoke'].classList.toggle('spent', throwsLeft.smoke <= 0);
      els['tc-flash'].classList.toggle('spent', throwsLeft.flash <= 0);
    }
  }
  function setReloading(on) { els['reload-hint'].classList.toggle('hidden', !on); }
  function setScope(on) {
    els['scope-overlay'].classList.toggle('hidden', !on);
    els['crosshair'].classList.toggle('hidden', on);
  }
  function setCrosshair(on) { els['crosshair'].classList.toggle('hidden', !on); }
  /* v2.9: the L2 visor's lock state on the reticle */
  var _locked = false;
  function setLock(on) { on = !!on; if (on === _locked) return; _locked = on; els['crosshair'].classList.toggle('locked', on); }
  function setTimer(text) { els['match-timer'].textContent = text; }
  function setKillTarget(text) { els['kill-target'].textContent = text; }

  function addFeed(d, myId) {
    var row = document.createElement('div');
    row.className = 'feed-row';
    if (d.victimId === myId || d.killerId === myId) row.classList.add('me');
    var wLabel = (CFG.WEAPONS[d.weapon] && CFG.WEAPONS[d.weapon].label) ||
      (CFG.THROWS[d.weapon] && CFG.THROWS[d.weapon].label) ||
      (CFG.GEAR[d.weapon] && CFG.GEAR[d.weapon].label) || d.weapon || '?';
    if (d.weapon === 'helidown') {
      row.innerHTML = '<b>' + d.killerName + '</b> <span class="fw">shot down the helicopter with</span> <b>' + d.victimName + '</b> <span class="fw">aboard</span>';   /* v1.0o */
    } else if (d.weapon === 'helifall') {
      row.innerHTML = '<b>' + d.victimName + '</b> <span class="fw">fell from the helicopter</span>' + (d.self ? '' : ' <span class="fw">(hit by</span> <b>' + d.killerName + '</b><span class="fw">)</span>');   /* v1.0l */
    } else if (d.weapon === 'zone') {
      row.innerHTML = '<b>' + d.victimName + '</b> <span class="fw">bled out in the zone \u00b7 \u22121</span>';   /* v1.0j; v2.6: the point it cost */
    } else if (d.weapon === 'vehicle' && d.hk === 'fall') {
      /* v2.21 (Bot Ops): under a building when it came down, or beside it */
      row.innerHTML = d.self ? '<b>' + d.victimName + '</b> <span class="fw">was killed by a falling building</span>'
        : '<b>' + d.killerName + '</b> <span class="fw">[COLLAPSE]</span> <b>' + d.victimName + '</b>';
    } else if (d.weapon === 'vehicle' && d.hv != null) {
      /* v2.20 (Bot Ops): on foot, inside the kill radius of a vehicle that went up (ten metres since v2.25) */
      row.innerHTML = d.self ? '<b>' + d.victimName + '</b> <span class="fw">was caught in a vehicle blast</span>'
        : '<b>' + d.killerName + '</b> <span class="fw">[VEHICLE BLAST]</span> <b>' + d.victimName + '</b>';
    } else if (d.weapon === 'vehicle') {
      row.innerHTML = d.self ? '<b>' + d.victimName + '</b> <span class="fw">went up with the vehicle</span>'
        : '<b>' + d.killerName + '</b> <span class="fw">[VEHICLE]</span> <b>' + d.victimName + '</b>';   /* v2.13: run over, or aboard when it blew */
    } else if (d.weapon === 'train') {
      row.innerHTML = '<b>' + d.victimName + '</b> <span class="fw">was run over by the train</span>' + (d.credit ? ' <span class="fw">\u00b7 +1</span> <b>' + d.credit + '</b>' : '');   /* v1.0f / v1.1.1 */
    } else if (d.self) {
      row.innerHTML = '<b>' + d.victimName + '</b> <span class="fw">eliminated themselves</span>';
    } else {
      row.innerHTML = '<b>' + d.killerName + '</b> <span class="fw">[' + wLabel + (d.headshot ? ' \u2620' : '') + ']</span> <b>' + d.victimName + '</b>';
    }
    els['killfeed'].appendChild(row);
    while (els['killfeed'].children.length > 5) els['killfeed'].removeChild(els['killfeed'].firstChild);
    setTimeout(function () { if (row.parentNode) row.parentNode.removeChild(row); }, 6000);
  }

  function updateScoreboard(roster, myId, code, ping) {
    els['sb-code'].textContent = code ? '\u00b7 ROOM ' + code : '';
    els['sb-body'].innerHTML = '';
    function row(p) {
      var tr = document.createElement('tr');
      if (p.id === myId) tr.className = 'me';
      var pg = (p.id === myId) ? ping : p.ping;
      tr.innerHTML = '<td><i class="dot" style="background:' + p.color + '"></i>' + p.name + '</td>' +
        '<td>' + p.kills + '</td><td>' + p.deaths + '</td><td>' + (p.assists || 0) + '</td>' +
        '<td>' + (p.damage || 0) + '</td><td>' + (p.streak || 0) + '</td><td>' + (pg | 0) + '</td>';
      els['sb-body'].appendChild(tr);
    }
    var mode = CFG.MODES[(Net.getMatch().mode) || 'ffa'] || CFG.MODES.ffa;
    if (mode.teams) {
      /* v9.4 CRASH FIX — `d` does not exist here.
         updateScoreboard's parameters are (roster, myId, code, ping). `d` is
         the LOBBY PAYLOAD, and it is in scope in the lobby renderer a few
         hundred lines above, which is where this line was copied from in v8.37
         when the scoreboard learned to group by side.

         In a free-for-all `mode.teams` is false, so the line never ran and the
         mistake sat there. In any team mode — Team Battle, Squads, Last Stand
         Squads, and now Strike Team — every press of TAB threw
         "d is not defined", which window.onerror surfaced as the `script:`
         toast Rahul screenshotted. The scoreboard then rendered with no team
         grouping at all, because the throw aborted the rest of the function.

         The mode is already resolved on the line above from Net.getMatch(),
         which is the authoritative source here; the lobby payload is not even
         available at this point in a match. */
      /* v12.0 (brief item 4): sides are ORDERED BY SCORE, not by roster
         letter — the board's first job is "who is winning", and v8.37's fixed
         a,b order made the reader do the subtraction. The score is the
         server's own teamKills (the win condition), with member-kills as the
         fallback for old payloads; squads say SQUAD; the leading side carries
         the marker. Individual K/D/A/DMG/STREAK rows stay exactly as they
         were inside each side — the brief keeps individual stats. */
      var mid = Net.getMatch().mode || 'ffa';
      var tkAll = (Net.getTeamKills && Net.getTeamKills()) || {};
      var isSquads = (CFG.MODES[mid] && CFG.MODES[mid].cat === 'squads') || /^sq/.test(mid);
      var sides = CFG.activeTeams(mid).map(function (t) {
        var members = roster.filter(function (p) { return p.team === t; });
        var total = (tkAll[t] !== undefined) ? (tkAll[t] | 0)
                  : members.reduce(function (s2, p) { return s2 + (p.kills | 0); }, 0);
        return { t: t, members: members, total: total };
      }).filter(function (g) { return g.members.length; })
        .sort(function (a, b) { return b.total - a.total; });
      sides.forEach(function (g, gi) {
        var hdr = document.createElement('tr');
        hdr.className = 'team-hdr t' + g.t + (gi === 0 && g.total > 0 ? ' team-lead' : '');
        var col = (CFG.TEAMS[g.t] && CFG.TEAMS[g.t].color) || '#888';
        hdr.innerHTML = '<td><i class="dot" style="background:' + col + '"></i>' +
          (isSquads ? 'SQUAD ' : 'TEAM ') + teamName(g.t) +
          (gi === 0 && g.total > 0 ? ' <em class="lead-tag">LEAD</em>' : '') +
          '</td><td>' + g.total + '</td><td></td><td></td><td></td><td></td><td></td>';
        els['sb-body'].appendChild(hdr);
        g.members.sort(function (a, b) { return b.kills - a.kills; }).forEach(row);
      });
    } else {
      roster.slice().sort(function (a, b) { return b.kills - a.kills || a.deaths - b.deaths; }).forEach(row);
    }
  }
  /* v14.0: BATTLE wave feedback — a banner, not a toast, because a new wave
     is a state change worth two seconds of the centre of the screen. */
  var waveT = null;
  function waveBanner(d) {
    if (!els['wave-banner']) return;
    els['wave-title'].textContent = 'WAVE ' + d.stage;
    els['wave-sub'].textContent = d.count + ' HOSTILES \u00b7 ' + (d.diff || '');
    els['wave-banner'].classList.remove('hidden');
    clearTimeout(waveT);
    waveT = setTimeout(function () { els['wave-banner'].classList.add('hidden'); }, 2600);
  }

  function showScoreboard(on) { els['scoreboard'].classList.toggle('hidden', !on); }

  // ---------- overlays ----------
  function showDeath(d) {
    /* v8.37: reset the elimination wording. Without this a Last Stand match
       would leave the overlay saying ELIMINATED for every ordinary death in
       every later match on the same page load. */
    els['death-overlay'].classList.remove('hidden');
    /* v11.0 rejoin variant: the respawn clock after a reconnect reuses this
       overlay, and nobody died — so it says so instead of inventing a killer. */
    if (d && d.rejoin) {
      if (els['death-title']) els['death-title'].textContent = 'REDEPLOYING';
      els['death-info'].textContent = 'Connection restored \u2014 back in the fight in a moment.';
      return;
    }
    if (els['death-title']) els['death-title'].textContent = 'K.I.A.';
    var wl = (CFG.WEAPONS[d.weapon] && CFG.WEAPONS[d.weapon].label) ||
             (CFG.THROWS[d.weapon] && CFG.THROWS[d.weapon].label) ||
             (CFG.GEAR[d.weapon] && CFG.GEAR[d.weapon].label) || '';   /* v15.0: mine / drone / nuke / air strike */
    /* v11.0: the range rides the death event (combat.js). Killer, weapon and
       DISTANCE together answer "where did that come from" — 8 m and 80 m are
       different lessons, and until now the screen taught neither. */
    /* v1.0o: the world's own causes say what happened; "explosives" is only
       for a grenade that came back. */
    var hvR = (CFG.BOTOPS && CFG.BOTOPS.havoc && CFG.BOTOPS.havoc.killRadius) || 10;
    var hvF = (CFG.BOTOPS && CFG.BOTOPS.havoc && CFG.BOTOPS.havoc.structKill) || 10;
    var cause = d.weapon === 'vehicle' && d.hk === 'fall' ? ((d.hv > 0 ? 'A building came down ' + d.hv + ' m from you' : 'The building came down on you') + (d.self ? '' : ' — ' + d.killerName) + '. It kills everyone inside it or within ' + hvF + ' m.')   /* v2.21 */
      : d.weapon === 'vehicle' && d.hv != null ? ('A vehicle blew up ' + d.hv + ' m from you' + (d.self ? '' : ' — ' + d.killerName) + '. It kills everyone within ' + hvR + ' m.')   /* v2.20 */
      : d.weapon === 'vehicle' ? (d.self ? 'Your vehicle was destroyed with you in it.' : 'A vehicle got you — ' + d.killerName + '.') : d.weapon === 'train' ? 'Run over by the train.'
      : d.weapon === 'zone' ? 'Bled out outside the zone. \u22121 point.'
      : d.weapon === 'helifall' ? (d.self ? 'You fell from the helicopter.' : 'Fell from the helicopter after ' + d.killerName + ' hit it.')
      : d.weapon === 'helidown' ? 'Shot down with the helicopter by ' + d.killerName + '.'
      : null;
    els['death-info'].textContent = cause ? cause : d.self ? 'Careful with those explosives.'
      : 'Taken out by ' + d.killerName + (wl ? ' \u00b7 ' + wl : '') +
        (typeof d.dist === 'number' ? ' \u00b7 ' + d.dist + ' m' : '') +
        (d.headshot ? ' \u00b7 HEADSHOT' : '');
  }
  function setDeathCountdown(sec) {
    els['death-timer'].textContent = sec > 0 ? 'Redeploying in ' + sec + '\u2026' : 'Redeploying\u2026';
  }
  /* v8.37: replace the respawn countdown with a plain statement of fact. */
  function setDeathEliminated() {
    if (els['death-title']) els['death-title'].textContent = 'ELIMINATED';
    if (els['death-timer']) els['death-timer'].textContent =
      'One life. Press M to watch the sector \u00b7 TAB for the board.';
  }
  function hideDeath() { els['death-overlay'].classList.add('hidden'); }

  function showEnd(d, myId, isHost) {
    /* v8.22: the result used to snap in with no transition, which reads as the
       game crashing rather than finishing. Retriggering the class forces the
       animation to replay on a second match in the same session — without the
       reflow read, the browser coalesces remove/add and nothing plays. The
       overlay wipes in, the card rises, then the scoreboard rows cascade, so
       the eye lands on the winner before the numbers arrive. Same easing
       family as the lobby, so an ending belongs to the same product as the
       welcome screen. CSS only — no JS timers to leak. */
    /* v8.31.2: #end-overlay is a CHILD of #hud-layer, so the minimap, the live
       mini-scoreboard, the crosshair and the ammo block kept drawing behind and
       on top of the result. One class switches the lot off; hideEnd puts them
       back. */
    if (els['hud-layer']) els['hud-layer'].classList.add('end-active');
    try { if (window.MapArt) MapArt.end(true); } catch (e) { /* v2.13: the map behind the result */ }
    els['end-overlay'].classList.remove('hidden');
    els['end-overlay'].classList.remove('animate-in');
    void els['end-overlay'].offsetWidth;
    els['end-overlay'].classList.add('animate-in');
    var winner = d.players.find(function (p) { return p.id === d.winnerId; });
    var me = d.players.find(function (p) { return p.id === myId; });
    els['end-body'].innerHTML = '';
    /* v2.19: a Bot Ops match ends on a debrief (opsDebrief, below) and its board waits under it */
    var opsEnd = null;
    try { opsEnd = opsDebrief(d); } catch (eDeb) { opsEnd = null; }
    /* ===== v2.5 - THE ANIMATED SCORECARD =====
       The board used to appear with its numbers already on it. Now: every row
       carries a RANK chip and a kill bar (the row's share of the top killer's
       count, as a custom property the CSS grows), and once the rows have
       cascaded in every number on the board counts UP from zero to its value
       over ~1.1 s, staggered by row. The final text is written synchronously
       — the count-up only ever overwrites it on the way back to the same
       value — so anything that reads the board the moment it is built (the
       gates, a screenshot) sees the real numbers. prefers-reduced-motion skips
       the count. */
    var maxK = d.players.reduce(function (m, p) { return Math.max(m, p.kills | 0); }, 0) || 1;
    var rankOf = {}, numCells = [], rowN = 0;
    d.players.slice().sort(function (a, b) { return (b.kills - a.kills) || ((b.damage || 0) - (a.damage || 0)); })
      .forEach(function (p, i) { rankOf[p.id] = i + 1; });   // overall placement, whatever the grouping
    function row(p) {
      var tr = document.createElement('tr');
      var rankN = rankOf[p.id] || ++rowN; rowN++;
      if (tr.style && tr.style.setProperty) tr.style.setProperty('--kb', Math.round((p.kills | 0) / maxK * 100) + '%');
      /* v8.29: STREAK and K/D added so this table matches the live one behind
         Tab. It was five columns against the live board's seven, which is why
         the two never looked like the same scoreboard. Ping is deliberately
         left out — it is a live network reading and means nothing once the
         match is over. */
      var kd = p.deaths > 0 ? (p.kills / p.deaths).toFixed(2) : (p.kills > 0 ? p.kills.toFixed(2) : '0.00');
      /* v15.0 (fix 9): MINES column — kills scored with AP mines, a KPI the
         server counts per kill (combat.js) and ships in the roster payload. */
      tr.innerHTML = '<td><em class="rk r' + Math.min(rankN, 4) + '">' + rankN + '</em><i class="dot" style="background:' + p.color + '"></i>' + p.name + '</td><td>' + p.kills + '</td><td>' + p.deaths + '</td><td>' + (p.assists || 0) + '</td><td>' + (p.damage || 0) + '</td><td>' + (p.bestStreak || p.streak || 0) + '</td><td>' + (p.blastKills || 0) + '</td><td>' + (p.mineKills || 0) + '</td><td>' + kd + '</td>';   /* v2.19: BLAST — kills by frag, rocket, C4 or drone — beside MINES */
      if (p.id === myId) tr.className = 'me';
      els['end-body'].appendChild(tr);
      /* collect the numeric cells for the count-up (td 1..7); a harness without querySelectorAll simply gets no animation */
      if (typeof tr.querySelectorAll === 'function') {
        var tds = tr.querySelectorAll('td');
        for (var ci = 1; ci < tds.length; ci++) numCells.push({ el: tds[ci], row: rowN, v: tds[ci].textContent });
      }
    }
    if (d.winnerTeam) {
      var won = me && me.team === d.winnerTeam;
      els['end-title'].textContent = won ? 'VICTORY' : ('TEAM ' + teamName(d.winnerTeam) + ' WINS');
      els['end-title'].className = 'end-title team-' + d.winnerTeam + (won ? ' win' : '');
      if (opsEnd) { els['end-title'].textContent = opsEnd.verdict; els['end-title'].className = 'end-title ops-' + opsEnd.cls + (opsEnd.cls === 'won' ? ' win' : ''); }
      /* v8.34: read the sides straight off the payload rather than assuming
         two. Head-to-head keeps its dash; squads list the top three, because a
         ten-way scoreline on one line is noise. */
      var tks = d.teamKills ? Object.keys(d.teamKills) : [];
      var tail = (d.reason === 'time' ? ' \u00b7 time expired'
        : d.reason === 'forfeit' ? ' \u00b7 forfeit' : '');
      if (!tks.length) els['end-sub'].textContent = '';
      else if (tks.length <= 2) {
        els['end-sub'].textContent = teamName('a') + ' ' + (d.teamKills.a | 0) + ' \u2013 ' +
          (d.teamKills.b | 0) + ' ' + teamName('b') + tail;
      } else {
        /* v8.36: ALL sides, not the top three. Rahul: "see at the top it
           showing only three teams." On an end screen there is room and the
           full ladder is the point — you want to see where your squad placed,
           not just who won. Sorted strongest first so the ladder still reads
           top-down. */
        var top = tks.slice().sort(function (x, y) { return (d.teamKills[y] | 0) - (d.teamKills[x] | 0); });
        els['end-sub'].textContent = top.map(function (t) {
          return teamName(t) + ' ' + (d.teamKills[t] | 0);
        }).join('  \u00b7  ') + tail;
      }
      /* Group the board by side, strongest first, so a squad match reads as a
         ladder instead of an arbitrary order. */
      var order = tks.slice().sort(function (x, y) { return (d.teamKills[y] | 0) - (d.teamKills[x] | 0); });
      if (!order.length) order = ['a', 'b'];
      order.forEach(function (t) {
        var hdr = document.createElement('tr');
        hdr.className = 'team-hdr t' + t;
        if (!d.players.some(function (p) { return p.team === t; })) return;   // v8.34: skip empty squads
        hdr.innerHTML = '<td>' + (opsEnd ? (t === 'a' ? 'STRIKE TEAM' : 'HOSTILES') : 'TEAM ' + teamName(t)) + '</td><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td>';   /* nine columns since v2.19 (BLAST) */
        els['end-body'].appendChild(hdr);
        d.players.filter(function (p) { return p.team === t; })
          .sort(function (a, b) { return b.kills - a.kills; }).forEach(row);
      });
    } else {
      if (d.winnerId === myId) { els['end-title'].textContent = 'VICTORY'; els['end-title'].className = 'end-title win'; }
      else { els['end-title'].textContent = 'MATCH OVER'; els['end-title'].className = 'end-title'; }
      els['end-sub'].textContent = winner
        ? winner.name + ' wins' + (d.reason === 'time' ? ' on time' : d.reason === 'forfeit' ? ' by forfeit' : '')
        : 'Time expired';
      d.players.slice().sort(function (a, b) { return b.kills - a.kills; }).forEach(row);
    }
    /* v8.29 MATCH INSIGHTS.

       Every field the server sends is optional — a two-player match with one
       kill produces most of them as null — so each card is pushed only if its
       data exists and the whole block hides when nothing qualified. An empty
       row of headings looks broken; no row at all looks deliberate.

       Nemesis is the only one that reads differently per player, which is what
       makes it worth having. */
    var ins = d.insights, cards = [];
    function card(label, text, tone) {
      cards.push('<div class="ins' + (tone ? ' ' + tone : '') + '"><span class="ins-k">' +
        label + '</span><span class="ins-v">' + text + '</span></div>');
    }
    if (ins) {
      if (ins.rivalry) card('RIVALRY', ins.rivalry.killer + ' dominated ' + ins.rivalry.victim +
        ' &middot; ' + ins.rivalry.n + ' kills', 'hot');
      if (ins.nemesis && me && ins.nemesis[myId]) card('YOUR NEMESIS',
        ins.nemesis[myId].name + ' killed you ' + ins.nemesis[myId].n + '\u00d7', 'bad');
      if (ins.bestStreak) card('BEST STREAK', ins.bestStreak.name + ' &middot; ' +
        ins.bestStreak.n + ' in a row', 'hot');
      if (ins.longest) card('LONGEST SHOT', ins.longest.name + ' &middot; ' +
        ins.longest.m.toFixed(0) + ' m with the ' +
        ((CFG.WEAPONS[ins.longest.weapon] || {}).label || ins.longest.weapon));
      if (ins.favouriteWeapon) card('WEAPON OF CHOICE', ins.favouriteWeapon.name + ' &middot; ' +
        ins.favouriteWeapon.n + ' with the ' +
        ((CFG.WEAPONS[ins.favouriteWeapon.w] || CFG.THROWS[ins.favouriteWeapon.w] ||
          CFG.GEAR[ins.favouriteWeapon.w] || {}).label || ins.favouriteWeapon.w));
      if (ins.headshots) card('DEADEYE', ins.headshots.name + ' &middot; ' + ins.headshots.n +
        ' headshot' + (ins.headshots.n === 1 ? '' : 's'));
      if (ins.mineKills) card('MINEFIELD', ins.mineKills.name + ' &middot; ' + ins.mineKills.n +
        ' mine kill' + (ins.mineKills.n === 1 ? '' : 's'), 'hot');   // v15.0 (fix 9)
      if (ins.blastKills) card('DEMOLITION', ins.blastKills.name + ' &middot; ' + ins.blastKills.n +
        ' kill' + (ins.blastKills.n === 1 ? '' : 's') + ' by blast', 'hot');   // v2.19
      if (ins.mostDamage) card('MOST DAMAGE', ins.mostDamage.name + ' &middot; ' +
        ins.mostDamage.n);
      if (ins.firstBlood) card('FIRST BLOOD', ins.firstBlood.name + ' \u2192 ' + ins.firstBlood.victim);
      if (ins.finalBlow) card('FINAL BLOW', ins.finalBlow.name + ' \u2192 ' + ins.finalBlow.victim);
    }
    /* v8.31.2: deal the cards alternately into the two columns flanking the
       scoreboard. Alternating rather than splitting down the middle keeps the
       two sides the same height when the count is odd, and keeps the most
       interesting cards (rivalry, nemesis) at the top of BOTH columns instead
       of stacking them all on the left. */
    var L = [], Rr = [];
    cards.forEach(function (c, i) { (i % 2 ? Rr : L).push(c); });
    function fill(el, list, withTitle) {
      if (!el) return;
      el.innerHTML = list.length
        ? (withTitle ? '<div class="ins-title">MATCH INSIGHTS</div>' : '') + list.join('')
        : '';
      el.style.display = list.length ? '' : 'none';
    }
    fill(els['end-ins-left'], L, true);
    fill(els['end-ins-right'], Rr, false);

    /* v2.19: a drawn Bot Ops match has no winning team — it still has a verdict */
    if (opsEnd && !d.winnerTeam) { els['end-title'].textContent = opsEnd.verdict; els['end-title'].className = 'end-title ops-' + opsEnd.cls; }
    /* v2.5: the MVP plate — top kills (damage breaks a tie); the numbers count up with the board */
    if (els['end-mvp']) {
      var mvp = d.players.slice().sort(function (a, b) { return (b.kills - a.kills) || ((b.damage || 0) - (a.damage || 0)); })[0];
      if (mvp && (mvp.kills | 0) > 0) {
        var mkd = mvp.deaths > 0 ? (mvp.kills / mvp.deaths).toFixed(2) : mvp.kills.toFixed(2);
        els['end-mvp'].innerHTML = '<span class="mvp-tag">MVP</span>' +
          '<span class="mvp-name"><i class="dot" style="background:' + (mvp.color || '#f0a232') + '"></i>' + mvp.name + (mvp.id === myId ? ' <em>(YOU)</em>' : '') + '</span>' +
          '<span class="mvp-stat"><b class="cnt">' + mvp.kills + '</b>KILLS</span>' +
          '<span class="mvp-stat"><b class="cnt">' + mkd + '</b>K/D</span>' +
          '<span class="mvp-stat"><b class="cnt">' + (mvp.damage || 0) + '</b>DAMAGE</span>';
        els['end-mvp'].style.display = '';
        if (typeof els['end-mvp'].querySelectorAll === 'function') {
          var mcs = els['end-mvp'].querySelectorAll('.cnt');
          for (var mi = 0; mi < mcs.length; mi++) numCells.push({ el: mcs[mi], row: 0, v: mcs[mi].textContent });
        }
      } else { els['end-mvp'].innerHTML = ''; els['end-mvp'].style.display = 'none'; }
    }
    if (opsEnd) {
      /* the board's numbers start as the debrief lifts off it; the debrief's own count in as each is shown */
      numCells.forEach(function (c) { c.lead = 3700; });
      opsEnd.cells.forEach(function (c) { numCells.push(c); });
      if (els['end-sub'] && d.teamKills) els['end-sub'].textContent = 'STRIKE TEAM ' + (d.teamKills.a | 0) + ' \u2013 ' + (d.teamKills.b | 0) + ' HOSTILES' +
        (d.reason === 'time' ? ' \u00b7 time expired' : d.reason === 'forfeit' ? ' \u00b7 forfeit' : '');
    }
    countUp(numCells);

    els['btn-back-lobby'].style.display = isHost ? '' : 'none';
    els['end-hint'].style.display = isHost ? 'none' : '';
  }
  /* v2.5: count every collected cell from 0 to its value. Integers tick as
     integers, K/D keeps two decimals. Eased out, 1.1 s, each row 70 ms behind
     the last so the board fills top-down with the cascade. One rAF loop for
     the whole board; it ends by writing the exact original text. */
  var _countToken = 0;
  function countUp(cells) {
    if (!cells || !cells.length || typeof requestAnimationFrame !== 'function') return;
    if (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    var token = ++_countToken, t0 = null, DUR = 1100, STAG = 70, LEAD = 420;
    cells.forEach(function (c) { c.n = parseFloat(c.v); c.dec = c.v.indexOf('.') >= 0 ? 2 : 0; if (isNaN(c.n)) c.skip = true; else c.el.textContent = c.dec ? '0.00' : '0'; });
    function frame(ts) {
      if (token !== _countToken) return;
      if (t0 === null) t0 = ts;
      var done = true;
      cells.forEach(function (c) {
        if (c.skip) return;
        var u = (ts - t0 - (c.lead !== undefined ? c.lead : LEAD) - c.row * STAG) / (c.dur || DUR);   /* v2.19: a cell may name its own lead and length (the Bot Ops debrief) */
        if (u < 0) { done = false; return; }
        if (u >= 1) { c.el.textContent = c.v; return; }
        done = false;
        var e = 1 - Math.pow(1 - u, 3);
        c.el.textContent = c.dec ? (c.n * e).toFixed(2) : String(Math.round(c.n * e));
      });
      if (!done) requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
  }
  function hideEnd() {
    try { if (window.MapArt) MapArt.end(false); } catch (e) { /* v2.13 */ }
    els['end-overlay'].classList.add('hidden');
    els['end-overlay'].classList.remove('animate-in');
    els['end-overlay'].classList.remove('ops-end');                          // v2.19
    if (els['end-ops'] && els['end-ops'].classList) { els['end-ops'].classList.add('hidden'); els['end-ops'].innerHTML = ''; }
    if (els['hud-layer']) els['hud-layer'].classList.remove('end-active');   // v8.31.2: give the HUD back
  }

  function showPause(on) { els['pause-overlay'].classList.toggle('hidden', !on); }
  function showClickToPlay(on) { els['click-to-play'].classList.toggle('hidden', !on); }

  /* ===== v2.19 - THE BOT OPS DEBRIEF =====
     Rahul: "Bot mode when selected should show different staging area and
     also ending animation."
     A Bot Ops match is a squad against the server, so its ending is a verdict
     on the squad, not a ladder of players: MISSION COMPLETE if the strike team
     out-killed the hostiles, MISSION FAILED if not, STALEMATE on a tie. The
     debrief is built here as one cover over the result screen — the stamp, the
     tally (hostiles down, operators lost, kills by blast, kills by mine), the
     two scores on one bar — and CSS plays it and lifts it off the scoreboard
     (style.css, #end-overlay.ops-end). Returns null for every other mode, and
     then nothing about the ending changes. */
  function opsDebrief(d) {
    var box = els['end-ops'], ov = els['end-overlay'];
    var mode = CFG.MODES[_mode] || {}, on = mode.cat === 'bots' && !!d.teamKills && !!box;
    if (ov && ov.classList) ov.classList.toggle('ops-end', !!on);
    if (!box) return null;
    if (!on) { if (box.classList) box.classList.add('hidden'); box.innerHTML = ''; return null; }
    var humans = d.players.filter(function (p) { return !p.bot; });
    var ours = d.teamKills.a | 0, theirs = d.teamKills.b | 0;
    var lost = humans.reduce(function (s, p) { return s + (p.deaths | 0); }, 0);
    var blast = humans.reduce(function (s, p) { return s + (p.blastKills | 0); }, 0);
    var mines = humans.reduce(function (s, p) { return s + (p.mineKills | 0); }, 0);
    var cls = ours > theirs ? 'won' : ours < theirs ? 'lost' : 'draw';
    var verdict = cls === 'won' ? 'MISSION COMPLETE' : cls === 'lost' ? 'MISSION FAILED' : 'STALEMATE';
    var rgb = cls === 'won' ? '99,217,104' : cls === 'lost' ? '255,59,48' : '255,171,46';
    var T = OPS_THREAT[mode.bots] || OPS_THREAT.medium;
    var share = (ours + theirs) > 0 ? Math.round(ours / (ours + theirs) * 100) : 50;
    if (box.style && box.style.setProperty) { box.style.setProperty('--eo-rgb', rgb); box.style.setProperty('--eo-share', share + '%'); }
    box.innerHTML =
      '<div class="eo-tag">BOT OPS · ' + T.label + ' · DEBRIEF</div>' +
      '<div class="eo-stamp">' + verdict + '</div>' +
      '<div class="eo-line">' + (cls === 'won' ? 'THE STRIKE TEAM HELD THE FIELD' : cls === 'lost' ? 'THE HOSTILES HELD THE FIELD' : 'NEITHER SIDE BROKE') +
        (d.reason === 'time' ? ' · TIME EXPIRED' : '') + '</div>' +
      '<div class="eo-tally">' +
        '<div class="hot"><b class="eo-n">' + ours + '</b><span>HOSTILES DOWN</span></div>' +
        '<div><b class="eo-n">' + lost + '</b><span>OPERATORS LOST</span></div>' +
        '<div><b class="eo-n">' + blast + '</b><span>KILLS BY BLAST</span></div>' +
        '<div><b class="eo-n">' + mines + '</b><span>KILLS BY MINE</span></div>' +
      '</div>' +
      '<div class="eo-bar"><i></i></div>' +
      '<div class="eo-bar-cap"><span>STRIKE TEAM ' + ours + '</span><span>' + theirs + ' HOSTILES</span></div>';
    if (box.classList) box.classList.remove('hidden');
    var cells = [];
    if (typeof box.querySelectorAll === 'function') {
      var ns = box.querySelectorAll('.eo-n');
      for (var i = 0; i < ns.length; i++) cells.push({ el: ns[i], row: 0, v: ns[i].textContent, lead: 1150 + i * 200, dur: 700 });
    }
    return { verdict: verdict, cls: cls, cells: cells, ours: ours, theirs: theirs, lost: lost, blast: blast, mines: mines };
  }

  /* ===== v2.19 - THE BOT OPS STAGING AREA =====
     Rahul: "Bot mode when selected should show different staging area."
     Until now choosing Bot Ops changed two dropdowns and nothing else: the
     same panels, a "TEAM BATTLE · 3 v 3" line that was not true, two boxes to
     rename teams (one of them the machines), and an empty COBALT roster.
     Now the room turns into a BRIEFING the moment a Bot Ops mode is picked:
       - its own look: the amber goes to the threat's colour, a radar sweeps
         behind the panels, the header says OPERATION BRIEFING
       - a THREAT BRIEFING panel: how hard (a three-step meter), how many
         (counted for the squad as it stands — it grows as people join), what
         they carry, how they fight, what YOU are issued, how it is won
       - one roster, STRIKE TEAM; nothing to shuffle or rename
       - the button launches an OPERATION.
     Everything said here is read from the same config the server uses (the
     head count, the kit) or states what the difficulty's profile does
     (server/lib/botai.js PROFILES) — a briefing that lies is worse than none. */
  var OPS_THREAT = {
    medium:  { n: 1, label: 'MEDIUM',  col: '#e2b21f', glow: '226,178,31',
               carry: 'Starter weapons · L1 vests · a few helmets',
               act: 'Slower to react and to turn · lose your trail after 14 s · take two seconds to pass a contact on' },
    hard:    { n: 2, label: 'HARD',    col: '#f0762a', glow: '240,118,42',
               carry: 'Any weapon · L2 vests and helmets',
               act: 'Quick to react · remember you for 20 s · the whole side knows where you are inside a second · hold cover and flank' },
    extreme: { n: 3, label: 'EXTREME', col: '#ff3b30', glow: '255,59,48',
               carry: 'Any weapon · heavy vests, L2 helmets · 3 frags and 2 mines each, every life',
               act: 'They fire a tenth of a second after they see you · frags thrown BEHIND your cover, often · mines laid on the ground they hold · five can fire on one of you' }   /* v2.25 */
  };
  var _opsKey = '';
  function opsStage(d, mode, humans) {
    var scr = els['screen-lobby'], on = !!mode && mode.cat === 'bots';
    if (!scr || !scr.classList) return;
    scr.classList.toggle('ops', on);
    if (els['ops-brief']) els['ops-brief'].style.display = on ? '' : 'none';
    var cfgHead = els['cfg-role'] && els['cfg-role'].parentNode, rosHead = els['lobby-count'] && els['lobby-count'].parentNode;
    if (cfgHead && cfgHead.firstChild && cfgHead.firstChild.nodeType === 3) cfgHead.firstChild.nodeValue = on ? 'MISSION CONFIG ' : 'MATCH CONFIG ';
    if (rosHead && rosHead.firstChild && rosHead.firstChild.nodeType === 3) rosHead.firstChild.nodeValue = on ? 'STRIKE TEAM ' : 'OPERATORS ';
    if (!on) { scr.removeAttribute('data-threat'); _opsKey = ''; return; }
    var T = OPS_THREAT[mode.bots] || OPS_THREAT.medium, map = d.settings.map || 'urbansmall';
    var n = CFG.botCountFor(map, humans), nMax = CFG.botCountFor(map, mode.maxPlayers);
    scr.setAttribute('data-threat', mode.bots || 'medium');
    scr.style.setProperty('--ops', T.col); scr.style.setProperty('--ops-rgb', T.glow);
    var key = mode.bots + '|' + map + '|' + humans + '|' + n;
    if (key === _opsKey) return;                     // a lobby push that changed nothing here: leave the animations running
    _opsKey = key;
    if (els['ops-tag-text']) els['ops-tag-text'].textContent = 'OPERATION BRIEFING · THREAT ' + T.label;
    if (els['ops-level']) els['ops-level'].textContent = T.label;
    if (els['ops-meter']) { var segs = els['ops-meter'].children; for (var i = 0; i < segs.length; i++) segs[i].className = i < T.n ? 'on' : ''; }
    if (els['ops-hostiles']) els['ops-hostiles'].textContent = n;
    if (els['ops-scale']) els['ops-scale'].textContent = n < nMax ? 'against ' + humans + ' of you · up to ' + nMax + ' with a full squad' : 'against ' + humans + ' of you';
    if (els['ops-pips']) { var pips = ''; for (var k = 0; k < n; k++) pips += '<i style="animation-delay:' + (k * 45) + 'ms"></i>'; els['ops-pips'].innerHTML = pips; }
    var kit = mode.kit || {}, issue = [];
    if (kit.frags) issue.push(kit.frags + ' frags');
    if (kit.mines) issue.push(kit.mines + ' mines');
    var rows = [['THEY CARRY', T.carry], ['THEY FIGHT', T.act],
                ['YOU CARRY', (issue.length ? issue.join(' · ') + ' a life · ' : '') + 'the loadout you spawn with'],
                ['IT IS WON', 'on kills: yours against theirs when the clock runs out · they respawn, so do you']];
    if (mode.bots === 'extreme') rows.splice(2, 0, ['WARNING', 'a red GRENADE banner means one is in the air at you · they mine the ground they hold: look down before you run in']);
    if (els['ops-rows']) els['ops-rows'].innerHTML = rows.map(function (r) { return '<div class="ops-row' + (r[0] === 'WARNING' ? ' warn' : '') + '"><b>' + r[0] + '</b><span>' + r[1] + '</span></div>'; }).join('');
  }

  function toast(msg, isErr) {
    var t = document.createElement('div');
    t.className = 'toast' + (isErr ? ' err' : '');
    t.textContent = msg;
    els['toasts'].appendChild(t);
    setTimeout(function () { t.classList.add('out'); }, 3400);
    setTimeout(function () { if (t.parentNode) t.parentNode.removeChild(t); }, 4000);
  }

  /* v2.0: the nuke, rocket-ladder and visor-HUD block that stood here is gone
     with the kill-streak strikes; the visor pip lives below (setVisorHud). */
  /* v2.9: helmet tier and the sniper rounds it can still stop (H1 1, H2 2, H3 3) */
  function setHelmet(lv, stops) {
    lv = lv | 0; stops = Math.max(0, stops | 0);
    worn.h = lv;
    var row = document.getElementById('helm-row');
    if (!row) return;
    row.className = 'stat-bar' + (lv > 0 ? ' on lv' + lv : '');
    if (lv <= 0) return;
    var H = CFG.HELMET[lv] || {}, n = H.sniperStops | 0, html = '';
    for (var i = 0; i < n; i++) html += '<i class="pip' + (i < stops ? ' full' : '') + '"></i>';
    var b = document.getElementById('helm-badge'), pp = document.getElementById('helm-pips'), num = document.getElementById('helm-num');
    if (b) b.textContent = H.label || ('H' + lv);
    if (pp) pp.innerHTML = html;
    if (num) num.textContent = stops + '/' + n;
  }
  function setShield(hp, max) {
    var row = document.getElementById('shield-row');
    if (!row) return;
    hp = Math.max(0, hp | 0); max = Math.max(1, max | 0);
    row.classList.toggle('on', hp > 0);
    var f = document.getElementById('shield-fill'), n = document.getElementById('shield-num');
    if (f) f.style.width = Math.round(100 * hp / max) + '%';
    if (n) n.textContent = String(hp);
  }
  /* v1.0e: the breath meter beside the reticle. frac < 0 hides it. */
  function setBreath(frac, held) {
    var e = document.getElementById('breath-bar');
    if (!e) return;
    if (frac < 0) { if (!e.classList.contains('hidden')) e.classList.add('hidden'); return; }
    e.classList.remove('hidden');
    e.classList.toggle('held', !!held);
    var f = document.getElementById('breath-fill');
    if (f) f.style.height = Math.round(frac * 100) + '%';
  }
  /* v1.0l: the helicopter's health, shown while one exists */
  /* v1.0x: two machines — the top-right bar keeps a line per machine; the
     machine I RIDE also fills the big hull bar on the LEFT beside my health,
     so I can judge when to press Q. */
  var heliRows = {};
  function setHeliHud(h, idx) {
    var e = document.getElementById('heli-hud');
    if (!e) return;
    idx = idx || (h && h.idx) || 0;
    if (!h) { delete heliRows[idx]; } else heliRows[idx] = h;
    var keys = Object.keys(heliRows);
    if (!keys.length) { e.classList.remove('on'); setRiderHull(null); return; }
    e.classList.add('on');
    var lines = keys.map(function (k) { var m = heliRows[k]; var pct = Math.round(100 * Math.max(0, m.hp) / Math.max(1, m.max));
      return '<div class="hrow"><span>HELI ' + (k === '0' ? 'A' : 'B') + ' \u00b7 ' + (m.state === 'flying' ? 'AIRBORNE' : m.state === 'returning' ? 'RETURNING' : m.state === 'landed' ? 'READY' : 'ON PAD') + ' \u00b7 ' + Math.max(0, m.hp | 0) + '</span><div class="bar"><div class="fill" style="width:' + pct + '%"></div></div></div>'; });
    e.innerHTML = lines.join('');
    var mine = null; keys.forEach(function (k) { if (heliRows[k].riding) mine = heliRows[k]; });
    setRiderHull(mine);
  }
  function setRiderHull(m) {
    var e = document.getElementById('heli-rider');
    if (!e) return;
    if (!m) { e.classList.remove('on'); return; }
    e.classList.add('on');
    var f = document.getElementById('heli-rider-fill'), t = document.getElementById('heli-rider-txt');
    if (f) f.style.width = Math.round(100 * Math.max(0, m.hp) / Math.max(1, m.max)) + '%';
    if (t) t.textContent = 'HULL ' + Math.max(0, m.hp | 0) + ' / ' + m.max + (heliHint ? ' \u00b7 ' + heliHint : '');
  }
  var heliHint = '';
  function setHeliHint(txt) { heliHint = txt || ''; }   /* v1.0u: the rider's one-line reminder lives in the HUD bar */
  /* v1.0j: the zone banner under the timer */
  function setZoneBanner(text, urgent) {
    var e = document.getElementById('zone-banner');
    if (!e) return;
    e.textContent = text || '';
    e.classList.toggle('on', !!text);
    e.classList.toggle('urgent', !!urgent);
  }
  function setVisorHud(on) {
    var e = document.getElementById('visor-pip');
    if (e) e.classList.toggle('on', !!on);
  }

  // ---------- settings (pause panel) ----------
  /* v10.22: the last lobby payload the server sent. pushSettings echoes map
     and mode from here rather than reading controls that no longer exist. */
  var lastLobby = null, lastLobbyMe = null;   /* v2.23: who "me" was in it, for the line-up when the staging area comes back on screen */
  var sensitivity = 1.0;
  function wireSettings() {
    els['sens-range'].addEventListener('input', function () {
      sensitivity = parseFloat(this.value);
      els['sens-val'].textContent = sensitivity.toFixed(1);
    });
    els['vol-range'].addEventListener('input', function () {
      els['vol-val'].textContent = this.value + '%';
      AudioSys.setVolume(parseInt(this.value, 10) / 100);
    });
    els['quality-shadows'].addEventListener('change', function () {
      Game.setShadows(this.checked);
    });
    /* v1.0c: the QUALITY preference — AUTO or a fixed tier (src/core/quality.js). */
    var qm = document.getElementById('quality-mode');
    if (qm && window.Quality) {
      qm.value = Quality.getMode();
      qm.addEventListener('change', function () { Quality.setMode(this.value); setQualityReadout(Quality.describe()); });
      setQualityReadout(Quality.describe());
    }
  }
  function setQualityReadout(text) {
    var e = document.getElementById('quality-now');
    if (e) e.textContent = text || '';
  }

  // ---------- menu wiring ----------
  function wireMenus() {
    /* ===== v11.0 - THE DEPLOY FLOW =====
       PLAY opens the deploy sheet; CREATE takes zero forms (callsign lives in
       the profile chip, settings live in the lobby); JOIN is a code. Every
       listener is guarded on existence — verify-endscreen executes this init
       against a stub DOM, and the v10.22 black screen was one unguarded
       addEventListener on an element a redesign had removed. */
    var CALLSIGN_KEY = 'us.callsign';
    function callsign() {
      var el = els['profile-name'];
      var v = el ? el.value.trim() : '';
      if (v) { try { localStorage.setItem(CALLSIGN_KEY, v); } catch (e) {} }
      return v;
    }
    if (els['profile-name']) {
      try {
        var saved = localStorage.getItem(CALLSIGN_KEY);
        if (saved) els['profile-name'].value = saved;
      } catch (e) {}
      els['profile-name'].addEventListener('change', callsign);
    }
    function needCallsign() {
      toast('Set your callsign first \u2014 operator profile, top right', true);
      if (els['profile-name']) els['profile-name'].focus();
    }
    function showDeploy(on) {
      if (els['deploy-panel']) els['deploy-panel'].classList.toggle('hidden', !on);
      if (on && els['join-code']) els['join-code'].value = '';
    }
    if (els['btn-play']) els['btn-play'].onclick = function () { showDeploy(true); };
    if (els['btn-deploy-close']) els['btn-deploy-close'].onclick = function () { showDeploy(false); };
    if (els['btn-howto']) els['btn-howto'].onclick = function () {
      if (els['howto-overlay']) els['howto-overlay'].classList.remove('hidden');
    };
    if (els['btn-howto-close']) els['btn-howto-close'].onclick = function () {
      if (els['howto-overlay']) els['howto-overlay'].classList.add('hidden');
    };

    /* v1.0d: the v14.0 Bot Mode front door was here. Removed with the mode. */

    if (els['btn-create-quick']) els['btn-create-quick'].onclick = function () {
      var name = callsign();
      if (!name) return needCallsign();
      els['btn-create-quick'].disabled = true;
      /* Defaults only. The lobby config column is where the host shapes the
         match — that is the whole point of the merge. */
      Net.createRoom(name, {
        mode: CFG.MATCH.defaultMode, map: 'urban',
        killTarget: 0, minutes: CFG.MATCH.defaultMinutes
      }, function (res) {
        els['btn-create-quick'].disabled = false;
        if (res && res.ok) { showDeploy(false); showScreen('screen-lobby'); }
        else toast((res && res.error) || 'Could not create room', true);
      });
    };

    /* v11.0 reclaim: joinRoom may answer with a held seat instead of a join.
       The overlay confirms the TEAM before restoring — the brief's exact ask
       — and declining joins fresh with the offer suppressed. */
    var reclaimCtx = null;
    function showReclaim(offer, name) {
      reclaimCtx = { code: offer.code, name: name };
      var seat = offer.seats[0] || {};
      var tid = seat.team, tname = seat.teamName || (tid ? teamName(tid) : null);
      var tint = tid && CFG.TEAMS[tid] ? CFG.TEAMS[tid].color : 'var(--amber)';
      if (els['reclaim-body']) els['reclaim-body'].innerHTML =
        'A seat is being held for <b>' + esc(seat.name || name) + '</b>' +
        (tname ? ' on <b style="color:' + tint + '">TEAM ' + esc(tname).toUpperCase() + '</b>' : '') +
        ' \u00b7 ' + (seat.kills | 0) + ' kills / ' + (seat.deaths | 0) + ' deaths.' +
        '<br>Rejoin to keep your identity, team and score \u2014 your team is restored, never reassigned.';
      if (els['reclaim-overlay']) els['reclaim-overlay'].classList.remove('hidden');
    }
    function hideReclaim() {
      if (els['reclaim-overlay']) els['reclaim-overlay'].classList.add('hidden');
    }
    function joinOk(res) {
      hideReclaim(); showDeploy(false);
      if (!res.inProgress && res.state !== 'playing') showScreen('screen-lobby');
    }
    function doJoin(fresh) {
      var name = callsign();
      var code = els['join-code'] ? els['join-code'].value.trim().toUpperCase() : '';
      if (!name) return needCallsign();
      if (code.length !== 5) { toast('Room codes are 5 characters', true); return; }
      if (els['btn-join']) els['btn-join'].disabled = true;
      Net.joinRoom(name, code, function (res) {
        if (els['btn-join']) els['btn-join'].disabled = false;
        if (res && res.ok) return joinOk(res);
        if (res && res.reclaim) return showReclaim(res.reclaim, name);
        toast((res && res.error) || 'Could not join', true);
      }, fresh);
    }
    if (els['btn-join']) els['btn-join'].onclick = function () { doJoin(false); };
    if (els['join-code']) {
      /* v2.26: a code is five of A-Z and 2-9 and nothing else. Pasted text is cleaned BEFORE the field's five-character
         limit cuts it — a copied " WQ8MZ" (a space in front, a line break, "Code: WQ8MZ" out of a chat) used to be cut to
         its first five characters, space included, and what was left was a four-letter code. */
      var codeOnly = function (v) { return String(v || '').toUpperCase().replace(/[^A-Z0-9]/g, ''); };
      /* the code in a piece of pasted text: a word of exactly five code characters (one written in capitals or with a
         digit in it first — that is how a code is shown), else the first five characters there are */
      var pastedCode = function (t) {
        var words = String(t || '').split(/[^A-Za-z0-9]+/), five = /^[A-HJ-NP-Za-hj-np-z2-9]{5}$/, i;
        for (i = 0; i < words.length; i++) if (five.test(words[i]) && (words[i] === words[i].toUpperCase())) return words[i].toUpperCase();
        for (i = 0; i < words.length; i++) if (five.test(words[i])) return words[i].toUpperCase();
        return codeOnly(t).slice(0, 5);
      };
      els['join-code'].addEventListener('paste', function (e) {
        var t = ''; try { t = (e.clipboardData || window.clipboardData).getData('text'); } catch (x) { return; }   // no clipboard to read: the browser pastes as it always did
        var c = pastedCode(t); if (!c) return;
        e.preventDefault(); this.value = c;
      });
      els['join-code'].addEventListener('input', function () { var c = codeOnly(this.value); if (c !== this.value) this.value = c; });
      els['join-code'].addEventListener('keydown', function (e) { if (e.key === 'Enter') doJoin(false); });
    }
    if (els['btn-reclaim-yes']) els['btn-reclaim-yes'].onclick = function () {
      if (!reclaimCtx) return hideReclaim();
      Net.reclaimSeat(reclaimCtx.name, reclaimCtx.code, function (res) {
        if (res && res.ok) {
          joinOk(res);
          if (typeof Game !== 'undefined' && Game.onRejoin) Game.onRejoin(res);
        } else {
          hideReclaim();
          toast((res && res.error) || 'Seat no longer held \u2014 joining fresh', true);
        }
      });
    };
    if (els['btn-reclaim-fresh']) els['btn-reclaim-fresh'].onclick = function () {
      hideReclaim(); doJoin(true);
    };

    if (els['btn-copy-code']) els['btn-copy-code'].onclick = function () {
      var code = els['lobby-code'].textContent;
      if (navigator.clipboard) navigator.clipboard.writeText(code);
      toast('Code ' + code + ' copied');
    };

    /* ===== v11.0 - pushSettings READS THE LIVE CONFIG COLUMN =====
       The v10.22 echo-from-payload dance existed because the staging panel had
       lost its controls while pushSettings still fired. The controls are back
       — as the only ones — so this reads them directly; the server clamps and
       broadcasts, updateLobby mirrors the result to everyone. killTarget is
       pinned 0: every mode is unlimited kills (v10.22 rule, unchanged). */
    function pushSettings() {
      Net.updateSettings({
        map: els['lobby-map'] ? els['lobby-map'].value : 'urban',
        mode: els['lobby-mode'] ? els['lobby-mode'].value : 'ffa',
        killTarget: 0,
        minutes: parseInt((els['lobby-time'] && els['lobby-time'].value) || CFG.MATCH.defaultMinutes, 10),
        enemyIntel: !!(els['lobby-intel'] && els['lobby-intel'].value === '1'),   // v12.0 (item 10)
        teamNames: {                                    // v8.33
          a: els['lobby-team-a'] ? els['lobby-team-a'].value : '',
          b: els['lobby-team-b'] ? els['lobby-team-b'].value : ''
        }
      });
    }
    if (els['lobby-cat']) els['lobby-cat'].addEventListener('change', function () {
      syncVariants(els['lobby-cat'], els['lobby-mode'], els['lobby-var-field'],
        els['lobby-mode'] ? els['lobby-mode'].value : CFG.MATCH.defaultMode);
      pushSettings();
    });
    if (els['lobby-mode']) els['lobby-mode'].addEventListener('change', pushSettings);
    if (els['lobby-map']) els['lobby-map'].addEventListener('change', pushSettings);
    if (els['lobby-dress']) els['lobby-dress'].addEventListener('change', function () { Net.updateSettings({ dressColors: { all: els['lobby-dress'].value } }); });   /* v1.0r */
    if (els['lobby-dress-reset']) els['lobby-dress-reset'].addEventListener('click', function () { Net.updateSettings({ dressColors: { all: null } }); });
    if (els['lobby-time']) els['lobby-time'].addEventListener('change', pushSettings);
    /* ===== v13.0 - THE INTEL "REVERSAL" WAS THIS MISSING LINE =====
       Every config select above pushes on change; v12 added the intel select
       to the cache, the sync and the payload — and forgot this listener. So
       the toggle pushed NOTHING until some OTHER control pushed for it, and
       the server always held the PREVIOUS choice: set YES, nothing happens;
       set NO later, the stale YES is what plays. From the host's chair that
       is indistinguishable from an inverted setting, which is exactly how it
       was reported. One line; the lag class is worth remembering — a control
       that reads correctly in pushSettings still does nothing if nothing
       calls pushSettings. */
    if (els['lobby-intel']) els['lobby-intel'].addEventListener('change', pushSettings);
    if (els['btn-shuffle']) els['btn-shuffle'].addEventListener('click', function () {
      Net.shuffleTeams();
    });
    /* Push on blur and on Enter rather than on every keystroke: a rename is a
       whole word, and one socket message per character would be silly. */
    ['lobby-team-a', 'lobby-team-b'].forEach(function (id) {
      if (!els[id]) return;
      els[id].addEventListener('change', pushSettings);
      els[id].addEventListener('blur', pushSettings);
      els[id].addEventListener('keydown', function (e) { if (e.key === 'Enter') els[id].blur(); });
    });
    if (els['btn-start']) els['btn-start'].onclick = function () { Net.startMatch(); };
    if (els['btn-leave']) els['btn-leave'].onclick = function () {
      Net.leaveRoom(); showScreen('screen-main');
      try { if (window.Showcase) window.Showcase.start(); } catch (e) { }
    };
    if (els['btn-back-lobby']) els['btn-back-lobby'].onclick = function () { Net.returnLobby(); };
    if (els['btn-quit']) els['btn-quit'].onclick = function () { location.reload(); };
    // btn-resume is wired by main.js (needs pointer lock).
  }

  // ---------- v3 HUD ----------
  function setAttachments(atts) {
    if (!els['att-list']) return;
    var parts = [];
    ['sight', 'mag', 'muzzle'].forEach(function (cat) {
      if (atts[cat] && CFG.ATTACH[atts[cat]]) parts.push('<span>' + CFG.ATTACH[atts[cat]].label + '</span>');
    });
    els['att-list'].innerHTML = parts.join('');
  }
  var currentMapLabel = 'Urban';
  function setLoadingMap(label) {
    currentMapLabel = label || 'Urban';
    if (els['loading-label']) els['loading-label'].textContent = 'BUILDING ' + currentMapLabel.toUpperCase() + '\u2026';
  }

  function setGear(minesN, molosN) {
    if (els['tc-mine']) els['tc-mine'].textContent = 'V \u00d7' + minesN;
    if (els['tc-molotov']) els['tc-molotov'].textContent = 'H \u00d7' + molosN;
  }
  /* Rebuilt per tick so the pop animation restarts on every number. Replacing
     the node is the reliable way to retrigger a CSS animation without a
     forced-reflow hack. */
  function setCountdown(n) {
    var el = els['countdown'];
    if (!el) return;
    try { if (window.MapArt) MapArt.countdown(n); } catch (e) { /* v2.13: the map behind the number */ }
    try { if (window.Soundtrack) Soundtrack.count(n); } catch (e) { /* v2.15: the track, cut so its drop lands on zero */ }
    if (!(n > 0)) { el.classList.add('hidden'); el.innerHTML = ''; return; }
    el.innerHTML =
      '<div class="cd-label">MATCH STARTS IN</div>' +
      '<div class="cd-num">' + n + '</div>' +
      '<div class="cd-ring"></div>';
    el.classList.remove('hidden');
  }
  function setCooking(on, frac) {
    if (!els['cook-bar']) return;
    els['cook-bar'].classList.toggle('hidden', !on);
    if (on) els['cook-fill'].style.width = Math.round(Math.max(0, Math.min(1, frac)) * 100) + '%';
  }
  function announce(text, minor) {
    if (!els['announce']) return;
    var div = document.createElement('div');
    div.className = 'ann' + (minor ? ' minor' : '');
    div.textContent = text;
    els['announce'].appendChild(div);
    setTimeout(function () { div.remove(); }, minor ? 1500 : 2200);
  }
  function setCrosshairGap(px) {
    els['crosshair'].style.setProperty('--chgap', (px | 0) + 'px');
  }

  /* ===== v11.0 - THE COMPASS =====
     A PUBG-style bearing strip at the top of the HUD, because "he's north-east,
     40 degrees" is a callout and "over there by the thing" is not. Built ONCE:
     three copies of a 0-359 tick tape so the wrap never shows a seam, then one
     transform per frame — the strip slides, a fixed notch reads the heading.
     Headings follow the engine's own convention (yaw 0 faces -z = NORTH, +x =
     EAST at 90), the same frame the minimap and the spot cone already use, so
     the compass, the map and the world can never disagree. */
  var CMP_PPD = 4;                     // pixels per degree — one knob
  function initCompass() {
    var strip = els['compass-strip'];
    if (!strip || strip.dataset.built) return;
    strip.dataset.built = '1';
    var CARD = { 0: 'N', 45: 'NE', 90: 'E', 135: 'SE', 180: 'S', 225: 'SW', 270: 'W', 315: 'NW' };
    var html = '';
    for (var copy = 0; copy < 3; copy++) {
      for (var deg = 0; deg < 360; deg += 5) {
        var x = (copy * 360 + deg) * CMP_PPD;
        if (CARD[deg] !== undefined) {
          html += '<b class="ct card' + (deg % 90 === 0 ? ' main' : '') +
                  '" style="left:' + x + 'px">' + CARD[deg] + '</b>';
        } else if (deg % 30 === 0) {
          html += '<b class="ct num" style="left:' + x + 'px">' +
                  ('00' + deg).slice(-3) + '</b>';
        } else if (deg % 15 === 0) {
          html += '<i class="ct t15" style="left:' + x + 'px"></i>';
        } else {
          html += '<i class="ct t5" style="left:' + x + 'px"></i>';
        }
      }
    }
    strip.innerHTML = html;
    strip.style.width = (3 * 360 * CMP_PPD) + 'px';
  }
  var _cmpLast = -1;
  function updateCompass(yaw) {
    var strip = els['compass-strip'], degEl = els['compass-deg'], host = els['compass'];
    if (!strip || !host) return;
    var deg = ((yaw * 180 / Math.PI) % 360 + 360) % 360;
    /* Centre the MIDDLE copy of the tape under the notch; the outer copies are
       what make +-180 degrees of visible strip seamless. */
    var half = (host.clientWidth || 320) / 2;
    var x = half - (360 + deg) * CMP_PPD;
    strip.style.transform = 'translateX(' + x.toFixed(1) + 'px)';
    var d3 = Math.round(deg) % 360;
    if (d3 !== _cmpLast && degEl) { _cmpLast = d3; degEl.textContent = ('00' + d3).slice(-3); }
  }

  function wireV43() {
    if (els['btn-ready']) els['btn-ready'].addEventListener('click', function () {
      Net.setReady(this.dataset.r !== '1');
    });
  }

  function init() {
    cache();
    populateSelects();
    wireMenus();
    wireSettings();
    wireV43();
    initCompass();       // v11.0: ticks built once, moved per frame
  }

  return {
    init: init,
    showScreen: showScreen, showMenu: showMenu, showHUD: showHUD, setLoading: setLoading,
    updateLobby: updateLobby, nudge: nudge, tryNudge: tryNudge,   /* v2.25 */
    setVitals: setVitals, setTeamScore: setTeamScore, setWeapon: setWeapon, setReloading: setReloading,
    setScope: setScope, setCrosshair: setCrosshair,
    setAttachments: setAttachments, setCooking: setCooking, announce: announce, setCrosshairGap: setCrosshairGap,
    setGear: setGear, setCountdown: setCountdown, setDeathEliminated: setDeathEliminated, setTeamNames: setTeamNames, teamName: teamName,
    setLoadingMap: setLoadingMap,
    updateCompass: updateCompass,     // v11.0: one transform per frame, see game.js
    renderBoard: renderBoard,         // v12.0: exported as a test seam — verify-endscreen drives it directly

    getMapLabel: function () { return currentMapLabel; },
    setTimer: setTimer, setKillTarget: setKillTarget,
    addFeed: addFeed, updateScoreboard: updateScoreboard, showScoreboard: showScoreboard,
    showDeath: showDeath, setDeathCountdown: setDeathCountdown, hideDeath: hideDeath,
    showEnd: showEnd, hideEnd: hideEnd,
    showPause: showPause, showClickToPlay: showClickToPlay,
    /* v9.4 DRONE WARNING. Deliberately loud and deliberately temporary: it
       fires from the server while a drone is still crossing toward you, and it
       is the entire reason a lethal auto-targeting weapon is allowed to exist.
       Distance is shown because "40 m out" and "overhead" are different
       decisions — the first means run, the second means shoot up or die. */
    droneWarn: function (dist) {
      var el = document.getElementById('drone-warn');
      if (!el) {
        el = document.createElement('div');
        el.id = 'drone-warn';
        el.style.cssText = 'position:fixed;left:50%;top:16%;transform:translateX(-50%);' +
          'font:700 20px Rajdhani,sans-serif;letter-spacing:2px;color:#ff3428;' +
          'text-shadow:0 0 12px rgba(255,52,40,.8),0 2px 4px #000;pointer-events:none;' +
          'z-index:60;display:none';
        document.body.appendChild(el);
      }
      el.textContent = dist > 0 ? ('\u25B2 DRONE INBOUND \u00b7 ' + dist + 'm') : '\u25B2 DRONE OVERHEAD';
      el.style.display = 'block';
      el.style.opacity = dist > 0 ? '0.9' : '1';
      clearTimeout(el._t);
      /* Cleared on a timer rather than by a "drone gone" event: the drone may
         be shot down by a third party, may retarget, or may kill you — and in
         all three cases nothing would arrive to switch this off. */
      el._t = setTimeout(function () { el.style.display = 'none'; }, 900);
    },
    droneHealth: function () { /* reserved: per-drone health bar */ },
    /* v9.11: who the eliminated player is watching. A caption rather than a
       panel — the point of spectating is the match, not the UI around it. */
    setSpectateName: function (name) {
      var el = document.getElementById('spectate-name');
      if (!el) {
        el = document.createElement('div');
        el.id = 'spectate-name';
        el.style.cssText = 'position:fixed;left:50%;bottom:11%;transform:translateX(-50%);' +
          'font:600 15px Rajdhani,sans-serif;letter-spacing:1.5px;color:#f0e2c4;' +
          'text-shadow:0 2px 6px #000;pointer-events:none;z-index:55;opacity:.9';
        document.body.appendChild(el);
      }
      el.textContent = 'SPECTATING  ' + name + '   \u2039 \u203a to change';
      el.style.display = 'block';
    },
    /* v9.11: the ping wheel. A list rather than a radial dial — a radial menu
       needs the mouse, and the mouse is aiming. Six numbered choices read
       faster than six sectors you have to sweep to. */
    setPingWheel: function (on) {
      var el = document.getElementById('ping-wheel');
      if (!el) {
        el = document.createElement('div');
        el.id = 'ping-wheel';
        el.style.cssText = 'position:fixed;left:50%;top:50%;transform:translate(-50%,-50%);' +
          'padding:14px 18px;border:1px solid rgba(240,162,50,.5);border-radius:6px;' +
          'background:rgba(10,14,20,.86);font:600 14px Rajdhani,sans-serif;' +
          'letter-spacing:1.2px;color:#f0e2c4;pointer-events:none;z-index:70;line-height:1.9';
        el.innerHTML = '<b style="color:#f0a232">PING</b><br>' +
          '1 &nbsp;Enemy spotted<br>2 &nbsp;Here<br>3 &nbsp;On my way<br>' +
          '4 &nbsp;Need ammo<br>5 &nbsp;Careful<br>6 &nbsp;Loot<br>' +
          '<span style="opacity:.6">release for ENEMY</span>';
        document.body.appendChild(el);
      }
      el.style.display = on ? 'block' : 'none';
    },
    clearSpectateName: function () {
      var el = document.getElementById('spectate-name');
      if (el) el.style.display = 'none';
    },
    toast: toast, waveBanner: waveBanner, setHelmet: setHelmet, worn: worn, setLock: setLock,   /* v2.9 */
    setVisorHud: setVisorHud,
    setShield: setShield,   /* v15.0 */
    setQualityReadout: setQualityReadout,   /* v1.0c */
    setBreath: setBreath,                   /* v1.0e */
    setZoneBanner: setZoneBanner,           /* v1.0j */
    setHeliHud: setHeliHud,                 /* v1.0l */
    setHeliHint: setHeliHint,               /* v1.0u */
    aliveCount: function () {               /* v1.0k: operators still in it (Urban Zone's "N ALIVE") */
      if (!lastLobby || !lastLobby.players) return 0;
      return lastLobby.players.filter(function (p) { return !p.out && p.connected !== false; }).length;
    },
    getSensitivity: function () { return sensitivity; },
    el: function (id) { return els[id]; }
  };
})();
