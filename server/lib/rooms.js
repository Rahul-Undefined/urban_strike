/* Room + lobby domain: codes, membership, team balancing, lobby payloads. */
'use strict';
const CFG = require('../../public/src/config/index.js');

/* ===== v1.0r - THE DRESS COLOUR =====
   Rahul: "the host can change team names and shuffle members but not the
   colour of the dress — add that." `room.settings.dressColors` holds the
   host's picks: a hex per team id in team modes, or one under 'all' in FFA
   (where the default is the ten-colour identity palette). One function decides
   a player's colour everywhere, so the accent, the name tag, the radar dot and
   the scoreboard all agree. */
const HEX_RE = /^#[0-9a-fA-F]{6}$/;
function cleanHex(v) { return (typeof v === 'string' && HEX_RE.test(v)) ? v.toLowerCase() : null; }
function colorFor(room, p, i) {
  const dc = (room && room.settings && room.settings.dressColors) || {};
  const mode = CFG.MODES[room.settings.mode] || {};
  if (mode.teams && p.team) return dc[p.team] || (CFG.TEAMS[p.team] || {}).color || CFG.COLORS[0];
  return dc.all || CFG.COLORS[(i | 0) % CFG.COLORS.length];
}
function recolor(room) {
  let i = 0;
  for (const p of room.players.values()) { p.color = colorFor(room, p, i++); }
}

