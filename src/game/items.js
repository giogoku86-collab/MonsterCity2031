/**
 * Item definitions + inventory model.
 * 5 quick slots, 50 total item capacity. Weapons/tools live in the quick
 * slots (equipped), consumables can be used from the bag.
 */

export const INV_CAPACITY = 50;
export const QUICK_SLOTS = 5;

export const ITEMS = {
  // ---- weapons (equipment)
  baton: { id: 'baton', name: 'Police Baton', cat: 'weapon', dmg: 22, range: 2.4, cooldown: 0.42, maxRange: 2.4, color: 0x35d6ff, desc: 'Standard issue. Fast, reliable.' },
  pistol: { id: 'pistol', name: '9mm Sidearm', cat: 'weapon', dmg: 38, range: 22, cooldown: 0.62, maxRange: 22, ranged: true, ammoPerUse: 1, color: 0xffb02e, desc: 'Precise handgun. Hits enemies up to 22 m.' },
  machete: { id: 'machete', name: 'Rebel Machete', cat: 'weapon', dmg: 30, range: 2.7, cooldown: 0.48, maxRange: 2.7, color: 0xff6b3d, desc: 'Heavy blade from the rebel camps.' },
  shotgun: { id: 'shotgun', name: 'Breacher Shotgun', cat: 'weapon', dmg: 62, range: 11, cooldown: 0.95, maxRange: 11, ranged: true, ammoPerUse: 1, spread: true, color: 0xff5b4d, desc: 'Devastating close-range blast.' },
  rifle: { id: 'rifle', name: 'Patrol Carbine', cat: 'weapon', dmg: 52, range: 30, cooldown: 0.36, maxRange: 30, ranged: true, ammoPerUse: 1, color: 0xff9f43, desc: 'Rapid-fire carbine for monster swarms.' },
  // ---- tools
  crowbar: { id: 'crowbar', name: 'Crowbar', cat: 'tool', dmg: 16, range: 2.2, cooldown: 0.6, maxRange: 2.2, color: 0xb087ff, desc: 'Pries open supply crates and doors.' },
  flashlight: { id: 'flashlight', name: 'Flashlight', cat: 'tool', color: 0xeaf2fb, desc: 'A beam of light for the darkest streets.' },
  medkit: { id: 'medkit', name: 'Field Medkit', cat: 'tool', heal: 90, color: 0xff5252, desc: 'Restores 90 HP.' },
  bandage: { id: 'bandage', name: 'Bandages', cat: 'tool', heal: 40, color: 0xff8fa3, desc: 'Restores 40 HP.' },
  // ---- food (all food also restores a little health)
  canned: { id: 'canned', name: 'Canned Beans', cat: 'food', food: 28, heal: 12, color: 0xffb02e, desc: 'Restores 28 hunger and 12 HP.' },
  bread: { id: 'bread', name: 'Stale Bread', cat: 'food', food: 16, heal: 8, color: 0xffd9a3, desc: 'Restores 16 hunger and 8 HP.' },
  mre: { id: 'mre', name: 'Police MRE', cat: 'food', food: 45, heal: 25, color: 0x7bdc8f, desc: 'Full ration. Restores 45 hunger and 25 HP.' },
  // ---- drinks
  water: { id: 'water', name: 'Water Bottle', cat: 'drink', thirst: 32, heal: 3, color: 0x35d6ff, desc: 'Restores 32 thirst and 3 HP.' },
  soda: { id: 'soda', name: 'Warm Soda', cat: 'drink', thirst: 20, food: 6, heal: 4, color: 0xff6b3d, desc: 'Restores 20 thirst, 6 hunger and 4 HP.' },
  energy: { id: 'energy', name: 'Energy Drink', cat: 'drink', thirst: 15, stamina: 50, heal: 5, color: 0xb087ff, desc: 'Restores 15 thirst, 5 HP and refills stamina.' },
  // ---- ammo / misc equipment
  ammo: { id: 'ammo', name: 'Ammo Box', cat: 'equipment', ammo: 8, color: 0xff9f43, desc: 'Ammunition for ranged weapons.' },
  radio: { id: 'radio', name: 'Police Radio', cat: 'equipment', color: 0x9fb4c8, desc: 'Mission equipment. Lets HQ track your position.' },
  keycard: { id: 'keycard', name: 'Lab Keycard', cat: 'equipment', color: 0x35d6ff, desc: 'Opens restricted hospital doors.' },
  map: { id: 'map', name: 'City Map 2031', cat: 'equipment', color: 0xcfe0f0, desc: 'Marks safe routes through the quarantine.' },
  fuel: { id: 'fuel', name: 'Fuel Can', cat: 'equipment', color: 0xff3b45, desc: 'Needed to power generators and vehicles.' },
};

