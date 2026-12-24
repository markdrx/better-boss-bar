'use strict';

const DEFAULTS = {
    enabled: true,
    x: null, y: null,        // place of the window; null = top centre of the main screen
    scale: 1,                // 0.5 to 2
    iconScale: 1,            // 0.5 to 2: the debuffs only, on top of scale
    opacity: 1,              // 0.3 to 1
    maxBosses: 3,            // bars shown at the same time
    hideUnfocused: true,     // hidden while the game is not the active window
    remind: true,            // Endurance debuffs shown in grey while they are missing
    hideIngame: true,        // hide the game's own boss bar (from the next start of the game on)
};

module.exports = function migrate(fromVersion, toVersion, settings) {
    const s = Object.assign({}, DEFAULTS, fromVersion === null || fromVersion === undefined ? {} : settings);
    if (fromVersion === 1) s.hideIngame = true;      // 0.2.0: the bar shows the debuffs too, the game's own is not needed any more
    return s;
};
module.exports.DEFAULTS = DEFAULTS;
