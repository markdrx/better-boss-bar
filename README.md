# Better Boss Bar 0.8.0

Replaces the game's boss bar with a faster and clearer one, for TERA Toolbox.

The new bar is drawn the moment the server reports new HP, without the sliding animation of the game's bar. It also shows when a boss
cannot be hurt, how much of its shield is left, which debuffs are yours and which Endurance debuffs are missing.

## Install

You need TERA Toolbox for **patch 115**, on Windows.

1. Close the game and Toolbox.
2. Unzip, and put the `better-boss-bar` folder into Toolbox's `mods` folder.
3. Start Toolbox and the game. Run the game in a **window** or **borderless window**: nothing can be drawn over exclusive full screen.
4. Type `bbb test` in the Toolbox chat channel (`/8`). A made-up fight shows the bar for 20 seconds.
5. To move it, type `bbb move`, drag the bar with the mouse, then type `bbb move` again to lock it.

**Updating:** Toolbox installs new versions by itself when it starts, and your settings stay. To stop that, set `disableAutoUpdate` to `true` in
`module.config.json` in the mod's folder. If the file is not there, create it with `{ "disableAutoUpdate": true }`.

Versions before 0.7.1 do not update themselves: replace the old folder with the new one once. To keep your settings, copy
`module_settings.json` over from the old folder.

## What it shows

**HP and target**
- Name, HP in percent (two decimals) and in numbers. What was just lost stays visible for a moment.
- Who the boss is after: "On you", or the name of a party member.
- Up to three bosses at once. The one you hit last is in front. The others are tucked behind it, fainter and without debuffs, with their
  names looking out above it.
- The weaker Darkan you fight before the real one is called "Baby Darkan".

**Enrage**
- The box pulses red, with the seconds left. **∞** means the boss stays enraged.

**Signs over the bar, when damage is kept from the boss**
- **INVULNERABLE** (white): no damage gets through.
- **SHIELD 31.2M / 51.0M** (blue): how much of the shield is left. **~** marks an estimate. **SHIELDED** without numbers means the amount is not known.
- **80% LESS DAMAGE**, **DEFENCE x2** and the like (violet): the boss takes less damage.

**Debuffs**
- Icons with stacks and seconds left. The time turns yellow in the last 3 seconds. The boss's own buffs follow with a blue border.
- Triple Nemesis, Volley of Curses and Ensnaring Trap show their skill's icon. A small glyph symbol in the corner means it is the Endurance debuff.
- Your own debuffs have a glowing green border.
- Hold the mouse over an icon to see its name, what it does and how long it lasts. Clicks still go to the game.
- Missing Endurance debuffs are grey in a magenta border. Those your class has to apply come first, are the biggest and pulse.

Only debuffs of classes that are in the party or have hit the boss are shown as missing. Those in one row replace each other, so any of
them is enough:

| place | debuffs |
|---|---|
| 1 | Debilitate (Lancer), Combative Strike (Warrior), Punishing Strike (Berserker) |
| 2 | Traverse Cut (Warrior), Ensnaring Trap glyph (Archer) |
| 3 | Triple Nemesis (Priest) |
| 4 | Volley of Curses (Mystic) |

Punishing Strike and the Archer's glyph are only shown as missing after they were on the boss once.

## Commands

Type these in the Toolbox chat channel (`/8`), or in any other chat with a `!` in front.

| command | what it does |
|---|---|
| `bbb` | shows the status |
| `bbb on`, `bbb off` | turns the bar on or off |
| `bbb test` | a made-up fight of 20 seconds |
| `bbb move` | lets you drag the bar; once more locks it |
| `bbb scale 1.2` | size, 0.5 to 2 |
| `bbb icons 1.5` | size of the debuff icons only, 0.5 to 2 |
| `bbb opacity 0.8` | opacity, 0.3 to 1 |
| `bbb reset` | sizes, opacity and place as at the start |
| `bbb remind` | turns the missing debuffs on or off |
| `bbb ingame` | shows or hides the game's own boss bar, after a restart of the game |
| `bbb focus` | keeps the bar visible while the game is not the active window |

## Good to know

- The mod only reads what the server sends. It changes no packets and presses nothing for you.
- The game's own boss bar is hidden with an invisible copy of one UI file, made on your computer each time the game starts. The game's
  own files are not changed. `bbb on`, `bbb off` and `bbb ingame` affect the game's own bar only after a restart of the game.
- Another mod that replaces `S1UI_GageBoss.gpk` clashes with this. Use `bbb ingame` to leave the game's bar alone.
- Shield health is exact when you fight alone. The server does not tell how much your party's hits take off a shield, so in a party
  it is an estimate, and shields often break a little sooner than shown.
- A Priest or Mystic without the glyph for their Endurance debuff still gets it shown as missing: the mod cannot see glyphs of others.

## Problems

| what you see | what to do |
|---|---|
| no bar at all | type `bbb test`. If nothing shows, switch the game to borderless window, then try `bbb reset` |
| "its window could not be opened" | type `bbb on` to try again. If that does not help, restart Toolbox |
| the game's own bar is still there | close the game completely and start it again, then type `bbb` to see its status |
| a debuff shows as "?" | the mod has no icon for it. Please report the boss and the debuff |

## Privacy

The mod collects nothing and sends nothing anywhere. It writes only its settings file and the copy of the UI file mentioned above.
To look for updates, Toolbox downloads the file list of this mod from GitHub when it starts.