export const STARTER = {
  police: ['baton', 'pistol', 'ammo', 'ammo', 'medkit', 'water', 'canned'],
  rebel: ['machete', 'crowbar', 'bandage', 'water', 'soda', 'bread'],
};

let uid = 1;

export class Inventory {
  constructor({ quick, items } = {}) {
    // quick: array of 5 item ids (or null); items: [{id, qty}] in the bag
    this.quick = Array(QUICK_SLOTS).fill(null);
    this.bag = [];
    if (quick) this.applySave(quick, items || []);
  }

  static fromStarter(list = []) {
    const inv = new Inventory();
    for (const id of list) inv.add(id, 1);
    return inv;
  }

  get used() {
    return this.bag.reduce((s, e) => s + e.qty, 0);
  }

  isFull() {
    return this.used >= INV_CAPACITY;
  }

  count(id) {
    let n = 0;
    for (const e of this.bag) if (e.id === id) n += e.qty;
    return n;
  }

  /** Adds up to `qty` of an item; returns how many were actually added. */
  add(id, qty = 1) {
    if (!ITEMS[id]) return 0;
    const space = INV_CAPACITY - this.used;
    const n = Math.min(qty, space);
    if (n <= 0) return 0;
    const existing = this.bag.find((e) => e.id === id);
    if (existing) existing.qty += n;
    else this.bag.push({ id, qty: n, uid: uid++ });
    // auto-equip weapons/tools into empty quick slots
    const def = ITEMS[id];
    if (def.cat === 'weapon' || def.cat === 'tool') {
      if (!this.quick.includes(id)) {
        const idx = this.quick.findIndex((q) => q === null);
        if (idx >= 0) this.quick[idx] = id;
      }
    }
    return n;
  }

  /** Remove `n` units of an item from the bag (clears quick slots too). */
  remove(id, n = 1) {
    const e = this.bag.find((v) => v.id === id);
    if (!e || e.qty < n) return false;
    e.qty -= n;
    if (e.qty <= 0) {
      this.bag = this.bag.filter((v) => v !== e);
      this.quick = this.quick.map((q) => (q === id ? null : q));
    }
    return true;
  }

  /** Assign an item to quick slot `idx` (or swap with the item already there). */
  setQuick(idx, id) {
    if (idx < 0 || idx >= QUICK_SLOTS) return false;
    if (id !== null && !this.count(id)) return false;
    // remove duplicates of the same item from other slots
    this.quick = this.quick.map((q, i) => (i === idx || q === id ? (i === idx ? id : null) : q));
    return true;
  }

  equippedId(idx) {
    const id = this.quick[idx];
    return id && this.count(id) > 0 ? id : null;
  }

  /** Mark weapon/tool slot as active (used by combat). */
  toSave() {
    return { quick: this.quick.slice(), items: this.bag.map((e) => ({ id: e.id, qty: e.qty })) };
  }

  applySave(quick, items) {
    this.quick = Array(QUICK_SLOTS).fill(null);
    for (let i = 0; i < QUICK_SLOTS; i++) {
      const id = quick && quick[i];
      this.quick[i] = id && ITEMS[id] ? id : null;
    }
    this.bag = [];
    let total = 0;
    for (const e of items || []) {
      if (!ITEMS[e.id] || !e.qty) continue;
      const q = Math.min(e.qty, INV_CAPACITY - total);
      if (q <= 0) break;
      this.bag.push({ id: e.id, qty: q, uid: uid++ });
      total += q;
    }
    // clean quick slots pointing at items no longer owned
    this.quick = this.quick.map((id) => (id && this.count(id) ? id : null));
  }
}
