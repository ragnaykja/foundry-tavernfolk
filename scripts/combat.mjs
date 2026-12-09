import { Library } from "./library.mjs";
import { HeadlessAdvancer } from "./advancer.mjs";
import { gearItems } from "./volk.mjs";
import { loadContent, rollAge, rollPersona, biographyHTML, ABILITIES } from "./content.mjs";
import { nameSetsFor, generateName } from "./names.mjs";
import { pickTokenArt, tokenTextureData } from "./tokens.mjs";
import {
  MODULE_ID, t, pick, pickMany, randInt, roll4d6DropLowest, abilityMod, ensureFolder
} from "./util.mjs";

const STANDARD_ARRAY = [15, 14, 13, 12, 10, 8];

/** Armor upgrades by level for each armor weight. */
const ARMOR = {
  heavy: lvl => (lvl >= 9 ? "plate" : lvl >= 5 ? "splint" : "chainmail"),
  medium: lvl => (lvl >= 9 ? "halfplate" : lvl >= 5 ? "breastplate" : "chainshirt"),
  light: lvl => (lvl >= 5 ? "studded" : "leather")
};

/**
 * How each class wants to be built. Keyed by the class identifier, which is the same in every language
 * and in both rules versions.
 */
const CLASS_PROFILES = {
  artificer: { abilities: ["int", "con", "dex", "wis", "str", "cha"], skills: ["arc", "inv", "his", "prc"],
    gear: lvl => ["lightcrossbow", "shield", ARMOR.medium(lvl)] },
  barbarian: { abilities: ["str", "con", "dex", "wis", "cha", "int"], skills: ["ath", "prc", "itm", "sur"],
    gear: () => ["greataxe", "handaxe", "handaxe"] },
  bard: { abilities: ["cha", "dex", "con", "wis", "int", "str"], skills: ["per", "prf", "dec", "ins", "acr"],
    gear: lvl => ["rapier", "dagger", ARMOR.light(lvl)] },
  cleric: { abilities: ["wis", "con", "str", "dex", "cha", "int"], skills: ["ins", "med", "rel", "per"],
    gear: lvl => ["mace", "shield", ARMOR.medium(lvl)] },
  druid: { abilities: ["wis", "con", "dex", "int", "cha", "str"], skills: ["nat", "prc", "med", "ani"],
    gear: () => ["quarterstaff", "sickle", "leather", "shield"] },
  fighter: { abilities: ["str", "con", "dex", "wis", "cha", "int"], skills: ["ath", "prc", "itm", "sur"],
    gear: lvl => ["longsword", "shield", ARMOR.heavy(lvl), "javelin"] },
  monk: { abilities: ["dex", "wis", "con", "str", "int", "cha"], skills: ["acr", "ste", "ath", "ins"],
    gear: () => ["spear", "dagger", "dart"] },
  paladin: { abilities: ["str", "cha", "con", "wis", "dex", "int"], skills: ["ath", "per", "itm", "ins"],
    gear: lvl => ["longsword", "shield", ARMOR.heavy(lvl), "javelin"] },
  ranger: { abilities: ["dex", "wis", "con", "str", "int", "cha"], skills: ["prc", "ste", "sur", "nat"],
    gear: lvl => ["longbow", "shortsword", "shortsword", ARMOR.light(lvl)] },
  rogue: { abilities: ["dex", "con", "int", "wis", "cha", "str"], skills: ["ste", "sle", "acr", "prc", "dec", "inv"],
    gear: lvl => ["rapier", "shortbow", "dagger", ARMOR.light(lvl)] },
  sorcerer: { abilities: ["cha", "con", "dex", "wis", "int", "str"], skills: ["arc", "per", "dec", "ins"],
    gear: () => ["quarterstaff", "dagger"] },
  warlock: { abilities: ["cha", "con", "dex", "wis", "int", "str"], skills: ["arc", "dec", "itm", "inv"],
    gear: () => ["dagger", "sickle", "leather"] },
  wizard: { abilities: ["int", "con", "dex", "wis", "cha", "str"], skills: ["arc", "his", "inv", "ins"],
    gear: () => ["quarterstaff", "dagger"] }
};

