/**
 * MONSTER CITY 2031 SURVIVAL — campaign & mission definitions.
 * Four campaigns: solo police, solo rebel, multiplayer police, multiplayer rebel.
 * Each campaign has an opening cinematic and 5 missions with pre/intro and
 * post-mission cinematic scenes, objectives, spawns and enemy pools.
 */

import { DISTRICTS } from '../engine/city.js';

const D = (k, dx = 0, dz = 0) => ({ x: DISTRICTS[k].x + dx, z: DISTRICTS[k].z + dz });

const reach = (label, loc, r = 9) => ({ type: 'reach', label, ...loc, r });
const escape = (label, loc, r = 9) => ({ type: 'escape', label, ...loc, r });
const collect = (label, item, count, loc, spread = 30) => ({ type: 'collect', label, item, count, ...loc, spread });
const kill = (label, count, tags = ['zombie']) => ({ type: 'kill', label, count, tags });
const rescue = (label, count, loc, spread = 26) => ({ type: 'rescue', label, count, ...loc, spread });
const defend = (label, secs, loc, r = 18) => ({ type: 'defend', label, secs, ...loc, r });
const survive = (label, secs) => ({ type: 'survive', label, secs });
const interact = (label, loc, r = 5) => ({ type: 'interact', label, ...loc, r });

/* ------------------------------------------------------------------ */
/* POLICE — solo campaign: "THE LAST SHIFT"                            */
/* ------------------------------------------------------------------ */

const policeOpening = {
  chapter: 'PROLOGUE',
  title: 'THE LAST SHIFT',
  slides: [
    { style: 'whisper', text: 'MONSTER CITY — YEAR 2031. The quarantine failed three winters ago.' },
    { text: 'Marco Ferri was two months old when the fire took his parents. He never knew their voices — only the smell of his grandmother Rosa\'s kitchen and the sound of her radio.' },
    { style: 'quote', speaker: 'NONNA ROSA', text: '"You don\'t have to carry the whole city, Marco. Just the people on your street. One street at a time."' },
    { text: 'She raised him alone, through school, through the academy, through every cold winter. The day he pinned on the badge of Precinct 12, she cried and pretended it was the onions.' },
    { text: 'He became a police officer to stand between the city and the dark. Tonight the dark finally knocked.' },
    { style: 'whisper', text: '23:47 — Precinct 12 receives a distress call from every street at once. Officer Marco Ferri grabs his baton.' },
  ],
};

