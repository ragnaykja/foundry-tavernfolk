import { MODULE_ID } from "./util.mjs";

/**
 * Fields indexed from every selected Item compendium. All lookups are done through these
 * language-independent fields (identifiers, base items), so translated compendiums (e.g. Babele) work too.
 *
 * Only whole top-level system objects are requested: dnd5e already indexes "system.source", and asking the
 * server for a sub-path of an already indexed field ("system.source.rules") makes Foundry v14 fail the whole
 * index request.
 */
const INDEX_FIELDS = [
  "system.identifier",
  "system.classIdentifier",
  "system.source",
  "system.type",
  "system.rarity",
  "system.level",
  "system.spellcasting"
];

const RELEVANT_TYPES = new Set([
  "class", "subclass", "race", "background", "spell", "weapon", "equipment", "consumable"
]);

/** Map dnd5e pack rules flags ("legacy"/"modern") onto item source rules ("2014"/"2024"). */
function packRules(pack) {
  const v = pack.metadata.flags?.dnd5e?.rulesVersion;
  if ( v === "modern" ) return "2024";
  if ( v === "legacy" ) return "2014";
  return null;
}

/** The rules version items should match, or null for "no filter". */
export function activeRules() {
  const mode = game.settings.get(MODULE_ID, "rulesMode");
  if ( mode === "all" ) return null;
  if ( (mode === "2014") || (mode === "2024") ) return mode;
  const world = game.settings.get("dnd5e", "rulesVersion");
  return world === "legacy" ? "2014" : "2024";
}

/** All Item compendiums that could be used by the generator. */
export function candidatePacks() {
  return game.packs.filter(p => p.documentName === "Item");
}

/** IDs of the packs selected in the settings (all Item packs if nothing was chosen yet). */
export function selectedPackIds() {
  const stored = game.settings.get(MODULE_ID, "packs");
  const all = candidatePacks().map(p => p.collection);
  if ( !Array.isArray(stored?.selected) ) return all;
  return stored.selected.filter(id => all.includes(id));
}

/**
 * A cached view of all usable compendium content, filtered by the selected packs and the active rules.
 */
export class Library {
  static #instance = null;
  static #building = null;