function profileFor(classEntry, classDoc) {
  const known = CLASS_PROFILES[classEntry.identifier];
  if ( known ) return known;
  // Unknown (homebrew / third-party) class: lead with its spellcasting ability or hit die heuristics.
  const sc = classDoc?.system?.spellcasting?.ability;
  const abilities = sc ? [sc, "con", "dex", "wis", "str", "int", "cha"] : ["str", "con", "dex", "wis", "cha", "int"];
  return { abilities: [...new Set(abilities)], skills: ["ath", "prc"], gear: lvl => ["dagger", ARMOR.light(lvl)] };
}

/** Roll or assign ability scores in the order of the class priorities. */
function rollAbilities(priority, method) {
  const values = method === "roll"
    ? Array.fromRange(6).map(() => roll4d6DropLowest()).sort((a, b) => b - a)
    : [...STANDARD_ARRAY];
  const abilities = {};
  priority.forEach((abl, i) => abilities[abl] = { value: values[i] ?? 10 });
  for ( const abl of ABILITIES ) abilities[abl] ??= { value: 10 };
  return abilities;
}

/** Turn a compendium UUID into embedded item data with a fresh id. */
async function itemDataFrom(uuid) {
  const doc = await fromUuid(uuid);
  if ( !doc ) return null;
  const data = game.items.fromCompendium(doc);
  data._id = foundry.utils.randomID();
  foundry.utils.setProperty(data, "flags.dnd5e.sourceId", uuid);
  return data;
}

/**
 * Create a fight-ready NPC with class, subclass, level, species, background, features, spells and gear.
 * @param {object} options
 * @param {string} [options.classUuid="random"]
 * @param {string} [options.subclassUuid="random"]  UUID, "random" or "none".
 * @param {number|string} [options.level=1]          Level or "random".
 * @param {string} [options.speciesUuid="random"]
 * @param {string} [options.backgroundUuid="random"] UUID, "random" or "none".
 * @param {string} [options.gender="random"]
 * @param {number} [options.disposition]
 * @param {number} [options.count=1]
 * @returns {Promise<Actor[]>}
 */
export async function createCombatants(options = {}) {
  const count = Math.clamp(Number(options.count) || 1, 1, 20);
  const created = [];
  for ( let i = 0; i < count; i++ ) {
    const actor = await createCombatant(options);
    if ( actor ) created.push(actor);
  }
  if ( created.length ) ui.notifications.info(t("Notify.CombatCreated", { count: created.length }));
  return created;
}