const policeMissions = [
  {
    id: 'p1',
    title: 'Night Shift at Precinct 12',
    brief: 'Your first night on duty becomes the last night of the old world. Get the precinct online, grab supplies and push back the first infected on Market Row.',
    location: 'precinct',
    hour: 22.5,
    start: D('precinct', 0, -22),
    objectives: [
      interact('Power up the precinct radio', D('precinct', -4, 2)),
      collect('Gather emergency supplies', 'ammo', 4, D('market', 0, 8), 28),
      kill('Neutralize infected on Market Row', 8, ['zombie']),
      escape('Report back to Precinct 12', D('precinct', 0, -22), 10),
    ],
    spawns: [
      ['zombie', 5, D('market', 4, 6)],
      ['zombie', 3, D('precinct', 5, -14)],
    ],
    pool: ['zombie'],
    reward: ['ammo', 'medkit', 'water'],
    cutscene: {
      chapter: 'SOLO — POLIZIOTTO · MISSION 1',
      title: 'NIGHT SHIFT AT PRECINCT 12',
      slides: [
        { text: '23:47. The fluorescent lights of Precinct 12 flicker and die for the first time in forty years.' },
        { style: 'quote', speaker: 'CAPT. MORETTI', text: '"Ferri, the radio array is down and something is moving on Market Row. I need a cop on the street, not a hero in the lobby."' },
      ],
    },
    outro: {
      chapter: 'AFTER MISSION 1',
      title: 'THE VOICE IN THE STATIC',
      slides: [
        { text: 'The precinct radio crackles back to life. The first voice through it is not the captain\'s.' },
        { style: 'quote', speaker: 'NONNA ROSA', text: '"Marco? I saw the sirens. Are you out there, tesoro?"' },
        { text: 'He grips the handset until his knuckles turn white. "I\'m here, nonna. Lock the door and don\'t open it. I\'m coming."' },
        { style: 'whisper', text: 'The infected howl across the city, and the clock ticks toward midnight.' },
      ],
    },
  },
  {
    id: 'p2',
    title: 'St. Mercy Hospital Emergency',
    brief: 'Dr. Sofia Hale is trapped inside St. Mercy with sick civilians. People are still alive inside. Get them out before the horde gets in.',
    location: 'hospital',
    hour: 1.2,
    start: D('hospital', -24, 0),
    objectives: [
      rescue('Rescue trapped hospital staff', 3, D('hospital', 0, 0), 28),
      collect('Recover medical supplies', 'medkit', 3, D('hospital', 14, 8), 20),
      defend('Defend the hospital entrance', 45, D('hospital', -24, 0), 20),
      kill('Clear the horde around St. Mercy', 12, ['zombie', 'runner']),
    ],
    spawns: [
      ['zombie', 6, D('hospital', 0, 4)],
      ['runner', 3, D('hospital', 20, -6)],
    ],
    pool: ['zombie', 'runner'],
    reward: ['medkit', 'bandage', 'water'],
    cutscene: {
      chapter: 'SOLO — POLIZIOTTO · MISSION 2',
      title: 'ST. MERCY HOSPITAL EMERGENCY',
      slides: [
        { text: 'St. Mercy is the last lit building on the east side. Inside, Dr. Hale keeps three wards alive with backup power and stubbornness.' },
        { style: 'quote', speaker: 'DR. SOFIA HALE', text: '"Officer, they\'re pounding the lower wing. If we lose this entrance, everyone inside is a patient of the wrong kind."' },
      ],
    },
    outro: {
      chapter: 'AFTER MISSION 2',
      title: 'HALF A HOSPITAL, HALF A FORTRESS',
      slides: [
        { text: 'St. Mercy holds. Dr. Hale presses a medkit into his hands and a map of the quarantine into his pocket.' },
        { style: 'quote', speaker: 'DR. SOFIA HALE', text: '"The harbor warehouses are sealed by the Authority. If the rumors are true, something worse is sleeping there."' },
        { text: 'Marco looks at the map. Between him and the docks stretches the whole dead city.' },
      ],
    },
  },
  {
    id: 'p3',
    title: 'Market Row Supply Run',
    brief: 'The shops on Market Row still hold food, fuel and medicine. Loot them, pry open the pharmacy, and get out before the runners catch your scent.',
    location: 'market',
    hour: 4.5,
    start: D('market', -20, 0),
    objectives: [
      reach('Move into Market Row', D('market', 0, 0), 12),
      collect('Collect food and water caches', 'canned', 4, D('market', 0, -10), 30),
      interact('Pry open the pharmacy shutter', D('market', 16, 6)),
      kill('Survive the Market Row ambush', 10, ['zombie', 'runner']),
      escape('Run for the south gate', D('gate', 0, -14), 11),
    ],
    spawns: [
      ['zombie', 5, D('market', 0, 0)],
      ['runner', 5, D('market', 12, 6)],
      ['monster', 1, D('gate', 0, 0)],
    ],
    pool: ['zombie', 'runner'],
    reward: ['fuel', 'canned', 'water', 'ammo'],
    cutscene: {
      chapter: 'SOLO — POLIZIOTTO · MISSION 3',
      title: 'MARKET ROW SUPPLY RUN',
      slides: [
        { text: 'Dawn is still hours away. Market Row is a graveyard of shutters, broken neon and forgotten food.' },
        { style: 'quote', speaker: 'CAPT. MORETTI', text: '"Food, fuel, medicine. Bring back anything that isn\'t bitten. And Ferri — something big is moving in the south gate. Don\'t let it follow you home."' },
      ],
    },
    outro: {
      chapter: 'AFTER MISSION 3',
      title: 'THE THING IN THE FOG',
      slides: [
        { text: 'He sees it through the fog: a shape bigger than a man, walking like it owns the street.' },
        { style: 'whisper', text: 'It does not run. It simply follows, patient as a tide.' },
        { style: 'quote', speaker: 'MARCO', text: '"Rosa. I saw something at the docks. I think the city is still growing new monsters."' },
      ],
    },
  },
  {
    id: 'p4',
    title: 'The Infected Docks',
    brief: 'The harbor warehouses are where the outbreak first docked. Burn through two monsters, recover fuel and survive until the extraction flare.',
    location: 'docks',
    hour: 19.4,
    start: D('docks', 22, 12),
    objectives: [
      reach('Enter the harbor docks', D('docks', 0, 0), 13),
      kill('Destroy the dock monsters', 2, ['monster']),
      collect('Recover fuel canisters', 'fuel', 4, D('docks', 0, 0), 32),
      survive('Survive the dock assault', 55),
      escape('Reach the north gate', D('northgate', 0, 0), 11),
    ],
    spawns: [
      ['monster', 2, D('docks', 0, 0)],
      ['zombie', 6, D('docks', -8, -8)],
      ['runner', 4, D('northgate', 8, 0)],
    ],
    pool: ['zombie', 'runner', 'monster'],
    reward: ['rifle', 'ammo', 'medkit', 'ammo'],
    cutscene: {
      chapter: 'SOLO — POLIZIOTTO · MISSION 4',
      title: 'THE INFECTED DOCKS',
      slides: [
        { text: 'The quarantine ships still hang at anchor in the harbor, rusting over the place where Patient Zero first stepped ashore.' },
        { style: 'quote', speaker: 'CAPT. MORETTI', text: '"There are two of them down there, Ferri. Real monsters. I\'m sending you a carbine and hoping I\'m not sending you to a funeral."' },
      ],
    },
    outro: {
      chapter: 'AFTER MISSION 4',
      title: 'A LIGHT IN THE DARK',
      slides: [
        { text: 'The monsters fall. The dock stinks of burnt fuel and something older.' },
        { style: 'quote', speaker: 'NONNA ROSA', text: '"Marco, the sirens are on my street. They\'re all around my house. I can hear them at the door."' },
        { text: 'He is already running. Six streets between him and the only person who ever held his world together.' },
      ],
    },
  },
  {
    id: 'p5',
    title: 'Nonna\'s Street — Final Stand',
    brief: 'The horde has come for your grandmother\'s neighborhood. Rescue the neighbors, hold the street and destroy the Abomination leading the pack.',
    location: 'residential',
    hour: 23.5,
    start: D('residential', -22, -18),
    objectives: [
      reach('Reach your grandmother\'s neighborhood', D('residential', 0, 0), 12),
      rescue('Rescue trapped neighbors', 2, D('residential', 2, 4), 24),
      defend('Hold the street', 55, D('residential', 0, 0), 22),
      kill('Destroy the Abomination', 1, ['boss']),
      escape('Escape to the east gate at dawn', D('gate', 0, 0), 12),
    ],
    spawns: [
      ['zombie', 8, D('residential', 0, 6)],
      ['runner', 5, D('residential', 10, -8)],
      ['boss', 1, D('gate', -10, -8)],
    ],
    pool: ['zombie', 'runner', 'zombie'],
    reward: ['medkit', 'energy', 'ammo'],
    cutscene: {
      chapter: 'SOLO — POLIZIOTTO · MISSION 5 (FINAL)',
      title: 'NONNA\'S STREET',
      slides: [
        { text: 'His grandmother\'s street looks smaller than he remembers. The porch light is still on.' },
        { style: 'quote', speaker: 'NONNA ROSA', text: '"I told you, one street at a time. This one is mine, Marco. Hold it."' },
        { style: 'whisper', text: 'Behind the horde walks the Abomination — the thing the docks grew.' },
      ],
    },
    outro: {
      chapter: 'ENDING — DAWN',
      title: 'ONE STREET AT A TIME',
      slides: [
        { text: 'The Abomination burns in the middle of the street. The infected scatter like leaves.' },
        { text: 'The door opens. Rosa Ferri stands in her nightgown with a frying pan in one hand and tears in her eyes.' },
        { style: 'quote', speaker: 'NONNA ROSA', text: '"You\'re late for breakfast, tesoro."' },
        { text: 'Behind them, the sun comes up over Monster City 2031. It is not the end of the outbreak — but it is the end of the longest shift of Marco Ferri\'s life.' },
      ],
    },
  },
];