  /** Get (and build if necessary) the library. */
  static async get() {
    if ( this.#instance ) return this.#instance;
    this.#building ??= (async () => {
      const lib = new Library();
      await lib.#build();
      this.#instance = lib;
      this.#building = null;
      return lib;
    })();
    return this.#building;
  }

  /** Invalidate the cache (settings changed, compendiums changed...). */
  static reset() {
    this.#instance = null;
  }

  rules = null;
  entries = [];
  byUuid = new Map();
  classes = [];
  subclasses = [];
  species = [];
  backgrounds = [];
  spells = new Map();
  gear = [];

  async #build() {
    this.rules = activeRules();
    const packs = selectedPackIds().map(id => game.packs.get(id)).filter(Boolean);

    // Content from premium/third-party packages wins over the system SRD when identifiers collide.
    packs.sort((a, b) => Number(a.metadata.packageName === "dnd5e") - Number(b.metadata.packageName === "dnd5e"));

    for ( const pack of packs ) {
      let index;
      try {
        index = await pack.getIndex({ fields: INDEX_FIELDS });
      } catch(err) {
        console.warn(`${MODULE_ID} | Could not index ${pack.collection}`, err);
        continue;
      }
      const fallbackRules = packRules(pack);
      for ( const e of index ) {
        if ( !RELEVANT_TYPES.has(e.type) ) continue;
        const sys = e.system ?? {};
        const rules = sys.source?.rules || fallbackRules || null;
        if ( this.rules && rules && (rules !== this.rules) ) continue;
        const entry = {
          uuid: e.uuid ?? `Compendium.${pack.collection}.Item.${e._id}`,
          name: e.name,
          img: e.img,
          type: e.type,
          pack: pack.collection,
          identifier: sys.identifier || e.name.slugify({ strict: true }),
          classIdentifier: sys.classIdentifier ?? null,
          rules,
          typeValue: sys.type?.value ?? null,
          subtype: sys.type?.subtype ?? null,
          baseItem: sys.type?.baseItem ?? null,
          rarity: sys.rarity ?? "",
          level: sys.level ?? null,
          progression: sys.spellcasting?.progression ?? null
        };
        this.entries.push(entry);
        this.byUuid.set(entry.uuid, entry);
      }
    }

    const dedupe = (list, keyFn) => {
      const seen = new Set();
      return list.filter(e => {
        const key = keyFn(e);
        if ( seen.has(key) ) return false;
        seen.add(key);
        return true;
      });
    };
    const byName = (a, b) => a.name.localeCompare(b.name, game.i18n.lang);

    this.classes = dedupe(this.entries.filter(e => e.type === "class"), e => e.identifier).sort(byName);
    this.subclasses = dedupe(this.entries.filter(e => e.type === "subclass"),
      e => `${e.classIdentifier}:${e.identifier}`).sort(byName);
    this.species = dedupe(this.entries.filter(e => e.type === "race"), e => e.identifier).sort(byName);
    this.backgrounds = dedupe(this.entries.filter(e => e.type === "background"), e => e.identifier).sort(byName);
    for ( const e of this.entries ) if ( e.type === "spell" ) this.spells.set(e.uuid, e);
    this.gear = this.entries.filter(e => ["weapon", "equipment", "consumable"].includes(e.type));
  }

  /** Subclasses belonging to a class identifier. */
  subclassesFor(classIdentifier) {
    return this.subclasses.filter(s => s.classIdentifier === classIdentifier);
  }

  /**
   * Find a mundane piece of equipment by its dnd5e base item key (e.g. "longsword", "chainmail", "shield")
   * or, for ammunition, by its subtype (e.g. "arrow").
   * @returns {Promise<string|null>} The UUID of the item.
   */
  async findGear(key) {
    // 1. The system's canonical item for this base item, if it is part of the selected content.
    const cfg = CONFIG.DND5E;
    const canonical = cfg.weaponIds?.[key] ?? cfg.armorIds?.[key] ?? cfg.shieldIds?.[key] ?? cfg.ammoIds?.[key] ?? null;
    if ( canonical && this.byUuid.has(canonical) ) return canonical;

    // 2. A non-magical item of that base type whose identifier names it ("longsword", "chain-mail", "arrows").
    //    Many magic items (Sun Blade, Staff of Fire...) share the base item, so the identifier is what counts.
    const norm = s => String(s ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
    const wanted = norm(key);
    const best = this.gear
      .filter(e => !e.rarity && ((e.baseItem === key)
        || ((e.type === "consumable") && (e.typeValue === "ammo") && (e.subtype === key))))
      .filter(e => norm(e.identifier).includes(wanted) || wanted.includes(norm(e.identifier)))
      .sort((a, b) => (norm(a.identifier) === wanted ? -1 : 0) - (norm(b.identifier) === wanted ? -1 : 0)
        || (a.identifier.length - b.identifier.length))[0];
    if ( best ) return best.uuid;

    // 3. Fall back to the canonical item even if its compendium is not selected.
    if ( canonical && (await fromUuid(canonical)) ) return canonical;
    return null;
  }

  /** Spell list UUIDs (filtered to selected packs / rules) for a "type:identifier" list key. */
  spellListUuids(listKey) {
    const list = dnd5e.registry?.spellLists?.forType(listKey);
    if ( !list ) return [];
    return Array.from(list.uuids).filter(uuid => this.spells.has(uuid));
  }

  /** Summary of what a pack contains, used in the settings dialog. */
  static async describePack(pack) {
    const index = await pack.getIndex({ fields: ["system.source"] });
    const counts = {};
    const rules = new Set();
    for ( const e of index ) {
      counts[e.type] = (counts[e.type] ?? 0) + 1;
      if ( e.system?.source?.rules ) rules.add(e.system.source.rules);
    }
    const fallback = packRules(pack);
    if ( !rules.size && fallback ) rules.add(fallback);
    return { counts, rules: Array.from(rules).sort() };
  }
}