export async function createCombatant(options = {}) {
  const lib = await Library.get();
  const content = await loadContent();
  if ( !lib.classes.length ) {
    ui.notifications.error(t("Notify.NoClasses"));
    return null;
  }

  // --- Choices -------------------------------------------------------------------------------
  const classEntry = lib.classes.find(c => c.uuid === options.classUuid) ?? pick(lib.classes);
  const classDoc = await fromUuid(classEntry.uuid);
  const level = options.level === "random" || !options.level
    ? randInt(1, 10) : Math.clamp(Number(options.level), 1, 20);

  let subclassEntry = null;
  if ( options.subclassUuid && !["random", "none"].includes(options.subclassUuid) ) {
    subclassEntry = lib.byUuid.get(options.subclassUuid) ?? null;
  } else if ( options.subclassUuid !== "none" ) {
    subclassEntry = pick(lib.subclassesFor(classEntry.identifier)) ?? null;
  }

  const speciesEntry = lib.species.find(s => s.uuid === options.speciesUuid) ?? pick(lib.species) ?? null;
  let backgroundEntry = null;
  if ( options.backgroundUuid !== "none" ) {
    backgroundEntry = lib.backgrounds.find(b => b.uuid === options.backgroundUuid) ?? pick(lib.backgrounds) ?? null;
  }

  const gender = ["m", "f"].includes(options.gender) ? options.gender : pick(["m", "f"]);
  const nameSets = nameSetsFor(speciesEntry?.identifier, speciesEntry?.name);
  const { full: name } = await generateName(nameSets, gender);
  const profile = profileFor(classEntry, classDoc);
  const abilities = rollAbilities(profile.abilities, game.settings.get(MODULE_ID, "abilityMethod"));
  const disposition = options.disposition ?? CONST.TOKEN_DISPOSITIONS.HOSTILE;
  const art = await pickTokenArt({
    kind: "kampf", key: classEntry.identifier, gender, species: nameSets[0], fallbackImg: classDoc?.img
  });

  // --- Build the actor in memory ---------------------------------------------------------------
  const actor = new Actor.implementation({
    _id: foundry.utils.randomID(),
    name,
    type: "character",
    img: art.src,
    system: { abilities },
    prototypeToken: {
      name,
      disposition,
      actorLink: false,
      displayName: CONST.TOKEN_DISPLAY_MODES.HOVER,
      ...tokenTextureData(art)
    }
  });

  if ( speciesEntry ) {
    const data = await itemDataFrom(speciesEntry.uuid);
    if ( data ) {
      actor.updateSource({ items: [data] });
      actor.updateSource({ "system.details.race": data._id });
    }
  }
  if ( backgroundEntry ) {
    const data = await itemDataFrom(backgroundEntry.uuid);
    if ( data ) {
      actor.updateSource({ items: [data] });
      actor.updateSource({ "system.details.background": data._id });
    }
  }

  const classData = await itemDataFrom(classEntry.uuid);
  if ( !classData ) throw new Error(`Class ${classEntry.uuid} could not be loaded.`);
  classData.system.levels = 1;
  actor.updateSource({ items: [classData] });
  actor.updateSource({ "system.details.originalClass": classData._id });
  actor.reset();

  const advancer = new HeadlessAdvancer(actor, {
    library: lib,
    abilityPriority: profile.abilities,
    skillPriority: profile.skills,
    subclassUuid: subclassEntry?.uuid ?? null,
    hpMode: game.settings.get(MODULE_ID, "hpMode")
  });
  await advancer.run(classData._id, level);

  // Classes without a Subclass advancement (older/third-party content): add the subclass directly.
  const classItem = actor.items.get(classData._id);
  if ( subclassEntry && !classItem.subclass && (level >= 3) ) {
    const data = await itemDataFrom(subclassEntry.uuid);
    if ( data ) {
      data.system.classIdentifier = classEntry.identifier;
      actor.updateSource({ items: [data] });
      await advancer.catchUp(level);
    }
  }

  // --- Spells, equipment, finishing touches -------------------------------------------------------
  const spellCount = await addSpells(actor, lib, actor.items.get(classData._id), profile);
  const gear = await gearItems(lib, profile.gear(level));
  if ( gear.length ) actor.updateSource({ items: gear });

  const sc = actor.items.get(classData._id)?.spellcasting;
  if ( sc?.ability && (sc.progression !== "none") ) actor.updateSource({ "system.attributes.spellcasting": sc.ability });
  actor.updateSource({ "system.currency.gp": randInt(2, 10) * level });
  actor.reset();
  actor.updateSource({ "system.attributes.hp.value": actor.system.attributes.hp.max ?? 1 });

  const age = rollAge(nameSets[0], content.ageLabels);
  const persona = rollPersona(content);
  const subclassItem = actor.items.get(classData._id)?.subclass;
  const role = [classDoc?.name, subclassItem?.name].filter(Boolean).join(" / ");
  const extra = [[t("Bio.ClassLevel"), `${role} ${level}`]];
  if ( spellCount ) extra.push([t("Bio.Spells"), String(spellCount)]);
  if ( advancer.log.length ) extra.push([t("Bio.Warnings"), advancer.log.join(" | ")]);
  actor.updateSource({
    "system.details.biography.value": biographyHTML({
      name, role: `${role} ${level}`, speciesName: speciesEntry?.name, age, persona,
      pronoun: content.pronouns?.[gender] ?? "", extra
    }),
    [`flags.${MODULE_ID}`]: { kind: "combat", class: classEntry.identifier, level, role: `${role} ${level}` }
  });

  const rootName = game.settings.get(MODULE_ID, "folderName");
  const folder = rootName ? await ensureFolder([rootName, t("Combat.Title")]) : null;
  const data = actor.toObject();
  data.folder = folder?.id ?? null;

  const created = await Actor.implementation.create(data, { keepId: true });
  // dnd5e forces player-character token defaults on new characters; restore NPC-style token settings.
  await created?.update({
    prototypeToken: { actorLink: false, disposition, sight: { enabled: false }, ...tokenTextureData(art) }
  });
  if ( advancer.log.length ) console.warn(`${MODULE_ID} | ${name}:`, advancer.log);
  return created;
}