/* ------------------------------------------------------------------ */
/* REBEL — solo campaign: "CHILD OF THE RIOT"                          */
/* ------------------------------------------------------------------ */

const rebelOpening = {
  chapter: 'PROLOGUE',
  title: 'CHILD OF THE RIOT',
  slides: [
    { style: 'whisper', text: 'MONSTER CITY — YEAR 2031. The rich fled the first week. The rest were locked in.' },
    { text: 'Nico Varga was born in a rebel hideout under the old north gate. His first lullaby was a siren; his first toy was a broken crowbar.' },
    { style: 'quote', speaker: 'VERA VARGA', text: '"They built the walls to keep us in, Nico. Learn the streets. Learn the wires. Learn to run faster than what they\'re afraid of."' },
    { text: 'His father Tomas taught him engines and sabotage. His mother Vera taught him to survive. Together they turned the poor districts into a free zone the Authority never controlled.' },
    { text: 'Then the outbreak came. Thomas vanished inside the infected docks, and the rebels became the last people still fighting for this city.' },
    { style: 'whisper', text: 'You are Nico Varga, son of the rebellion. Explore. Survive. Take the city back.' },
  ],
};

const rebelMissions = [
  {
    id: 'r1',
    title: 'Wake Up, Rebel',
    brief: 'The hideout is out of tools and your mother needs the radio beacon. Strip the neighborhood, fix the transmitter and get to the north gate before the infected swarm.',
    location: 'residential',
    hour: 7.2,
    start: D('residential', 6, 14),
    objectives: [
      reach('Reach the rebel hideout', D('residential', 0, 0), 11),
      collect('Scavenge tools and fuel', 'fuel', 3, D('residential', 0, 0), 28),
      interact('Fix the rebel radio beacon', D('residential', 12, 12)),
      kill('Shake off the infected tail', 7, ['zombie']),
      escape('Slip out through the north gate', D('northgate', 0, 0), 11),
    ],
    spawns: [
      ['zombie', 5, D('residential', 10, 10)],
      ['zombie', 4, D('northgate', 4, 4)],
    ],
    pool: ['zombie'],
    reward: ['crowbar', 'bandage', 'water'],
    cutscene: {
      chapter: 'SOLO — RIBELLE · MISSION 1',
      title: 'WAKE UP, REBEL',
      slides: [
        { text: 'Morning in the hideout smells of solder and diesel. Vera is already at the workbench.' },
        { style: 'quote', speaker: 'VERA VARGA', text: '"The radio beacon is dead and we\'re blind without it. Tools, fuel, and don\'t get eaten. That\'s your mission, figlio."' },
      ],
    },
    outro: {
      chapter: 'AFTER MISSION 1',
      title: 'A SIGNAL IN THE SMOKE',
      slides: [
        { text: 'The beacon lights up. Vera reads the return ping twice, then holds a hand over her mouth.' },
        { style: 'quote', speaker: 'VERA VARGA', text: '"It\'s Tomas\'s wrist-code... weak, but alive. He\'s somewhere near the docks, Nico."' },
        { text: 'The rebellion has a goal again: get him back.' },
      ],
    },
  },
  {
    id: 'r2',
    title: 'Drones Over Market',
    brief: 'The Authority\'s last surveillance tower still watches Market Row for the infected — and for rebels. Climb in, hack the comms and vanish.',
    location: 'market',
    hour: 12.5,
    start: D('market', -22, 4),
    objectives: [
      reach('Reach Market Row', D('market', 0, 0), 12),
      interact('Hack the Authority comms tower', D('market', 18, -8)),
      collect('Grab ammo and energy drinks', 'ammo', 4, D('market', 0, 0), 30),
      kill('Ambush the infected patrol', 9, ['zombie', 'runner']),
      escape('Disappear into the plaza', D('plaza', 0, 0), 11),
    ],
    spawns: [
      ['zombie', 5, D('market', 6, -6)],
      ['runner', 4, D('market', -8, 8)],
      ['monster', 1, D('plaza', 0, 0)],
    ],
    pool: ['zombie', 'runner'],
    reward: ['energy', 'ammo', 'medkit'],
    cutscene: {
      chapter: 'SOLO — RIBELLE · MISSION 2',
      title: 'DRONES OVER MARKET',
      slides: [
        { text: 'The surveillance tower above Market Row still hums. Every infected movement in the district is logged there — and so is every rebel.' },
        { style: 'quote', speaker: 'COMANDANTE MIRA', text: '"Kill the tower\'s eyes, Nico. If they can\'t see us, they can\'t hunt us."' },
      ],
    },
    outro: {
      chapter: 'AFTER MISSION 2',
      title: 'THEY CAN SEE IN THE DARK',
      slides: [
        { text: 'The hacked console spits out a single file: energy signatures moving under the docks, and a captive rebel manifest.' },
        { style: 'quote', speaker: 'COMANDANTE MIRA', text: '"Your father might be in that manifest. So are three of our best fighters. We hit the docks tonight."' },
      ],
    },
  },
  {
    id: 'r3',
    title: 'Free the Prisoners',
    brief: 'The Authority caged rebel prisoners in the harbor warehouses. Break the locks, rescue them and get them out through the fog.',
    location: 'docks',
    hour: 17.5,
    start: D('docks', 20, 14),
    objectives: [
      reach('Reach the harbor warehouses', D('docks', 0, 0), 13),
      rescue('Free the rebel prisoners', 3, D('docks', 0, -6), 26),
      kill('Break the warehouse horde', 10, ['zombie', 'runner']),
      collect('Recover stolen rebel fuel', 'fuel', 4, D('docks', 4, 4), 28),
      escape('Escape to the south gate', D('gate', 0, 0), 12),
    ],
    spawns: [
      ['zombie', 7, D('docks', -4, -4)],
      ['runner', 5, D('gate', 0, 0)],
    ],
    pool: ['zombie', 'runner'],
    reward: ['machete', 'medkit', 'ammo'],
    cutscene: {
      chapter: 'SOLO — RIBELLE · MISSION 3',
      title: 'FREE THE PRISONERS',
      slides: [
        { text: 'The warehouses stink of salt water and fear. Somewhere behind the steel doors, people are still alive.' },
        { style: 'quote', speaker: 'COMANDANTE MIRA', text: '"Three of ours are in there. If we leave them, the rebellion loses more than fighters — it loses its soul."' },
      ],
    },
    outro: {
      chapter: 'AFTER MISSION 3',
      title: 'A NAME ON THE WALL',
      slides: [
        { text: 'The last lock snaps. A prisoner painted TOMAS VARGA in blood on the warehouse wall.' },
        { style: 'quote', speaker: 'COMANDANTE MIRA', text: '"They took him to St. Mercy. Somebody in a lab coat wants to study what your father knows about the infection."' },
        { style: 'whisper', text: 'Nico stares at the name and feels the streets shrink around him.' },
      ],
    },
  },
  {
    id: 'r4',
    title: 'Sabotage at St. Mercy',
    brief: 'The Authority\'s research lab hides inside St. Mercy Hospital. Steal the test data, sleep two containment vents and tear through the monsters guarding them.',
    location: 'hospital',
    hour: 21.5,
    start: D('hospital', -26, 0),
    objectives: [
      reach('Infiltrate St. Mercy', D('hospital', 0, 0), 12),
      interact('Shut down containment vent A', D('hospital', 16, 10)),
      interact('Shut down containment vent B', D('hospital', -12, -14)),
      kill('Destroy the escaped lab monsters', 2, ['monster']),
      collect('Recover the research data', 'keycard', 3, D('hospital', 0, 8), 24),
      escape('Vanish into the north gate', D('northgate', 0, 0), 11),
    ],
    spawns: [
      ['monster', 2, D('hospital', 0, 0)],
      ['runner', 6, D('hospital', 12, -8)],
      ['zombie', 4, D('northgate', 6, 0)],
    ],
    pool: ['runner', 'zombie'],
    reward: ['shotgun', 'ammo', 'bandage'],
    cutscene: {
      chapter: 'SOLO — RIBELLE · MISSION 4',
      title: 'SABOTAGE AT ST. MERCY',
      slides: [
        { text: 'St. Mercy is half hospital, half prison. In the basement, two containment vents keep something very angry underground.' },
        { style: 'quote', speaker: 'VERA VARGA', text: '"Shut the vents, take their data, and if you see Tomas... tell him I never stopped looking."' },
      ],
    },
    outro: {
      chapter: 'AFTER MISSION 4',
      title: 'THE LAST TRANSMISSION',
      slides: [
        { text: 'The stolen data reveals the truth: the Authority has a radio tower at the precinct powerful enough to reach the free districts outside the walls.' },
        { style: 'quote', speaker: 'COMANDANTE MIRA', text: '"To broadcast freedom, we must take the tower. Every infected in the city will come. We hold it together."' },
        { text: 'Nico nods. One more mission — for his father, and for every locked street in Monster City.' },
      ],
    },
  },
  {
    id: 'r5',
    title: 'Broadcast Freedom',
    brief: 'The precinct radio tower is the voice of the rebellion. Defend it against the horde, destroy the Stalker hunting you and light up the city with the call to fight back.',
    location: 'precinct',
    hour: 23.2,
    start: D('precinct', 0, -24),
    objectives: [
      reach('Reach the precinct tower', D('precinct', 0, 0), 12),
      defend('Defend the radio tower', 55, D('precinct', 0, 0), 22),
      kill('Destroy the Stalker', 1, ['boss']),
      collect('Load the broadcast power cells', 'fuel', 3, D('precinct', 8, 10), 24),
      escape('Escape the tower as it broadcasts', D('northgate', 0, 0), 12),
    ],
    spawns: [
      ['zombie', 8, D('precinct', 8, 8)],
      ['runner', 6, D('plaza', 0, 0)],
      ['boss', 1, D('northgate', -10, -6)],
    ],
    pool: ['zombie', 'runner'],
    reward: ['medkit', 'energy', 'ammo'],
    cutscene: {
      chapter: 'SOLO — RIBELLE · MISSION 5 (FINAL)',
      title: 'BROADCAST FREEDOM',
      slides: [
        { text: 'Midnight. The precinct tower rises like a lighthouse over the dead city.' },
        { style: 'quote', speaker: 'VERA VARGA', text: '"Whatever walks tonight, Nico — remember it walks in your streets too. Make them know the rebellion is still here."' },
        { style: 'whisper', text: 'Something tall and wrong is already climbing the tower stairs.' },
      ],
    },
    outro: {
      chapter: 'ENDING — THE CITY ANSWERS',
      title: 'THE CITY ANSWERS',
      slides: [
        { text: 'The Stalker falls from the tower. The broadcast carries across every walled district: "Monster City is not abandoned. Fight."' },
        { text: 'From the rooftops of Market Row to the doors of St. Mercy, lights flicker on one by one — people answering.' },
        { style: 'quote', speaker: 'VERA VARGA', text: '"Your father would be proud, figlio. Now come home. Tomorrow we liberate the docks."' },
        { text: 'The rebellion has its voice again.' },
      ],
    },
  },
];

