'use strict';
/*
 * What is known about the bosses being fought. No packets, no window, no clock of its own: times are passed in.
 *
 * What the server sends:
 *  - S_BOSS_GAGE_INFO comes with every hit of anyone, in the same burst and just before that hit's S_EACH_SKILL_RESULT.
 *    Nothing tells the HP any earlier.
 *  - its `target` is not who the boss is after (it differs from S_NPC_STATUS 4 times in 5). S_NPC_STATUS.target is used.
 *  - S_NPC_STATUS tells the enrage and its remaining ms (36000 at the start) and repeats it now and then.
 *  - a boss in a fight can go more than 30 s without losing HP (33 s was the longest seen).
 */
const DEAD_FOR = 2500;      // a dead boss stays on the screen this long
const IDLE_OUT = 8000;      // out of combat and nothing happening: hidden
const SILENT = 120000;      // no word about it at all: hidden
const IN_COMBAT = 2;        // S_NPC_STATUS.status
const MAX_ICONS = 15;       // what fits (at most 9 at once)
const ENRAGED_FOR_GOOD = 600000;    // more than this left: it lasts for the fight (real ones are up to 90 s, seldom some minutes; the others an hour and more)
const FOREVER = 24 * 3600 * 1000;   // from here on no time is shown

const ONE_SWING = 100;      // own hits on two bosses closer together than this are one attack (up to 50 ms; a change of target takes 400 ms and more)

const LEAK = 0.01;          // this share of the HP lost under it: whatever it is, it does not keep the damage out
const SHIELD_FLOOR = 0.02;  // the guess says the shield is gone, but it is still there: no number from here on
const LESS_FROM = 0.81;     // a cut in damage is shown from about a fifth on

/*
 * The Endurance debuffs of the classes that can be kept on a boss all the time. Those in one slot overwrite each other (same "kind" in
 * the server's data), so any of them fills it. `by`: [class, the debuff shown in grey], the first class that is there counts.
 * `once`: needs a glyph or is seldom used, so it is only missed after it was seen on a boss.
 * Left out: Contagion (20 s, cooldown 120 s), Velik's Mark and Reaping Slash (not Endurance), the short Ensnaring Trap glyph (5 s).
 */
const SLOTS = [
    { ids: [900200302, 900200301, 200302, 200301, 200300, 101200, 101220, 401500], by: [[2, 900200302], [1, 101200], [4, 401500, 'once']] },     // Debilitate, Combative Strike, Punishing Strike
    { ids: [900101300, 101300, 9026220], by: [[1, 900101300], [6, 9026220, 'once']] },     // Traverse Cut, Ensnaring Trap
    { ids: [28090], by: [[7, 28090]] },                                                    // Triple Nemesis
    { ids: [9027160, 27160], by: [[8, 9027160]] },                                         // Volley of Curses: other kind than Triple Nemesis, both count
];

const num = v => Number(v);

class Tracker {
    /**
     * `info(id)`: { icon, buff, name } of a buff or debuff, or null if the game does not show it.
     * `guards`: id -> what it does against damage (data/guards.json), hidden ones too.
     */
    constructor(info, guards) { this.info = info; this.guards = guards || {}; this.names = new Map(); this.me = null; this.remind = true; this.job = 0; this.party = new Map(); this.seen = new Set(); this.clear(); }

    clear() {
        this.bosses = new Map();    // gameId (string) -> boss, in the order they were met
        this.main = null;           // gameId (string) of the one the player hit last: its bar is in front
        this.npcs = new Map();      // what S_NPC_STATUS said before the first gauge
        this.abnormals = new Map(); // gameId (string) of every monster around -> id -> { id, icon, buff, name, stacks, ends, hidden, hp, own }, oldest first
    }

