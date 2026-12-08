import { MODULE_ID, pick, pickMany } from "./util.mjs";

/**
 * Runs the dnd5e advancement system headlessly on an in-memory actor, the same way the
 * system's AdvancementManager does, but answering every choice automatically.
 *
 * Every class feature, subclass feature, proficiency, scale value, ASI and hit point
 * advancement is applied exactly like a player clicking through the level-up dialog,
 * so the resulting sheet is a "real" character the system fully understands.
 */
export class HeadlessAdvancer {
  /**
   * @param {Actor} actor  An unsaved (in-memory) character actor.
   * @param {object} prefs
   * @param {string[]} prefs.abilityPriority  Abilities in order of importance for this build.
   * @param {string[]} [prefs.skillPriority]  Preferred skill keys (e.g. "ath").
   * @param {string|null} [prefs.subclassUuid] Subclass to take when the class offers one.
   * @param {"avg"|"max"} [prefs.hpMode]
   * @param {Library} prefs.library
   */
  constructor(actor, prefs) {
    this.actor = actor;
    this.prefs = prefs;
    this.processed = new Map();
    this.log = [];
  }

  /** Advance every item on the actor up to the class level. */
  async run(classItemId, targetLevel) {
    for ( let level = 1; level <= targetLevel; level++ ) {
      const cls = this.actor.items.get(classItemId);
      cls.updateSource({ "system.levels": level });
      this.actor.reset();
      await this.#processUpTo(level);
    }
    this.actor.reset();
  }

  /** Bring items added after the run (e.g. a manually added subclass) up to the given level. */
  async catchUp(level) {
    await this.#processUpTo(level);
    this.actor.reset();
  }