/* ------------------------------------------------------------------ */
/* MULTIPLAYER shared story: "BROTHERS OF THE BLOCK"                   */
/* ------------------------------------------------------------------ */

const mpBackstory = [
  { style: 'whisper', text: 'MONSTER CITY — YEAR 2031. Two old friends. One city to survive.' },
  { text: 'Marco and Nico grew up in the same apartment block on the plaza. Marco\'s grandmother Rosa fed them both; Nico\'s parents taught them both how to run, climb and never leave a friend behind.' },
  { text: 'When the zombie outbreak hit their block, both families were torn apart in one night. In the chaos, the two boys were separated by walls of smoke and walking dead.' },
  { text: 'Marco went to Precinct 12 and put on a badge to hold the line. Nico took to the roofs with the rebels to fight back. They never met again — until now.' },
  { style: 'whisper', text: 'They are inseparable friends. Separated by the dead. Reunited by the same survival.' },
];

const mpPoliceOpening = {
  chapter: 'PROLOGUE — MULTIPLAYER',
  title: 'BROTHERS OF THE BLOCK — POLICE',
  slides: [
    ...mpBackstory,
    { text: 'Officer Marco Ferri holds the plaza checkpoint alone, waiting for a sign of anyone from his old block.' },
    { style: 'quote', speaker: 'MARCO', text: '"Whatever walks these streets… after all this time I\'d know his footsteps anywhere."' },
  ],
};

