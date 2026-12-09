import { MODULE_ID, t } from "./util.mjs";
import { Library, candidatePacks, selectedPackIds, activeRules } from "./library.mjs";
import { resetTokenCache } from "./tokens.mjs";

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;

export function registerSettings() {
  const reset = () => Library.reset();

  game.settings.register(MODULE_ID, "packs", {
    scope: "world",
    config: false,
    type: Object,
    default: { selected: null },
    onChange: reset
  });

  game.settings.registerMenu(MODULE_ID, "packsMenu", {
    name: "TAVERNFOLK.Settings.Packs.Name",
    label: "TAVERNFOLK.Settings.Packs.Label",
    hint: "TAVERNFOLK.Settings.Packs.Hint",
    icon: "fa-solid fa-book-atlas",
    type: PackConfig,
    restricted: true
  });

  game.settings.register(MODULE_ID, "rulesMode", {
    name: "TAVERNFOLK.Settings.RulesMode.Name",
    hint: "TAVERNFOLK.Settings.RulesMode.Hint",
    scope: "world",
    config: true,
    type: String,
    default: "auto",
    choices: {
      auto: "TAVERNFOLK.Settings.RulesMode.auto",
      2024: "TAVERNFOLK.Settings.RulesMode.2024",
      2014: "TAVERNFOLK.Settings.RulesMode.2014",
      all: "TAVERNFOLK.Settings.RulesMode.all"
    },
    onChange: reset
  });

  game.settings.register(MODULE_ID, "folderName", {
    name: "TAVERNFOLK.Settings.FolderName.Name",
    hint: "TAVERNFOLK.Settings.FolderName.Hint",
    scope: "world",
    config: true,
    type: String,
    default: "Tavernfolk"
  });

  game.settings.register(MODULE_ID, "abilityMethod", {
    name: "TAVERNFOLK.Settings.AbilityMethod.Name",
    hint: "TAVERNFOLK.Settings.AbilityMethod.Hint",
    scope: "world",
    config: true,
    type: String,
    default: "standard",
    choices: {
      standard: "TAVERNFOLK.Settings.AbilityMethod.standard",
      roll: "TAVERNFOLK.Settings.AbilityMethod.roll"
    }
  });

  game.settings.register(MODULE_ID, "hpMode", {
    name: "TAVERNFOLK.Settings.HpMode.Name",
    hint: "TAVERNFOLK.Settings.HpMode.Hint",
    scope: "world",
    config: true,
    type: String,
    default: "avg",
    choices: {
      avg: "TAVERNFOLK.Settings.HpMode.avg",
      max: "TAVERNFOLK.Settings.HpMode.max"
    }
  });

  game.settings.register(MODULE_ID, "tokenArt", {
    name: "TAVERNFOLK.Settings.TokenArt.Name",
    hint: "TAVERNFOLK.Settings.TokenArt.Hint",
    scope: "world",
    config: true,
    type: Boolean,
    default: true
  });

  game.settings.register(MODULE_ID, "tokenRing", {
    name: "TAVERNFOLK.Settings.TokenRing.Name",
    hint: "TAVERNFOLK.Settings.TokenRing.Hint",
    scope: "world",
    config: true,
    type: Boolean,
    default: true
  });

  game.settings.register(MODULE_ID, "tokenFolder", {
    name: "TAVERNFOLK.Settings.TokenFolder.Name",
    hint: "TAVERNFOLK.Settings.TokenFolder.Hint",
    scope: "world",
    config: true,
    type: String,
    filePicker: "folder",
    default: "",
    onChange: () => resetTokenCache()
  });

  game.settings.register(MODULE_ID, "openSheet", {
    name: "TAVERNFOLK.Settings.OpenSheet.Name",
    hint: "TAVERNFOLK.Settings.OpenSheet.Hint",
    scope: "client",
    config: true,
    type: Boolean,
    default: true
  });
}

/** Label for the rules version currently in effect. */
export function rulesLabel() {
  return t(`Rules.${activeRules() ?? "all"}`);
}

/**
 * Settings dialog listing every Item compendium with a summary of what it contains.
 */
export class PackConfig extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    id: "tavernfolk-pack-config",
    tag: "form",
    classes: ["tavernfolk", "tavernfolk-packs"],
    window: { title: "TAVERNFOLK.Settings.Packs.Title", icon: "fa-solid fa-book-atlas", resizable: true },
    position: { width: 620, height: 640 },
    form: { handler: PackConfig.#onSubmit, closeOnSubmit: true },
    actions: {
      selectAll: PackConfig.#onSelectAll,
      selectNone: PackConfig.#onSelectNone,
      selectRules: PackConfig.#onSelectRules
    }
  };

  static PARTS = {
    form: { template: `modules/${MODULE_ID}/templates/pack-config.hbs`, scrollable: [".tf-pack-list"] }
  };

  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    const selected = new Set(selectedPackIds());
    const contentKeys = ["class", "subclass", "race", "background", "spell"];
    const rules = activeRules();

    const packs = [];
    for ( const pack of candidatePacks() ) {
      const { counts, rules: packRules } = await Library.describePack(pack);
      const gear = (counts.weapon ?? 0) + (counts.equipment ?? 0) + (counts.consumable ?? 0);
      const parts = contentKeys.filter(k => counts[k]).map(k => `${counts[k]} ${t(`Settings.Contents.${k}`)}`);
      if ( gear ) parts.push(`${gear} ${t("Settings.Contents.gear")}`);
      const pkg = pack.metadata.packageType === "system" ? t("Settings.Packs.System")
        : (game.modules.get(pack.metadata.packageName)?.title ?? pack.metadata.packageName);
      packs.push({
        id: pack.collection,
        title: pack.title,
        package: pkg,
        checked: selected.has(pack.collection),
        summary: parts.length ? parts.join(" · ") : t("Settings.Packs.Empty"),
        relevant: parts.length > 0,
        rules: packRules.map(r => t(`Rules.${r}`)).join(", "),
        matchesRules: !rules || !packRules.length || packRules.includes(rules)
      });
    }
    packs.sort((a, b) => Number(b.relevant) - Number(a.relevant) || a.package.localeCompare(b.package)
      || a.title.localeCompare(b.title));

    return Object.assign(context, {
      packs,
      intro: t("Settings.Packs.Intro", { rules: rulesLabel() })
    });
  }

  static async #onSubmit(event, form) {
    const selected = Array.from(form.querySelectorAll('input[name="packs"]:checked')).map(i => i.value);
    await game.settings.set(MODULE_ID, "packs", { selected });
    Library.reset();
  }

  static #onSelectAll() {
    this.element.querySelectorAll('input[name="packs"]').forEach(i => i.checked = true);
  }

  static #onSelectNone() {
    this.element.querySelectorAll('input[name="packs"]').forEach(i => i.checked = false);
  }

  static #onSelectRules() {
    this.element.querySelectorAll('input[name="packs"]').forEach(i => {
      i.checked = (i.dataset.matches === "true") && (i.dataset.relevant === "true");
    });
  }
}