module.exports = function initRoomsModule(ctx) {
  const { io, rooms, now } = ctx;
  const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let joinCounter = 0;

function makeCode() {
  let c = '';
  for (let i = 0; i < 5; i++) c += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
  return rooms.has(c) ? makeCode() : c;
}
function cleanName(n) {
  n = String(n || '').replace(/[<>&"']/g, '').trim().slice(0, 14);
  return n || 'Operator';
}
function num(v) { const n = Number(v); return isFinite(n) ? n : 0; }
/* v8.34: a fresh score bucket for exactly the sides this mode fields. Building
   it from CFG.activeTeams rather than a literal is what lets squad modes score
   at all — combat.js does `room.teamKills[attacker.team]++`, which silently
   produces NaN if the key was never seeded. */
function zeroTeamKills(modeId) {
  const out = {};
  CFG.activeTeams(modeId).forEach(t => { out[t] = 0; });
  return out;
}
/* v8.33: host-editable team names. Same strip-and-clamp as cleanName — these
   land in innerHTML on the scoreboard and the end screen, so the angle
   brackets and quotes have to go here, at the trust boundary, not later. */
function cleanTeamName(n, dflt) {
  n = String(n || '').replace(/[<>&"']/g, '').trim().slice(0, 12).toUpperCase();
  return n || dflt;
}
function clampOpt(v, options, dflt) {
  v = parseInt(v, 10);
  return options.indexOf(v) >= 0 ? v : dflt;
}
function modeInfo(room) { return CFG.MODES[room.settings.mode] || CFG.MODES.ffa; }

function makeRoom(hostSocket, name, settings) {
  const code = makeCode();
  /* ===== v13.0 - HIDDEN BOT MODES ARE UNREACHABLE, NOT MERELY UNLISTED =====
     The picker filters on `hidden`, but the server accepted any CFG.MODES
     key — so a raw socket could still create Overrun with the bot switch off
     (no bots would spawn; you would get a silent half-empty team match).
     Brief items 1/4 say "no bot matchmaking": a bot mode the product does
     not offer is a mode the server does not seat.

     The first cut refused EVERY hidden mode and called that "generic". The
     same test run falsified it: t10 is hidden ON PURPOSE while staying
     server-creatable — an unlisted capacity mode, not a withdrawn one. So
     `hidden` means two things here, and the refusal below names the one the
     brief is about: hidden AND bot-fielding. */
  const _m = settings && CFG.MODES[settings.mode];
  const mode = _m ? settings.mode : CFG.MATCH.defaultMode;   /* v1.0d: no bot modes exist to refuse */
  /* v12.0 (item 7): a bot mode carries mapLock — the room is coerced to it
     at creation, so no client payload shape can start Overrun on Metro. */
  /* v14.0: a botOnly map is refused to any mode that is not botmode —
     the exclusivity is enforced in BOTH directions (bm modes are dragged
     TO blacksite by mapLock below; everything else is kept OFF it here). */
  const map = CFG.mapFor(mode, (CFG.MODES[mode] && CFG.MODES[mode].mapLock) ? CFG.MODES[mode].mapLock   /* v1.0j: Urban Zone is Urban */
    : (settings && CFG.MAPS[settings.map] && CFG.MAPS[settings.map].ready !== false) ? settings.map : 'urban');   /* v2.12: Bot Ops plays on its own list */
  const room = {
    code,
    hostId: hostSocket.id,
    state: 'lobby', // lobby | playing | ended
    settings: {
      map,
      killTarget: clampOpt(settings && settings.killTarget, CFG.MATCH.killOptions, CFG.MATCH.defaultKills),
      /* v2.5: the durations THIS mode on THIS map may run — 15 only in a zone mode or on an arena, 15/30 on Urban and Urban Small */
      minutes: clampOpt(settings && settings.minutes, CFG.timeOptionsFor(mode, map), CFG.MATCH.defaultMinutes),
      enemyIntel: !!(settings && settings.enemyIntel),   // v12.0: M-map blobs, host toggle, default OFF
      airdropSec: settings && settings.airdropSec ? Math.max(5, Math.min(600, settings.airdropSec | 0)) : 0,
      mode,

      /* v9.11: backfill defaults ON. Most of this game's mode list needs ten to
         twenty humans to exist, and the common case — a host and a friend or
         two — could not open Team Battle or Last Stand at all. Defaulting off
         would leave that content exactly as unreachable as before for everyone
         who does not find the toggle. A host with a full lobby can turn it off,
         and it does nothing in a room that is already full. */
      // v8.33: default to the config names until the host renames them
      // v8.34: seed a name for every side this mode could field
      teamNames: (function () {
        const tn = {}, src = (settings && settings.teamNames) || {};
        CFG.TEAM_IDS.forEach(t => { tn[t] = cleanTeamName(src[t], CFG.TEAMS[t].name); });
        return tn;
      })()
    },
    players: new Map(),
    teamKills: zeroTeamKills(mode),
    pickups: [],
    startedAt: 0,
    timer: null,
    snapTimer: null
  };
  /* v12.0 (item 7): enforce the mode's map lock server-side at create. */

  rooms.set(code, room);
  addPlayer(room, hostSocket, name);
  return room;
}

function addPlayer(room, socket, name) {
  const p = {
    id: socket.id,
    name: cleanName(name),
    color: CFG.COLORS[0],
    team: null,
    joinOrder: joinCounter++,
    /* v9.11: the reconnect token. Issued once, returned to that client alone,
       and never included in the lobby payload — a token anyone can read is a
       token anyone can use to take your seat and your score. */
    token: Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2),
    connected: true,
    kills: 0, deaths: 0, assists: 0, damage: 0, streak: 0, bestStreak: 0, ping: 0, ready: false,
    mineKills: 0, mineIssued: 0,   /* v15.0: fix 9 KPI, fix 8 small-map ration budget */
    blastKills: 0,                 /* v2.19: kills by blast (frag, rocket, C4, drone) — the other scorecard KPI */
    hp: CFG.PLAYER.hp, armorLvl: 0, armorDur: 0, helmLvl: 0, helmDur: 0, alive: false,
    protUntil: 0, att: { sight: null, muzzle: null, mag: null }, exW: {}, rd: {},
    pos: [0, 0.95, 0], ry: 0, rx: 0, crouch: 0, mv: 0, wp: 0, ln: 0,
    lastShotAt: {}, history: [], respawnAt: 0
  };
  /* ===== v2.9 - A RETURNING OPERATOR GETS THEIR OWN SIDE BACK =====
     Rahul: "when a player gets disconnected and rejoins, sometimes the server
     auto assigns the player to another team ... if the player rejoins as a
     previous operator then the player should be assigned to the same team,
     even if the player disconnects and rejoins multiple times."
     The seat-reclaim path (v11.0) already restores a HELD seat. What it could
     not cover: a lobby drop (lobby seats are not held — the record is deleted
     and the balancer re-ran), and a drop that outlived the 3-minute hold. Both
     came back as a stranger and were dealt a side by join order. The room now
     remembers every operator's side by NAME for its whole life (room.sides,
     written by refreshTeamsAndColors and by the host's moves); a joiner whose
     name is on it is put straight back on that side and LOCKED there, so no
     later balancer pass can move them. */
  const past = room.sides && room.sides[p.name];
  if (past && CFG.activeTeams(room.settings.mode).indexOf(past) >= 0) { p.team = past; p.teamLocked = true; }
  room.players.set(socket.id, p);
  socket.join(room.code);
  socket.data.roomCode = room.code;
  refreshTeamsAndColors(room);
}
/* v2.9: remember the side of everyone who has one, for the room's life */
function rememberSides(room) {
  room.sides = room.sides || {};
  for (const q of room.players.values()) if (q.team && !q.bot) room.sides[q.name] = q.team;
}

// Team assignment (alternating by join order = automatic balancing) + colors.
/* v10.22 `preserve`: fill in only players who have no valid side, leaving every
   settled assignment alone.

   Rahul: "player A is in team 1 but in the game sometimes player A is added in
   team 2, this doesn't happen everytime but it does happen most of the time."

   startMatch called this with no argument, so it re-ran the join-order
   round-robin over every unlocked player at the moment the match began. A host
   who pressed Shuffle saw the shuffled teams in the lobby — shuffleTeams sets
   teamLocked = false — and then watched them silently revert to join order on
   the first frame of play.

   Two changes together: shuffleTeams now LOCKS what it assigns, because a
   deliberate arrangement is deliberate however it was produced; and startMatch
   passes preserve = true, because by then the lobby is authoritative and
   re-running the balancer can only disagree with what the players just saw. */
function refreshTeamsAndColors(room, preserve) {
  /* ===== v11.0 - OUTSIDE THE LOBBY, PRESERVE IS NOT OPTIONAL =====
     Rahul: "player A is in team 1 but in the game sometimes player A is added
     in team 2." v10.22 fixed the startMatch call site; the one it missed is a
     MID-MATCH JOIN — addPlayer calls this with no argument, and the join-order
     round-robin re-ran over every unlocked player while they were fighting.
     The rule is now structural rather than per-call-site: while a room is
     playing (or ended), every settled side is preserved and the balancer may
     only fill players who have none. A newcomer filled here is locked at once,
     so the NEXT join cannot move them either. */
  const inLobby = room.state === 'lobby';
  if (!inLobby) preserve = true;
  const list = [...room.players.values()].sort((a, b) => a.joinOrder - b.joinOrder);
  const teams = modeInfo(room).teams;
  /* v8.27: `teamLocked` is set when the host places somebody by hand. The
     auto-balancer fills everyone else around them instead of overwriting the
     choice on the next join, leave or settings change — which is every time
     this function runs. Without it a manual pick survives until the next
     player breathes. */
  /* v8.34: round-robin across however many sides the mode fields, not a
     hardcoded two. A held lock is honoured only if that side actually exists in
     the CURRENT mode — otherwise switching from squads back to 5v5 would strand
     players on team 'g' with no way to score. */
  const ids = CFG.activeTeams(room.settings.mode);
  let autoIdx = 0;
  /* ===== v2.9 - NOBODY IS MOVED BECAUSE SOMEBODY ELSE LEFT =====
     The lobby balancer used to re-deal every unlocked player round-robin on
     EVERY join, leave and settings change — one player dropping out of a 3v3
     lobby moved two others across. Now a player who already holds a side this
     mode fields KEEPS it (lobby included); only a player with no side (a
     newcomer, or a mode change that removed theirs) is dealt one — to the
     smallest side, ties to the earliest id, which reproduces the old
     alternation for a lobby filling up from empty. */
  const counts = {};
  if (teams) { ids.forEach(t => { counts[t] = 0; }); list.forEach(q => { if (ids.indexOf(q.team) >= 0) counts[q.team]++; }); }
  const smallest = () => ids.reduce((best, t) => (counts[t] < counts[best] ? t : best), ids[0]);
  const botOps = !!(CFG.MODES[room.settings.mode] || {}).bots;
  list.forEach((p, i) => {
    /* v2.12 BOT OPS: every human is side A, every operator side B — always.
       No balancer, no host move, no shuffle can put a human on the bots' side. */
    if (botOps && teams) {
      p.team = p.bot ? (ids[1] || 'b') : ids[0]; p.teamLocked = true;
      p.color = colorFor(room, p, i);
      return;
    }
    if (teams && ids.indexOf(p.team) >= 0 && !preserve && !p.teamLocked && !room._reDeal) {
      p.color = colorFor(room, p, i);
      return;
    }
    if (teams) {
      /* v10.22: in preserve mode any side the current mode fields is kept,
         locked or not. Only a player with no team, or one stranded on a side
         this mode does not field, is reassigned. */
      if (preserve && ids.indexOf(p.team) >= 0) {
        p.color = colorFor(room, p, i);
        return;
      }
      if (p.teamLocked && ids.indexOf(p.team) >= 0) {
        p.color = colorFor(room, p, i);
        return;
      }
      p.team = smallest(); counts[p.team]++; autoIdx++;
      /* v11.0: a fill that happens while the match is running is immediately a
         settled fact — lock it, or the next joiner's refresh moves this one. */
      p.teamLocked = !inLobby;
      p.color = colorFor(room, p, i);
    } else {
      p.team = null; p.teamLocked = false;
      p.color = colorFor(room, p, i);
    }
  });
  if (teams) rememberSides(room);   /* v2.9 */
}

function lobbyPayload(room) {
  const list = [...room.players.values()];
  const notReady = list.filter(p => !p.ready).length;
  return {
    teams: room.teamKills || null,
    code: room.code,
    hostId: room.hostId,
    state: room.state,
    settings: room.settings,
    // START-gate facts computed ONCE on the server so every client agrees.
    notReady: notReady,
    allReady: list.length > 0 && notReady === 0,
    counting: !!room.cdTimer,
    players: [...room.players.values()].map(p => ({
      id: p.id, name: p.name, color: p.color, team: p.team,
      bot: !!p.bot,          // v8.38: clients label bots in the roster and scoreboard

      kills: p.kills, deaths: p.deaths, assists: p.assists,
      damage: Math.round(p.damage), streak: p.streak, bestStreak: p.bestStreak || 0,
      mineKills: p.mineKills | 0,   /* v15.0 (fix 9): end-scorecard KPI */
      blastKills: p.blastKills | 0, /* v2.19: and the one beside it */
      shield: p.shieldHp | 0,       /* v15.0 (fix 5): so a mid-match joiner draws the slabs already up */
      ping: p.ping, ready: !!p.ready
    }))
  };
}
function pushLobby(room) { io.to(room.code).emit('lobby', lobbyPayload(room)); }

// ---------- spawns ----------

  return { makeCode, cleanName, cleanTeamName, num, clampOpt, modeInfo, makeRoom, zeroTeamKills,
    addPlayer, refreshTeamsAndColors, lobbyPayload, pushLobby, colorFor, recolor, cleanHex, rememberSides };   /* v2.9 */   /* v1.0r */
};
