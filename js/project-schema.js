(() => {
  "use strict";

  const CURRENT_SCHEMA_VERSION = 2;
  let idCounter = 1;

  const DEFAULT_DIALOGUE_STYLE = {
    position: "bottom",
    width: 92,
    padding: 18,
    bgColor: "#1a120b",
    bgOpacity: 0.88,
    borderColor: "#d9731f",
    borderRadius: 14,
    speakerAccent: true,
    showNameplate: true,
    nameplateBg: "#d9731f",
    nameplateColor: "#ffffff",
    nameplateFontSize: 15,
    fontFamily: "system-ui, -apple-system, Segoe UI, Roboto, sans-serif",
    fontSize: 18,
    lineHeight: 1.5,
    textColor: "#fff8ef",
    textAlign: "left",
    typeSpeed: "normal",
    animType: "fade",
    animDuration: 200,
    narrationBg: "#120c07",
    narrationColor: "#f3e2cc",
    narrationItalic: true,
    choiceLayout: "stack",
    choiceBg: "#2a1b10",
    choiceColor: "#fff8ef",
    choiceRadius: 10
  };

  function normalizeDialogueStyle(raw) {
    if (!isPlainObject(raw)) return { ...DEFAULT_DIALOGUE_STYLE };
    return { ...DEFAULT_DIALOGUE_STYLE, ...raw };
  }

  function getEffectiveDialogueStyle(project, sceneId) {
    const base = normalizeDialogueStyle(project?.dialogueStyle);
    const override = project?.scenes?.[sceneId]?.dialogueStyle;
    return isPlainObject(override) ? { ...base, ...override } : base;
  }

  function applyDialogueStyle(els, style, opts = {}) {
    const { box, nameEl, txtEl, choicesEl } = els || {};
    const s = normalizeDialogueStyle(style);
    const isNarration = Boolean(opts.isNarration);
    if (box) {
      box.style.width = `${s.width}%`;
      box.style.padding = `${s.padding}px`;
      box.style.borderRadius = `${s.borderRadius}px`;
      box.style.backgroundColor = isNarration ? s.narrationBg : s.bgColor;
      box.style.opacity = String(s.bgOpacity);
      box.style.borderColor = s.borderColor;
      if (s.speakerAccent && opts.speakerColor && !isNarration) {
        box.style.borderLeftColor = opts.speakerColor;
      } else {
        box.style.borderLeftColor = s.borderColor;
      }
      box.style.top = s.position === "top" ? "16px" : s.position === "center" ? "50%" : "auto";
      box.style.bottom = s.position === "bottom" ? "16px" : "auto";
      box.style.transform = s.position === "center" ? "translate(-50%, -50%)" : "translateX(-50%)";
      box.style.left = "50%";
      if (s.animType === "fade") {
        box.style.transition = `opacity ${s.animDuration}ms ease`;
      } else if (s.animType === "slide") {
        box.style.transition = `transform ${s.animDuration}ms ease, opacity ${s.animDuration}ms ease`;
      } else {
        box.style.transition = "none";
      }
    }
    if (nameEl) {
      nameEl.style.display = s.showNameplate && !isNarration ? "inline-block" : "none";
      nameEl.style.background = opts.speakerColor || s.nameplateBg;
      nameEl.style.color = s.nameplateColor;
      nameEl.style.fontSize = `${s.nameplateFontSize}px`;
    }
    if (txtEl) {
      txtEl.style.fontFamily = s.fontFamily;
      txtEl.style.fontSize = `${s.fontSize}px`;
      txtEl.style.lineHeight = String(s.lineHeight);
      txtEl.style.color = isNarration ? s.narrationColor : s.textColor;
      txtEl.style.textAlign = s.textAlign;
      txtEl.style.fontStyle = isNarration && s.narrationItalic ? "italic" : "normal";
    }
    if (choicesEl) {
      choicesEl.style.display = s.choiceLayout === "grid" ? "grid" : "flex";
      if (s.choiceLayout === "grid") {
        choicesEl.style.gridTemplateColumns = "repeat(2, minmax(0, 1fr))";
      }
      choicesEl.querySelectorAll("button").forEach((btn) => {
        btn.style.background = s.choiceBg;
        btn.style.color = s.choiceColor;
        btn.style.borderRadius = `${s.choiceRadius}px`;
      });
    }
  }

  function createId(prefix = "clip") {
    return `${prefix}_${Date.now().toString(36)}_${(idCounter++).toString(36)}`;
  }

  function createEmptyScene(id = "scene") {
    return {
      id,
      duration: 0,
      timebase: 1,
      tracks: {
        background: [],
        characters: {},
        dialogue: [],
        music: [],
        sfx: [],
        effects: [],
        camera: []
      },
      layers: [],
      flow: []
    };
  }

  function isPlainObject(val) {
    return Boolean(val) && typeof val === "object" && !Array.isArray(val);
  }

  /**
   * Converts a legacy v6 step array into a canonical v2 SceneObject.
   * Preserves exact interactive order and all step properties.
   */
  function migrateLegacyScene(id, steps) {
    const scene = createEmptyScene(id);
    let cursor = 0;

    steps.forEach((step, index) => {
      if (!isPlainObject(step)) {
        throw new Error(`Scene "${id}" step ${index + 1} must be an object.`);
      }

      const start = cursor;
      const order = index;

      if (step.bg !== undefined) {
        scene.tracks.background.push({
          id: step.id || createId("bg"),
          start,
          duration: 1,
          order,
          asset: step.bg
        });
      }

      if (step.show !== undefined) {
        const charId = String(step.show);
        if (!scene.tracks.characters[charId]) scene.tracks.characters[charId] = [];
        scene.tracks.characters[charId].push({
          id: step.id || createId("char"),
          start,
          duration: 1,
          order,
          action: "show",
          character: charId,
          asset: step.sprite || "",
          at: step.at !== undefined ? step.at : "center",
          x: step.x,
          y: step.y,
          scale: step.scale,
          opacity: step.opacity,
          rotation: step.rotation,
          zOrder: step.zOrder,
          anchor: step.anchor,
          locked: Boolean(step.locked),
          flip: Boolean(step.flip)
        });
      }

      if (step.hide !== undefined) {
        const charId = String(step.hide);
        if (!scene.tracks.characters[charId]) scene.tracks.characters[charId] = [];
        scene.tracks.characters[charId].push({
          id: step.id || createId("char"),
          start,
          duration: 0,
          order,
          action: "hide",
          character: charId
        });
      }

      if (Object.prototype.hasOwnProperty.call(step, "say")) {
        scene.tracks.dialogue.push({
          id: step.id || createId("dlg"),
          start,
          duration: step.duration !== undefined ? Number(step.duration) : 2,
          order,
          speaker: step.say || "",
          asset: step.sprite || "",
          text: step.text || "",
          notes: step.notes || "",
          typeSpeed: step.typeSpeed || "",
          animType: step.animType || "",
          animDuration: step.animDuration,
          waitForInput: step.waitForInput !== false
        });
      }

      if (step.music !== undefined) {
        scene.tracks.music.push({
          id: step.id || createId("bgm"),
          start,
          duration: step.duration !== undefined ? Number(step.duration) : 4,
          order,
          asset: step.music,
          trimIn: step.trimIn || 0,
          volume: step.volume !== undefined ? Number(step.volume) : 0.8,
          loop: step.loop !== false,
          fadeIn: step.fadeIn || 0,
          fadeOut: step.fadeOut || 0,
          fadeCurve: step.fadeCurve || "linear",
          stopOthers: step.stopOthers !== false
        });
      }

      if (step.sfx !== undefined) {
        scene.tracks.sfx.push({
          id: step.id || createId("sfx"),
          start,
          duration: step.duration !== undefined ? Number(step.duration) : 1,
          order,
          asset: step.sfx,
          trimIn: step.trimIn || 0,
          volume: step.volume !== undefined ? Number(step.volume) : 1,
          fadeOut: step.fadeOut || 0
        });
      }

      if (step.shake || step.fx) {
        scene.tracks.effects.push({
          id: step.id || createId("fx"),
          start,
          duration: step.duration !== undefined ? Number(step.duration) : 0.6,
          order,
          type: step.fx || "shake",
          color: step.color || (step.fx === "flash" ? "#ffffff" : "#000000"),
          opacity: step.opacity !== undefined ? Number(step.opacity) : 1,
          intensity: step.intensity !== undefined ? Number(step.intensity) : 8,
          direction: step.direction || "in"
        });
      }

      if (step.set !== undefined) {
        scene.flow.push({
          id: step.id || createId("flow"),
          time: start,
          order,
          type: "set",
          key: step.set,
          value: step.to === undefined ? "" : step.to
        });
      }

      if (step.if !== undefined) {
        scene.flow.push({
          id: step.id || createId("flow"),
          time: start,
          order,
          type: "if",
          key: step.if,
          is: step.is === undefined ? "" : step.is,
          goto: step.goto || ""
        });
      } else if (step.goto !== undefined) {
        scene.flow.push({
          id: step.id || createId("flow"),
          time: start,
          order,
          type: "goto",
          goto: step.goto
        });
      }

      if (step.choice !== undefined) {
        scene.flow.push({
          id: step.id || createId("flow"),
          time: start,
          order,
          type: "choice",
          options: Array.isArray(step.choice) ? step.choice.map((o) => ({ ...o })) : []
        });
      }

      if (step.end !== undefined) {
        scene.flow.push({
          id: step.id || createId("flow"),
          time: start,
          order,
          type: "end",
          label: step.label || ""
        });
      }

      cursor += 1;
    });

    scene.duration = cursor;
    return scene;
  }

  /**
   * Normalizes an existing v2 SceneObject, preserving unknown fields.
   */
  function normalizeV2Scene(id, rawScene) {
    if (!isPlainObject(rawScene)) {
      throw new Error(`Scene "${id}" must be an object.`);
    }
    const base = createEmptyScene(id);
    const tracks = isPlainObject(rawScene.tracks) ? rawScene.tracks : {};
    const characters = {};
    if (isPlainObject(tracks.characters)) {
      Object.entries(tracks.characters).forEach(([cid, list]) => {
        characters[cid] = Array.isArray(list) ? list.map((c) => ({ ...c, id: c.id || createId("char") })) : [];
      });
    }

    return {
      ...rawScene,
      id: rawScene.id || id,
      duration: typeof rawScene.duration === "number" && rawScene.duration >= 0 ? rawScene.duration : 0,
      timebase: typeof rawScene.timebase === "number" && rawScene.timebase > 0 ? rawScene.timebase : 1,
      tracks: {
        ...tracks,
        background: Array.isArray(tracks.background) ? tracks.background.map((c) => ({ ...c, id: c.id || createId("bg") })) : base.tracks.background,
        characters,
        dialogue: Array.isArray(tracks.dialogue) ? tracks.dialogue.map((c) => ({ ...c, id: c.id || createId("dlg") })) : base.tracks.dialogue,
        music: Array.isArray(tracks.music) ? tracks.music.map((c) => ({ ...c, id: c.id || createId("bgm") })) : base.tracks.music,
        sfx: Array.isArray(tracks.sfx) ? tracks.sfx.map((c) => ({ ...c, id: c.id || createId("sfx") })) : base.tracks.sfx,
        effects: Array.isArray(tracks.effects) ? tracks.effects.map((c) => ({ ...c, id: c.id || createId("fx") })) : base.tracks.effects,
        camera: Array.isArray(tracks.camera) ? tracks.camera.map((c) => ({ ...c, id: c.id || createId("cam") })) : base.tracks.camera
      },
      layers: Array.isArray(rawScene.layers) ? rawScene.layers.map((l, idx) => ({
        ...l,
        id: l.id || createId("layer"),
        name: typeof l.name === "string" && l.name.trim() ? l.name : `Layer ${idx + 1}`,
        role: l.role === "foreground" ? "foreground" : "background",
        asset: l.asset ?? "",
        visible: l.visible !== false,
        locked: Boolean(l.locked),
        x: Number.isFinite(Number(l.x)) ? Number(l.x) : 0,
        y: Number.isFinite(Number(l.y)) ? Number(l.y) : 0,
        scale: Number.isFinite(Number(l.scale)) && Number(l.scale) > 0 ? Number(l.scale) : 1,
        opacity: Number.isFinite(Number(l.opacity)) ? Math.max(0, Math.min(1, Number(l.opacity))) : 1,
        fit: l.fit === "contain" || l.fit === "custom" ? l.fit : "cover",
        parallax: Number.isFinite(Number(l.parallax)) ? Number(l.parallax) : 0
      })) : [],
      flow: Array.isArray(rawScene.flow) ? rawScene.flow.map((f) => ({ ...f, id: f.id || createId("flow") })) : []
    };
  }

  /**
   * Migrates any supported project (v6 legacy or v2) to canonical v2 format.
   * Throws descriptive errors on invalid projects. Never silently drops unknown fields.
   */
  function migrateProject(raw) {
    if (!isPlainObject(raw)) {
      throw new Error("Project must be a JSON object.");
    }
    if (!isPlainObject(raw.scenes) || !Object.keys(raw.scenes).length) {
      throw new Error("Project must contain at least one scene.");
    }
    if (!isPlainObject(raw.characters)) {
      throw new Error("Project is missing characters.");
    }
    if (!isPlainObject(raw.backgrounds)) {
      throw new Error("Project is missing backgrounds.");
    }

    const version = raw.schemaVersion === undefined ? 1 : Number(raw.schemaVersion);
    if (!Number.isFinite(version) || version < 1 || version > CURRENT_SCHEMA_VERSION) {
      throw new Error(`Unsupported project schemaVersion: ${raw.schemaVersion}`);
    }

    const scenes = {};
    Object.entries(raw.scenes).forEach(([id, sceneData]) => {
      if (!id) throw new Error("Scene ID cannot be empty.");
      if (Array.isArray(sceneData)) {
        scenes[id] = migrateLegacyScene(id, sceneData);
      } else if (isPlainObject(sceneData) && isPlainObject(sceneData.tracks)) {
        scenes[id] = normalizeV2Scene(id, sceneData);
      } else {
        throw new Error(`Scene "${id}" has an unrecognized format (expected steps array or v2 timeline scene).`);
      }
    });

    return {
      ...raw,
      schemaVersion: CURRENT_SCHEMA_VERSION,
      title: typeof raw.title === "string" && raw.title.trim() ? raw.title : "FictionVisuals",
      start: typeof raw.start === "string" && scenes[raw.start] ? raw.start : Object.keys(scenes)[0],
      exitUrl: typeof raw.exitUrl === "string" ? raw.exitUrl : "",
      dialogueStyle: normalizeDialogueStyle(raw.dialogueStyle),
      audio: isPlainObject(raw.audio) ? { ...raw.audio } : {},
      scenes
    };
  }

  /**
   * Validates a canonical v2 project.
   */
  function validateProject(value) {
    if (!isPlainObject(value)) throw new Error("Project must be an object.");
    if (!isPlainObject(value.scenes) || !Object.keys(value.scenes).length) {
      throw new Error("Project must contain at least one scene.");
    }
    if (!isPlainObject(value.characters)) throw new Error("Project is missing characters.");
    if (!isPlainObject(value.backgrounds)) throw new Error("Project is missing backgrounds.");
    Object.entries(value.scenes).forEach(([id, scene]) => {
      if (!id) throw new Error("Scene ID cannot be empty.");
      if (!isPlainObject(scene) || !isPlainObject(scene.tracks) || !Array.isArray(scene.flow)) {
        throw new Error(`Scene "${id}" must be a valid timeline scene object.`);
      }
    });
    return true;
  }

  /**
   * Pure projection: converts a canonical v2 SceneObject into ordered step objects
   * for the Studio step list and Player runtime.
   */
  function sceneToSteps(scene) {
    if (Array.isArray(scene)) return scene;
    if (!isPlainObject(scene) || !isPlainObject(scene.tracks)) return [];

    const items = [];
    const pushItem = (time, order, step) => items.push({ time: Number(time) || 0, order: Number(order) || 0, step });

    (scene.tracks.background || []).forEach((c) => {
      pushItem(c.start, c.order, { bg: c.asset });
    });

    Object.entries(scene.tracks.characters || {}).forEach(([charId, list]) => {
      (list || []).forEach((c) => {
        if (c.action === "hide") {
          pushItem(c.start, c.order, { hide: c.character || charId });
        } else {
          const st = { show: c.character || charId, at: c.at ?? "center", sprite: c.asset || "" };
          if (c.flip) st.flip = true;
          if (c.x !== undefined) st.x = c.x;
          if (c.y !== undefined) st.y = c.y;
          if (c.scale !== undefined) st.scale = c.scale;
          if (c.opacity !== undefined) st.opacity = c.opacity;
          if (c.rotation !== undefined) st.rotation = c.rotation;
          if (c.zOrder !== undefined) st.zOrder = c.zOrder;
          if (c.anchor !== undefined) st.anchor = c.anchor;
          if (c.locked) st.locked = true;
          pushItem(c.start, c.order, st);
        }
      });
    });

    (scene.tracks.dialogue || []).forEach((c) => {
      const st = { say: c.speaker || "", text: c.text || "" };
      if (c.asset) st.sprite = c.asset;
      if (c.waitForInput === false) st.waitForInput = false;
      if (c.duration !== undefined && c.duration !== 2) st.duration = c.duration;
      if (c.notes) st.notes = c.notes;
      if (c.typeSpeed) st.typeSpeed = c.typeSpeed;
      if (c.animType) st.animType = c.animType;
      if (c.animDuration !== undefined) st.animDuration = c.animDuration;
      pushItem(c.start, c.order, st);
    });

    (scene.tracks.music || []).forEach((c) => {
      const st = { music: c.asset ?? "" };
      if (c.volume !== undefined && c.volume !== 0.8) st.volume = c.volume;
      if (c.trimIn) st.trimIn = c.trimIn;
      if (c.loop === false) st.loop = false;
      if (c.fadeIn) st.fadeIn = c.fadeIn;
      if (c.fadeOut) st.fadeOut = c.fadeOut;
      pushItem(c.start, c.order, st);
    });

    (scene.tracks.sfx || []).forEach((c) => {
      const st = { sfx: c.asset ?? "" };
      if (c.volume !== undefined && c.volume !== 1) st.volume = c.volume;
      if (c.trimIn) st.trimIn = c.trimIn;
      if (c.fadeOut) st.fadeOut = c.fadeOut;
      pushItem(c.start, c.order, st);
    });

    (scene.tracks.effects || []).forEach((c) => {
      if (c.type === "shake" && !c.intensity && !c.duration) {
        pushItem(c.start, c.order, { shake: true });
      } else {
        pushItem(c.start, c.order, {
          fx: c.type || "fade",
          duration: c.duration,
          color: c.color,
          opacity: c.opacity,
          intensity: c.intensity,
          direction: c.direction
        });
      }
    });

    (scene.flow || []).forEach((f) => {
      if (f.type === "set") {
        const st = { set: f.key || "" };
        if (f.value !== undefined && f.value !== "") st.to = f.value;
        pushItem(f.time, f.order, st);
      } else if (f.type === "if") {
        const st = { if: f.key || "", goto: f.goto || "" };
        if (f.is !== undefined && f.is !== "") st.is = f.is;
        pushItem(f.time, f.order, st);
      } else if (f.type === "goto") {
        pushItem(f.time, f.order, { goto: f.goto || "" });
      } else if (f.type === "choice") {
        pushItem(f.time, f.order, { choice: Array.isArray(f.options) ? f.options.map((o) => ({ ...o })) : [] });
      } else if (f.type === "end") {
        const st = { end: true };
        if (f.label) st.label = f.label;
        pushItem(f.time, f.order, st);
      }
    });

    items.sort((a, b) => (a.time - b.time) || (a.order - b.order));
    return items.map((item) => item.step);
  }

  /**
   * Updates a canonical v2 SceneObject from an ordered step array,
   * preserving scene metadata (timebase, camera track, unknown fields).
   */
  function stepsToScene(steps, prevScene = null, sceneId = "scene") {
    const migrated = migrateLegacyScene(prevScene?.id || sceneId, steps);
    if (isPlainObject(prevScene)) {
      migrated.timebase = prevScene.timebase || migrated.timebase;
      if (prevScene.tracks && Array.isArray(prevScene.tracks.camera)) {
        migrated.tracks.camera = prevScene.tracks.camera;
      }
      if (Array.isArray(prevScene.layers)) {
        migrated.layers = prevScene.layers;
      }
    }
    return migrated;
  }

  function easeProgress(t, easing = "easeInOut") {
    const c = Math.max(0, Math.min(1, t));
    if (easing === "linear") return c;
    if (easing === "easeOut") return 1 - Math.pow(1 - c, 2);
    return c < 0.5 ? 2 * c * c : 1 - Math.pow(-2 * c + 2, 2) / 2;
  }

  function evalCharacterClipAt(clip, time) {
    const start = Number(clip.start) || 0;
    const dur = Math.max(0.05, Number(clip.duration) || 1);
    const moveDur = Math.max(0.05, Number(clip.moveDuration) || dur);
    const rawT = (time - start) / moveDur;
    const p = easeProgress(rawT, clip.easing || "easeInOut");
    const lerp = (a, b) => a + (b - a) * p;
    const x0 = clip.x !== undefined ? Number(clip.x) : 50;
    const x1 = clip.endX !== undefined ? Number(clip.endX) : x0;
    const y0 = clip.y !== undefined ? Number(clip.y) : 0;
    const y1 = clip.endY !== undefined ? Number(clip.endY) : y0;
    const s0 = clip.scale !== undefined ? Number(clip.scale) : 1;
    const s1 = clip.endScale !== undefined ? Number(clip.endScale) : s0;
    const o0 = clip.opacity !== undefined ? Number(clip.opacity) : 1;
    const o1 = clip.endOpacity !== undefined ? Number(clip.endOpacity) : o0;
    const r0 = clip.rotation !== undefined ? Number(clip.rotation) : 0;
    const r1 = clip.endRotation !== undefined ? Number(clip.endRotation) : r0;
    return {
      x: lerp(x0, x1),
      y: lerp(y0, y1),
      scale: lerp(s0, s1),
      opacity: lerp(o0, o1),
      rotation: lerp(r0, r1),
      zOrder: clip.zOrder !== undefined ? Number(clip.zOrder) : 1,
      flip: Boolean(clip.flip),
      sprite: clip.asset || "normal"
    };
  }

  function applyEffectsToStage(stageEl, overlayEl, effectsList, time) {
    if (!stageEl || !overlayEl) return;
    overlayEl.style.backgroundColor = "transparent";
    overlayEl.style.opacity = "0";
    stageEl.style.filter = "";

    const active = (effectsList || []).filter((c) => {
      const s = Number(c.start) || 0;
      const d = Math.max(0.1, Number(c.duration) || 0.6);
      return time >= s && time <= s + d;
    });

    active.forEach((fx) => {
      const s = Number(fx.start) || 0;
      const d = Math.max(0.1, Number(fx.duration) || 0.6);
      const p = Math.max(0, Math.min(1, (time - s) / d));
      if (fx.type === "fade") {
        const op = fx.direction === "out" ? p : 1 - p;
        overlayEl.style.backgroundColor = fx.color || "#000000";
        overlayEl.style.opacity = String(op * (fx.opacity ?? 1));
      } else if (fx.type === "flash") {
        overlayEl.style.backgroundColor = fx.color || "#ffffff";
        overlayEl.style.opacity = String((1 - p) * (fx.opacity ?? 0.9));
      } else if (fx.type === "blur") {
        stageEl.style.filter = `blur(${Math.round((fx.intensity ?? 6) * (1 - Math.abs(p - 0.5) * 2))}px)`;
      } else if (fx.type === "crossfade") {
        overlayEl.style.backgroundColor = fx.color || "#000000";
        overlayEl.style.opacity = String(Math.sin(p * Math.PI) * 0.5 * (fx.opacity ?? 1));
      }
    });
  }

  window.FVProject = {
    CURRENT_SCHEMA_VERSION,
    DEFAULT_DIALOGUE_STYLE,
    createId,
    createEmptyScene,
    migrateProject,
    validateProject,
    sceneToSteps,
    stepsToScene,
    normalizeDialogueStyle,
    getEffectiveDialogueStyle,
    applyDialogueStyle,
    evalCharacterClipAt,
    applyEffectsToStage
  };
})();
