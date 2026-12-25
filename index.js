'use strict';

// Better Boss Bar: a boss HP bar in its own window over the game, drawn the moment the server's packet arrives.
// It only reads packets. The game's own boss bar is made invisible when the game starts (ClientMod, lib/ingame-bar.js).

const fs = require('fs');
const path = require('path');
const ingameBar = require('./lib/ingame-bar');
const { Tracker } = require('./lib/tracker');
const { DEFAULTS } = require('./settings-migrator');
const ABNORMALS = require('./data/abnormalities.json');
const TOOLTIPS = require('./data/tooltips.json');
const GUARDS = require('./data/guards.json');

const hidden = new Set(ABNORMALS.hidden);
/** What the game shows for a buff or debuff; null: nothing. One the table does not know gets a question mark. */
function info(id) {
    if (hidden.has(id)) return null;
    const a = ABNORMALS.shown[id];
    return a ? { icon: a[0], buff: !!a[1], name: a[2] || '', mark: a[3] === undefined ? null : a[3] } : { icon: null, buff: false, name: '?' };
}

/** What the window shows for one with the mouse over it: [name, text]. */
const tip = id => TOOLTIPS[id] || ['Unknown effect ' + id];

// Darkan before the real one takes his place: a boss of his own (template 1001, the real one is 1000) with the same name in the game.
const NAMES = { '716:1001': 'Baby Darkan', '916:1001': 'Baby Darkan', '917:1001': 'Baby Darkan' };     // normal, hard, extreme

const REFRESH = 250;        // the hiding of finished fights; HP does not wait for this
const FOCUS_EVERY = 400;

/** Runs once when the game starts, before it loads its UI. */
class HideIngameBar {
    constructor(mod) { this.mod = mod; }

    install(installer) {
        const mod = this.mod, s = mod.settings || {};
        if (s.enabled === false || s.hideIngame === false) return;
        try {
            const from = path.join(mod.clientInterface.info.path, '..', ...ingameBar.SOURCE), made = path.join('client', ingameBar.NAME);
            fs.mkdirSync(path.join(__dirname, 'client'), { recursive: true });
            fs.writeFileSync(path.join(__dirname, made), ingameBar.makeInvisible(fs.readFileSync(from)));
            installer.gpk(made, ingameBar.NAME);
            mod.log('the game\'s own boss bar is hidden');
        } catch (e) { mod.warn('the game\'s own boss bar stays visible: ' + e.message); }
    }
}

