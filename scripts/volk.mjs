import { Library } from "./library.mjs";
import { loadContent, TEMPLATES, ABILITIES, rollAge, rollPersona, biographyHTML } from "./content.mjs";
import { nameSetsFor, generateName, NAME_SETS } from "./names.mjs";
import { MODULE_ID, t, pick, pickWeighted, randInt, abilityMod, ensureFolder } from "./util.mjs";
import { pickTokenArt, tokenTextureData, volkFallbackKeys } from "./tokens.mjs";

/** The language each name set speaks besides Common. */
const SPECIES_LANGUAGE = {
  dwarf: "dwarvish", elf: "elvish", halfling: "halfling", gnome: "gnomish", dragonborn: "draconic",
  tiefling: "infernal", orc: "orc", goliath: "giant", aasimar: "celestial"
};
const SMALL = new Set(["halfling", "gnome"]);
const SPECIES_WEIGHT = { human: 6, dwarf: 2, elf: 2, halfling: 2, orc: 1, gnome: 1 };

/** The occupation that should appear first when a scene is populated. */
const SCENE_ANCHOR = { tavern: "innkeeper", temple: "priest", manor: "noble", harbor: "captain" };

/** Ammunition needed by ranged weapons. */
const AMMO_FOR = {
  shortbow: "arrow", longbow: "arrow", lightcrossbow: "crossbowBolt", heavycrossbow: "crossbowBolt",
  handcrossbow: "crossbowBolt", sling: "slingBullet"
};

/**
 * The species options available to the generator: compendium species when available,
 * built-in name sets otherwise.
 */
export async function speciesOptions() {
  const lib = await Library.get();
  if ( lib.species.length ) return lib.species.map(s => ({
    value: s.uuid, label: s.name, nameSets: nameSetsFor(s.identifier, s.name), img: s.img
  }));
  return NAME_SETS.map(id => ({ value: `builtin:${id}`, label: t(`Species.${id}`), nameSets: [id] }));
}

/** Turn a list of gear keys into embedded item data. */
export async function gearItems(lib, keys, { equip = true } = {}) {
  const items = [];
  const wanted = [...keys];
  for ( const key of keys ) if ( AMMO_FOR[key] ) wanted.push(AMMO_FOR[key]);
  for ( const key of wanted ) {
    const uuid = await lib.findGear(key);
    if ( !uuid ) continue;
    const doc = await fromUuid(uuid);
    if ( !doc ) continue;
    const data = game.items.fromCompendium(doc);
    data._id = foundry.utils.randomID();
    if ( equip && ("equipped" in (data.system ?? {})) ) data.system.equipped = true;
    if ( Object.values(AMMO_FOR).includes(key) ) data.system.quantity = 20;
    items.push(data);
  }
  return items;
}

/**
 * Create one or more everyday NPCs.
 * @param {object} options
 * @param {number} [options.count=1]
 * @param {string} [options.scene="any"]        Scene key from the content file.
 * @param {string} [options.occupation="random"] Occupation id or "random".
 * @param {string} [options.species="random"]    Species option value or "random".
 * @param {string} [options.gender="random"]     "m", "f" or "random".
 * @param {number} [options.disposition]         Token disposition.
 * @returns {Promise<Actor[]>}
 */
export async function createVolk(options = {}) {
  const { count = 1, scene = "any", occupation = "random", species = "random", gender = "random" } = options;
  const disposition = options.disposition ?? CONST.TOKEN_DISPOSITIONS.NEUTRAL;
  const lib = await Library.get();
  const content = await loadContent();
  const speciesList = await speciesOptions();

  const occupations = content.occupations.filter(o => (scene === "any") || o.scenes.includes(scene));
  const usedUnique = new Set();

  const rootName = game.settings.get(MODULE_ID, "folderName");
  const sceneLabel = content.scenes[scene] ?? t("Volk.Title");
  const folder = rootName ? await ensureFolder([rootName, t("Volk.Title"), sceneLabel]) : null;

  const actorsData = [];
  for ( let i = 0; i < Math.clamp(Number(count) || 1, 1, 100); i++ ) {
    // Occupation
    let occ;
    if ( occupation !== "random" ) occ = content.occupations.find(o => o.id === occupation);
    else if ( (i === 0) && SCENE_ANCHOR[scene] && (count > 1) ) occ = occupations.find(o => o.id === SCENE_ANCHOR[scene]);
    if ( !occ ) {
      const pool = occupations.filter(o => !(o.unique && usedUnique.has(o.id)));
      occ = pickWeighted(pool.length ? pool : content.occupations);
    }
    if ( occ.unique ) usedUnique.add(occ.id);

    // Species
    let sp = (species !== "random") ? speciesList.find(s => s.value === species) : null;
    sp ??= pickWeighted(speciesList, s => SPECIES_WEIGHT[s.nameSets[0]] ?? 1);
    const nameSet = sp.nameSets[0];

    const g = (gender === "m" || gender === "f") ? gender : pick(["m", "f"]);
    const { full: name } = await generateName(sp.nameSets, g);
    const role = g === "f" ? occ.f : occ.m;
    const age = rollAge(nameSet, content.ageLabels);
    const persona = rollPersona(content);

    actorsData.push(await buildVolkData({
      lib, name, role, occ, sp, nameSet, g, age, persona, content, disposition, folder
    }));
  }

  const actors = await Actor.implementation.createDocuments(actorsData);
  ui.notifications.info(t("Notify.VolkCreated", { count: actors.length }));
  return actors;
}

async function buildVolkData({ lib, name, role, occ, sp, nameSet, g, age, persona, content, disposition, folder }) {
  const template = TEMPLATES[occ.template] ?? TEMPLATES.commoner;

  // Small random variation keeps a crowd of commoners from being identical.
  const abilities = {};
  ABILITIES.forEach((abl, idx) => {
    abilities[abl] = { value: Math.clamp(template.abilities[idx] + randInt(-1, 1), 3, 20) };
  });
  const conMod = abilityMod(abilities.con.value);
  const hpMax = Math.max(1, Math.floor(template.hd * 4.5) + (conMod * template.hd));
  const formula = `${template.hd}d8${conMod ? ` ${conMod > 0 ? "+" : "-"} ${Math.abs(conMod * template.hd)}` : ""}`;

  const skills = {};
  for ( const s of occ.skills ?? [] ) skills[s] = { value: 1 };

  const languages = ["common"];
  if ( SPECIES_LANGUAGE[nameSet] ) languages.push(SPECIES_LANGUAGE[nameSet]);

  const items = await gearItems(lib, occ.gear ?? []);
  const biography = biographyHTML({
    name, role, speciesName: sp.label, age, persona, pronoun: content.pronouns?.[g] ?? ""
  });
  const art = await pickTokenArt({
    kind: "volk", key: occ.id, gender: g, species: nameSet, fallbackKeys: volkFallbackKeys(occ.id)
  });

  return {
    name,
    type: "npc",
    img: art.src,
    folder: folder?.id ?? null,
    system: {
      abilities,
      attributes: { hp: { value: hpMax, max: hpMax, formula } },
      details: {
        cr: template.cr,
        type: { value: "humanoid", subtype: sp.label },
        biography: { value: biography }
      },
      traits: { size: SMALL.has(nameSet) ? "sm" : "med", languages: { value: languages } },
      skills
    },
    items,
    prototypeToken: {
      name,
      disposition,
      actorLink: false,
      displayName: CONST.TOKEN_DISPLAY_MODES.HOVER,
      ...tokenTextureData(art)
    },
    flags: { [MODULE_ID]: { kind: "volk", occupation: occ.id, role } }
  };
}