/**
 * Add a sensible set of cantrips and prepared spells from the class spell list.
 * @returns {Promise<number>} Number of spells added.
 */
async function addSpells(actor, lib, classItem, profile) {
  if ( !classItem ) return 0;
  const sc = classItem.spellcasting;
  if ( !sc || (sc.progression === "none") || !sc.progression ) return 0;

  const classId = classItem.system.identifier;
  const subclass = classItem.subclass;
  const lists = [`class:${classId}`];
  if ( subclass ) lists.push(`subclass:${subclass.system.identifier}`);
  let pool = [...new Set(lists.flatMap(l => lib.spellListUuids(l)))];
  // Subclass casters such as Eldritch Knight / Arcane Trickster use the wizard list.
  if ( !pool.length && subclass ) pool = lib.spellListUuids("class:wizard");
  if ( !pool.length ) {
    console.warn(`${MODULE_ID} | No spell list found for ${classId}`);
    return 0;
  }

  // Highest spell level the character can cast.
  const spells = actor.system.spells ?? {};
  let maxLevel = 0;
  for ( let n = 9; n >= 1; n-- ) if ( (spells[`spell${n}`]?.max ?? 0) > 0 ) { maxLevel = n; break; }
  maxLevel = Math.max(maxLevel, spells.pact?.level ?? 0);

  const level = classItem.system.levels;
  const scale = { ...(classItem.scaleValues ?? {}), ...(subclass?.scaleValues ?? {}) };
  const scaleNumber = (pattern, exclude) => {
    const key = Object.keys(scale).find(k => pattern.test(k) && !exclude?.test(k));
    const v = key ? Number(scale[key]?.value ?? scale[key]) : NaN;
    return Number.isFinite(v) ? v : null;
  };

  const ability = sc.ability || profile.abilities[0];
  const mod = abilityMod(actor.system.abilities[ability]?.value ?? 10);
  const isFull = ["full", "pact", "artificer"].includes(sc.progression);
  const cantripCount = scaleNumber(/cantrip/i) ?? (isFull ? (level < 4 ? 2 : level < 10 ? 3 : 4) : 0);
  let preparedCount = Number(sc.preparation?.max) || scaleNumber(/(prepared|known)/i, /cantrip/i) || 0;
  if ( !preparedCount ) preparedCount = Math.max(1, mod + (isFull ? level : Math.floor(level / 2)));

  const owned = new Set(actor.items.map(i => i._stats?.compendiumSource ?? i.flags?.dnd5e?.sourceId));
  const ownedNames = new Set(actor.items.filter(i => i.type === "spell").map(i => i.name));
  const byLevel = new Map();
  for ( const uuid of pool ) {
    const entry = lib.spells.get(uuid);
    if ( !entry || owned.has(uuid) || ownedNames.has(entry.name) ) continue;
    const lvl = Number(entry.level ?? 0);
    if ( !byLevel.has(lvl) ) byLevel.set(lvl, []);
    byLevel.get(lvl).push(uuid);
  }

  const chosen = pickMany(byLevel.get(0) ?? [], cantripCount);
  if ( maxLevel > 0 ) {
    for ( let i = 0; i < preparedCount; i++ ) {
      // Cycle from the highest available spell level downward so the NPC has its best spells ready.
      let lvl = maxLevel - (i % maxLevel);
      let candidates = (byLevel.get(lvl) ?? []).filter(u => !chosen.includes(u));
      while ( !candidates.length && (lvl > 1) ) {
        lvl--;
        candidates = (byLevel.get(lvl) ?? []).filter(u => !chosen.includes(u));
      }
      if ( !candidates.length ) break;
      chosen.push(pick(candidates));
    }
  }

  const method = sc.progression === "pact" ? "pact" : "spell";
  const items = [];
  for ( const uuid of chosen ) {
    const data = await itemDataFrom(uuid);
    if ( !data ) continue;
    data.system.method = method;
    data.system.prepared = 1;
    data.system.sourceItem = `class:${classId}`;
    items.push(data);
  }
  if ( items.length ) actor.updateSource({ items });
  return items.length;
}