const mpRebelOpening = {
  chapter: 'PROLOGUE — MULTIPLAYER',
  title: 'BROTHERS OF THE BLOCK — REBEL',
  slides: [
    ...mpBackstory,
    { text: 'Nico Varga crosses the plaza rooftops, chasing a badge-shaped signal he hasn\'t seen since the night their world broke.' },
    { style: 'quote', speaker: 'NICO', text: '"Marco. If you\'re still alive out there, I\'m not leaving you in this city alone."' },
  ],
};

const mpPoliceMissions = [
  {
    id: 'mp1',
    title: 'Brothers of the Block',
    brief: 'The plaza is where you were supposed to meet. Clear the infected out of the old neighborhood, gather supplies and hold out until the streets go quiet.',
    location: 'plaza',
    hour: 19.5,
    start: D('plaza', -16, 16),
    objectives: [
      reach('Secure the old plaza meeting point', D('plaza', 0, 0), 12),
      kill('Kill infected around the plaza', 9, ['zombie']),
      collect('Scavenge shared supplies', 'ammo', 4, D('residential', 0, 0), 28),
      survive('Survive the neighborhood swarm', 35),
    ],
    spawns: [
      ['zombie', 6, D('plaza', 0, 0)],
      ['zombie', 4, D('residential', 0, 0)],
    ],
    pool: ['zombie'],
    reward: ['ammo', 'medkit', 'water'],
    cutscene: {
      chapter: 'MULTIPLAYER — POLIZIOTTO · MISSION 1',
      title: 'BROTHERS OF THE BLOCK',
      slides: [
        { text: 'The old apartment block still has the names of every kid who grew up there carved beside the plaza fountain.' },
        { style: 'quote', speaker: 'MARCO', text: '"I\'m at the plaza. If you can hear this, Nico — come find me. Bring ammo."' },
      ],
    },
    outro: {
      chapter: 'AFTER MISSION 1',
      title: 'TWO FRIENDS, ONE CITY',
      slides: [
        { text: 'The plaza goes quiet. Two silhouettes step out of the smoke — a badge and a rebel scarf, side by side.' },
        { style: 'quote', speaker: 'NICO', text: '"You got slow, officer."' },
        { style: 'quote', speaker: 'MARCO', text: '"You got louder, rebel. Clear the block with me — we have a city to take back."' },
      ],
    },
  },
  {
    id: 'mp2',
    title: 'Precinct Under Siege',
    brief: 'The precinct is the only shelter left on your street. Hold its entrance together, save the medkits and break the infected siege.',
    location: 'precinct',
    hour: 21.0,
    start: D('precinct', 0, -22),
    objectives: [
      reach('Get back to Precinct 12', D('precinct', 0, 0), 12),
      interact('Start the precinct alarm', D('precinct', -4, 2)),
      defend('Defend Precinct 12', 45, D('precinct', 0, 0), 22),
      kill('Kill the infected siegebreakers', 10, ['zombie', 'runner']),
      collect('Secure precinct medical kits', 'medkit', 3, D('precinct', 10, 8), 24),
    ],
    spawns: [
      ['zombie', 6, D('precinct', 6, 6)],
      ['runner', 4, D('precinct', -10, 8)],
    ],
    pool: ['zombie', 'runner'],
    reward: ['medkit', 'ammo', 'energy'],
    cutscene: {
      chapter: 'MULTIPLAYER — POLIZIOTTO · MISSION 2',
      title: 'PRECINCT UNDER SIEGE',
      slides: [
        { text: 'Precinct 12 was Marco\'s single point of hope. Tonight it\'s the safest place in the district — if the two of you can keep it.' },
        { style: 'quote', speaker: 'NICO', text: '"Never thought I\'d fight to defend a cop station. Feels right if you\'re standing next to me."' },
      ],
    },
    outro: {
      chapter: 'AFTER MISSION 2',
      title: 'TWO SIDES OF THE SAME FIGHT',
      slides: [
        { text: 'The siege breaks. Inside, Marco finds an old photograph on the precinct noticeboard: two kids on a plaza bench.' },
        { style: 'quote', speaker: 'MARCO', text: '"That\'s us. Under the fountain."' },
        { text: 'The radio crackles: St. Mercy Hospital is calling for help, and the monsters are getting stronger with every hour of darkness.' },
      ],
    },
  },
  {
    id: 'mp3',
    title: 'St. Mercy Rescue',
    brief: 'Survivors are trapped inside St. Mercy Hospital. Rescue them, secure medical supplies and hold the lower wing from the horde.',
    location: 'hospital',
    hour: 0.5,
    start: D('hospital', -24, 0),
    objectives: [
      reach('Enter St. Mercy Hospital', D('hospital', 0, 0), 12),
      rescue('Rescue trapped survivors', 3, D('hospital', 0, 4), 26),
      defend('Defend the hospital lower wing', 45, D('hospital', -24, 0), 20),
      collect('Collect medical supplies', 'medkit', 3, D('hospital', 8, 0), 22),
    ],
    spawns: [
      ['zombie', 6, D('hospital', 0, 0)],
      ['runner', 5, D('hospital', 14, -6)],
    ],
    pool: ['zombie', 'runner'],
    reward: ['medkit', 'bandage', 'water'],
    cutscene: {
      chapter: 'MULTIPLAYER — POLIZIOTTO · MISSION 3',
      title: 'ST. MERCY RESCUE',
      slides: [
        { text: 'St. Mercy Hospital\'s emergency lights paint the corridors red. The lower wing is full of survivors, and the doors won\'t hold long.' },
        { style: 'quote', speaker: 'MARCO', text: '"I take the stairs, you take the wards. Nobody gets left behind tonight."' },
      ],
    },
    outro: {
      chapter: 'AFTER MISSION 3',
      title: 'THE LAB BELOW',
      slides: [
        { text: 'The rescued survivors talk of lights under the harbor warehouses and monsters that only come out after dark.' },
        { style: 'quote', speaker: 'NICO', text: '"Then we take the docks before sunset. Together."' },
      ],
    },
  },
  {
    id: 'mp4',
    title: 'Docks Injection',
    brief: 'The harbor warehouses feed the outbreak. Recover fuel, destroy the monsters nesting there and cut the infected supply line for good.',
    location: 'docks',
    hour: 18.2,
    start: D('docks', 22, 12),
    objectives: [
      reach('Reach the harbor docks', D('docks', 0, 0), 13),
      collect('Recover fuel canisters', 'fuel', 4, D('docks', 0, 0), 30),
      kill('Destroy the dock monsters', 2, ['monster']),
      kill('Clear the dockside horde', 10, ['zombie', 'runner']),
      escape('Fall back to the north gate', D('northgate', 0, 0), 12),
    ],
    spawns: [
      ['monster', 2, D('docks', 0, 0)],
      ['zombie', 6, D('docks', -8, -8)],
      ['runner', 5, D('northgate', 6, 0)],
    ],
    pool: ['zombie', 'runner'],
    reward: ['rifle', 'ammo', 'medkit'],
    cutscene: {
      chapter: 'MULTIPLAYER — POLIZIOTTO · MISSION 4',
      title: 'DOCKS INJECTION',
      slides: [
        { text: 'Night is falling over the harbor. The cranes stand like gallows in the fog.' },
        { style: 'quote', speaker: 'NICO', text: '"Fuel, monsters, and a way out. Standard rebel Tuesday. Stay close, Marco."' },
      ],
    },
    outro: {
      chapter: 'AFTER MISSION 4',
      title: 'ONE LAST STAND',
      slides: [
        { text: 'The monsters burn. The supply line is cut — and the city\'s remaining infected are coming for the only voice still broadcasting hope.' },
        { style: 'quote', speaker: 'MARCO', text: '"The plaza tower. If we hold it, the whole city hears us. Both sides of it."' },
      ],
    },
  },
  {
    id: 'mp5',
    title: 'Twin Reckoning',
    brief: 'The last horde marches on the plaza tower. Defend it together and destroy the Alpha leading them — then escape into the new dawn.',
    location: 'plaza',
    hour: 23.3,
    start: D('plaza', -16, 16),
    objectives: [
      reach('Reach the plaza tower', D('plaza', 0, 0), 12),
      defend('Defend the plaza tower', 55, D('plaza', 0, 0), 24),
      kill('Destroy the Alpha monster', 1, ['boss']),
      escape('Escape to the east gate at dawn', D('gate', 0, 0), 12),
    ],
    spawns: [
      ['zombie', 8, D('plaza', 6, 6)],
      ['runner', 6, D('plaza', -8, -6)],
      ['boss', 1, D('gate', -8, -6)],
    ],
    pool: ['zombie', 'runner', 'zombie'],
    reward: ['medkit', 'energy', 'ammo'],
    cutscene: {
      chapter: 'MULTIPLAYER — POLIZIOTTO · MISSION 5 (FINAL)',
      title: 'TWIN RECKONING',
      slides: [
        { text: 'The plaza is the heart of Monster City. Everything you lost started here — and so does everything you\'re about to save.' },
        { style: 'quote', speaker: 'MARCO', text: '"Whatever comes through that street, we hold. You and me. Like always."' },
        { style: 'whisper', text: 'The ground shakes. The Alpha is coming.' },
      ],
    },
    outro: {
      chapter: 'ENDING — TWO SURVIVORS, ONE DAWN',
      title: 'BROTHERS OF THE BLOCK',
      slides: [
        { text: 'The Alpha falls at the foot of the plaza tower. The horde scatters into the rising sun.' },
        { style: 'quote', speaker: 'NICO', text: '"We survived the night, officer. What now?"' },
        { style: 'quote', speaker: 'MARCO', text: '"Now we take the city back. One street at a time."' },
        { text: 'Two friends, separated once by the dead, walk out of the plaza together.' },
      ],
    },
  },
];