    /** @returns {boolean} is this the first gauge of this boss? */
    gauge(e, now) {
        const id = String(e.id), hp = num(e.curHp), max = num(e.maxHp);
        if (!(max > 0)) return false;
        let b = this.bosses.get(id);
        const fresh = !b;
        if (!b) {
            if (hp <= 0) return false;
            const s = this.npcs.get(id) || {};
            b = { id, zone: e.huntingZoneId, template: e.templateId, name: null, hp, max, changed: now, heard: now, deadAt: 0,
                enraged: !!s.enraged, enrageEnds: s.enrageEnds || 0, target: s.target || null, status: s.status };
            this.bosses.set(id, b);
        }
        if (hp !== b.hp || max !== b.max) b.changed = now;
        b.hp = Math.max(0, hp); b.max = max; b.heard = now;
        if (b.hp > 0) b.deadAt = 0;
        else if (!b.deadAt) { b.deadAt = now; b.enraged = false; }
        return fresh;
    }

    status(e, now) {
        const id = String(e.gameId), b = this.bosses.get(id);
        const s = { enraged: !!e.enraged, enrageEnds: e.enraged && e.remainingEnrageTime > 0 ? now + e.remainingEnrageTime : 0, target: e.target ? String(e.target) : null, status: e.status };
        if (!b) { this.npcs.set(id, s); return false; }
        b.heard = now;
        if (b.deadAt) return false;
        // enraged, but no time with it: the time known already still counts
        if (s.enraged && !s.enrageEnds && b.enraged) s.enrageEnds = b.enrageEnds;
        Object.assign(b, s);
        return true;
    }

    spawn(id) { this.abnormals.set(String(id), new Map()); }

    /** A buff or debuff begins or is renewed. @returns {boolean} does it change what is drawn? */
    abnormal(e, now) {
        const id = String(e.target);
        let list = this.abnormals.get(id);
        if (!list) {
            if (!this.bosses.has(id)) return false;       // a player, most of the time
            this.abnormals.set(id, list = new Map());
        }
        const i = this.info(e.id), b = this.bosses.get(id);
        if (!i && !this.guards[e.id]) return false;
        const ms = num(e.duration), a = list.get(e.id) || Object.assign({ id: e.id, hidden: !i, hp: b ? b.hp : 0 }, i);
        if (e.source !== undefined) a.own = String(e.source) === this.me;      // a renewal does not say whose it is
        if (e.source !== undefined) { a.taken = 0; a.guessed = false; }        // a new shield
        a.stacks = e.stacks; a.ends = ms > 0 && ms < FOREVER ? now + ms : 0;
        list.set(e.id, a);
        this.seen.add(e.id);
        return !!b;
    }

    /** The shield of a known size that is on this boss, if damage goes to it. */
    shieldOn(b, now) {
        const list = this.abnormals.get(b.id);
        if (!list) return null;
        const on = [...list.values()].filter(a => this.guards[a.id] && !(a.ends && now > a.ends));
        return on.some(a => this.guards[a.id].inv) ? null : on.find(a => this.guards[a.id].shield > 1) || null;
    }

    /** S_ABNORMALITY_DAMAGE_ABSORB: exact, but the server sends it for the player's own hits only. */
    absorbed(e, now) {
        const b = this.bosses.get(String(e.target)), a = b && this.shieldOn(b, now);
        if (!a) return false;
        a.taken = (a.taken || 0) + num(e.damage);
        return true;
    }

    /**
     * S_EACH_SKILL_RESULT: which classes fight this boss, and what the others take off its shield. Under a shield their hits come with damage 0, so what they took off it is guessed:
     * the average of that player's same skill on this boss so far, or of all their hits.
     */
    hit(e, now) {
        const b = this.bosses.get(String(e.target));
        if (!b) return false;
        const job = e.templateId > 10100 && e.templateId < 11200 && !e.skill.npc ? e.templateId % 100 : 0;
        let fresh = false;
        if (job && !(b.jobs = b.jobs || []).includes(job)) { b.jobs.push(job); fresh = true; }
        const front = this.ownHit(b, e, now);
        return this.shieldHit(b, e, now) || fresh || front;
    }