function BetterBossBar(mod) {
    const settings = mod.settings;
    for (const k of Object.keys(DEFAULTS)) if (settings[k] === undefined) settings[k] = DEFAULTS[k];

    const now = () => (mod._now ? mod._now() : Date.now());
    const tracker = new Tracker(info, GUARDS);
    if (typeof settings.remind !== 'boolean') settings.remind = true;      // 0.4.0 had lists of names here
    tracker.remind = settings.remind;
    const names = new Map();                                         // 'zone:template' -> name in the client's language
    const spawnNames = new Map();
    let overlay = null, failed = false, edit = false, demo = null;
    let focused = true, asking = 0, answered = 0, unanswered = 0, timer = null;

    const say = m => mod.command.message(m);

    // ---- the window ----
    function open() {
        if (overlay || failed) return overlay;
        try {
            const Overlay = mod._overlay || require('./lib/overlay');
            overlay = new Overlay(settings, (x, y) => { settings.x = x; settings.y = y; mod.saveSettings(); }, noWindow);
        } catch (e) { noWindow(e.message); }
        return overlay;
    }

    function noWindow(why) {
        overlay = null; failed = why;
        mod.warn('the window of the boss bar could not be opened: ' + why);
        say('Better Boss Bar: its window could not be opened (' + why + '). Type bbb on to try again.');
    }

    const SAMPLE = () => [{ id: 'sample', name: 'Drag me, then type: bbb move', hp: 643, max: 1000, enraged: false, enrageEnds: 0, target: null, onMe: false, dead: false, effects: [] }];

    function render() {
        const t = now();
        let rows = settings.enabled ? (demo ? demo(t) : tracker.view(t, settings.maxBosses)) : [];
        if (edit && !rows.length) rows = SAMPLE();
        const visible = rows.length > 0 && (edit || focused || !settings.hideUnfocused);
        if (!overlay && !visible) return;
        if (!open()) return;
        for (const r of rows) r.effects = r.effects.map(e => Object.assign({ tip: tip(e.id) }, e));
        if (rows.length) overlay.draw(rows);
        overlay.show(visible);
    }

    function tick() {
        const busy = tracker.bosses.size > 0 || edit || demo;
        if (busy || (overlay && overlay.shown)) { askFocus(); render(); }
    }

    // The game's own answer to "are you the active window?". Without one the bar just stays visible.
    function askFocus() {
        const t = now();
        if (!settings.hideUnfocused || unanswered >= 5) { focused = true; return; }
        if (asking && t - asking < FOCUS_EVERY) return;
        if (asking > 0 && asking !== answered) unanswered++;
        const mine = asking = t;
        try {
            mod.clientInterface.hasFocus().then(f => {
                answered = mine; unanswered = 0;
                if (focused !== !!f) { focused = !!f; render(); }
            }, () => {});
        } catch (e) { unanswered = 5; focused = true; }
    }

    // ---- names ----
    function findName(b) {
        const k = b.zone + ':' + b.template;
        if (NAMES[k]) { b.name = NAMES[k]; return; }
        b.name = names.get(k) || spawnNames.get(b.id) || null;
        if (names.has(k)) return;
        names.set(k, null);
        try {
            mod.queryData('/StrSheet_Creature/HuntingZone@id=?/String@templateId=?', [b.zone, b.template]).then(r => {
                const name = r && r.attributes && r.attributes.name;
                if (!name) return;
                names.set(k, name);
                for (const x of tracker.bosses.values()) if (x.zone === b.zone && x.template === b.template) x.name = name;
                render();
            }, () => {});
        } catch (e) { /* no client interface: the server's name stays */ }
    }

    // ---- packets ----
    const read = { order: -100, filter: { fake: null, silenced: null } };
    mod.hook('S_BOSS_GAGE_INFO', 3, read, e => {
        if (tracker.gauge(e, now())) { const b = tracker.bosses.get(String(e.id)); if (b) findName(b); }
        render();
    });
    mod.hook('S_NPC_STATUS', 2, read, e => { if (tracker.status(e, now())) render(); });
    mod.hook('S_SPAWN_NPC', 12, read, e => { tracker.spawn(e.gameId); if (e.npcName) spawnNames.set(String(e.gameId), e.npcName); });
    mod.hook('S_DESPAWN_NPC', 3, read, e => { spawnNames.delete(String(e.gameId)); if (tracker.despawn(e.gameId)) render(); });
    mod.hook('S_ABNORMALITY_BEGIN', 5, read, e => { if (tracker.abnormal(e, now())) render(); });
    mod.hook('S_ABNORMALITY_REFRESH', 2, read, e => { if (tracker.abnormal(e, now())) render(); });
    mod.hook('S_ABNORMALITY_END', 1, read, e => { if (tracker.abnormalEnd(e)) render(); });
    const real = { order: -100, filter: { fake: false, silenced: null } };
    mod.hook('S_ABNORMALITY_DAMAGE_ABSORB', 1, real, e => { if (tracker.absorbed(e, now())) render(); });
    mod.hook('S_EACH_SKILL_RESULT', 15, real, e => { if (tracker.hit(e, now())) render(); });
    mod.hook('S_PARTY_MEMBER_LIST', 9, read, e => { tracker.setParty(e.members); render(); });
    mod.hook('S_LEAVE_PARTY', 1, read, () => { tracker.leftParty(); render(); });
    mod.hook('S_LEAVE_PARTY_MEMBER', 2, read, e => { tracker.leftParty(e); render(); });
    mod.hook('S_BAN_PARTY_MEMBER', 1, read, e => { tracker.leftParty(e); render(); });
    mod.hook('S_LOGIN', 15, read, e => { tracker.me = String(e.gameId); tracker.job = e.templateId % 100; tracker.leftParty(); startTimer(); wipe(); });
    mod.hook('S_LOAD_TOPO', 3, read, () => { wipe(); });
    mod.hook('S_RETURN_TO_LOBBY', 1, read, () => { demo = null; wipe(); });

    // the window is started here and not at the first hit: that takes about half a second
    function wipe() { tracker.clear(); spawnNames.clear(); if (settings.enabled) open(); render(); }

    // The Toolbox clears every mod's timers when a character leaves the game, so each login needs a new one. Without it finished
    // fights stay on the screen, and `bbb test` shows its first moment for ever.
    function startTimer() { if (timer) mod.clearInterval(timer); timer = mod.setInterval(tick, REFRESH); }
    startTimer();

    // ---- commands ----
    /** Is the invisible bar in the running game? */
    function ingameHidden() {
        try { return fs.existsSync(path.join(mod.clientInterface.info.path, '..', 'S1Game', 'CookedPC', '_Toolbox', ingameBar.NAME)); } catch (e) { return false; }
    }
    const ingameText = () => (ingameHidden() ? 'hidden' : 'shown') + (ingameHidden() === (settings.enabled && settings.hideIngame) ? '' : ' until the game is restarted');
    const save = () => { mod.saveSettings(); if (overlay) overlay.layout(); render(); };
    const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
    function number(key, v, a, b, label) {
        const n = Number(v);
        if (v === undefined || !Number.isFinite(n)) return say('Boss bar ' + label + ' is ' + settings[key] + ' (' + a + ' to ' + b + ').');
        settings[key] = clamp(n, a, b);
        save(); say('Boss bar ' + label + ': ' + settings[key]);
    }
    /** A made-up fight of 20 s. A second and a third boss come and go behind the first; for 2 s the second one is in front. */
    function startDemo() {
        const t0 = now(), max = 604000000;
        demo = t => {
            const s = (t - t0) / 1000;
            if (s > 20) { demo = null; return []; }
            const hp = max * Math.max(0, 1 - Math.floor(s * 8) / 8 / 18);
            const rage = s > 6 && s < 14;
            const g = [[2, 5, 'inv', 'INVULNERABLE'], [7, 10, 'shield', 'SHIELDED'], [12, 16, 'less', '80% LESS DAMAGE']].find(x => s >= x[0] && s < x[1]);
            const add = (id, name, from, to) => s >= from && s < to ? [{ id, name, hp: max * (1 - s / 25), max, enraged: false, enrageEnds: 0, target: null, onMe: false, dead: false, guard: null, effects: [] }] : [];
            const rows = [{ id: 'demo', name: 'Test Boss', hp, max, enraged: rage, enrageEnds: t0 + 14000, target: rage ? 'Someone' : null, onMe: s > 14 && hp > 0, dead: hp <= 0,
                guard: g ? Object.assign({ kind: g[2], text: g[3], ends: g[2] === 'shield' ? 0 : t0 + g[1] * 1000 }, g[2] === 'shield' ? { size: 51e6, left: 51e6 * (1 - (s - 7) / 3), guessed: s > 8 } : null) : null,
                effects: hp <= 0 ? [] : [[900101300, Math.min(13, 1 + Math.floor(s)), s % 10 < 6 ? t0 + 10000 * Math.floor(s / 10) + 6000 : 0, 'own', s % 10 >= 6], [100507, 1, t0 + 27000, 'own'], [28090, 1, s < 9 ? t0 + 9000 : 0, '', s >= 9], [98000090, 1, 0]]
                    .map(x => Object.assign({ id: x[0], stacks: x[4] ? 0 : x[1], ends: x[2], own: !!x[3], missing: !!x[4], mine: !!x[3] }, info(x[0]))) }, ...add('demo2', 'Second Test Boss', 4, 17), ...add('demo3', 'Third Test Boss', 7, 14)].slice(0, settings.maxBosses);
            if (s >= 10 && s < 12 && rows[1]) rows.unshift(rows.splice(1, 1)[0]);
            rows.forEach((r, i) => { r.behind = i > 0; if (i) r.effects = []; });
            return rows;
        };
        render();
    }

    mod.command.add('bbb', {
        $none: () => say('Better Boss Bar ' + (settings.enabled ? 'on' : 'off') + ', scale ' + settings.scale + ', debuff icons ' + settings.iconScale + ', opacity ' + settings.opacity + ', the game\'s own bar ' + ingameText() + (failed ? '. NO WINDOW: ' + failed : '') + '. Commands: bbb on, off, move, reset, scale <n>, icons <n>, opacity <n>, ingame, focus, remind, test.'),
        on: () => { settings.enabled = true; failed = false; save(); say('Better Boss Bar on.'); },
        off: () => { settings.enabled = false; edit = false; demo = null; if (overlay) overlay.setEdit(false); save(); say('Better Boss Bar off. The game\'s own boss bar is ' + ingameText() + '.'); },
        move: () => {
            edit = !edit;
            render();
            if (overlay) overlay.setEdit(edit);
            render();
            say(edit ? 'Drag the boss bar with the mouse, then type bbb move again to lock it.' : 'Boss bar locked. Clicks go through it.');
        },
        reset: () => { settings.x = settings.y = null; settings.scale = 1; settings.iconScale = 1; settings.opacity = 1; save(); say('Boss bar back at the top centre.'); },
        scale: v => number('scale', v, 0.5, 2, 'scale'),
        icons: v => number('iconScale', v, 0.5, 2, 'debuff icon size'),
        opacity: v => number('opacity', v, 0.3, 1, 'opacity'),
        ingame: () => { settings.hideIngame = !settings.hideIngame; save(); say('The game\'s own boss bar is ' + ingameText() + '.'); },
        focus: () => { settings.hideUnfocused = !settings.hideUnfocused; focused = true; unanswered = 0; save(); say(settings.hideUnfocused ? 'Boss bar hidden while the game is not the active window.' : 'Boss bar always visible in a fight.'); },
        remind: () => { tracker.remind = settings.remind = !settings.remind; save(); say(settings.remind ? 'Endurance debuffs the party\'s classes can keep up show in grey while they are missing.' : 'No reminders for missing Endurance debuffs.'); },
        test: () => { startDemo(); say('Test fight for 20 seconds.'); },
        $default: () => say('Better Boss Bar: unknown command. Type bbb for the list.'),
    });

    // ---- reload and close ----
    this.saveState = () => ({ tracker: { bosses: [...tracker.bosses], abnormals: [...tracker.abnormals].map(x => [x[0], [...x[1]]]), names: [...tracker.names], me: tracker.me, main: tracker.main }, job: tracker.job, party: [...tracker.party], seen: [...tracker.seen], spawn: [...spawnNames] });
    this.loadState = s => {
        if (settings.enabled) open();
        if (!s || !s.tracker) return;
        tracker.bosses = new Map(s.tracker.bosses); tracker.names = new Map(s.tracker.names); tracker.me = s.tracker.me; tracker.main = s.tracker.main || null;
        tracker.abnormals = new Map(s.tracker.abnormals.map(x => [x[0], new Map(x[1])]));
        tracker.job = s.job || 0; tracker.party = new Map(s.party || []); tracker.seen = new Set(s.seen || []);
        if (!tracker.job && mod.game && mod.game.me && mod.game.me.templateId) tracker.job = mod.game.me.templateId % 100;
        for (const [k, v] of s.spawn) spawnNames.set(k, v);
        render();
    };
    this.destructor = () => {
        mod.clearInterval(timer);
        mod.command.remove('bbb');
        if (overlay) overlay.close();
        overlay = null;
    };
    this._tracker = tracker; this._tick = tick; this._overlay = () => overlay;
}

module.exports = { NetworkMod: BetterBossBar, ClientMod: HideIngameBar };
