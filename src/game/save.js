/**
 * Persistent player progress (localStorage), namespaced per campaign.
 */

const KEY = 'mc2031.save.v1';

const DEFAULT = {
  solo: {
    police: { unlocked: 1, completed: [], inventory: null, hp: 100, deaths: 0 },
    rebel: { unlocked: 1, completed: [], inventory: null, hp: 100, deaths: 0 },
  },
  mp: {
    police: { unlocked: 1, completed: [] },
    rebel: { unlocked: 1, completed: [] },
  },
  settings: { sound: true },
  stats: { kills: 0, distance: 0, missions: 0 },
  introSeen: {},
  lastCampaign: 'police',
};

function clone(o) {
  return JSON.parse(JSON.stringify(o));
}

export function loadSave() {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return clone(DEFAULT);
    const data = JSON.parse(raw);
    // merge with defaults so older saves keep working
    const out = clone(DEFAULT);
    if (data && typeof data === 'object') {
      for (const mode of ['solo', 'mp']) {
        for (const camp of ['police', 'rebel']) {
          if (data[mode]?.[camp]) Object.assign(out[mode][camp], data[mode][camp]);
        }
      }
      if (data.settings) Object.assign(out.settings, data.settings);
      if (data.stats) Object.assign(out.stats, data.stats);
      if (data.introSeen) out.introSeen = { ...data.introSeen };
      if (data.lastCampaign === 'police' || data.lastCampaign === 'rebel') out.lastCampaign = data.lastCampaign;
    }
    return out;
  } catch {
    return clone(DEFAULT);
  }
}

export function writeSave(data) {
  try {
    localStorage.setItem(KEY, JSON.stringify(data));
    return true;
  } catch {
    return false;
  }
}

export function resetSave() {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* ignore */
  }
  return clone(DEFAULT);
}
