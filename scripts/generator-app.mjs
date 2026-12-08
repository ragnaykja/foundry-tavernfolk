import { MODULE_ID, t } from "./util.mjs";
import { Library } from "./library.mjs";
import { loadContent } from "./content.mjs";
import { createVolk, speciesOptions } from "./volk.mjs";
import { createCombatants } from "./combat.mjs";
import { rulesLabel } from "./settings.mjs";

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;

/**
 * The main Tavernfolk window with a "Volk" and a "Kampf-Ready" tab.
 */
export class GeneratorApp extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    id: "tavernfolk-generator",
    tag: "div",
    classes: ["tavernfolk", "tavernfolk-generator"],
    window: { title: "TAVERNFOLK.Title", icon: "fa-solid fa-beer-mug-empty", resizable: true },
    position: { width: 480, height: "auto" },
    actions: {
      tab: GeneratorApp.#onTab,
      createVolk: GeneratorApp.#onCreateVolk,
      createCombat: GeneratorApp.#onCreateCombat,
      openSettings: GeneratorApp.#onOpenSettings
    }
  };

  static PARTS = {
    main: { template: `modules/${MODULE_ID}/templates/generator.hbs` }
  };

  /** Currently visible tab. */
  activeTab = "volk";

  /** Last used form values, restored after re-rendering. */
  #values = {};

  #busy = false;

  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    const lib = await Library.get();
    const content = await loadContent();
    const D = CONST.TOKEN_DISPOSITIONS;
    const dispositions = [
      { value: D.FRIENDLY, label: t("Disposition.Friendly") },
      { value: D.NEUTRAL, label: t("Disposition.Neutral") },
      { value: D.HOSTILE, label: t("Disposition.Hostile") },
      { value: D.SECRET, label: t("Disposition.Secret") }
    ];

    return Object.assign(context, {
      activeTab: this.activeTab,
      rules: t("RulesActive", { rules: rulesLabel() }),
      isGM: game.user.isGM,
      scenes: Object.entries(content.scenes).map(([value, label]) => ({ value, label })),
      occupations: content.occupations.map(o => ({
        value: o.id,
        label: o.m === o.f ? o.m : `${o.m} / ${o.f}`,
        scenes: o.scenes.join(" ")
      })).sort((a, b) => a.label.localeCompare(b.label, game.i18n.lang)),
      volkSpecies: await speciesOptions(),
      classes: lib.classes.map(c => ({ value: c.uuid, label: c.name, identifier: c.identifier })),
      subclasses: lib.subclasses.map(s => ({ value: s.uuid, label: s.name, classIdentifier: s.classIdentifier })),
      species: lib.species.map(s => ({ value: s.uuid, label: s.name })),
      backgrounds: lib.backgrounds.map(b => ({ value: b.uuid, label: b.name })),
      levels: Array.fromRange(20, 1),
      dispositions,
      neutral: D.NEUTRAL,
      hostile: D.HOSTILE,
      hasClasses: lib.classes.length > 0
    });
  }

  _onRender(context, options) {
    super._onRender(context, options);
    const html = this.element;

    // Restore previous input values after a re-render.
    for ( const [name, value] of Object.entries(this.#values) ) {
      const input = html.querySelector(`[name="${name}"]`);
      if ( input ) input.value = value;
    }

    const classSelect = html.querySelector('[name="combat.class"]');
    const sceneSelect = html.querySelector('[name="volk.scene"]');
    classSelect?.addEventListener("change", () => this.#filterSubclasses());
    sceneSelect?.addEventListener("change", () => this.#filterOccupations());
    html.addEventListener("change", () => this.#rememberValues());
    this.#filterSubclasses();
    this.#filterOccupations();
    this.#showTab(this.activeTab);
  }

  #rememberValues() {
    for ( const el of this.element.querySelectorAll("[name]") ) this.#values[el.name] = el.value;
  }

  /** Only offer subclasses of the selected class. */
  #filterSubclasses() {
    const classSelect = this.element.querySelector('[name="combat.class"]');
    const subSelect = this.element.querySelector('[name="combat.subclass"]');
    if ( !classSelect || !subSelect ) return;
    const identifier = classSelect.selectedOptions[0]?.dataset.identifier ?? null;
    for ( const opt of subSelect.querySelectorAll("option[data-class]") ) {
      opt.hidden = !identifier || (opt.dataset.class !== identifier);
    }
    if ( subSelect.selectedOptions[0]?.hidden ) subSelect.value = "random";
  }

  /** Only offer occupations that fit the selected scene. */
  #filterOccupations() {
    const scene = this.element.querySelector('[name="volk.scene"]')?.value ?? "any";
    const occSelect = this.element.querySelector('[name="volk.occupation"]');
    if ( !occSelect ) return;
    for ( const opt of occSelect.querySelectorAll("option[data-scenes]") ) {
      opt.hidden = (scene !== "any") && !opt.dataset.scenes.split(" ").includes(scene);
    }
    if ( occSelect.selectedOptions[0]?.hidden ) occSelect.value = "random";
  }

  #showTab(tab) {
    this.activeTab = tab;
    for ( const el of this.element.querySelectorAll("[data-tab-content]") ) {
      el.hidden = el.dataset.tabContent !== tab;
    }
    for ( const el of this.element.querySelectorAll("[data-action='tab']") ) {
      el.classList.toggle("active", el.dataset.tab === tab);
    }
    this.setPosition({ height: "auto" });
  }

  #value(name) {
    return this.element.querySelector(`[name="${name}"]`)?.value;
  }

  /** Disable the window while NPCs are being created. */
  async #work(fn) {
    if ( this.#busy ) return;
    this.#busy = true;
    this.element.classList.add("busy");
    this.element.querySelectorAll("button").forEach(b => b.disabled = true);
    try {
      const actors = await fn();
      if ( (actors?.length === 1) && game.settings.get(MODULE_ID, "openSheet") ) actors[0].sheet.render(true);
    } catch(err) {
      console.error(`${MODULE_ID} |`, err);
      ui.notifications.error(t("Notify.Error", { error: err.message }));
    } finally {
      this.#busy = false;
      this.element.classList.remove("busy");
      this.element.querySelectorAll("button").forEach(b => b.disabled = false);
    }
  }

  static #onTab(event, target) {
    this.#showTab(target.dataset.tab);
  }

  static async #onCreateVolk() {
    this.#rememberValues();
    await this.#work(() => createVolk({
      count: Number(this.#value("volk.count")) || 1,
      scene: this.#value("volk.scene"),
      occupation: this.#value("volk.occupation"),
      species: this.#value("volk.species"),
      gender: this.#value("volk.gender"),
      disposition: Number(this.#value("volk.disposition"))
    }));
  }

  static async #onCreateCombat() {
    this.#rememberValues();
    await this.#work(() => createCombatants({
      count: Number(this.#value("combat.count")) || 1,
      classUuid: this.#value("combat.class"),
      subclassUuid: this.#value("combat.subclass"),
      level: this.#value("combat.level"),
      speciesUuid: this.#value("combat.species"),
      backgroundUuid: this.#value("combat.background"),
      gender: this.#value("combat.gender"),
      disposition: Number(this.#value("combat.disposition"))
    }));
  }

  static #onOpenSettings() {
    const menu = game.settings.menus.get(`${MODULE_ID}.packsMenu`);
    if ( menu ) new menu.type().render(true);
  }
}
