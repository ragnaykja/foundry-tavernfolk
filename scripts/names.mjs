import { loadJSON, pick } from "./util.mjs";

export const NAME_SETS = [
  "human", "dwarf", "elf", "halfling", "gnome", "dragonborn", "tiefling", "orc", "goliath", "aasimar"
];

const cache = new Map();

async function loadSet(id) {
  if ( !cache.has(id) ) cache.set(id, loadJSON(`data/names/${id}.json`));
  return cache.get(id);
}

/**
 * Work out which name list(s) fit a species, using its identifier and (translated) name.
 * Mixed heritages draw from both parent lists.
 * @returns {string[]}
 */
export function nameSetsFor(identifier = "", name = "") {
  const s = `${identifier} ${name}`.toLowerCase();
  const has = (...words) => words.some(w => s.includes(w));
  if ( has("half-elf", "halbelf", "half elf") ) return ["elf", "human"];
  if ( has("half-orc", "halbork", "half orc") ) return ["orc", "human"];
  if ( has("halfling", "halbling") ) return ["halfling"];
  if ( has("dwarf", "zwerg", "duergar") ) return ["dwarf"];
  if ( has("drow", "eladrin", "elf", "elb", "shadar") ) return ["elf"];
  if ( has("gnom", "gnome") ) return ["gnome"];
  if ( has("dragonborn", "drachenbl") ) return ["dragonborn"];
  if ( has("tiefling") ) return ["tiefling"];
  if ( has("orc", "ork") ) return ["orc"];
  if ( has("goliath") ) return ["goliath"];
  if ( has("aasimar") ) return ["aasimar"];
  return ["human"];
}

/**
 * Generate a name for a species.
 * @param {string[]} sets    Name lists to draw from (see nameSetsFor).
 * @param {"m"|"f"} gender
 * @returns {Promise<{full: string, given: string}>}
 */
export async function generateName(sets, gender) {
  const givenSet = await loadSet(pick(sets));
  const familySet = await loadSet(pick(sets));
  const given = pick(gender === "f" ? givenSet.female : givenSet.male);
  const useFamily = Math.random() < (familySet.familyChance ?? 1);
  const family = useFamily ? pick(familySet.family) : "";
  const nickname = pick(familySet.nickname ?? givenSet.nickname ?? []) ?? "";
  let full = (useFamily ? familySet.format : "{given}")
    .replace("{given}", given)
    .replace("{family}", family)
    .replace("{nickname}", nickname);
  full = full.replace(/\s+/g, " ").replace(/„“/g, "").trim();
  return { full, given };
}