const mpRebelMissions = [
  {
    id: 'mr1',
    title: 'The Reunion',
    brief: 'A badge-shaped signal is calling from the plaza. Cross the old neighborhood, clear the infected and find the friend you lost in the outbreak.',
    location: 'plaza',
    hour: 19.8,
    start: D('plaza', 16, -16),
    objectives: [
      reach('Cross the plaza to the signal', D('plaza', 0, 0), 12),
      kill('Kill infected blocking the plaza', 9, ['zombie']),
      collect('Scavenge rebel supplies', 'fuel', 3, D('residential', 0, 0), 28),
      survive('Survive the neighborhood swarm', 35),
    ],
    spawns: [
      ['zombie', 6, D('plaza', 0, 0)],
      ['zombie', 4, D('residential', 0, 0)],
    ],
    pool: ['zombie'],
    reward: ['bandage', 'ammo', 'water'],
    cutscene: {
      chapter: 'MULTIPLAYER — RIBELLE · MISSION 1',
      title: 'THE REUNION',
      slides: [
        { text: 'An old police beacon blinks from the plaza radio post. Nico stops breathing for a second.' },
        { style: 'quote', speaker: 'NICO', text: '"Marco? After all these years? Hold on. I\'m coming."' },
      ],
    },
    outro: {
      chapter: 'AFTER MISSION 1',
      title: 'TWO FRIENDS, ONE CITY',
      slides: [
        { text: 'The plaza goes quiet. A police officer lowers his baton; a rebel lowers his machete. Then they both laugh.' },
        { style: 'quote', speaker: 'MARCO', text: '"You\'re still alive. Good. I could use a rebel who knows these streets."' },
        { style: 'quote', speaker: 'NICO', text: '"And I could use a cop who can shoot. Let\'s take this city back."' },
      ],
    },
  },
  {
    id: 'mr2',
    title: 'Shops of the Dead',
    brief: 'Market Row still hides medicine, food and a working relay. Scavenge the shops, hack the relay and clear the runners with your brother-in-arms.',
    location: 'market',
    hour: 21.0,
    start: D('market', -22, 4),
    objectives: [
      reach('Reach Market Row', D('market', 0, 0), 12),
      collect('Collect shop supplies', 'canned', 4, D('market', 0, 0), 30),
      interact('Hack the Market Row relay', D('market', 18, -8)),
      kill('Clear the runner pack', 10, ['zombie', 'runner']),
    ],
    spawns: [
      ['zombie', 6, D('market', 0, -6)],
      ['runner', 5, D('market', -8, 8)],
    ],
    pool: ['zombie', 'runner'],
    reward: ['medkit', 'ammo', 'energy'],
    cutscene: {
      chapter: 'MULTIPLAYER — RIBELLE · MISSION 2',
      title: 'SHOPS OF THE DEAD',
      slides: [
        { text: 'Market Row is where the old world shopped. Now the shutters are down and the aisles breathe.' },
        { style: 'quote', speaker: 'NICO', text: '"I know a back way through the pharmacy. Follow me — and watch the roofs."' },
      ],
    },
    outro: {
      chapter: 'AFTER MISSION 2',
      title: 'A CAMP IS A FAMILY',
      slides: [
        { text: 'The relay spits out the location of the rebel camp — and a warning about the harbor warehouses.' },
        { style: 'quote', speaker: 'MARCO', text: '"Your people took the docks, my people took the precinct. Now we take back the city — together."' },
      ],
    },
  },
  {
    id: 'mr3',
    title: 'Docks Breakout',
    brief: 'Rebel prisoners are locked in the harbor warehouses. Cut them loose, gather fuel and fight your way out with the Stalker closing in.',
    location: 'docks',
    hour: 0.2,
    start: D('docks', 20, 14),
    objectives: [
      reach('Reach the harbor warehouses', D('docks', 0, 0), 13),
      rescue('Free the rebel prisoners', 3, D('docks', 0, -6), 26),
      collect('Recover fuel canisters', 'fuel', 4, D('docks', 6, 4), 28),
      kill('Break the dockside horde', 10, ['zombie', 'runner']),
      escape('Escape to the south gate', D('gate', 0, 0), 12),
    ],
    spawns: [
      ['zombie', 7, D('docks', -4, -4)],
      ['runner', 5, D('docks', 10, 6)],
      ['monster', 1, D('gate', 0, 0)],
    ],
    pool: ['zombie', 'runner'],
    reward: ['machete', 'medkit', 'ammo'],
    cutscene: {
      chapter: 'MULTIPLAYER — RIBELLE · MISSION 3',
      title: 'DOCKS BREAKOUT',
      slides: [
        { text: 'The harbor is black water and rusted doors. Behind one of them, rebels are waiting for someone to come.' },
        { style: 'quote', speaker: 'NICO', text: '"Three of ours are inside. We get them out, or we don\'t leave at all."' },
      ],
    },
    outro: {
      chapter: 'AFTER MISSION 3',
      title: 'THE MONSTER IN THE WATER',
      slides: [
        { text: 'The prisoners are out. Behind them, something enormous drags itself out of the harbor and disappears into the dark.' },
        { style: 'quote', speaker: 'MARCO', text: '"It\'s getting smarter. It stayed at nightfall, not before."' },
        { style: 'quote', speaker: 'NICO', text: '"Then we hit St. Mercy while we still have some daylight."' },
      ],
    },
  },
  {
    id: 'mr4',
    title: 'Hospital Blackout',
    brief: 'St. Mercy still powers the Authority\'s containment systems. Cut the vents, fight the lab monsters and recover the medical cache.',
    location: 'hospital',
    hour: 17.8,
    start: D('hospital', -26, 0),
    objectives: [
      reach('Infiltrate St. Mercy', D('hospital', 0, 0), 12),
      interact('Shut down containment vent A', D('hospital', 16, 10)),
      interact('Shut down containment vent B', D('hospital', -12, -14)),
      kill('Destroy the escaped lab monsters', 2, ['monster']),
      collect('Collect the medical cache', 'medkit', 3, D('hospital', 0, 8), 24),
    ],
    spawns: [
      ['monster', 2, D('hospital', 0, 0)],
      ['runner', 6, D('hospital', 12, -8)],
    ],
    pool: ['runner', 'zombie'],
    reward: ['shotgun', 'ammo', 'bandage'],
    cutscene: {
      chapter: 'MULTIPLAYER — RIBELLE · MISSION 4',
      title: 'HOSPITAL BLACKOUT',
      slides: [
        { text: 'The hospital basement hums with machinery the Authority left running. Two vents lead down into the dark.' },
        { style: 'quote', speaker: 'MARCO', text: '"I\'ve got the corridor. You cut the vents. Whatever comes through that door, we put it down together."' },
      ],
    },
    outro: {
      chapter: 'AFTER MISSION 4',
      title: 'THE LAST NIGHT',
      slides: [
        { text: 'The vents shut down. The lights of St. Mercy go dark, and the city skyline becomes a silhouette of monsters.' },
        { style: 'quote', speaker: 'NICO', text: '"The plaza tower is the last broadcast. If we light it up, the whole city hears the truth."' },
        { style: 'quote', speaker: 'MARCO', text: '"Then let\'s give them something worth hearing."' },
      ],
    },
  },
  {
    id: 'mr5',
    title: 'City of the Free',
    brief: 'Hold the plaza tower against the final horde and destroy the Stalker Alpha. Broadcast the signal of freedom and walk out together.',
    location: 'plaza',
    hour: 22.9,
    start: D('plaza', 16, -16),
    objectives: [
      reach('Reach the plaza tower', D('plaza', 0, 0), 12),
      defend('Defend the plaza tower', 55, D('plaza', 0, 0), 24),
      kill('Destroy the Stalker Alpha', 1, ['boss']),
      escape('Escape to the east gate at dawn', D('gate', 0, 0), 12),
    ],
    spawns: [
      ['zombie', 8, D('plaza', 6, 6)],
      ['runner', 6, D('plaza', -8, -6)],
      ['boss', 1, D('gate', -8, -6)],
    ],
    pool: ['zombie', 'runner', 'zombie'],
    reward: ['medkit', 'energy', 'ammo'],
    cutscene: {
      chapter: 'MULTIPLAYER — RIBELLE · MISSION 5 (FINAL)',
      title: 'CITY OF THE FREE',
      slides: [
        { text: 'The plaza tower is lit and waiting. Every infected left in the district knows it.' },
        { style: 'quote', speaker: 'NICO', text: '"The night the outbreak came, I lost my family. Tonight I\'ve got my brother back. I\'m not losing anything else."' },
        { style: 'quote', speaker: 'MARCO', text: '"Then don\'t. Into the light, Nico."' },
      ],
    },
    outro: {
      chapter: 'ENDING — THE CITY ANSWERS',
      title: 'CITY OF THE FREE',
      slides: [
        { text: 'The Stalker Alpha collapses on the plaza steps. The broadcast of freedom reaches every corner of Monster City.' },
        { text: 'From the east gate, Marco and Nico watch the sun rise over the districts they plan to reclaim.' },
        { style: 'quote', speaker: 'NICO', text: '"Where do we start?"' },
        { style: 'quote', speaker: 'MARCO', text: '"At home. One street at a time."' },
      ],
    },
  },
];

