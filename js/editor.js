(() => {
  "use strict";
  const STORAGE_KEY = "fictionvisuals.project.v1";
  const LEGACY_KEY = "stagelight.project.v1";
  const $ = (selector) => document.querySelector(selector);
  const clone = (value) => JSON.parse(JSON.stringify(value));
  let project = window.FVProject.migrateProject(clone(window.DEFAULT_PROJECT));
  let activeScene = project.start;
  let activeStep = 0;
  let selectedStageChar = null;
  let selectedLayerId = null;

  try {
    const saved = localStorage.getItem(STORAGE_KEY) || localStorage.getItem(LEGACY_KEY);
    if (saved) {
      const parsed = JSON.parse(saved);
      project = window.FVProject.migrateProject(parsed);
    }
  } catch (error) { console.warn("Could not read saved project", error); }
  activeScene = project.scenes[project.start] ? project.start : Object.keys(project.scenes)[0];

  const status = (message, isError = false) => {
    const el = $("#status");
    if (!el) return;
    el.textContent = message;
    el.style.color = isError ? "var(--danger)" : "var(--ok)";
  };

  let lastJson = JSON.stringify(project), undoStack = [], redoStack = [], lastPush = 0, saveTimer = null;
  function writeStorage(json, silent = true) {
    try {
      localStorage.setItem(STORAGE_KEY, json);
      const badge = $("#autosaveBadge");
      if (badge) {
        badge.textContent = "Saved ✓";
        clearTimeout(badge._t);
        badge._t = setTimeout(() => { badge.textContent = "Auto-Save Active"; }, 1400);
      }
      if (!silent) status("Project saved in browser storage.");
    } catch (error) {
      status("Storage is full. Use smaller images or Export JSON to back up your work.", true);
    }
  }
  function persistProject(silent = true) {
    project.title = $("#projectTitle")?.value.trim() || project.title || "FictionVisuals";
    project.exitUrl = $("#exitUrl")?.value.trim() ?? project.exitUrl ?? "";
    const json = JSON.stringify(project);
    if (json !== lastJson) {
      if (Date.now() - lastPush > 700) { undoStack.push(lastJson); if (undoStack.length > 80) undoStack.shift(); }
      lastPush = Date.now(); redoStack = []; lastJson = json;
    }
    clearTimeout(saveTimer);
    if (silent) saveTimer = setTimeout(() => writeStorage(json, true), 250);
    else writeStorage(json, false);
  }
  function travel(from, to, label) {
    if (!from.length) return status(`Nothing to ${label}.`, true);
    to.push(lastJson);
    lastJson = from.pop();
    project = JSON.parse(lastJson);
    if (!project.scenes[activeScene]) activeScene = Object.keys(project.scenes)[0];
    activeStep = Math.max(0, Math.min(activeStep, (getSceneSteps(activeScene).length || 1) - 1));
    lastPush = 0;
    render();
    writeStorage(lastJson, true);
    status(label === "undo" ? "Undid last change." : "Redid change.");
  }
  const undo = () => travel(undoStack, redoStack, "undo");
  const redo = () => travel(redoStack, undoStack, "redo");
  window.addEventListener("beforeunload", () => { try { localStorage.setItem(STORAGE_KEY, JSON.stringify(project)); } catch (e) {} });

  // Custom non-blocking Modal Helper (works inside sandboxed previews & iframes where window.prompt/confirm are blocked)
  function openModal({ title, message = "", withInput = false, defaultValue = "", confirmLabel = "Confirm", alertOnly = false }) {
    return new Promise((resolve) => {
      const modal = $("#studioModal");
      const titleEl = $("#modalTitle");
      const msgEl = $("#modalMessage");
      const inputWrap = $("#modalInputWrap");
      const inputEl = $("#modalInput");
      const cancelBtn = $("#modalCancel");
      const okBtn = $("#modalConfirm");

      titleEl.textContent = title;
      msgEl.textContent = message;
      inputWrap.hidden = !withInput;
      inputEl.value = defaultValue;
      okBtn.textContent = confirmLabel;
      modal.hidden = false;
      cancelBtn.hidden = alertOnly;
      msgEl.classList.toggle("issue-list", alertOnly);

      const cleanup = (result) => {
        modal.hidden = true;
        cancelBtn.removeEventListener("click", onCancel);
        okBtn.removeEventListener("click", onOk);
        inputEl.removeEventListener("keydown", onKey);
        resolve(result);
      };
      const onCancel = () => cleanup(null);
      const onOk = () => cleanup(withInput ? inputEl.value : true);
      const onKey = (e) => {
        if (e.key === "Enter") { e.preventDefault(); onOk(); }
        if (e.key === "Escape") { e.preventDefault(); onCancel(); }
      };

      cancelBtn.addEventListener("click", onCancel);
      okBtn.addEventListener("click", onOk);
      inputEl.addEventListener("keydown", onKey);
      if (withInput) {
        inputEl.focus();
        inputEl.select();
      } else {
        okBtn.focus();
      }
    });
  }

  const safeId = (value) => String(value || "").trim().toLowerCase().replace(/[^a-z0-9_-]+/g, "_").replace(/^_+|_+$/g, "");
  const getSceneSteps = (sceneId = activeScene) => window.FVProject.sceneToSteps(project.scenes[sceneId]);
  const setSceneSteps = (steps, sceneId = activeScene) => {
    project.scenes[sceneId] = window.FVProject.stepsToScene(steps, project.scenes[sceneId], sceneId);
  };
  const scene = () => getSceneSteps(activeScene);
  const getSceneLayers = (sceneId = activeScene) => project.scenes[sceneId]?.layers || [];
  const setSceneLayers = (layers, sceneId = activeScene) => {
    if (project.scenes[sceneId]) project.scenes[sceneId].layers = layers;
  };
  const isLayerAssetMissing = (asset) => Boolean(asset) && !project.backgrounds[asset] && !/^(url|#|linear|radial|rgb|data:|https?:|assets\/|\/|\.)/.test(asset);
  const escapeHtml = (value) => String(value ?? "").replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char]));
  const optionsMarkup = (items, selected, includeBlank = false) => {
    const options = includeBlank ? [["", "Narrator"]] : [];
    Object.keys(items).forEach((key) => options.push([key, key]));
    return options.map(([value, label]) => `<option value="${escapeHtml(value)}" ${value === selected ? "selected" : ""}>${escapeHtml(label)}</option>`).join("");
  };

  function retarget(oldId, newId) {
    Object.keys(project.scenes).forEach((sid) => {
      const steps = getSceneSteps(sid);
      steps.forEach((st) => {
        if (st.goto === oldId) st.goto = newId;
        (st.choice || []).forEach((o) => { if (o.goto === oldId) o.goto = newId; });
      });
      setSceneSteps(steps, sid);
    });
  }
  function countRefs(id) {
    let n = 0;
    Object.keys(project.scenes).forEach((sid) => getSceneSteps(sid).forEach((st) => {
      if (st.goto === id) n++;
      (st.choice || []).forEach((o) => { if (o.goto === id) n++; });
    }));
    return n;
  }
  const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));
  const POS = { farleft: 10, left: 22, center: 50, right: 78, farright: 90 };

  // Tab switching
  document.querySelectorAll(".studio-tab").forEach((tab) => {
    tab.addEventListener("click", () => {
      document.querySelectorAll(".studio-tab").forEach((t) => t.classList.remove("active"));
      document.querySelectorAll(".studio-view").forEach((v) => v.classList.remove("active"));
      tab.classList.add("active");
      $(`#tab-${tab.dataset.tab}`)?.classList.add("active");
      if (tab.dataset.tab === "pngmaker") refreshCutoutCharSelect();
    });
  });

  function render() {
    $("#projectTitle").value = project.title || "";
    $("#exitUrl").value = project.exitUrl || "";
    renderSceneList();
    renderStartSelect();
    renderSteps();
    renderAssets();
    renderDialogueStyleEditor();
    timelineCtrl?.render();
    refreshCutoutCharSelect();
  }

  function renderSceneList() {
    const list = $("#sceneList");
    list.replaceChildren();
    Object.keys(project.scenes).forEach((id) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = `scene-item${id === activeScene ? " active" : ""}`;
      const count = getSceneSteps(id).length;
      button.innerHTML = `<span class="step-label-text">${escapeHtml(id)}</span><span class="step-tag">${count}</span>`;
      button.addEventListener("click", () => { activeScene = id; activeStep = 0; renderSceneList(); renderSteps(); });
      list.appendChild(button);
    });
    $("#activeSceneTitle").textContent = `Scene: ${activeScene || "none"}`;
  }

  function renderStartSelect() {
    const select = $("#startScene");
    select.innerHTML = Object.keys(project.scenes).map((id) => `<option value="${escapeHtml(id)}" ${id === project.start ? "selected" : ""}>${escapeHtml(id)}</option>`).join("");
  }

  function getStepMeta(step) {
    if (Object.prototype.hasOwnProperty.call(step, "say")) {
      return { tag: "Say", cls: "", text: `${step.say || "Narrator"}: ${step.text || "(empty)"}` };
    }
    if (step.set) return { tag: "Flag", cls: "tag-choice", text: `Set ${step.set} = ${step.to === undefined || step.to === "" ? "true" : step.to}` };
    if (step.if !== undefined) return { tag: "If", cls: "tag-choice", text: `If ${step.if}${step.is ? " = " + step.is : ""} → ${step.goto || "?"}` };
    if (step.music !== undefined) return { tag: "Music", cls: "tag-bg", text: step.music ? `Play music → ${step.music}` : "Stop music" };
    if (step.sfx) return { tag: "SFX", cls: "tag-bg", text: `Sound effect → ${step.sfx}` };
    if (step.bg) return { tag: "BG", cls: "tag-bg", text: `Background → ${step.bg}` };
    if (step.show) return { tag: "Show", cls: "tag-show", text: `${step.show} (${step.sprite || "default"}) @ ${step.at || "center"}` };
    if (step.hide) return { tag: "Hide", cls: "", text: `Hide ${step.hide}` };
    if (step.choice) return { tag: "Choice", cls: "tag-choice", text: `${step.choice.length} branching option(s)` };
    if (step.goto) return { tag: "Jump", cls: "", text: `Go to → ${step.goto}` };
    if (step.shake) return { tag: "FX", cls: "", text: "Screen shake" };
    if (step.end) return { tag: "End", cls: "tag-end", text: step.label ? `Finish: ${step.label}` : "Finish / End Story" };
    return { tag: "Step", cls: "", text: "Step" };
  }

  function updateMiniStagePreview() {
    const miniBg = $("#miniBg");
    const miniFg = $("#miniFg");
    const miniChars = $("#miniChars");
    const miniDialogue = $("#miniDialogue");
    const miniName = $("#miniName");
    const miniTxt = $("#miniTxt");
    const miniChoices = $("#miniChoices");
    const miniEnd = $("#miniEndBadge");
    const badge = $("#previewStepBadge");
    if (!miniBg || !scene()) return;

    badge.textContent = scene().length ? `Step ${activeStep + 1} of ${scene().length}` : "Empty scene";
    miniBg.style.background = "linear-gradient(160deg, #f4c27f, #7a3d12)";
    miniBg.replaceChildren();
    if (miniFg) miniFg.replaceChildren();
    miniChars.replaceChildren();

    getSceneLayers().forEach((layer) => {
      if (layer.visible === false) return;
      const host = layer.role === "foreground" ? miniFg : miniBg;
      if (!host) return;
      const node = document.createElement("div");
      node.className = `stage-layer-node${layer.locked ? " locked" : ""}${selectedLayerId === layer.id ? " selected" : ""}`;
      const assetVal = project.backgrounds[layer.asset] || layer.asset || "";
      if (/^(data:|https?:|assets\/|\/|\.)/.test(assetVal) && !assetVal.startsWith("url(")) {
        node.style.backgroundImage = `url(${assetVal})`;
      } else {
        node.style.background = assetVal;
      }
      node.style.backgroundPosition = "center";
      node.style.backgroundRepeat = "no-repeat";
      node.style.backgroundSize = layer.fit === "contain" ? "contain" : layer.fit === "custom" ? `${Math.round((layer.scale || 1) * 100)}%` : "cover";
      node.style.opacity = String(layer.opacity ?? 1);
      node.style.transform = `translate(${layer.x || 0}%, ${layer.y || 0}%) scale(${layer.fit === "custom" ? 1 : (layer.scale || 1)})`;
      if (!layer.locked) {
        node.title = `Select layer: ${layer.name}`;
        node.addEventListener("click", (e) => {
          e.stopPropagation();
          selectStageLayer(layer.id);
        });
      }
      host.appendChild(node);
    });
    renderComposerLayers();
    miniDialogue.style.display = "none";
    miniChoices.style.display = "none";
    miniChoices.replaceChildren();
    if (miniEnd) miniEnd.hidden = true;

    const castOnStage = {};
    let lastSay = null;
    let activeChoices = null;
    let isEnded = false;

    const limit = Math.min(activeStep, scene().length - 1);
    for (let i = 0; i <= limit; i++) {
      const st = scene()[i];
      if (!st) continue;
      if (st.bg) miniBg.style.background = project.backgrounds[st.bg] || st.bg;
      if (st.show && project.characters[st.show]) {
        const ch = project.characters[st.show];
        const prev = castOnStage[st.show] || { left: 50, y: 0, scale: 1, opacity: 1, rotation: 0, zOrder: 1, anchor: "bottom", locked: false, flip: false, sprite: Object.keys(ch.sprites || {})[0] || "normal" };
        const posMap = POS;
        castOnStage[st.show] = {
          left: st.x !== undefined ? Number(st.x) : (st.at !== undefined ? (posMap[st.at] ?? Number(st.at) ?? 50) : prev.left),
          y: st.y !== undefined ? Number(st.y) : prev.y,
          scale: st.scale !== undefined ? Number(st.scale) : prev.scale,
          opacity: st.opacity !== undefined ? Number(st.opacity) : prev.opacity,
          rotation: st.rotation !== undefined ? Number(st.rotation) : prev.rotation,
          zOrder: st.zOrder !== undefined ? Number(st.zOrder) : prev.zOrder,
          anchor: st.anchor || prev.anchor,
          locked: st.locked !== undefined ? Boolean(st.locked) : prev.locked,
          flip: st.flip !== undefined ? Boolean(st.flip) : prev.flip,
          sprite: st.sprite || prev.sprite
        };
      }
      if (st.hide) delete castOnStage[st.hide];
      if (Object.prototype.hasOwnProperty.call(st, "say")) {
        lastSay = st;
        activeChoices = null;
        isEnded = false;
        if (st.say && st.sprite && castOnStage[st.say]) {
          castOnStage[st.say].sprite = st.sprite;
        }
      }
      if (st.choice) {
        activeChoices = st.choice;
        isEnded = false;
      }
      if (st.end) {
        isEnded = true;
        activeChoices = null;
      }
    }

    Object.entries(castOnStage).forEach(([id, info]) => {
      const ch = project.characters[id];
      if (!ch) return;
      const wrap = document.createElement("div");
      wrap.className = `mini-spr mini-char${selectedStageChar === id ? " selected" : ""}`;
      if (info.flip) wrap.classList.add("flip");
      if (lastSay && lastSay.say && id !== lastSay.say) wrap.classList.add("dim");
      wrap.style.left = `${info.left}%`;
      wrap.style.bottom = `${info.y ?? 0}%`;
      wrap.style.opacity = String(info.opacity ?? 1);
      wrap.style.zIndex = String(info.zOrder ?? 1);
      wrap.style.transformOrigin = info.anchor === "center" ? "center center" : "bottom center";
      wrap.style.transform = `translateX(-50%) scale(${info.scale ?? 1}) rotate(${info.rotation ?? 0}deg)`;
      wrap.title = info.locked ? `${ch.name} (Locked)` : `Drag or click to select ${ch.name}`;
      wrap.addEventListener("pointerdown", (e) => {
        e.preventDefault();
        e.stopPropagation();
        selectStageCharacter(id);
        if (info.locked) return;
        const stageEl = $("#miniStage");
        if (!stageEl) return;
        const rect = stageEl.getBoundingClientRect();
        const startX = e.clientX;
        const startY = e.clientY;
        const origX = info.left;
        const origY = info.y ?? 0;
        const onMove = (ev) => {
          const dxPct = ((ev.clientX - startX) / rect.width) * 100;
          const dyPct = ((startY - ev.clientY) / rect.height) * 100;
          const nx = Math.round(Math.max(0, Math.min(100, origX + dxPct)) * 10) / 10;
          const ny = Math.round(Math.max(-20, Math.min(80, origY + dyPct)) * 10) / 10;
          wrap.style.left = `${nx}%`;
          wrap.style.bottom = `${ny}%`;
          const steps = scene();
          const st = steps[activeStep];
          if (st && st.show === id) {
            st.x = nx;
            st.y = ny;
          }
        };
        const onUp = () => {
          window.removeEventListener("pointermove", onMove);
          window.removeEventListener("pointerup", onUp);
          const steps = scene();
          if (steps[activeStep]?.show === id) {
            setSceneSteps(steps);
            renderStepEditor();
            persistProject(true);
          }
        };
        window.addEventListener("pointermove", onMove);
        window.addEventListener("pointerup", onUp);
      });
      const src = ch.sprites?.[info.sprite] || Object.values(ch.sprites || {})[0];
      if (src) {
        const img = document.createElement("img");
        img.src = src;
        img.alt = ch.name;
        wrap.appendChild(img);
      }
      miniChars.appendChild(wrap);
    });
    renderComposerCharList(castOnStage);

    if (lastSay && !isEnded) {
      const ch = project.characters[lastSay.say];
      miniDialogue.style.display = "block";
      miniName.textContent = ch ? ch.name : "";
      miniTxt.textContent = lastSay.text || "";
      window.FVProject.applyDialogueStyle(
        { box: miniDialogue, nameEl: miniName, txtEl: miniTxt },
        window.FVProject.getEffectiveDialogueStyle(project, activeScene),
        { isNarration: !ch, speakerColor: ch ? (ch.color || "var(--sky)") : "" }
      );
    }

    if (activeChoices && activeChoices.length) {
      miniChoices.style.display = "flex";
      activeChoices.forEach((opt) => {
        const pill = document.createElement("div");
        pill.className = "mini-choice-pill";
        pill.textContent = `${opt.text} → ${opt.goto}`;
        miniChoices.appendChild(pill);
      });
      window.FVProject.applyDialogueStyle({ choicesEl: miniChoices }, window.FVProject.getEffectiveDialogueStyle(project, activeScene));
    }

    if (isEnded && miniEnd) {
      miniEnd.hidden = false;
    }
  }

  function renderSteps() {
    const list = $("#stepList");
    list.replaceChildren();
    if (!scene()) {
      list.innerHTML = '<div class="empty-state">Create a scene to begin.</div>';
      $("#stepEditor").textContent = "No scene selected.";
      return;
    }
    scene().forEach((step, index) => {
      const meta = getStepMeta(step);
      const button = document.createElement("button");
      button.type = "button";
      button.className = `step-item${index === activeStep ? " active" : ""}`;
      button.innerHTML = `<span class="step-label-text">${index + 1}. ${escapeHtml(meta.text)}</span><span class="step-tag ${meta.cls}">${escapeHtml(meta.tag)}</span>`;
      button.addEventListener("click", () => { selectedLayerId = null; selectedStageChar = null; activeStep = index; renderSteps(); });
      button.draggable = true;
      button.addEventListener("dragstart", (e) => { e.dataTransfer.setData("text/plain", String(index)); button.classList.add("dragging"); });
      button.addEventListener("dragend", () => button.classList.remove("dragging"));
      button.addEventListener("dragover", (e) => { e.preventDefault(); button.classList.add("drag-over"); });
      button.addEventListener("dragleave", () => button.classList.remove("drag-over"));
      button.addEventListener("drop", (e) => {
        e.preventDefault();
        const from = Number(e.dataTransfer.getData("text/plain"));
        if (Number.isNaN(from) || from === index) return renderSteps();
        const steps = scene();
        const [moved] = steps.splice(from, 1);
        steps.splice(index, 0, moved);
        setSceneSteps(steps);
        activeStep = index;
        renderSteps();
        persistProject(true);
      });
      list.appendChild(button);
    });
    const activeEl = list.children[activeStep];
    if (activeEl) {
      const top = activeEl.offsetTop;
      const bottom = top + activeEl.offsetHeight;
      if (top < list.scrollTop) list.scrollTop = top;
      else if (bottom > list.scrollTop + list.clientHeight) list.scrollTop = bottom - list.clientHeight;
    }
    renderStepEditor();
    updateMiniStagePreview();
  }

  function renderComposerCharList(castOnStage) {
    const host = $("#composerCharList");
    if (!host) return;
    const entries = Object.entries(castOnStage || {});
    if (!entries.length) {
      host.className = "composer-char-list muted";
      host.textContent = "No characters on stage at this step.";
      return;
    }
    host.className = "composer-char-list";
    host.replaceChildren();
    entries.forEach(([id, info]) => {
      const ch = project.characters[id];
      if (!ch) return;
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `composer-char-item${selectedStageChar === id ? " active" : ""}`;
      btn.innerHTML = `<span>${escapeHtml(ch.name)}</span><span class="mini-badge">${escapeHtml(info.sprite || "normal")}</span>`;
      btn.addEventListener("click", () => selectStageCharacter(id));
      host.appendChild(btn);
    });
  }

  function selectStageCharacter(charId) {
    selectedStageChar = charId;
    const steps = scene();
    let matchIdx = -1;
    for (let i = Math.min(activeStep, steps.length - 1); i >= 0; i--) {
      if (steps[i]?.show === charId || steps[i]?.say === charId) { matchIdx = i; break; }
    }
    if (matchIdx === -1) {
      matchIdx = steps.findIndex((s) => s?.show === charId || s?.say === charId);
    }
    if (matchIdx >= 0) activeStep = matchIdx;
    const badge = $("#composerSelectionBadge");
    if (badge) {
      const ch = project.characters[charId];
      badge.textContent = ch ? `Character: ${ch.name}` : "Scene / Step";
    }
    renderSteps();
  }

  function renderComposerLayers() {
    const host = $("#composerLayerList");
    if (!host) return;
    const layers = getSceneLayers();
    if (!layers.length) {
      host.className = "composer-char-list muted";
      host.textContent = "No extra layers. Use + BG or + FG to compose.";
      return;
    }
    host.className = "composer-char-list";
    host.replaceChildren();
    layers.forEach((layer) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `composer-char-item${selectedLayerId === layer.id ? " active" : ""}`;
      const warn = isLayerAssetMissing(layer.asset) ? `<span class="layer-warn-badge" title="Missing asset">⚠</span>` : "";
      const roleTag = layer.role === "foreground" ? "FG" : "BG";
      const flags = `${layer.visible === false ? "🙈" : ""}${layer.locked ? "🔒" : ""}`;
      btn.innerHTML = `<span>${escapeHtml(layer.name)} ${warn}</span><span class="mini-badge">${roleTag}${flags ? " " + flags : ""}</span>`;
      btn.addEventListener("click", () => selectStageLayer(layer.id));
      host.appendChild(btn);
    });
  }

  function selectStageLayer(layerId) {
    selectedLayerId = layerId;
    selectedStageChar = null;
    const layer = getSceneLayers().find((l) => l.id === layerId);
    const badge = $("#composerSelectionBadge");
    if (badge) badge.textContent = layer ? `Layer: ${layer.name}` : "Scene / Step";
    renderLayerEditor(layer);
    updateMiniStagePreview();
  }

  function addSceneLayer(role) {
    const layers = getSceneLayers().slice();
    const firstBg = Object.keys(project.backgrounds || {})[0] || "";
    const layer = {
      id: window.FVProject.createId("layer"),
      name: role === "foreground" ? `Foreground ${layers.filter((l) => l.role === "foreground").length + 1}` : `Background ${layers.filter((l) => l.role !== "foreground").length + 1}`,
      role,
      asset: firstBg,
      visible: true,
      locked: false,
      x: 0,
      y: 0,
      scale: 1,
      opacity: 1,
      fit: "cover",
      parallax: 0
    };
    layers.push(layer);
    setSceneLayers(layers);
    selectedLayerId = layer.id;
    selectedStageChar = null;
    persistProject(true);
    selectStageLayer(layer.id);
    status(`Added ${role} layer "${layer.name}".`);
  }

  $("#addBgLayerBtn")?.addEventListener("click", () => addSceneLayer("background"));
  $("#addFgLayerBtn")?.addEventListener("click", () => addSceneLayer("foreground"));

  function renderLayerEditor(layer) {
    const host = $("#stepEditor");
    if (!host) return;
    if (!layer) {
      host.textContent = "Select a step or stage object to edit its properties.";
      return;
    }
    const missing = isLayerAssetMissing(layer.asset);
    let html = missing ? `<p class="layer-warn-badge">⚠ Asset “${escapeHtml(layer.asset)}” not found in Backgrounds.</p>` : "";
    html += `<div class="inline-fields">`;
    html += field("Layer name", `<input type="text" data-layer-key="name" value="${escapeHtml(layer.name)}">`);
    html += field("Role", `<select data-layer-key="role"><option value="background"${layer.role !== "foreground" ? " selected" : ""}>Background</option><option value="foreground"${layer.role === "foreground" ? " selected" : ""}>Foreground</option></select>`);
    html += `</div>`;
    html += field("Background / Asset", `<select data-layer-key="asset">${optionsMarkup(project.backgrounds, layer.asset, true)}</select>`);
    html += field("Or upload local image", `<input type="file" id="layerImageUpload" accept="image/*">`);
    html += `<div class="inline-fields">`;
    html += field("Fit mode", `<select data-layer-key="fit"><option value="cover"${layer.fit === "cover" ? " selected" : ""}>Cover</option><option value="contain"${layer.fit === "contain" ? " selected" : ""}>Contain</option><option value="custom"${layer.fit === "custom" ? " selected" : ""}>Custom</option></select>`);
    html += field("Opacity", `<input type="number" step="0.05" min="0" max="1" data-layer-key="opacity" value="${layer.opacity ?? 1}">`);
    html += `</div>`;
    html += `<div class="inline-fields">`;
    html += field("Offset X (%)", `<input type="number" step="1" data-layer-key="x" value="${layer.x ?? 0}">`);
    html += field("Offset Y (%)", `<input type="number" step="1" data-layer-key="y" value="${layer.y ?? 0}">`);
    html += `</div>`;
    html += `<div class="inline-fields">`;
    html += field("Scale", `<input type="number" step="0.05" min="0.1" max="5" data-layer-key="scale" value="${layer.scale ?? 1}">`);
    html += field("Parallax", `<input type="number" step="0.1" min="-2" max="2" data-layer-key="parallax" value="${layer.parallax ?? 0}">`);
    html += `</div>`;
    html += `<div class="inline-fields">`;
    html += `<label class="checkbox-row"><input type="checkbox" data-layer-key="visible"${layer.visible !== false ? " checked" : ""}> Visible</label>`;
    html += `<label class="checkbox-row"><input type="checkbox" data-layer-key="locked"${layer.locked ? " checked" : ""}> Locked</label>`;
    html += `</div>`;
    html += `<div class="add-row" style="margin-top:10px;">
      <button class="ui-btn compact-btn" type="button" id="layerUpBtn">↑</button>
      <button class="ui-btn compact-btn" type="button" id="layerDownBtn">↓</button>
      <button class="ui-btn compact-btn" type="button" id="layerDupBtn">Duplicate</button>
      <button class="ui-btn compact-btn" type="button" id="layerResetBtn">Reset Transform</button>
      <button class="ui-btn danger compact-btn" type="button" id="layerDelBtn">Delete</button>
    </div>`;
    host.innerHTML = html;

    const commitLayer = () => {
      setSceneLayers(getSceneLayers());
      updateMiniStagePreview();
      persistProject(true);
    };

    host.querySelectorAll("[data-layer-key]").forEach((ctrl) => {
      const update = () => {
        const k = ctrl.dataset.layerKey;
        if (k === "visible" || k === "locked") layer[k] = ctrl.checked;
        else if (["x", "y", "scale", "opacity", "parallax"].includes(k)) layer[k] = Number(ctrl.value) || 0;
        else layer[k] = ctrl.value;
        commitLayer();
      };
      ctrl.addEventListener("input", update);
      ctrl.addEventListener("change", update);
    });

    $("#layerImageUpload")?.addEventListener("change", async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      try {
        const dataUrl = await downscale(file, { max: 1400, type: "image/png" });
        layer.asset = dataUrl;
        commitLayer();
        status(`Loaded image for layer "${layer.name}".`);
      } catch (err) {
        status("Could not load layer image.", true);
      }
    });

    $("#layerResetBtn")?.addEventListener("click", () => {
      layer.x = 0; layer.y = 0; layer.scale = 1; layer.opacity = 1; layer.fit = "cover"; layer.parallax = 0;
      renderLayerEditor(layer);
      commitLayer();
    });

    const moveLayer = (dir) => {
      const layers = getSceneLayers().slice();
      const idx = layers.findIndex((l) => l.id === layer.id);
      const target = idx + dir;
      if (idx < 0 || target < 0 || target >= layers.length) return;
      [layers[idx], layers[target]] = [layers[target], layers[idx]];
      setSceneLayers(layers);
      updateMiniStagePreview();
      persistProject(true);
    };
    $("#layerUpBtn")?.addEventListener("click", () => moveLayer(-1));
    $("#layerDownBtn")?.addEventListener("click", () => moveLayer(1));
    $("#layerDupBtn")?.addEventListener("click", () => {
      const layers = getSceneLayers().slice();
      const copy = { ...clone(layer), id: window.FVProject.createId("layer"), name: `${layer.name} Copy` };
      layers.push(copy);
      setSceneLayers(layers);
      selectStageLayer(copy.id);
      persistProject(true);
    });
    $("#layerDelBtn")?.addEventListener("click", () => {
      const layers = getSceneLayers().filter((l) => l.id !== layer.id);
      setSceneLayers(layers);
      selectedLayerId = null;
      renderStepEditor();
      updateMiniStagePreview();
      persistProject(true);
    });
  }

  $("#jumpToCastTab")?.addEventListener("click", () => {
    document.querySelector('.studio-tab[data-tab="cast"]')?.click();
  });

  function field(label, control) { return `<div class="field"><label>${label}</label>${control}</div>`; }
  function selectInput(label, key, markup) { return field(label, `<select data-key="${key}">${markup}</select>`); }

  function renderStepEditor() {
    if (selectedLayerId) {
      const layer = getSceneLayers().find((l) => l.id === selectedLayerId);
      if (layer) return renderLayerEditor(layer);
      selectedLayerId = null;
    }
    const host = $("#stepEditor");
    const steps = scene();
    const step = steps?.[activeStep];
    if (!step) { host.textContent = "Select a step to edit its properties."; return; }
    let html = "";
    if (Object.prototype.hasOwnProperty.call(step, "say")) {
      html += `<div class="inline-fields">`;
      html += selectInput("Speaker", "say", optionsMarkup(project.characters, step.say, true));
      if (step.say && project.characters[step.say]) {
        html += selectInput("Expression", "sprite", optionsMarkup(project.characters[step.say].sprites || {}, step.sprite || Object.keys(project.characters[step.say].sprites || {})[0]));
      } else {
        html += `<div></div>`;
      }
      html += `</div>`;
      html += field("Dialogue text", `<textarea data-key="text">${escapeHtml(step.text || "")}</textarea>`);
    } else if (step.bg) {
      html += selectInput("Background", "bg", optionsMarkup(project.backgrounds, step.bg));
    } else if (step.show) {
      const xVal = step.x !== undefined ? step.x : (POS[step.at] ?? Number(step.at) ?? 50);
      html += `<div class="inline-fields">`;
      html += selectInput("Character", "show", optionsMarkup(project.characters, step.show));
      html += selectInput("Preset", "at", Object.keys(POS).map((pos) => `<option ${step.at === pos ? "selected" : ""}>${pos}</option>`).join(""));
      html += `</div>`;
      const sprites = project.characters[step.show]?.sprites || {};
      html += `<div class="inline-fields">`;
      html += selectInput("Expression", "sprite", optionsMarkup(sprites, step.sprite || Object.keys(sprites)[0]));
      html += selectInput("Anchor", "anchor", `<option value="bottom"${step.anchor !== "center" ? " selected" : ""}>Bottom</option><option value="center"${step.anchor === "center" ? " selected" : ""}>Center</option>`);
      html += `</div>`;
      html += `<div class="inline-fields">`;
      html += field("X (%)", `<input type="number" step="0.5" min="0" max="100" data-key="x" value="${xVal}">`);
      html += field("Y (%)", `<input type="number" step="0.5" min="-20" max="80" data-key="y" value="${step.y ?? 0}">`);
      html += `</div>`;
      html += `<div class="inline-fields">`;
      html += field("Scale", `<input type="number" step="0.05" min="0.2" max="3" data-key="scale" value="${step.scale ?? 1}">`);
      html += field("Opacity", `<input type="number" step="0.05" min="0" max="1" data-key="opacity" value="${step.opacity ?? 1}">`);
      html += `</div>`;
      html += `<div class="inline-fields">`;
      html += field("Rotation (deg)", `<input type="number" step="1" min="-180" max="180" data-key="rotation" value="${step.rotation ?? 0}">`);
      html += field("Z-Order", `<input type="number" step="1" min="0" max="50" data-key="zOrder" value="${step.zOrder ?? 1}">`);
      html += `</div>`;
      html += `<div class="inline-fields">`;
      html += field("Flip horizontally", `<input type="checkbox" data-key="flip" ${step.flip ? "checked" : ""}>`);
      html += field("Lock movement", `<input type="checkbox" data-key="locked" ${step.locked ? "checked" : ""}>`);
      html += `</div>`;
      html += `<button type="button" class="ui-btn subtle-btn compact-btn" id="resetCharTransformBtn">Reset Transform</button>`;
    } else if (step.hide) {
      html += selectInput("Character to hide", "hide", optionsMarkup(project.characters, step.hide));
    } else if (step.choice) {
      step.choice = step.choice || [];
      const rows = step.choice.map((opt, idx) => `
        <div class="choice-row-card" data-choice-idx="${idx}">
          <input type="text" data-choice-text="${idx}" value="${escapeHtml(opt.text)}" placeholder="Button label">
          <select data-choice-goto="${idx}">${optionsMarkup(project.scenes, opt.goto)}</select>
          <button type="button" class="ui-btn danger compact-btn" data-remove-choice="${idx}">✕</button>
          <div class="choice-cond">
            <input type="text" data-choice-if="${idx}" value="${escapeHtml(opt.if || "")}" placeholder="Only show if flag…">
            <input type="text" data-choice-set="${idx}" value="${escapeHtml(opt.set || "")}" placeholder="Sets flag when picked…">
          </div>
        </div>
      `).join("");
      html += `<div class="field"><label>Branching choice buttons</label><div class="choice-builder-list">${rows}</div></div>`;
      html += `<button type="button" class="ui-btn subtle-btn compact-btn" id="addChoiceOptionBtn">+ Add choice option</button>`;
    } else if (step.set) {
      html += `<div class="inline-fields">${field("Flag name", `<input type="text" data-key="set" value="${escapeHtml(step.set)}">`)}${field("Value (blank = true)", `<input type="text" data-key="to" value="${escapeHtml(step.to ?? "")}">`)}</div>`;
      html += '<p class="muted">Flags are remembered during play and saved with bookmarks and slots.</p>';
    } else if (step.if !== undefined) {
      html += `<div class="inline-fields">${field("If flag", `<input type="text" data-key="if" value="${escapeHtml(step.if)}">`)}${field("equals (blank = is set)", `<input type="text" data-key="is" value="${escapeHtml(step.is ?? "")}">`)}</div>`;
      html += selectInput("…then jump to", "goto", optionsMarkup(project.scenes, step.goto));
      html += '<p class="muted">If the condition fails, the story simply continues with the next step.</p>';
    } else if (step.music !== undefined) {
      html += field("Track", `<select data-key="music"><option value="">(stop music)</option>${optionsMarkup(project.audio || {}, step.music)}</select>`);
    } else if (step.sfx) {
      html += selectInput("Sound effect", "sfx", optionsMarkup(project.audio || {}, step.sfx));
    } else if (step.goto) {
      html += selectInput("Jump to scene", "goto", optionsMarkup(project.scenes, step.goto));
    } else if (step.shake) {
      html = '<p class="muted">Triggers a brief camera shake effect on the stage.</p>';
    } else if (step.end) {
      html = field("Finish screen subtitle", `<input type="text" data-key="label" value="${escapeHtml(step.label || "")}" placeholder="You reached the finish of the story.">`);
      html += '<p class="muted">Stops playback on the Finish screen without looping back to the beginning.</p>';
    }

    host.innerHTML = html || '<p class="muted">This step has no editable properties.</p>';

    host.querySelectorAll("[data-key]").forEach((control) => {
      const update = () => {
        const key = control.dataset.key;
        if (key === "flip" || key === "locked") step[key] = control.checked;
        else if (["x", "y", "scale", "opacity", "rotation", "zOrder"].includes(key)) step[key] = Number(control.value) || 0;
        else step[key] = control.value;
        if (key === "at" && POS[step.at] !== undefined) {
          step.x = POS[step.at];
          const xInp = host.querySelector('[data-key="x"]');
          if (xInp) xInp.value = step.x;
        }
        if (key === "say" || key === "show") {
          const sp = project.characters[step[key]]?.sprites || {};
          if (step.sprite && !sp[step.sprite]) step.sprite = Object.keys(sp)[0] || "normal";
          renderStepEditor();
        }
        setSceneSteps(steps);
        renderStepsKeepEditor();
        updateMiniStagePreview();
        persistProject(true);
      };
      control.addEventListener("input", update);
      control.addEventListener("change", update);
    });

    $("#resetCharTransformBtn")?.addEventListener("click", () => {
      if (!step || !step.show) return;
      step.x = POS[step.at] ?? 50;
      step.y = 0;
      step.scale = 1;
      step.opacity = 1;
      step.rotation = 0;
      step.zOrder = 1;
      step.anchor = "bottom";
      step.flip = false;
      setSceneSteps(steps);
      renderStepEditor();
      updateMiniStagePreview();
      persistProject(true);
    });

    host.querySelectorAll("[data-choice-text]").forEach((inp) => {
      inp.addEventListener("input", () => {
        const idx = Number(inp.dataset.choiceText);
        if (step.choice[idx]) step.choice[idx].text = inp.value;
        setSceneSteps(steps);
        renderStepsKeepEditor();
        updateMiniStagePreview();
        persistProject(true);
      });
      window.FVProject.applyDialogueStyle({ choicesEl: miniChoices }, window.FVProject.getEffectiveDialogueStyle(project, activeScene));
    });
    [["if", "data-choice-if"], ["set", "data-choice-set"]].forEach(([prop, attr]) => {
      host.querySelectorAll(`[${attr}]`).forEach((inp) => inp.addEventListener("input", () => {
        const opt = step.choice[Number(inp.getAttribute(attr))];
        if (!opt) return;
        if (inp.value.trim()) opt[prop] = inp.value.trim(); else delete opt[prop];
        setSceneSteps(steps);
        persistProject(true);
      }));
    });
    host.querySelectorAll("[data-choice-goto]").forEach((sel) => {
      sel.addEventListener("change", () => {
        const idx = Number(sel.dataset.choiceGoto);
        if (step.choice[idx]) step.choice[idx].goto = sel.value;
        setSceneSteps(steps);
        updateMiniStagePreview();
        persistProject(true);
      });
      window.FVProject.applyDialogueStyle({ choicesEl: miniChoices }, window.FVProject.getEffectiveDialogueStyle(project, activeScene));
    });
    host.querySelectorAll("[data-remove-choice]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const idx = Number(btn.dataset.removeChoice);
        step.choice.splice(idx, 1);
        setSceneSteps(steps);
        renderStepEditor();
        renderStepsKeepEditor();
        updateMiniStagePreview();
        persistProject(true);
      });
      window.FVProject.applyDialogueStyle({ choicesEl: miniChoices }, window.FVProject.getEffectiveDialogueStyle(project, activeScene));
    });
    $("#addChoiceOptionBtn")?.addEventListener("click", () => {
      const firstScene = Object.keys(project.scenes)[0] || activeScene;
      step.choice.push({ text: "New option", goto: firstScene });
      setSceneSteps(steps);
      renderStepEditor();
      renderStepsKeepEditor();
      updateMiniStagePreview();
      persistProject(true);
    });
  }

  function renderStepsKeepEditor() {
    const buttons = [...$("#stepList").children];
    if (buttons[activeStep]) {
      const meta = getStepMeta(scene()[activeStep]);
      buttons[activeStep].querySelector(".step-label-text").textContent = `${activeStep + 1}. ${meta.text}`;
    }
  }

  function usageOf(kind, id) {
    let n = 0;
    Object.keys(project.scenes).forEach((sid) => getSceneSteps(sid).forEach((st) => {
      if (kind === "bg" && st.bg === id) n++;
      if (kind === "char" && (st.say === id || st.show === id || st.hide === id)) n++;
    }));
    return n;
  }
  function iconButton(label, cls, fn) {
    const b = document.createElement("button");
    b.type = "button"; b.className = `ui-btn compact-btn ${cls}`.trim(); b.textContent = label;
    b.addEventListener("click", fn);
    return b;
  }
  function renderAudio() {
    const box = $("#audioList"); if (!box) return;
    box.replaceChildren();
    Object.entries(project.audio || {}).forEach(([id, src]) => {
      const row = document.createElement("div"); row.className = "asset-row";
      const info = document.createElement("div"); info.className = "info";
      info.innerHTML = `<strong>${escapeHtml(id)}</strong><br><span class="muted">${src.startsWith("data:") ? "[embedded audio]" : escapeHtml(src)}</span>`;
      const play = iconButton("▶", "", () => { const a = new Audio(src); a.play().catch(() => status("Could not play this file.", true)); setTimeout(() => a.pause(), 4000); });
      const del = iconButton("✕", "danger", () => { delete project.audio[id]; renderAudio(); renderSteps(); persistProject(true); });
      row.append(info, play, del); box.appendChild(row);
    });
    if (!box.children.length) box.innerHTML = '<p class="muted">No audio yet.</p>';
  }
  function renderAssets() {
    project.audio = project.audio || {};
    renderAudio();
    const bgBox = $("#backgroundList"), chBox = $("#characterList");
    bgBox.replaceChildren(); chBox.replaceChildren();
    Object.entries(project.backgrounds).forEach(([id, value]) => {
      const row = document.createElement("div"); row.className = "asset-row";
      const thumb = document.createElement("div"); thumb.className = "thumb"; thumb.style.background = value;
      const info = document.createElement("div"); info.className = "info";
      info.innerHTML = `<strong>${escapeHtml(id)}</strong><br><span class="muted">${usageOf("bg", id)} use(s)</span>`;
      row.append(thumb, info,
        iconButton("Edit", "", () => { $("#bgId").value = id; $("#bgPath").value = ""; status(`Editing “${id}”: enter a new path or upload, then click Add / update.`); }),
        iconButton("✕", "danger", async () => {
          if (!(await openModal({ title: "Delete background", message: `Delete “${id}”? ${usageOf("bg", id)} step(s) use it.`, confirmLabel: "Delete" }))) return;
          delete project.backgrounds[id]; renderAssets(); renderSteps(); persistProject(true);
        }));
      bgBox.appendChild(row);
    });
    if (!bgBox.children.length) bgBox.innerHTML = '<p class="muted">No backgrounds yet.</p>';
    Object.entries(project.characters).forEach(([id, ch]) => {
      const row = document.createElement("div"); row.className = "asset-row";
      const info = document.createElement("div"); info.className = "info";
      info.innerHTML = `<strong style="color:${escapeHtml(ch.color || "#d9731f")}">${escapeHtml(ch.name)}</strong> <span class="muted">(${escapeHtml(id)}) · ${usageOf("char", id)} use(s)</span>`;
      const chips = document.createElement("div"); chips.style.cssText = "display:flex;gap:8px;flex-wrap:wrap;width:100%";
      Object.entries(ch.sprites || {}).forEach(([expr, src]) => {
        const chip = document.createElement("div"); chip.className = "sprite-chip"; chip.title = expr;
        const img = document.createElement("img"); img.src = src; img.alt = expr;
        const x = document.createElement("button"); x.type = "button"; x.textContent = "×"; x.title = `Remove “${expr}”`;
        x.addEventListener("click", () => {
          if (Object.keys(ch.sprites).length <= 1) return status("A character needs at least one expression.", true);
          delete ch.sprites[expr]; renderAssets(); renderSteps(); persistProject(true);
        });
        chip.append(img, x); chips.appendChild(chip);
      });
      row.append(info,
        iconButton("Edit", "", () => { $("#charId").value = id; $("#charName").value = ch.name; $("#charColor").value = ch.color || "#d9731f"; $("#charSprites").value = ""; status(`Editing “${ch.name}”: new expressions are added to existing ones.`); }),
        iconButton("✕", "danger", async () => {
          if (!(await openModal({ title: "Delete character", message: `Delete “${ch.name}”? ${usageOf("char", id)} step(s) use them.`, confirmLabel: "Delete" }))) return;
          delete project.characters[id]; renderAssets(); renderSteps(); refreshCutoutCharSelect(); persistProject(true);
        }), chips);
      chBox.appendChild(row);
    });
    if (!chBox.children.length) chBox.innerHTML = '<p class="muted">No characters yet.</p>';
  }

  function refreshCutoutCharSelect() {
    const sel = $("#cutoutCharSelect");
    if (!sel) return;
    const keys = Object.keys(project.characters);
    sel.innerHTML = keys.map((k) => `<option value="${escapeHtml(k)}">${escapeHtml(project.characters[k].name)} (${escapeHtml(k)})</option>`).join("");
  }

  function downscale(file, { max, type }) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        const k = Math.min(1, max / Math.max(img.width, img.height));
        const c = document.createElement("canvas");
        c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
        const g = c.getContext("2d");
        if (type === "image/jpeg") { g.fillStyle = "#000"; g.fillRect(0, 0, c.width, c.height); }
        g.drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url);
        resolve(c.toDataURL(type, 0.86));
      };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("Not a readable image")); };
      img.src = url;
    });
  }
  const pendingBg = { data: "" }, pendingSprites = {};
  const UPLOADED = "[uploaded image]";

  function readFileAsDataUrl(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(file);
    });
  }

  function addStep(type) {
    if (!scene()) return status("Create a scene first.", true);
    const firstCharacter = Object.keys(project.characters)[0] || "";
    const firstBackground = Object.keys(project.backgrounds)[0] || "";
    const firstScene = Object.keys(project.scenes)[0] || activeScene;
    const templates = {
      say: { say: firstCharacter, text: "Write dialogue here." },
      bg: { bg: firstBackground },
      show: { show: firstCharacter, at: "center", sprite: firstCharacter ? Object.keys(project.characters[firstCharacter].sprites || {})[0] || "normal" : "normal" },
      hide: { hide: firstCharacter },
      choice: { choice: [{ text: "Continue", goto: firstScene }] },
      goto: { goto: firstScene },
      shake: { shake: true },
      set: { set: "flag", to: "" },
      if: { if: "flag", is: "", goto: firstScene },
      music: { music: Object.keys(project.audio || {})[0] || "" },
      sfx: { sfx: Object.keys(project.audio || {})[0] || "" },
      end: { end: true, label: "You reached the finish of the story." }
    };
    const steps = scene();
    const insertIdx = steps.length ? activeStep + 1 : 0;
    steps.splice(insertIdx, 0, clone(templates[type]));
    setSceneSteps(steps);
    activeStep = insertIdx;
    renderSceneList();
    renderSteps();
    persistProject(true);
    status(`Added ${type.toUpperCase()} step.`);
  }

  // ==================== CUTTABLE PNG STUDIO ====================
  const pngCanvas = $("#pngWorkCanvas");
  const pngCtx = pngCanvas?.getContext("2d");
  let loadedSourceImg = null;
  let pngToolMode = "sample";
  let painting = false;
  let pngUndoStack = [];

  function pushPngUndo() {
    if (!pngCtx) return;
    if (pngUndoStack.length > 12) pngUndoStack.shift();
    pngUndoStack.push(pngCtx.getImageData(0, 0, pngCanvas.width, pngCanvas.height));
  }

  function setPngToolMode(mode) {
    pngToolMode = mode;
    $("#eyedropperBtn")?.classList.toggle("primary", mode === "sample");
    $("#eraserPadBtn")?.classList.toggle("primary", mode === "eraser");
    $("#drawPadBtn")?.classList.toggle("primary", mode === "brush");
    const labels = { sample: "Mode: Sample Pixel", eraser: "Mode: Alpha Eraser", brush: "Mode: Brush" };
    if ($("#pngToolBadge")) $("#pngToolBadge").textContent = labels[mode] || "Mode: Sample Pixel";
  }
  setPngToolMode("sample");

  function drawLoadedImageWithZoom(pushUndo = false) {
    if (!pngCtx || !loadedSourceImg) return;
    if (pushUndo) pushPngUndo();
    const zoom = Number($("#cropZoom")?.value || 100) / 100;
    pngCtx.clearRect(0, 0, pngCanvas.width, pngCanvas.height);
    const scale = Math.min(pngCanvas.width / loadedSourceImg.width, pngCanvas.height / loadedSourceImg.height) * zoom;
    const dw = loadedSourceImg.width * scale;
    const dh = loadedSourceImg.height * scale;
    const dx = (pngCanvas.width - dw) / 2;
    const dy = pngCanvas.height - dh;
    pngCtx.drawImage(loadedSourceImg, dx, dy, dw, dh);
  }

  function hexToRgb(hex) {
    const clean = (hex || "#ffffff").replace("#", "");
    const num = parseInt(clean, 16);
    return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
  }

  function rgbToHex(r, g, b) {
    return "#" + [r, g, b].map((v) => v.toString(16).padStart(2, "0")).join("");
  }

  async function loadPngSource(file) {
    if (!file || !file.type.startsWith("image/")) return;
    const dataUrl = await readFileAsDataUrl(file);
    const img = new Image();
    img.onload = () => {
      loadedSourceImg = img;
      drawLoadedImageWithZoom(true);
      status(`Loaded "${file.name}" into Cuttable PNG Studio.`);
    };
    img.src = dataUrl;
  }
  $("#pngSourceInput")?.addEventListener("change", (e) => loadPngSource(e.target.files?.[0]));
  pngCanvas?.addEventListener("dragover", (e) => e.preventDefault());
  pngCanvas?.addEventListener("drop", (e) => { e.preventDefault(); loadPngSource(e.dataTransfer.files?.[0]); });
  window.addEventListener("paste", (e) => {
    if (!$("#tab-pngmaker")?.classList.contains("active")) return;
    const item = [...(e.clipboardData?.items || [])].find((i) => i.type.startsWith("image/"));
    if (item) loadPngSource(item.getAsFile());
  });

  $("#cropZoom")?.addEventListener("pointerdown", pushPngUndo);
  $("#cropZoom")?.addEventListener("input", (e) => {
    $("#zoomVal").textContent = `${e.target.value}%`;
    drawLoadedImageWithZoom();
  });

  $("#keyTolerance")?.addEventListener("input", (e) => {
    $("#toleranceVal").textContent = e.target.value;
  });

  $("#brushSize")?.addEventListener("input", (e) => {
    $("#brushVal").textContent = `${e.target.value}px`;
  });

  $("#applyBgKey")?.addEventListener("click", () => {
    if (!pngCtx) return;
    pushPngUndo();
    const [tr, tg, tb] = hexToRgb($("#keyColor").value);
    const limit = Number($("#keyTolerance").value || 38) * 2;
    const W = pngCanvas.width, H = pngCanvas.height;
    const frame = pngCtx.getImageData(0, 0, W, H);
    const d = frame.data;
    const matches = (i) => d[i + 3] > 0 && Math.hypot(d[i] - tr, d[i + 1] - tg, d[i + 2] - tb) <= limit;
    let removed = 0;
    if ($("#floodMode")?.checked) {
      const seen = new Uint8Array(W * H), stack = [];
      const push = (x, y) => { if (x < 0 || y < 0 || x >= W || y >= H) return; const p = y * W + x; if (!seen[p]) { seen[p] = 1; stack.push(p); } };
      for (let x = 0; x < W; x++) { push(x, 0); push(x, H - 1); }
      for (let y = 0; y < H; y++) { push(0, y); push(W - 1, y); }
      while (stack.length) {
        const p = stack.pop(), i = p * 4;
        if (d[i + 3] > 0 && !matches(i)) continue;
        if (d[i + 3] > 0) { d[i + 3] = 0; removed++; }
        const x = p % W, y = (p - x) / W;
        push(x + 1, y); push(x - 1, y); push(x, y + 1); push(x, y - 1);
      }
    } else {
      for (let i = 0; i < d.length; i += 4) if (matches(i)) { d[i + 3] = 0; removed++; }
    }
    pngCtx.putImageData(frame, 0, 0);
    status(removed ? `Removed ${removed.toLocaleString()} background pixels.` : "No pixels matched. Sample the background color or raise tolerance.", !removed);
  });

  $("#shrinkEdgeBtn")?.addEventListener("click", () => {
    if (!pngCtx) return;
    pushPngUndo();
    const W = pngCanvas.width, H = pngCanvas.height;
    const frame = pngCtx.getImageData(0, 0, W, H), src = new Uint8ClampedArray(frame.data), d = frame.data;
    const a = (x, y) => (x < 0 || y < 0 || x >= W || y >= H ? 0 : src[(y * W + x) * 4 + 3]);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4;
      if (src[i + 3] && (!a(x - 1, y) || !a(x + 1, y) || !a(x, y - 1) || !a(x, y + 1))) d[i + 3] = 0;
    }
    pngCtx.putImageData(frame, 0, 0);
    status("Shrunk the cutout edge by 1px.");
  });

  $("#eyedropperBtn")?.addEventListener("click", () => setPngToolMode("sample"));
  $("#eraserPadBtn")?.addEventListener("click", () => setPngToolMode("eraser"));
  $("#drawPadBtn")?.addEventListener("click", () => setPngToolMode("brush"));

  $("#undoPngBtn")?.addEventListener("click", () => {
    if (!pngCtx || !pngUndoStack.length) return status("Nothing to undo.", true);
    const prev = pngUndoStack.pop();
    pngCtx.putImageData(prev, 0, 0);
    status("Reverted last PNG canvas step.");
  });

  $("#clearPadBtn")?.addEventListener("click", () => {
    if (!pngCtx) return;
    pushPngUndo();
    loadedSourceImg = null;
    pngCtx.clearRect(0, 0, pngCanvas.width, pngCanvas.height);
    status("Cleared PNG canvas.");
  });

  function canvasCoords(event) {
    const rect = pngCanvas.getBoundingClientRect();
    const scaleX = pngCanvas.width / rect.width;
    const scaleY = pngCanvas.height / rect.height;
    return [(event.clientX - rect.left) * scaleX, (event.clientY - rect.top) * scaleY];
  }

  pngCanvas?.addEventListener("pointerdown", (e) => {
    if (!pngCtx) return;
    const [x, y] = canvasCoords(e);
    if (pngToolMode === "sample") {
      const pixel = pngCtx.getImageData(Math.floor(x), Math.floor(y), 1, 1).data;
      if (pixel[3] > 0) {
        $("#keyColor").value = rgbToHex(pixel[0], pixel[1], pixel[2]);
        status(`Sampled key color ${$("#keyColor").value}. Click "Remove key color" to cut it out.`);
      }
      return;
    }
    pushPngUndo();
    pngCanvas.setPointerCapture?.(e.pointerId);
    painting = true;
    pngCtx.save();
    pngCtx.globalCompositeOperation = pngToolMode === "eraser" ? "destination-out" : "source-over";
    pngCtx.beginPath();
    pngCtx.moveTo(x, y);
  });

  pngCanvas?.addEventListener("pointermove", (e) => {
    if (!painting || !pngCtx || pngToolMode === "sample") return;
    const [x, y] = canvasCoords(e);
    pngCtx.lineWidth = Number($("#brushSize")?.value || 18);
    pngCtx.lineCap = "round";
    pngCtx.strokeStyle = $("#brushColor")?.value || "#d9731f";
    pngCtx.lineTo(x, y);
    pngCtx.stroke();
  });

  window.addEventListener("pointerup", () => {
    if (painting && pngCtx) pngCtx.restore();
    painting = false;
  });

  function exportPng() {
    if (!$("#trimExport")?.checked) return pngCanvas.toDataURL("image/png");
    const W = pngCanvas.width, H = pngCanvas.height;
    const d = pngCtx.getImageData(0, 0, W, H).data;
    let x0 = W, y0 = H, x1 = -1, y1 = -1;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      if (d[(y * W + x) * 4 + 3] > 8) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    }
    if (x1 < 0) return pngCanvas.toDataURL("image/png");
    const c = document.createElement("canvas");
    c.width = x1 - x0 + 1; c.height = y1 - y0 + 1;
    c.getContext("2d").drawImage(pngCanvas, x0, y0, c.width, c.height, 0, 0, c.width, c.height);
    return c.toDataURL("image/png");
  }

  $("#downloadPngBtn")?.addEventListener("click", () => {
    if (!pngCanvas) return;
    const expr = safeId($("#cutoutExprName")?.value || "cutout") || "cutout";
    const charId = safeId($("#cutoutCharSelect")?.value || "character") || "character";
    const link = document.createElement("a");
    link.href = exportPng();
    link.download = `${charId}_${expr}.png`;
    link.click();
    status(`Downloaded transparent PNG: ${charId}_${expr}.png`);
  });

  $("#attachPngToCharBtn")?.addEventListener("click", () => {
    if (!pngCanvas) return;
    const charId = $("#cutoutCharSelect")?.value;
    const expr = safeId($("#cutoutExprName")?.value || "cutout") || "cutout";
    if (!charId || !project.characters[charId]) return status("Create or choose a character first.", true);
    project.characters[charId].sprites = project.characters[charId].sprites || {};
    project.characters[charId].sprites[expr] = exportPng();
    renderAssets();
    renderDialogueStyleEditor();
    timelineCtrl?.render();
    renderSteps();
    persistProject(true);
    status(`Attached cutout as "${expr}" for ${project.characters[charId].name}.`);
  });

  // ==================== SCENE & STEP MANAGEMENT ====================
  $("#previewCurrentScene")?.addEventListener("click", () => {
    persistProject(true);
    location.href = `index.html?autoplay=1&scene=${encodeURIComponent(activeScene)}`;
  });

  $("#projectTitle").addEventListener("input", (event) => { project.title = event.target.value; persistProject(true); });
  $("#exitUrl").addEventListener("input", (event) => { project.exitUrl = event.target.value.trim(); persistProject(true); });
  $("#startScene").addEventListener("change", (event) => { project.start = event.target.value; persistProject(true); });

  $("#addScene").addEventListener("click", async () => {
    const raw = await openModal({
      title: "Create New Scene",
      message: "Enter a unique scene ID (letters, numbers, _ or -):",
      withInput: true,
      defaultValue: `scene_${Object.keys(project.scenes).length + 1}`,
      confirmLabel: "Create Scene"
    });
    if (!raw) return;
    const id = safeId(raw);
    if (!id || project.scenes[id]) return status("That scene ID is empty or already exists.", true);
    project.scenes[id] = window.FVProject.stepsToScene([
      { say: "", text: "A new scene begins." },
      { end: true, label: `Finished scene "${id}".` }
    ], null, id);
    activeScene = id; activeStep = 0;
    if (!project.start) project.start = id;
    render();
    persistProject(true);
    status(`Created scene “${id}”.`);
  });

  $("#renameScene")?.addEventListener("click", async () => {
    if (!activeScene) return;
    const raw = await openModal({
      title: "Rename Scene",
      message: `Enter a new ID for scene "${activeScene}":`,
      withInput: true,
      defaultValue: activeScene,
      confirmLabel: "Rename"
    });
    if (!raw) return;
    const nextId = safeId(raw);
    if (!nextId || nextId === activeScene || project.scenes[nextId]) return status("Invalid or duplicate scene ID.", true);
    project.scenes = Object.fromEntries(Object.entries(project.scenes).map(([k, v]) => [k === activeScene ? nextId : k, k === activeScene ? { ...v, id: nextId } : v]));
    retarget(activeScene, nextId);
    if (project.start === activeScene) project.start = nextId;
    activeScene = nextId;
    render();
    persistProject(true);
    status(`Renamed scene to “${nextId}”.`);
  });

  $("#deleteScene").addEventListener("click", async () => {
    if (!activeScene || Object.keys(project.scenes).length <= 1) return status("Keep at least one scene in the project.", true);
    const confirmed = await openModal({
      title: "Delete Scene",
      message: `Delete scene “${activeScene}”? ${countRefs(activeScene)} choice(s)/jump(s) point to it and will be flagged by Check story.`,
      confirmLabel: "Delete Scene"
    });
    if (!confirmed) return;
    delete project.scenes[activeScene];
    activeScene = Object.keys(project.scenes)[0]; activeStep = 0;
    if (!project.scenes[project.start]) project.start = activeScene;
    render();
    persistProject(true);
    status("Scene deleted.");
  });

  document.querySelectorAll("[data-add]").forEach((button) => button.addEventListener("click", () => addStep(button.dataset.add)));

  $("#duplicateStep")?.addEventListener("click", () => {
    const steps = scene();
    if (!steps.length) return;
    const copy = clone(steps[activeStep]);
    steps.splice(activeStep + 1, 0, copy);
    setSceneSteps(steps);
    activeStep += 1;
    renderSceneList();
    renderSteps();
    persistProject(true);
    status("Duplicated step.");
  });

  $("#deleteStep").addEventListener("click", () => {
    const steps = scene();
    if (!steps.length) return;
    steps.splice(activeStep, 1);
    setSceneSteps(steps);
    activeStep = Math.max(0, Math.min(activeStep, steps.length - 1));
    renderSceneList();
    renderSteps();
    persistProject(true);
  });

  $("#stepUp").addEventListener("click", () => moveStep(-1));
  $("#stepDown").addEventListener("click", () => moveStep(1));
  function moveStep(direction) {
    const steps = scene();
    const target = activeStep + direction;
    if (!steps.length || target < 0 || target >= steps.length) return;
    [steps[activeStep], steps[target]] = [steps[target], steps[activeStep]];
    setSceneSteps(steps);
    activeStep = target;
    renderSteps();
    persistProject(true);
  }

  $("#bgFile").addEventListener("change", async (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    try {
      pendingBg.data = await downscale(file, { max: 1600, type: "image/jpeg" });
      $("#bgPath").value = UPLOADED;
      if (!$("#bgId").value.trim()) $("#bgId").value = safeId(file.name.replace(/\.[^.]+$/, ""));
      status(`Loaded “${file.name}” (resized for storage). Click Add / update background.`);
    } catch (error) { status(`Could not read image: ${error.message}`, true); }
    event.target.value = "";
  });

  $("#spriteUpload").addEventListener("change", async (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    try {
      const baseName = safeId(file.name.replace(/\.[^.]+$/, "")) || "normal";
      const expr = baseName.includes("_") ? baseName.split("_").pop() : baseName;
      pendingSprites[expr] = await downscale(file, { max: 1400, type: "image/png" });
      const current = $("#charSprites").value.trim();
      $("#charSprites").value = (current ? current + "\n" : "") + `${expr}=${UPLOADED}`;
      status(`Attached “${file.name}” as expression “${expr}”. Click Add / update character.`);
    } catch (error) { status(`Could not read PNG cutout: ${error.message}`, true); }
    event.target.value = "";
  });

  $("#addBackground").addEventListener("click", () => {
    const id = safeId($("#bgId").value);
    let path = $("#bgPath").value.trim();
    if (path === UPLOADED) path = pendingBg.data;
    if (!id || !path) return status("Enter a background ID and an image path, color, or upload.", true);
    const isCss = /^(#|rgb|hsl|linear-gradient|radial-gradient)/i.test(path);
    project.backgrounds[id] = isCss ? path : `url('${path.replace(/'/g, "%27")}') center / cover, linear-gradient(160deg,#f4c27f,#7a3d12)`;
    pendingBg.data = ""; $("#bgPath").value = ""; $("#bgId").value = "";
    renderAssets();
    renderDialogueStyleEditor();
    timelineCtrl?.render(); updateMiniStagePreview(); persistProject(true);
    status(`Background “${id}” saved.`);
  });

  $("#addCharacter").addEventListener("click", () => {
    const id = safeId($("#charId").value), color = $("#charColor").value;
    const existing = project.characters[id];
    const name = $("#charName").value.trim() || existing?.name || "";
    const sprites = {};
    $("#charSprites").value.split("\n").forEach((line) => {
      const idx = line.indexOf("=");
      if (idx === -1) return;
      const expr = line.slice(0, idx).trim(); let path = line.slice(idx + 1).trim();
      if (path === UPLOADED) path = pendingSprites[expr] || "";
      if (expr && path) sprites[expr] = path;
    });
    const merged = { ...(existing?.sprites || {}), ...sprites };
    if (!id || !name || !Object.keys(merged).length) return status("Enter a character ID, display name, and at least one expression=path line.", true);
    project.characters[id] = { name, color, sprites: merged };
    Object.keys(pendingSprites).forEach((k) => delete pendingSprites[k]);
    $("#charSprites").value = "";
    renderAssets();
    renderDialogueStyleEditor();
    timelineCtrl?.render(); renderSteps(); refreshCutoutCharSelect(); persistProject(true);
    status(`Character “${name}” ${existing ? "updated" : "added"}.`);
  });

  const pendingAudio = { data: "" };
  $("#audioFile")?.addEventListener("change", async (event) => {
    const file = event.target.files?.[0]; if (!file) return;
    if (file.size > 2.5 * 1024 * 1024) { event.target.value = ""; return status("That audio is over 2.5 MB. Put it in assets/audio/ and enter the path instead.", true); }
    pendingAudio.data = await readFileAsDataUrl(file);
    $("#audioPath").value = UPLOADED;
    if (!$("#audioId").value.trim()) $("#audioId").value = safeId(file.name.replace(/\.[^.]+$/, ""));
    status(`Loaded “${file.name}”. Click Add / update audio.`);
    event.target.value = "";
  });
  $("#addAudio")?.addEventListener("click", () => {
    const id = safeId($("#audioId").value); let path = $("#audioPath").value.trim();
    if (path === UPLOADED) path = pendingAudio.data;
    if (!id || !path) return status("Enter an audio ID and a path or upload.", true);
    project.audio = project.audio || {}; project.audio[id] = path;
    pendingAudio.data = ""; $("#audioId").value = ""; $("#audioPath").value = "";
    renderAudio(); persistProject(true); status(`Audio “${id}” saved.`);
  });

  $("#saveBtn").addEventListener("click", () => persistProject(false));

  $("#exportBtn").addEventListener("click", () => {
    const blob = new Blob([JSON.stringify(project, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url; link.download = `${safeId(project.title) || "fictionvisuals-project"}.json`;
    link.click(); URL.revokeObjectURL(url);
    status("Project JSON exported.");
  });

  $("#importBtn").addEventListener("click", () => $("#importFile").click());
  $("#importFile").addEventListener("change", async (event) => {
    const file = event.target.files?.[0]; if (!file) return;
    try {
      const imported = JSON.parse(await file.text());
      project = window.FVProject.migrateProject(imported);
      window.FVProject.validateProject(project);
      activeScene = project.scenes[project.start] ? project.start : Object.keys(project.scenes)[0]; activeStep = 0;
      render();
      persistProject(true);
      status("Project imported.");
    } catch (error) { status(`Import failed: ${error.message}`, true); }
    event.target.value = "";
  });

  $("#loadDefault").addEventListener("click", async () => {
    const confirmed = await openModal({
      title: "Reset to Sample Story",
      message: "Replace your current editor contents with the default sample story?",
      confirmLabel: "Reset Sample"
    });
    if (!confirmed) return;
    project = window.FVProject.migrateProject(clone(window.DEFAULT_PROJECT));
    activeScene = project.start;
    activeStep = 0;
    render();
    persistProject(true);
    status("Sample project loaded.");
  });

  $("#showJson").addEventListener("click", () => {
    const area = $("#jsonArea"), button = $("#applyJson");
    area.hidden = !area.hidden; button.hidden = area.hidden;
    if (!area.hidden) area.value = JSON.stringify(project, null, 2);
  });

  $("#applyJson").addEventListener("click", () => {
    try {
      const imported = JSON.parse($("#jsonArea").value);
      const migrated = window.FVProject.migrateProject(imported);
      window.FVProject.validateProject(migrated);
      project = migrated;
      activeScene = project.scenes[project.start] ? project.start : Object.keys(project.scenes)[0];
      activeStep = 0;
      render();
      persistProject(true);
      status("JSON applied.");
    } catch (error) { status(`Invalid project JSON: ${error.message}`, true); }
  });

  function validateProject(value) {
    return window.FVProject.validateProject(value);
  }

  function checkStory() {
    const issues = [];
    const sceneIds = Object.keys(project.scenes);
    const reach = new Set(); const queue = [project.start];
    while (queue.length) {
      const id = queue.pop();
      if (reach.has(id) || !project.scenes[id]) continue;
      reach.add(id);
      getSceneSteps(id).forEach((st) => { if (st.goto) queue.push(st.goto); (st.choice || []).forEach((o) => queue.push(o.goto)); });
    }
    sceneIds.forEach((id) => {
      const steps = getSceneSteps(id);
      if (!steps.length) issues.push(`• Scene “${id}” is empty.`);
      if (!reach.has(id)) issues.push(`• Scene “${id}” can never be reached from the start scene.`);
      steps.forEach((st, i) => {
        const at = `“${id}” step ${i + 1}`;
        [st.music, st.sfx].forEach((a) => { if (a && !(project.audio || {})[a] && !/[./]/.test(a)) issues.push(`• ${at}: unknown audio “${a}”.`); });
        if (st.goto && !project.scenes[st.goto]) issues.push(`• ${at}: jump to missing scene “${st.goto}”.`);
        (st.choice || []).forEach((o) => { if (!project.scenes[o.goto]) issues.push(`• ${at}: choice “${o.text}” goes to missing scene “${o.goto}”.`); });
        if (st.choice && !st.choice.length) issues.push(`• ${at}: choice step has no options.`);
        if (st.bg && !project.backgrounds[st.bg] && !/^(url|#|linear|radial|rgb)/.test(st.bg)) issues.push(`• ${at}: unknown background “${st.bg}”.`);
        [st.say, st.show, st.hide].forEach((cid) => { if (cid && !project.characters[cid]) issues.push(`• ${at}: unknown character “${cid}”.`); });
        const ch = project.characters[st.show || st.say];
        if (st.sprite && ch && !ch.sprites?.[st.sprite]) issues.push(`• ${at}: “${ch.name}” has no expression “${st.sprite}”.`);
      });
      window.FVProject.applyDialogueStyle({ choicesEl: miniChoices }, window.FVProject.getEffectiveDialogueStyle(project, activeScene));
    });
    return { issues, count: sceneIds.length };
  }
  $("#checkStory")?.addEventListener("click", () => {
    const { issues, count } = checkStory();
    openModal({ title: issues.length ? `Check story: ${issues.length} issue(s)` : "Check story: all good ✓", alertOnly: true, confirmLabel: "OK",
      message: issues.length ? issues.join("\n") : `${count} scene(s) checked. All links, characters, backgrounds and expressions are valid.` });
  });
  $("#undoBtn")?.addEventListener("click", undo);
  $("#redoBtn")?.addEventListener("click", redo);
  window.addEventListener("keydown", (e) => {
    const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName);
    const mod = e.ctrlKey || e.metaKey;
    if (mod && e.key.toLowerCase() === "s") { e.preventDefault(); persistProject(false); }
    else if (mod && !typing && e.key.toLowerCase() === "z") { e.preventDefault(); e.shiftKey ? redo() : undo(); }
    else if (mod && !typing && e.key.toLowerCase() === "y") { e.preventDefault(); redo(); }
    else if (!typing && selectedStageChar && ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(e.key)) {
      const steps = scene();
      const st = steps[activeStep];
      if (!st || st.show !== selectedStageChar || st.locked) return;
      e.preventDefault();
      const delta = e.shiftKey ? 5 : 1;
      const curX = st.x !== undefined ? Number(st.x) : (POS[st.at] ?? 50);
      const curY = st.y !== undefined ? Number(st.y) : 0;
      if (e.key === "ArrowLeft") st.x = Math.max(0, curX - delta);
      if (e.key === "ArrowRight") st.x = Math.min(100, curX + delta);
      if (e.key === "ArrowUp") st.y = Math.min(80, curY + delta);
      if (e.key === "ArrowDown") st.y = Math.max(-20, curY - delta);
      setSceneSteps(steps);
      renderStepEditor();
      updateMiniStagePreview();
      persistProject(true);
    }
    else if (e.altKey && e.key === "ArrowUp") { e.preventDefault(); moveStep(-1); }
    else if (e.altKey && e.key === "ArrowDown") { e.preventDefault(); moveStep(1); }
  });

  function renderDialogueStyleEditor() {
    const form = $("#dlgStyleForm");
    if (!form) return;
    const scope = $("#dlgStyleScope")?.value || "project";
    const style = scope === "scene"
      ? window.FVProject.getEffectiveDialogueStyle(project, activeScene)
      : window.FVProject.normalizeDialogueStyle(project.dialogueStyle);

    const fonts = [
      ["System Sans", "system-ui, -apple-system, Segoe UI, Roboto, sans-serif"],
      ["Georgia Serif", "Georgia, Cambria, Times New Roman, serif"],
      ["Monospace", "ui-monospace, SFMono-Regular, Consolas, monospace"]
    ];

    form.innerHTML = `
      <div class="inline-fields">
        ${field("Position", `<select data-dlg-key="position"><option value="bottom"${style.position === "bottom" ? " selected" : ""}>Bottom</option><option value="center"${style.position === "center" ? " selected" : ""}>Center</option><option value="top"${style.position === "top" ? " selected" : ""}>Top</option></select>`)}
        ${field("Width (%)", `<input type="number" min="40" max="100" data-dlg-key="width" value="${style.width}">`)}
      </div>
      <div class="inline-fields">
        ${field("Padding (px)", `<input type="number" min="6" max="48" data-dlg-key="padding" value="${style.padding}">`)}
        ${field("Corner radius (px)", `<input type="number" min="0" max="36" data-dlg-key="borderRadius" value="${style.borderRadius}">`)}
      </div>
      <div class="inline-fields">
        ${field("Box background", `<input type="color" data-dlg-key="bgColor" value="${style.bgColor}">`)}
        ${field("Box opacity", `<input type="number" step="0.05" min="0.1" max="1" data-dlg-key="bgOpacity" value="${style.bgOpacity}">`)}
      </div>
      <div class="inline-fields">
        ${field("Border color", `<input type="color" data-dlg-key="borderColor" value="${style.borderColor}">`)}
        ${field("Speaker accent", `<input type="checkbox" data-dlg-key="speakerAccent"${style.speakerAccent ? " checked" : ""}>`)}
      </div>
      <div class="inline-fields">
        ${field("Show nameplate", `<input type="checkbox" data-dlg-key="showNameplate"${style.showNameplate ? " checked" : ""}>`)}
        ${field("Nameplate size (px)", `<input type="number" min="11" max="28" data-dlg-key="nameplateFontSize" value="${style.nameplateFontSize}">`)}
      </div>
      <div class="inline-fields">
        ${field("Nameplate bg", `<input type="color" data-dlg-key="nameplateBg" value="${style.nameplateBg}">`)}
        ${field("Nameplate text", `<input type="color" data-dlg-key="nameplateColor" value="${style.nameplateColor}">`)}
      </div>
      <div class="inline-fields">
        ${field("Font family", `<select data-dlg-key="fontFamily">${fonts.map(([l, v]) => `<option value="${escapeHtml(v)}"${style.fontFamily === v ? " selected" : ""}>${l}</option>`).join("")}</select>`)}
        ${field("Font size (px)", `<input type="number" min="12" max="32" data-dlg-key="fontSize" value="${style.fontSize}">`)}
      </div>
      <div class="inline-fields">
        ${field("Line height", `<input type="number" step="0.1" min="1" max="2.5" data-dlg-key="lineHeight" value="${style.lineHeight}">`)}
        ${field("Text color", `<input type="color" data-dlg-key="textColor" value="${style.textColor}">`)}
      </div>
      <div class="inline-fields">
        ${field("Text align", `<select data-dlg-key="textAlign"><option value="left"${style.textAlign === "left" ? " selected" : ""}>Left</option><option value="center"${style.textAlign === "center" ? " selected" : ""}>Center</option><option value="right"${style.textAlign === "right" ? " selected" : ""}>Right</option></select>`)}
        ${field("Typewriter speed", `<select data-dlg-key="typeSpeed"><option value="slow"${style.typeSpeed === "slow" ? " selected" : ""}>Slow</option><option value="normal"${style.typeSpeed === "normal" ? " selected" : ""}>Normal</option><option value="fast"${style.typeSpeed === "fast" ? " selected" : ""}>Fast</option><option value="instant"${style.typeSpeed === "instant" ? " selected" : ""}>Instant</option></select>`)}
      </div>
      <div class="inline-fields">
        ${field("Animation", `<select data-dlg-key="animType"><option value="none"${style.animType === "none" ? " selected" : ""}>None</option><option value="fade"${style.animType === "fade" ? " selected" : ""}>Fade</option><option value="slide"${style.animType === "slide" ? " selected" : ""}>Slide</option></select>`)}
        ${field("Anim duration (ms)", `<input type="number" step="50" min="0" max="1000" data-dlg-key="animDuration" value="${style.animDuration}">`)}
      </div>
      <div class="inline-fields">
        ${field("Narration bg", `<input type="color" data-dlg-key="narrationBg" value="${style.narrationBg}">`)}
        ${field("Narration text", `<input type="color" data-dlg-key="narrationColor" value="${style.narrationColor}">`)}
      </div>
      <div class="inline-fields">
        ${field("Narration italic", `<input type="checkbox" data-dlg-key="narrationItalic"${style.narrationItalic ? " checked" : ""}>`)}
        ${field("Choice layout", `<select data-dlg-key="choiceLayout"><option value="stack"${style.choiceLayout === "stack" ? " selected" : ""}>Stacked</option><option value="grid"${style.choiceLayout === "grid" ? " selected" : ""}>2-Column Grid</option></select>`)}
      </div>
      <div class="inline-fields">
        ${field("Choice bg", `<input type="color" data-dlg-key="choiceBg" value="${style.choiceBg}">`)}
        ${field("Choice text", `<input type="color" data-dlg-key="choiceColor" value="${style.choiceColor}">`)}
      </div>
    `;

    form.querySelectorAll("[data-dlg-key]").forEach((ctrl) => {
      const update = () => {
        const k = ctrl.dataset.dlgKey;
        const val = ctrl.type === "checkbox" ? ctrl.checked : ctrl.type === "number" ? (Number(ctrl.value) || 0) : ctrl.value;
        if (scope === "scene") {
          if (!project.scenes[activeScene].dialogueStyle) project.scenes[activeScene].dialogueStyle = {};
          project.scenes[activeScene].dialogueStyle[k] = val;
        } else {
          if (!project.dialogueStyle) project.dialogueStyle = { ...window.FVProject.DEFAULT_DIALOGUE_STYLE };
          project.dialogueStyle[k] = val;
        }
        updateDialogueStylePreview();
        updateMiniStagePreview();
        persistProject(true);
      };
      ctrl.addEventListener("input", update);
      ctrl.addEventListener("change", update);
    });
    updateDialogueStylePreview();
  }

  function updateDialogueStylePreview() {
    const box = $("#dlgPreviewBox");
    const nameEl = $("#dlgPreviewName");
    const txtEl = $("#dlgPreviewTxt");
    const choicesEl = $("#dlgPreviewChoices");
    if (!box) return;
    const mode = $("#dlgPreviewMode")?.value || "speaker";
    const scope = $("#dlgStyleScope")?.value || "project";
    const style = scope === "scene"
      ? window.FVProject.getEffectiveDialogueStyle(project, activeScene)
      : window.FVProject.normalizeDialogueStyle(project.dialogueStyle);

    if (mode === "choices") {
      box.style.display = "none";
      choicesEl.style.display = "flex";
      window.FVProject.applyDialogueStyle({ choicesEl }, style);
    } else {
      choicesEl.style.display = "none";
      box.style.display = "block";
      const isNarration = mode === "narration";
      nameEl.textContent = isNarration ? "" : "Mina";
      txtEl.textContent = isNarration
        ? "Clear blue skies above the school rooftop. The stage event is tomorrow."
        : "Ren! You made it. I wasn't sure you'd come.";
      window.FVProject.applyDialogueStyle({ box, nameEl, txtEl }, style, {
        isNarration,
        speakerColor: "#d9731f"
      });
    }
  }

  $("#dlgStyleScope")?.addEventListener("change", renderDialogueStyleEditor);
  $("#dlgPreviewMode")?.addEventListener("change", updateDialogueStylePreview);
  $("#resetDlgStyleBtn")?.addEventListener("click", () => {
    const scope = $("#dlgStyleScope")?.value || "project";
    if (scope === "scene") {
      delete project.scenes[activeScene].dialogueStyle;
    } else {
      project.dialogueStyle = { ...window.FVProject.DEFAULT_DIALOGUE_STYLE };
    }
    renderDialogueStyleEditor();
    updateMiniStagePreview();
    persistProject(true);
    status("Dialogue style reset to theme defaults.");
  });

  function renderCharacterClipInspector(trackKey, clip) {
    const host = $("#stepEditor");
    const badge = $("#composerSelectionBadge");
    if (!host || !clip) return;
    const charId = trackKey.startsWith("char:") ? trackKey.slice(5) : (clip.character || "");
    const ch = project.characters[charId];
    if (badge) badge.textContent = `Clip: ${ch ? ch.name : charId}`;
    const sprites = ch?.sprites || {};

    host.innerHTML = `
      <div class="inline-fields">
        ${field("Start (s)", `<input type="number" step="0.1" min="0" data-clip-key="start" value="${clip.start ?? 0}">`)}
        ${field("Duration (s)", `<input type="number" step="0.1" min="0.2" data-clip-key="duration" value="${clip.duration ?? 1}">`)}
      </div>
      <div class="inline-fields">
        ${field("Expression", `<select data-clip-key="asset">${optionsMarkup(sprites, clip.asset || Object.keys(sprites)[0] || "")}</select>`)}
        ${field("Easing", `<select data-clip-key="easing"><option value="easeInOut"${clip.easing !== "linear" && clip.easing !== "easeOut" ? " selected" : ""}>Ease In-Out</option><option value="linear"${clip.easing === "linear" ? " selected" : ""}>Linear</option><option value="easeOut"${clip.easing === "easeOut" ? " selected" : ""}>Ease Out</option></select>`)}
      </div>
      <div class="inline-fields">
        ${field("Start X (%)", `<input type="number" step="1" min="0" max="100" data-clip-key="x" value="${clip.x ?? 50}">`)}
        ${field("End X (%)", `<input type="number" step="1" min="0" max="100" data-clip-key="endX" value="${clip.endX ?? clip.x ?? 50}">`)}
      </div>
      <div class="inline-fields">
        ${field("Start Y (%)", `<input type="number" step="1" min="-20" max="80" data-clip-key="y" value="${clip.y ?? 0}">`)}
        ${field("End Y (%)", `<input type="number" step="1" min="-20" max="80" data-clip-key="endY" value="${clip.endY ?? clip.y ?? 0}">`)}
      </div>
      <div class="inline-fields">
        ${field("Start Scale", `<input type="number" step="0.05" min="0.2" max="3" data-clip-key="scale" value="${clip.scale ?? 1}">`)}
        ${field("End Scale", `<input type="number" step="0.05" min="0.2" max="3" data-clip-key="endScale" value="${clip.endScale ?? clip.scale ?? 1}">`)}
      </div>
      <div class="inline-fields">
        ${field("Start Opacity", `<input type="number" step="0.05" min="0" max="1" data-clip-key="opacity" value="${clip.opacity ?? 1}">`)}
        ${field("End Opacity", `<input type="number" step="0.05" min="0" max="1" data-clip-key="endOpacity" value="${clip.endOpacity ?? clip.opacity ?? 1}">`)}
      </div>
      <div class="inline-fields">
        ${field("Start Rot (°)", `<input type="number" step="1" min="-180" max="180" data-clip-key="rotation" value="${clip.rotation ?? 0}">`)}
        ${field("End Rot (°)", `<input type="number" step="1" min="-180" max="180" data-clip-key="endRotation" value="${clip.endRotation ?? clip.rotation ?? 0}">`)}
      </div>
      <div class="inline-fields">
        ${field("Z-Order", `<input type="number" step="1" min="0" max="50" data-clip-key="zOrder" value="${clip.zOrder ?? 1}">`)}
        ${field("Flip", `<input type="checkbox" data-clip-key="flip"${clip.flip ? " checked" : ""}>`)}
      </div>
      <div class="add-row" style="margin-top:8px;">
        <button type="button" class="ui-btn compact-btn" id="splitClipBtn">Split at Playhead</button>
      </div>
    `;

    host.querySelectorAll("[data-clip-key]").forEach((ctrl) => {
      const update = () => {
        const k = ctrl.dataset.clipKey;
        if (ctrl.type === "checkbox") clip[k] = ctrl.checked;
        else if (ctrl.type === "number") clip[k] = Number(ctrl.value) || 0;
        else clip[k] = ctrl.value;
        timelineCtrl?.render();
        updateMiniStagePreview();
        persistProject(true);
      };
      ctrl.addEventListener("input", update);
      ctrl.addEventListener("change", update);
    });

    $("#splitClipBtn")?.addEventListener("click", () => {
      const t = timelineCtrl?.getCurrentTime() || 0;
      const start = Number(clip.start) || 0;
      const dur = Number(clip.duration) || 1;
      if (t <= start + 0.1 || t >= start + dur - 0.1) {
        return status("Move playhead inside the clip to split it.", true);
      }
      const list = project.scenes[activeScene]?.tracks?.characters?.[charId];
      if (!list) return;
      const second = { ...clone(clip), id: window.FVProject.createId("char"), start: t, duration: Math.round((start + dur - t) * 100) / 100 };
      clip.duration = Math.round((t - start) * 100) / 100;
      list.push(second);
      timelineCtrl?.render();
      persistProject(true);
      status("Clip split at playhead.");
    });
  }

  function renderEffectClipInspector(clip) {
    const host = $("#stepEditor");
    const badge = $("#composerSelectionBadge");
    if (!host || !clip) return;
    if (badge) badge.textContent = `Effect: ${clip.type || "fade"}`;

    host.innerHTML = `
      <div class="inline-fields">
        ${field("Start (s)", `<input type="number" step="0.1" min="0" data-fx-clip="start" value="${clip.start ?? 0}">`)}
        ${field("Duration (s)", `<input type="number" step="0.1" min="0.1" data-fx-clip="duration" value="${clip.duration ?? 0.6}">`)}
      </div>
      <div class="inline-fields">
        ${field("Effect type", `<select data-fx-clip="type"><option value="fade"${clip.type === "fade" ? " selected" : ""}>Fade</option><option value="crossfade"${clip.type === "crossfade" ? " selected" : ""}>Crossfade</option><option value="slide"${clip.type === "slide" ? " selected" : ""}>Slide</option><option value="shake"${clip.type === "shake" ? " selected" : ""}>Screen Shake</option><option value="flash"${clip.type === "flash" ? " selected" : ""}>Flash</option><option value="blur"${clip.type === "blur" ? " selected" : ""}>Blur</option></select>`)}
        ${field("Direction", `<select data-fx-clip="direction"><option value="in"${clip.direction !== "out" ? " selected" : ""}>In</option><option value="out"${clip.direction === "out" ? " selected" : ""}>Out</option></select>`)}
      </div>
      <div class="inline-fields">
        ${field("Color", `<input type="color" data-fx-clip="color" value="${clip.color || "#000000"}">`)}
        ${field("Opacity (0–1)", `<input type="number" step="0.05" min="0" max="1" data-fx-clip="opacity" value="${clip.opacity ?? 1}">`)}
      </div>
      ${field("Intensity (Shake / Blur px)", `<input type="number" step="1" min="1" max="30" data-fx-clip="intensity" value="${clip.intensity ?? 8}">`)}
    `;

    host.querySelectorAll("[data-fx-clip]").forEach((ctrl) => {
      const update = () => {
        const k = ctrl.dataset.fxClip;
        clip[k] = ctrl.type === "number" ? (Number(ctrl.value) || 0) : ctrl.value;
        timelineCtrl?.render();
        window.FVProject.applyEffectsToStage($("#miniStage"), $("#miniFxOverlay"), project.scenes[activeScene]?.tracks?.effects, timelineCtrl?.getCurrentTime() || 0);
        persistProject(true);
      };
      ctrl.addEventListener("input", update);
      ctrl.addEventListener("change", update);
    });
  }

  function renderAudioClipInspector(trackKey, clip) {
    const host = $("#stepEditor");
    const badge = $("#composerSelectionBadge");
    if (!host || !clip) return;
    const isMusic = trackKey === "music";
    if (badge) badge.textContent = isMusic ? `Music: ${clip.asset || "Stop"}` : `SFX: ${clip.asset || "None"}`;
    const audioOpts = optionsMarkup(project.audio || {}, clip.asset || "", isMusic);

    let html = `
      <div class="inline-fields">
        ${field("Start (s)", `<input type="number" step="0.1" min="0" data-aud-clip="start" value="${clip.start ?? 0}">`)}
        ${field("Duration (s)", `<input type="number" step="0.1" min="0.2" data-aud-clip="duration" value="${clip.duration ?? (isMusic ? 4 : 1)}">`)}
      </div>
      ${field(isMusic ? "Music track" : "Sound effect", `<select data-aud-clip="asset">${audioOpts}</select>`)}
      <div class="inline-fields">
        ${field("Trim In (s)", `<input type="number" step="0.1" min="0" data-aud-clip="trimIn" value="${clip.trimIn ?? 0}">`)}
        ${field("Volume (0–1)", `<input type="number" step="0.05" min="0" max="1" data-aud-clip="volume" value="${clip.volume ?? (isMusic ? 0.8 : 1)}">`)}
      </div>
    `;
    if (isMusic) {
      html += `
        <div class="inline-fields">
          ${field("Fade In (s)", `<input type="number" step="0.1" min="0" data-aud-clip="fadeIn" value="${clip.fadeIn ?? 0}">`)}
          ${field("Fade Out (s)", `<input type="number" step="0.1" min="0" data-aud-clip="fadeOut" value="${clip.fadeOut ?? 0}">`)}
        </div>
        <div class="inline-fields">
          ${field("Loop", `<input type="checkbox" data-aud-clip="loop"${clip.loop !== false ? " checked" : ""}>`)}
          ${field("Stop previous", `<input type="checkbox" data-aud-clip="stopOthers"${clip.stopOthers !== false ? " checked" : ""}>`)}
        </div>
      `;
    } else {
      html += field("Fade Out (s)", `<input type="number" step="0.05" min="0" data-aud-clip="fadeOut" value="${clip.fadeOut ?? 0}">`);
    }
    host.innerHTML = html;

    host.querySelectorAll("[data-aud-clip]").forEach((ctrl) => {
      const update = () => {
        const k = ctrl.dataset.audClip;
        if (ctrl.type === "checkbox") clip[k] = ctrl.checked;
        else if (ctrl.type === "number") clip[k] = Number(ctrl.value) || 0;
        else clip[k] = ctrl.value;
        timelineCtrl?.render();
        persistProject(true);
      };
      ctrl.addEventListener("input", update);
      ctrl.addEventListener("change", update);
    });
  }

  function renderDialogueClipInspector(clip) {
    const host = $("#stepEditor");
    const badge = $("#composerSelectionBadge");
    if (!host || !clip) return;
    const ch = clip.speaker ? project.characters[clip.speaker] : null;
    if (badge) badge.textContent = ch ? `Dialogue: ${ch.name}` : "Dialogue: Narration";

    host.innerHTML = `
      <div class="inline-fields">
        ${field("Start (s)", `<input type="number" step="0.1" min="0" data-dlg-clip="start" value="${clip.start ?? 0}">`)}
        ${field("Duration (s)", `<input type="number" step="0.1" min="0.2" data-dlg-clip="duration" value="${clip.duration ?? 2}">`)}
      </div>
      ${field("Speaker (blank = Narration)", `<select data-dlg-clip="speaker">${optionsMarkup(project.characters, clip.speaker || "", true)}</select>`)}
      ${field("Dialogue text", `<textarea data-dlg-clip="text">${escapeHtml(clip.text || "")}</textarea>`)}
      ${field("Creator notes (optional)", `<input type="text" data-dlg-clip="notes" value="${escapeHtml(clip.notes || "")}" placeholder="Internal note...">`)}
      <div class="inline-fields">
        ${field("Typewriter speed", `<select data-dlg-clip="typeSpeed"><option value=""${!clip.typeSpeed ? " selected" : ""}>Project Default</option><option value="slow"${clip.typeSpeed === "slow" ? " selected" : ""}>Slow</option><option value="normal"${clip.typeSpeed === "normal" ? " selected" : ""}>Normal</option><option value="fast"${clip.typeSpeed === "fast" ? " selected" : ""}>Fast</option><option value="instant"${clip.typeSpeed === "instant" ? " selected" : ""}>Instant</option></select>`)}
        ${field("Animation", `<select data-dlg-clip="animType"><option value=""${!clip.animType ? " selected" : ""}>Project Default</option><option value="none"${clip.animType === "none" ? " selected" : ""}>None</option><option value="fade"${clip.animType === "fade" ? " selected" : ""}>Fade</option><option value="slide"${clip.animType === "slide" ? " selected" : ""}>Slide</option></select>`)}
      </div>
      <div class="inline-fields">
        ${field("Wait for user input (Interactive)", `<input type="checkbox" data-dlg-clip="waitForInput"${clip.waitForInput !== false ? " checked" : ""}>`)}
        ${field("Anim duration (ms)", `<input type="number" step="50" min="0" max="1000" data-dlg-clip="animDuration" value="${clip.animDuration ?? 200}">`)}
      </div>
    `;

    host.querySelectorAll("[data-dlg-clip]").forEach((ctrl) => {
      const update = () => {
        const k = ctrl.dataset.dlgClip;
        if (ctrl.type === "checkbox") clip[k] = ctrl.checked;
        else if (ctrl.type === "number") clip[k] = Number(ctrl.value) || 0;
        else clip[k] = ctrl.value;
        timelineCtrl?.render();
        updateMiniStagePreview();
        persistProject(true);
      };
      ctrl.addEventListener("input", update);
      ctrl.addEventListener("change", update);
    });
  }

  const timelineCtrl = window.FVTimeline ? window.FVTimeline.init({
    getProject: () => project,
    getActiveSceneId: () => activeScene,
    onProjectMutated: () => {
      renderSteps();
      persistProject(true);
    },
    onSelectClip: (trackKey, clip) => {
      if (trackKey.startsWith("char:")) renderCharacterClipInspector(trackKey, clip);
      else if (trackKey === "dialogue") renderDialogueClipInspector(clip);
      else if (trackKey === "music" || trackKey === "sfx") renderAudioClipInspector(trackKey, clip);
      else if (trackKey === "effects") renderEffectClipInspector(clip);
    },
    onScrubTime: (time) => {
      const steps = scene();
      const s = project.scenes[activeScene];
      if (!s || !steps.length) return;
      // Find the latest step whose start/time <= time
      let idx = 0;
      const items = [];
      (s.tracks?.background || []).forEach((c) => items.push({ t: c.start || 0, o: c.order || 0 }));
      Object.values(s.tracks?.characters || {}).forEach((list) => (list || []).forEach((c) => items.push({ t: c.start || 0, o: c.order || 0 })));
      (s.tracks?.dialogue || []).forEach((c) => items.push({ t: c.start || 0, o: c.order || 0 }));
      items.sort((a, b) => (a.t - b.t) || (a.o - b.o));
      for (let i = 0; i < items.length; i++) {
        if (items[i].t <= time) idx = i;
      }
      activeStep = Math.min(idx, Math.max(0, steps.length - 1));
      updateMiniStagePreview();
      window.FVProject.applyEffectsToStage($("#miniStage"), $("#miniFxOverlay"), s.tracks?.effects, time);
      // Overlay interpolated character clips active at `time`
      const miniChars = $("#miniChars");
      if (miniChars && s.tracks?.characters) {
        Object.entries(s.tracks.characters).forEach(([cid, list]) => {
          const activeClip = (list || []).find((c) => {
            const st = Number(c.start) || 0;
            const dur = Math.max(0.2, Number(c.duration) || 1);
            return time >= st && time <= st + dur && c.action !== "hide";
          });
          if (!activeClip) return;
          const ch = project.characters[cid];
          if (!ch) return;
          const evalState = window.FVProject.evalCharacterClipAt(activeClip, time);
          let wrap = [...miniChars.children].find((el) => el.dataset.charId === cid);
          if (!wrap) {
            wrap = document.createElement("div");
            wrap.className = "mini-spr mini-char";
            wrap.dataset.charId = cid;
            const src = ch.sprites?.[evalState.sprite] || Object.values(ch.sprites || {})[0];
            if (src) {
              const img = document.createElement("img");
              img.src = src;
              img.alt = ch.name;
              wrap.appendChild(img);
            }
            miniChars.appendChild(wrap);
          }
          wrap.style.left = `${evalState.x}%`;
          wrap.style.bottom = `${evalState.y}%`;
          wrap.style.opacity = String(evalState.opacity);
          wrap.style.zIndex = String(evalState.zOrder);
          wrap.style.transform = `translateX(-50%) scale(${evalState.scale}) rotate(${evalState.rotation}deg)`;
          wrap.classList.toggle("flip", evalState.flip);
        });
      }
    }
  }) : null;

  render();
})();