    /** The boss the player hit last comes to the front. An attack that hits several leaves the one in front where it is. */
    ownHit(b, e, now) {
        const owner = String(e.owner || 0);
        if (!this.me || b.deadAt || (owner !== '0' ? owner : String(e.source)) !== this.me) return false;
        const m = this.bosses.get(this.main);
        b.hitAt = now;
        if (m === b || (m && !m.deadAt && now - m.hitAt <= ONE_SWING)) return false;
        this.main = b.id;
        return true;
    }

    /** The bosses to draw, the one in front first: the one hit last, or the first one met. The others keep their order. */
    order(now) {
        const list = [...this.bosses.values()].filter(b => this.shown(b, now)), hit = list.filter(b => b.hitAt);
        const front = list.find(b => b.id === this.main) || hit.sort((a, b) => b.hitAt - a.hitAt)[0] || list[0];
        return front ? [front, ...list.filter(b => b !== front)] : [];
    }

    shieldHit(b, e, now) {
        if (!this.me) return false;
        const owner = String(e.owner || 0), who = owner !== '0' ? owner : String(e.source), value = num(e.value), k = who + '|' + e.skill.id;
        if (who === this.me || who === b.id) return false;
        const dealt = b.dealt = b.dealt || {};
        if (value > 0) {
            if (e.type === 1) for (const x of [k, who]) { const d = dealt[x] = dealt[x] || [0, 0]; d[0] += value; d[1]++; }
            return false;
        }
        const a = this.shieldOn(b, now), d = dealt[k] && dealt[k][1] > 1 ? dealt[k] : dealt[who];
        if (!a) return false;
        a.guessed = true;
        if (d) a.taken = (a.taken || 0) + d[0] / d[1];
        return true;
    }

    abnormalEnd(e) {
        const list = this.abnormals.get(String(e.target));
        return !!list && list.delete(e.id) && this.bosses.has(String(e.target));
    }

    /** Buffs whose end was missed. */
    expire(id, now) {
        const list = this.abnormals.get(id);
        if (list) for (const [k, a] of list) if (a.ends && now > a.ends + 1000) list.delete(k);
    }

    /**
     * What keeps damage from the boss right now, the strongest kind only: { kind: 'inv' | 'shield' | 'less', text, ends }, or null.
     * A shield of a known size also has { size, left, guessed }; no `left` when the guess has run out before the shield.
     * `ends` 0: no time known.
     */
    guard(b, now) {
        const list = this.abnormals.get(b.id), on = { inv: [], shield: [], less: [] };
        if (!list) return null;
        let less = 1, def = 1, only = null, limited = 1;
        for (const a of list.values()) {
            const g = this.guards[a.id];
            if (!g || (a.ends && now > a.ends)) continue;
            const leaks = a.hp && a.hp - b.hp > b.max * LEAK;
            if (g.inv && !leaks) on.inv.push(a);
            if (g.shield && !leaks) on.shield.push(a);
            if (g.less === undefined && !g.def) continue;
            on.less.push(a);
            if (g.only) { limited *= (g.less === undefined ? 1 : g.less) / (g.def || 1); only = only && only !== g.only ? 'SOME' : g.only; }
            else { less *= g.less === undefined ? 1 : g.less; def *= g.def || 1; }
        }
        const out = (kind, text) => ({ kind, text, ends: on[kind].some(a => !a.ends) ? 0 : Math.max(...on[kind].map(a => a.ends)) });
        if (on.inv.length) return out('inv', 'INVULNERABLE');
        if (on.shield.length) {
            const g = out('shield', 'SHIELDED'), a = on.shield.find(x => this.guards[x.id].shield > 1);
            if (!a) return g;
            const size = this.guards[a.id].shield, left = size - (a.taken || 0);
            return Object.assign(g, { size, guessed: !!a.guessed }, left > size * SHIELD_FLOOR ? { left } : null);
        }
        const what = [];
        if (less < 1) what.push(Math.round((1 - less) * 100) + '% LESS DAMAGE');
        if (def > 1) what.push('DEFENCE x' + (def >= 1e6 ? Math.round(def / 1e6) + 'M' : Math.round(def * 100) / 100));
        if (less / def <= LESS_FROM) return out('less', what.join(', '));
        if (limited <= LESS_FROM) return out('less', Math.round((1 - limited) * 100) + '% LESS ' + (only === 'SOME' ? 'FROM SOME ATTACKS' : only + ' DAMAGE'));
        return null;
    }