/* ------------------------------------------------------------------ */

export const CAMPAIGNS = {
  'solo:police': {
    key: 'solo:police',
    mode: 'solo',
    char: 'police',
    campaignKey: 'police',
    title: 'POLIZIOTTO',
    subtitle: 'Solo campaign — The Last Shift',
    hero: 'Officer Marco Ferri',
    story: 'Raised by his grandmother Rosa after his parents died when he was two months old, Marco became a police officer to protect his city — now overrun by zombies and monsters.',
    opening: policeOpening,
    missions: policeMissions,
  },
  'solo:rebel': {
    key: 'solo:rebel',
    mode: 'solo',
    char: 'rebel',
    campaignKey: 'rebel',
    title: 'RIBELLE',
    subtitle: 'Solo campaign — Child of the Riot',
    hero: 'Nico Varga',
    story: 'Born into a rebel family, Nico was raised on the streets by his father Tomas and mother Vera. Now he must survive, explore Monster City and fight for the free districts.',
    opening: rebelOpening,
    missions: rebelMissions,
  },
  'mp:police': {
    key: 'mp:police',
    mode: 'mp',
    char: 'police',
    campaignKey: 'police',
    title: 'POLIZIOTTO',
    subtitle: 'Two-player co-op — Brothers of the Block',
    hero: 'Officer Marco Ferri + Nico',
    story: 'Childhood friends separated when the outbreak tore their families apart. Play as the police officer and reunite with your rebel friend to survive Monster City together.',
    opening: mpPoliceOpening,
    missions: mpPoliceMissions,
  },
  'mp:rebel': {
    key: 'mp:rebel',
    mode: 'mp',
    char: 'rebel',
    campaignKey: 'rebel',
    title: 'RIBELLE',
    subtitle: 'Two-player co-op — Brothers of the Block',
    hero: 'Nico Varga + Marco',
    story: 'Childhood friends separated when the outbreak tore their families apart. Play as the rebel and reunite with your police-officer friend to survive Monster City together.',
    opening: mpRebelOpening,
    missions: mpRebelMissions,
  },
};

export function getCampaign(mode, char) {
  return CAMPAIGNS[`${mode}:${char}`] || CAMPAIGNS[`solo:${char}`] || CAMPAIGNS['solo:police'];
}

/** Human-readable reward text list. */
export function rewardText(list = []) {
  return list.join(' · ');
}
