import { MODULE_ID, t } from "./util.mjs";
import { Library } from "./library.mjs";
import { loadContent } from "./content.mjs";
import { createVolk, speciesOptions } from "./volk.mjs";
import { createCombatants } from "./combat.mjs";
import { rulesLabel } from "./settings.mjs";

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;

const SCENE_ICONS = {
  any: "fa-globe",
  tavern: "fa-beer-mug-empty",
  market: "fa-store",
  street: "fa-city",
  temple: "fa-place-of-worship",
  harbor: "fa-anchor",
  manor: "fa-chess-rook",
  road: "fa-route"
};

/**
 * The main Tavernfolk window: a "Volk" mode and a "Kampf-Ready" mode.
 * All choices live in `state`; clicking a chip updates the state and re-renders.
 */
export class GeneratorApp extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    id: "tavernfolk-generator",
    tag: "div",
    classes: ["tavernfolk", "tavernfolk-generator"],
    window: { title: "TAVERNFOLK.Title", icon: "fa-solid fa-beer-mug-empty", resizable: true },
    position: { width: 620, height: "auto" },
    // NOTE: "tab" is a reserved action name in ApplicationV2, so the mode switch is called "mode".
    actions: {
      mode: GeneratorApp.#onMode,
      set: GeneratorApp.#onSet,
      step: GeneratorApp.#onStep,
      toggleRandomLevel: GeneratorApp.#onToggleRandomLevel,
      create: GeneratorApp.#onCreate,
      openActor: GeneratorApp.#onOpenActor,
      clearRecent: GeneratorApp.#onClearRecent,
      openSettings: GeneratorApp.#onOpenSettings
    }
  };

  static PARTS = {
    main: { template: `modules/${MODULE_ID}/templates/generator.hbs`, scrollable: [".tf-body"] }
  };

  state = {
    mode: "volk",
    ui: { detailsOpen: false },
    volk: { count: 5, scene: "tavern", occupation: "random", species: "random", gender: "random",
      disposition: CONST.TOKEN_DISPOSITIONS.NEUTRAL },
    combat: { count: 1, classUuid: "random", subclassUuid: "random", level: 5, randomLevel: false,
      speciesUuid: "random", backgroundUuid: "random", gender: "random",
      disposition: CONST.TOKEN_DISPOSITIONS.HOSTILE }
  };

  /** Recently created actors (most recent first). */
  recent = [];

  #busy = false;

  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    const lib = await Library.get();
    const content = await loadContent();
    const { volk, combat, mode } = this.state;
    const D = CONST.TOKEN_DISPOSITIONS;

    const dispositions = (current, field) => [
      { value: D.FRIENDLY, label: t("Disposition.Friendly"), css: "friendly" },
      { value: D.NEUTRAL, label: t("Disposition.Neutral"), css: "neutral" },
      { value: D.HOSTILE, label: t("Disposition.Hostile"), css: "hostile" },
      { value: D.SECRET, label: t("Disposition.Secret"), css: "secret" }
    ].map(d => ({ ...d, field, active: d.value === current }));

    const genders = (current, field) => [
      { value: "random", label: t("Random"), icon: "fa-dice" },
      { value: "m", label: t("Gender.m"), icon: "fa-mars" },
      { value: "f", label: t("Gender.f"), icon: "fa-venus" }
    ].map(g => ({ ...g, field, active: g.value === current }));

    // Volk
    const scenes = Object.entries(content.scenes).map(([value, label]) => ({
      value, label, icon: SCENE_ICONS[value] ?? "fa-location-dot", active: value === volk.scene
    }));
    const occupations = content.occupations
      .filter(o => (volk.scene === "any") || o.scenes.includes(volk.scene))
      .map(o => ({ value: o.id, label: o.m === o.f ? o.m : `${o.m} / ${o.f}`, selected: o.id === volk.occupation }))
      .sort((a, b) => a.label.localeCompare(b.label, game.i18n.lang));
    if ( !occupations.some(o => o.selected) ) volk.occupation = "random";
    const volkSpecies = (await speciesOptions()).map(s => ({ ...s, selected: s.value === volk.species }));

    // Kampf-Ready
    const selectedClass = lib.classes.find(c => c.uuid === combat.classUuid) ?? null;
    if ( !selectedClass ) combat.classUuid = "random";
    const classes = [
      { value: "random", label: t("Random"), icon: "fa-dice", active: combat.classUuid === "random" },
      ...lib.classes.map(c => ({ value: c.uuid, label: c.name, img: c.img, active: c.uuid === combat.classUuid }))
    ];
    const subclasses = selectedClass
      ? lib.subclassesFor(selectedClass.identifier).map(s => ({
        value: s.uuid, label: s.name, selected: s.uuid === combat.subclassUuid
      }))
      : [];
    if ( !["random", "none"].includes(combat.subclassUuid) && !subclasses.some(s => s.selected) ) {
      combat.subclassUuid = "random";
    }

    const ctaCount = mode === "volk" ? volk.count : combat.count;
    return Object.assign(context, {
      state: this.state,
      isVolk: mode === "volk",
      isCombat: mode === "combat",
      rules: rulesLabel(),
      isGM: game.user.isGM,
      scenes,
      occupations,
      volkSpecies,
      volkGenders: genders(volk.gender, "volk.gender"),
      volkDispositions: dispositions(volk.disposition, "volk.disposition"),
      classes,
      hasClasses: lib.classes.length > 0,
      selectedClassName: selectedClass?.name ?? t("Random"),
      subclasses,
      subclassDisabled: !selectedClass,
      species: lib.species.map(s => ({ value: s.uuid, label: s.name, selected: s.uuid === combat.speciesUuid })),
      backgrounds: lib.backgrounds.map(b => ({
        value: b.uuid, label: b.name, selected: b.uuid === combat.backgroundUuid
      })),
      combatGenders: genders(combat.gender, "combat.gender"),
      combatDispositions: dispositions(combat.disposition, "combat.disposition"),
      levelLabel: combat.randomLevel ? "?" : combat.level,
      cta: mode === "volk"
        ? t("Volk.CreateN", { count: ctaCount })
        : t("Combat.CreateN", { count: ctaCount }),
      ctaIcon: mode === "volk" ? "fa-dice" : "fa-shield-halved",
      ctaDisabled: (mode === "combat") && !lib.classes.length,
      recent: this.recent
    });
  }

  _onRender(context, options) {
    super._onRender(context, options);
    const html = this.element;

    // Selects and number inputs write straight into the state.
    for ( const el of html.querySelectorAll("[data-bind]") ) {
      el.addEventListener("change", event => {
        const target = event.currentTarget;
        const value = target.type === "number" || target.type === "range" ? Number(target.value) : target.value;
        foundry.utils.setProperty(this.state, target.dataset.bind, value);
        if ( target.dataset.rerender !== undefined ) this.render();
        else this.#refreshCta();
      });
    }

    html.querySelector(".tf-details")?.addEventListener("toggle", event => {
      this.state.ui.detailsOpen = event.currentTarget.open;
    });

    // Live feedback for the level slider without re-rendering.
    const slider = html.querySelector(".tf-level input[type=range]");
    slider?.addEventListener("input", event => {
      this.state.combat.level = Number(event.currentTarget.value);
      html.querySelector(".tf-level-value").textContent = this.state.combat.level;
      this.#updateSliderFill(event.currentTarget);
    });
    if ( slider ) this.#updateSliderFill(slider);

    // Keep the window on screen when switching modes changes its height.
    requestAnimationFrame(() => this.#keepOnScreen());
  }

  #keepOnScreen() {
    const el = this.element;
    if ( !el || this.minimized ) return;
    const bottom = el.offsetTop + el.offsetHeight;
    if ( bottom > window.innerHeight - 8 ) {
      this.setPosition({ top: Math.max(8, window.innerHeight - el.offsetHeight - 8) });
    }
  }

  #updateSliderFill(slider) {
    const pct = ((Number(slider.value) - Number(slider.min)) / (Number(slider.max) - Number(slider.min))) * 100;
    slider.style.setProperty("--tf-fill", `${pct}%`);
  }

  #refreshCta() {
    const button = this.element.querySelector(".tf-cta-label");
    if ( !button ) return;
    const { mode, volk, combat } = this.state;
    button.textContent = mode === "volk"
      ? t("Volk.CreateN", { count: volk.count })
      : t("Combat.CreateN", { count: combat.count });
  }

  /* -------------------------------------------- */
  /*  Actions                                     */
  /* -------------------------------------------- */

  static #onMode(event, target) {
    this.state.mode = target.dataset.mode;
    this.render();
  }

  static #onSet(event, target) {
    const { field, value } = target.dataset;
    const current = foundry.utils.getProperty(this.state, field);
    const parsed = typeof current === "number" ? Number(value) : value;
    foundry.utils.setProperty(this.state, field, parsed);
    if ( field === "combat.classUuid" ) this.state.combat.subclassUuid = "random";
    this.render();
  }

  static #onStep(event, target) {
    const { field, delta, min, max } = target.dataset;
    const current = Number(foundry.utils.getProperty(this.state, field)) || 0;
    const next = Math.clamp(current + Number(delta), Number(min), Number(max));
    foundry.utils.setProperty(this.state, field, next);
    const input = this.element.querySelector(`[data-bind="${field}"]`);
    if ( input ) input.value = next;
    this.#refreshCta();
  }

  static #onToggleRandomLevel() {
    this.state.combat.randomLevel = !this.state.combat.randomLevel;
    this.render();
  }

  static async #onCreate() {
    if ( this.#busy ) return;
    this.#busy = true;
    this.element.classList.add("busy");
    const { mode, volk, combat } = this.state;
    try {
      const actors = mode === "volk"
        ? await createVolk({ ...volk })
        : await createCombatants({ ...combat, level: combat.randomLevel ? "random" : combat.level });
      const entries = (actors ?? []).filter(Boolean).map(a => ({
        uuid: a.uuid,
        name: a.name,
        img: a.img,
        role: a.getFlag(MODULE_ID, "role") ?? "",
        kind: a.getFlag(MODULE_ID, "kind") ?? mode
      }));
      this.recent = [...entries, ...this.recent].slice(0, 12);
      if ( (actors?.length === 1) && game.settings.get(MODULE_ID, "openSheet") ) actors[0].sheet.render(true);
    } catch(err) {
      console.error(`${MODULE_ID} |`, err);
      ui.notifications.error(t("Notify.Error", { error: err.message }));
    } finally {
      this.#busy = false;
      this.element?.classList.remove("busy");
      this.render();
    }
  }

  static async #onOpenActor(event, target) {
    const actor = await fromUuid(target.dataset.uuid);
    actor?.sheet.render(true);
  }

  static #onClearRecent() {
    this.recent = [];
    this.render();
  }

  static #onOpenSettings() {
    const menu = game.settings.menus.get(`${MODULE_ID}.packsMenu`);
    if ( menu ) new menu.type().render(true);
  }
}