    /**
     * First what is up to the player: the Endurance debuffs of the class being played, each in its place whether it is on or not, then the
     * player's other debuffs. Behind them the Endurance debuffs of the party's classes, the others' debuffs and the boss's buffs. Within
     * each group in the order they came, so that nothing jumps about when one is renewed.
     */
    effects(id) {
        const b = this.bosses.get(id), jobs = new Set([this.job, ...this.party.values(), ...(b && b.jobs || [])]);
        const list = this.abnormals.get(id);
        let all = list ? [...list.values()].filter(a => !a.hidden) : [];
        const mine = [], party = [];
        for (const slot of this.remind ? SLOTS : []) {
            const by = slot.by.find(x => jobs.has(x[0]) && (!x[2] || this.seen.has(x[1]))), on = all.find(a => slot.ids.includes(a.id));
            const own = !!by && by[0] === this.job;         // the class this slot is up to
            if (on) (own || on.own ? mine : party).push(on);
            else if (by) (own ? mine : party).push(Object.assign({ id: by[1], stacks: 0, ends: 0, missing: true, mine: own }, this.info(by[1])));
        }
        const slots = mine.concat(party);
        all = all.filter(a => !slots.includes(a));
        return mine.concat(all.filter(a => !a.buff && a.own), party, all.filter(a => !a.buff && !a.own), all.filter(a => a.buff))
            .slice(0, MAX_ICONS - slots.filter(a => a.missing).length);       // the missing ones are drawn bigger
    }

    despawn(id) {
        id = String(id);
        this.npcs.delete(id); this.abnormals.delete(id);
        const b = this.bosses.get(id);
        if (!b || b.deadAt) return false;       // a dead one goes by itself (the server despawns it at once)
        this.bosses.delete(id);
        return true;
    }

    setParty(members) {
        this.names = new Map(members.map(m => [String(m.gameId), m.name]));
        this.party = new Map(members.map(m => [m.serverId + ':' + m.playerId, m.class + 1]));        // there 0 is the Warrior
    }
    leftParty(e) { if (e) this.party.delete(e.serverId + ':' + e.playerId); else this.party.clear(); }

    shown(b, now) {
        if (b.deadAt) return now - b.deadAt < DEAD_FOR;
        if (now - b.heard > SILENT) return false;
        return b.status === undefined || b.status === IN_COMBAT || now - b.changed < IDLE_OUT;
    }

    /** What the window draws: the boss in front first. Those `behind` it only show their name, so they come without debuffs. */
    view(now, max) {
        const out = [];
        for (const [id, b] of this.bosses) if (b.deadAt && now - b.deadAt >= DEAD_FOR) this.bosses.delete(id);
        for (const b of this.order(now).slice(0, max)) {
            const id = b.id, behind = out.length > 0;
            if (b.enraged && b.enrageEnds && now > b.enrageEnds + 3000) b.enraged = false;    // its end was missed
            this.expire(id, now);
            out.push({
                id, behind, name: b.name || 'Boss ' + b.zone + ':' + b.template, hp: b.hp, max: b.max, dead: !!b.deadAt,
                enraged: b.enraged, enrageEnds: b.enrageEnds, enrageForGood: b.enraged && b.enrageEnds - now > ENRAGED_FOR_GOOD,
                target: b.target ? this.names.get(b.target) || null : null, onMe: !!b.target && b.target === this.me,
                effects: b.deadAt || behind ? [] : this.effects(id), guard: b.deadAt ? null : this.guard(b, now),
            });
        }
        return out;
    }
}

module.exports = { Tracker };
