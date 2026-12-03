/* marks.js — what explosions and fire leave on the ground (v2.19.0).

   Rahul: "Mine should be a huge blast where the land should show a crack and
   it should be there on the entire time just like the blood stain, same fire
   should leave a mark for the entire map."

   The same arrangement as blood.js, for the same reason: a mark every player
   sees in the same place — including somebody who joins in the tenth minute —
   has to come from the one side that saw every mine go off and every fire
   lit. A mark is [x, y, z, kind, size]:
     kind 0  a CRACK: the ground broken open where a mine went off
     kind 1  a BURN:  the black patch a fire leaves (a molotov, a flamethrower's
                      fire zone)
     size    metres across
   It rides the event that is sent anyway ('mineBoom', 'fireZone') and the
   match-start payload for joiners. Nothing is ticked, nothing is removed
   during a match. The client finds the floor under it and draws it
   (public/src/effects/marks.js).

   A second mark of the same kind within NEAR of one that is already there is
   not a second mark (the same doorway mined five times is one broken floor,
   not five decals fighting over a plane). MAX is a ceiling: past it a new mark
   is simply not kept. */
'use strict';
const NEAR = 1.6;         // m
const FLOOR = 2.2;        // m: on the floor above is a different mark
const MAX = 220;
const r1 = (v) => Math.round(v * 10) / 10;

function start(room) { room.marks = []; }
function list(room) { return (room && room.marks) || []; }
/* returns [index, x, y, z, kind, size] for a NEW mark, or null when there is one there already (or no room) */
function add(room, pos, kind, size) {
  if (!room || !Array.isArray(pos) || pos.length < 3) return null;
  const x = +pos[0], y = +pos[1], z = +pos[2];
  if (!isFinite(x) || !isFinite(y) || !isFinite(z)) return null;
  const L = room.marks || (room.marks = []);
  kind = kind ? 1 : 0; size = Math.max(1, Math.min(40, +size || 6));
  for (let i = 0; i < L.length; i++) {
    const m = L[i];
    if (m[3] !== kind || Math.abs(m[1] - y) > FLOOR) continue;
    const dx = m[0] - x, dz = m[2] - z;
    if (dx * dx + dz * dz < NEAR * NEAR) { if (size > m[4]) m[4] = r1(size); return null; }
  }
  if (L.length >= MAX) return null;
  L.push([r1(x), r1(y), r1(z), kind, r1(size)]);
  return [L.length - 1, r1(x), r1(y), r1(z), kind, r1(size)];
}
module.exports = { start, list, add, NEAR, FLOOR, MAX };