  /** Process all items with advancement until nothing new appears (granted items can grant more). */
  async #processUpTo(level) {
    let guard = 0;
    let progressed = true;
    while ( progressed && (guard++ < 25) ) {
      progressed = false;
      for ( const item of Array.from(this.actor.items) ) {
        if ( !item.hasAdvancement ) continue;
        const done = this.processed.get(item.id) ?? -1;
        if ( done >= level ) continue;
        for ( let l = done + 1; l <= level; l++ ) await this.#applyItemLevel(item.id, l);
        this.processed.set(item.id, level);
        progressed = true;
      }
    }
  }

  async #applyItemLevel(itemId, level) {
    const item = this.actor.items.get(itemId);
    if ( !item ) return;
    const advancements = (item.advancement?.byLevel?.[level] ?? []).filter(a => a.appliesToClass !== false);
    for ( const adv of advancements ) {
      try {
        const data = await this.#dataFor(adv, level);
        if ( data === null ) continue;
        if ( data === "initial" ) await adv.apply(level, {}, { initial: true });
        else await adv.apply(level, data, { automatic: true });
        this.actor.reset();
      } catch(err) {
        this.log.push(`${item.name} (${adv.type}, ${level}): ${err.message}`);
        console.warn(`${MODULE_ID} | Advancement ${adv.type} on ${item.name} at level ${level} failed`, err);
      }
    }
  }

  /** Decide what to answer for a given advancement. null = skip, "initial" = let the system pick defaults. */
  async #dataFor(adv, level) {
    const config = adv.configuration;
    switch ( adv.type ) {
      case "HitPoints": {
        const first = (level === 1) && adv.item.isOriginalClass;
        return { [level]: first || (this.prefs.hpMode === "max") ? "max" : "avg" };
      }

      case "ItemGrant": {
        const selected = (config.items ?? []).map(i => i.uuid).filter(Boolean);
        if ( !selected.length ) return null;
        return { selected, ability: this.#spellAbility(config) };
      }

      case "ItemChoice": {
        const count = config.choices?.[level]?.count ?? 0;
        if ( !count ) return null;
        const options = await this.#itemChoiceOptions(adv);
        if ( !options.length ) return null;
        return { selected: pickMany(options, count), ability: this.#spellAbility(config) };
      }

      case "Trait": {
        const { available } = await adv.unfulfilledChoices();
        const chosen = [];
        for ( const slot of available ) {
          const opts = Array.from(slot.choices.asSet()).filter(k => !chosen.includes(k));
          if ( !opts.length ) continue;
          chosen.push(this.#preferTrait(opts));
        }
        return chosen.length ? { chosen } : null;
      }

      case "AbilityScoreImprovement":
        return this.#asiData(adv);

      case "Subclass": {
        const uuid = this.prefs.subclassUuid ?? config.suggested?.uuid;
        if ( !uuid ) return null;
        return { uuid };
      }

      case "Size": {
        const sizes = Array.from(config.sizes ?? []);
        return { size: sizes.includes("med") ? "med" : (sizes[0] ?? "med") };
      }

      default: {
        const auto = await adv.automaticApplicationValue(level);
        return auto === false ? "initial" : auto;
      }
    }
  }

  #spellAbility(config) {
    const abilities = config.spell?.ability;
    if ( !abilities?.size ) return undefined;
    const list = Array.from(abilities);
    return this.prefs.abilityPriority.find(a => list.includes(a)) ?? list[0];
  }

  /** Candidate UUIDs for an ItemChoice advancement: its pool, or matching spells from its spell lists. */
  async #itemChoiceOptions(adv) {
    const config = adv.configuration;
    const owned = new Set(this.actor.items.map(i => i._stats?.compendiumSource ?? i.flags?.dnd5e?.sourceId));
    const taken = new Set(Object.values(adv.value?.added ?? {}).flatMap(v => Object.values(v ?? {})));
    const free = uuid => uuid && !owned.has(uuid) && !taken.has(uuid);

    let options = (config.pool ?? []).map(p => p.uuid).filter(free);
    if ( !options.length && config.restriction?.list?.size ) {
      const lib = this.prefs.library;
      const wantLevel = config.restriction.level;
      options = Array.from(config.restriction.list).flatMap(key => lib.spellListUuids(key)).filter(uuid => {
        if ( !free(uuid) ) return false;
        const lvl = lib.spells.get(uuid)?.level ?? 0;
        if ( (wantLevel === "") || (wantLevel === undefined) || (wantLevel === null) ) return true;
        if ( wantLevel === "available" ) return lvl <= 1;
        return String(lvl) === String(wantLevel);
      });
    }

    // Respect prerequisites when the item type supports them.
    const valid = [];
    for ( const uuid of options ) {
      try {
        const doc = await fromUuid(uuid);
        if ( !doc ) continue;
        const level = this.actor.system.details.level;
        // dnd5e 6.x: assertPrerequisites(actor, opts); dnd5e 5.x: validatePrerequisites(actor, opts).
        const check = doc.system?.assertPrerequisites ?? doc.system?.validatePrerequisites;
        if ( check ) {
          const ok = await check.call(doc.system, this.actor, { level });
          if ( ok !== true ) continue;
        }
        valid.push(uuid);
      } catch {
        valid.push(uuid);
      }
    }
    return valid;
  }

  #preferTrait(options) {
    const skills = this.prefs.skillPriority ?? [];
    for ( const s of skills ) {
      const hit = options.find(o => o === `skills:${s}`);
      if ( hit ) return hit;
    }
    // Prefer saving throws/skills tied to good abilities, otherwise random.
    return pick(options);
  }

  #asiData(adv) {
    const config = adv.configuration;
    const assignments = {};
    for ( const [abl, v] of Object.entries(config.fixed ?? {}) ) if ( v ) assignments[abl] = v;

    let points = config.points ?? 0;
    const cap = config.cap ?? 2;
    const source = this.actor.system._source.abilities;
    for ( const abl of this.prefs.abilityPriority ) {
      if ( points <= 0 ) break;
      if ( config.locked?.has?.(abl) || (adv.canImprove && !adv.canImprove(abl)) ) continue;
      const current = (source[abl]?.value ?? 10) + (assignments[abl] ?? 0);
      const room = Math.min(cap - (assignments[abl] ?? 0), 20 - current, points);
      if ( room <= 0 ) continue;
      assignments[abl] = (assignments[abl] ?? 0) + room;
      points -= room;
    }
    if ( foundry.utils.isEmpty(assignments) ) return { type: "asi" };
    return { type: "asi", assignments };
  }
}
