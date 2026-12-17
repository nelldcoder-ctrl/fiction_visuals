(() => {
  "use strict";
  const STORAGE_KEY = "fictionvisuals.project.v1";
  const BOOKMARK_KEY = "fictionvisuals.bookmark.v1";
  const LEGACY_KEY = "stagelight.project.v1";
  const SPEED_KEY = "fictionvisuals.speed.v1";
  const SPEEDS = [["Slow", 48], ["Normal", 26], ["Fast", 10]];
  let speedIdx = Number(localStorage.getItem(SPEED_KEY));
  if (!(speedIdx >= 0 && speedIdx < 3)) speedIdx = 1;
  const $ = (selector) => document.querySelector(selector);
  const stage = $("#stage");
  if (!stage) return;

  function loadProject() {
    try {
      const saved = localStorage.getItem(STORAGE_KEY) || localStorage.getItem(LEGACY_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        return window.FVProject.migrateProject(parsed);
      }
    } catch (error) {
      console.warn("Could not load the saved FictionVisuals project:", error);
    }
    return window.FVProject.migrateProject(structuredClone(window.DEFAULT_PROJECT));
  }

  const project = loadProject();
  const params = new URLSearchParams(location.search);
  const bg = $("#bg"), fg = $("#fg"), charsEl = $("#chars"), box = $("#dialogue"), nameEl = $("#name");
  const txt = $("#txt"), more = $("#more"), choicesEl = $("#choices"), progressBar = $("#progressBar");
  const titleEl = $("#title"), endScreenEl = $("#endScreen");

  let currentSceneId = project.start || "start";
  let steps = [], stepIndex = 0, typing = false, waiting = false, finished = false, auto = false, skip = false, timedAdvance = false;
  let fullText = "", typeTimer = null, autoTimer = null, history = [], onStage = {}, snapshots = [], currentStepDuration = 0;

  $("#gameTitle").textContent = project.title || "FictionVisuals";
  document.title = `${project.title || "FictionVisuals"} — Visual Novel`;
  const sceneKeys = Object.keys(project.scenes);
  if ($("#sceneCountMeta")) {
    $("#sceneCountMeta").textContent = `${sceneKeys.length} scene${sceneKeys.length === 1 ? "" : "s"} · Click or press Space to advance`;
  }

  const returnUrl = params.get("return") || project.exitUrl;
  if (returnUrl) {
    ["#bExit", "#titleExit", "#endExit"].forEach((sel) => {
      const link = $(sel);
      if (link) {
        link.href = returnUrl;
        link.hidden = false;
      }
    });
  }

  const POSITIONS = { farleft: 10, left: 22, center: 50, right: 78, farright: 90 };
  let vars = {};
  const SLOTS_KEY = "fictionvisuals.slots.v1";
  const music = new Audio(); music.loop = true; music.volume = 0.6;
  let musicId = "", muted = false;
  const audioSrc = (id) => (project.audio && project.audio[id]) || id;
  function setMusic(id) {
    musicId = id || "";
    if (!musicId) { music.pause(); return; }
    const src = audioSrc(musicId);
    if (music.getAttribute("src") !== src) music.src = src;
    music.muted = muted;
    music.play().catch(() => {});
  }
  function playSfx(id) {
    if (muted || !id) return;
    const a = new Audio(audioSrc(id)); a.volume = 0.8; a.play().catch(() => {});
  }
  const condOk = (name, is) => (name === undefined || name === "" ? true : (is !== undefined && is !== "" ? String(vars[name]) === String(is) : Boolean(vars[name])));
  const preloaded = new Set();
  Object.values(project.characters).forEach((c) => Object.values(c.sprites || {}).forEach((src) => {
    if (!preloaded.has(src)) { preloaded.add(src); new Image().src = src; }
  }));

  function renderSceneLayers(sceneId) {
    [bg, fg].forEach((host) => {
      if (!host) return;
      host.querySelectorAll(".stage-layer-node").forEach((n) => n.remove());
    });
    const layers = project.scenes[sceneId]?.layers || [];
    layers.forEach((layer) => {
      if (layer.visible === false) return;
      const host = layer.role === "foreground" ? fg : bg;
      if (!host) return;
      const node = document.createElement("div");
      node.className = "stage-layer-node";
      node.style.pointerEvents = "none";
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
      host.appendChild(node);
    });
  }

  function setBg(value) {
    const next = project.backgrounds[value] || value;
    if (!skip && bg.style.background && stage.contains(bg)) {
      const ghost = document.createElement("div");
      ghost.className = "bg-ghost";
      ghost.style.background = bg.style.background;
      bg.after(ghost);
      ghost.addEventListener("animationend", () => ghost.remove());
    }
    bg.style.background = next;
  }

  function showToast(msg) {
    const t = $("#toast");
    if (!t) return;
    t.textContent = msg;
    t.classList.add("show");
    clearTimeout(t._timer);
    t._timer = setTimeout(() => t.classList.remove("show"), 1800);
  }

  function updateProgress() {
    if (!progressBar || !steps.length) return;
    const pct = Math.min(100, Math.round((stepIndex / steps.length) * 100));
    progressBar.style.width = `${pct}%`;
  }

  function refreshContinueBtn() {
    const btn = $("#continueSaved");
    if (!btn) return;
    btn.hidden = !localStorage.getItem(BOOKMARK_KEY);
  }
  refreshContinueBtn();

  function captureSnapshot() {
    const stageState = {};
    Object.entries(onStage).forEach(([id, el]) => {
      stageState[id] = {
        left: el.style.left,
        flip: el.classList.contains("flip"),
        sprite: el.dataset.sprite || "normal"
      };
    });
    return {
      vars: { ...vars },
      music: musicId,
      sceneId: currentSceneId,
      stepIndex,
      bg: bg.style.background,
      stageState,
      history: structuredClone(history)
    };
  }

  function restoreSnapshot(snap) {
    if (!snap || !project.scenes[snap.sceneId]) return false;
    clearInterval(typeTimer);
    clearTimeout(autoTimer);
    typing = false;
    waiting = false;
    finished = false;
    stage.classList.remove("story-ended");
    choicesEl.style.display = "none";
    titleEl.hidden = true;
    endScreenEl.hidden = true;
    vars = { ...(snap.vars || {}) };
    setMusic(snap.music || "");
    currentSceneId = snap.sceneId;
    steps = window.FVProject.sceneToSteps(project.scenes[currentSceneId]);
    renderSceneLayers(currentSceneId);
    stepIndex = Math.max(0, snap.stepIndex - 1);
    bg.style.background = snap.bg || "";
    charsEl.replaceChildren();
    onStage = {};
    Object.entries(snap.stageState || {}).forEach(([id, info]) => {
      showCharacter({ show: id, at: parseFloat(info.left) || 50, flip: info.flip, sprite: info.sprite });
    });
    history = Array.isArray(snap.history) ? snap.history : [];
    next();
    return true;
  }

  function play(sceneId, startAt = 0) {
    if (!project.scenes[sceneId]) {
      endStory(`Scene "${sceneId}" completed.`);
      return;
    }
    finished = false;
    stage.classList.remove("story-ended");
    endScreenEl.hidden = true;
    currentSceneId = sceneId;
    steps = window.FVProject.sceneToSteps(project.scenes[sceneId]);
    renderSceneLayers(sceneId);
    stepIndex = startAt;
    next();
  }

  function next() {
    clearTimeout(autoTimer);
    if (finished || !titleEl.hidden || !endScreenEl.hidden) return;
    stage.classList.remove("ui-hidden");
    if (typing) return finishTyping();
    if (waiting) return;

    while (stepIndex < steps.length) {
      const idx = stepIndex++;
      updateProgress();
      if (runStep(steps[idx])) return;
    }

    // Reached the bottom of the current scene's steps -> automatically finish cleanly!
    endStory(`Reached the end of scene "${currentSceneId}".`);
  }

  function stepBack() {
    if (snapshots.length <= 1) {
      showToast("At the beginning of history");
      return;
    }
    snapshots.pop();
    const prev = snapshots.pop();
    restoreSnapshot(prev);
    showToast("Stepped back");
  }

  function runStep(step) {
    if (!step) return false;
    if (step.bg) setBg(step.bg);
    if (step.show) showCharacter(step);
    if (step.hide && onStage[step.hide]) {
      onStage[step.hide].remove();
      delete onStage[step.hide];
    }
    if (step.shake || step.fx === "shake") {
      stage.classList.remove("shake");
      void stage.offsetWidth;
      stage.classList.add("shake");
    } else if (step.fx) {
      const fxOverlay = $("#fxOverlay");
      const durMs = Math.max(100, (Number(step.duration) || 0.6) * 1000);
      const startMs = performance.now();
      const tickFx = (now) => {
        const elapsed = (now - startMs) / 1000;
        window.FVProject.applyEffectsToStage(stage, fxOverlay, [{ ...step, type: step.fx, start: 0 }], elapsed);
        if (elapsed * 1000 < durMs) requestAnimationFrame(tickFx);
        else window.FVProject.applyEffectsToStage(stage, fxOverlay, [], 0);
      };
      requestAnimationFrame(tickFx);
    }
    if (step.set) vars[step.set] = step.to === undefined || step.to === "" ? true : step.to;
    if (step.music !== undefined) setMusic(step.music);
    if (step.sfx) playSfx(step.sfx);
    if (step.if !== undefined) {
      if (condOk(step.if, step.is) && step.goto) { play(step.goto); return true; }
      return false;
    }
    if (step.goto) { play(step.goto); return true; }
    if (step.end) { endStory(step.label || "You reached the finish of the story."); return true; }
    if (step.choice) {
      snapshots.push(captureSnapshot());
      showChoices(step.choice);
      return true;
    }
    if (Object.prototype.hasOwnProperty.call(step, "say")) {
      snapshots.push(captureSnapshot());
      say(step);
      return true;
    }
    return false;
  }

  function showCharacter(step) {
    const character = project.characters[step.show];
    if (!character) return;
    let element = onStage[step.show];
    if (!element) {
      element = document.createElement("div");
      element.className = "spr";
      element.style.left = "50%";
      charsEl.appendChild(element);
      onStage[step.show] = element;
      void element.offsetWidth;
    }
    const positions = POSITIONS;
    const xVal = step.x !== undefined ? Number(step.x) : (step.at !== undefined ? (positions[step.at] ?? Number(step.at) ?? 50) : parseFloat(element.style.left) || 50);
    const yVal = step.y !== undefined ? Number(step.y) : 0;
    const scaleVal = step.scale !== undefined ? Number(step.scale) : 1;
    const rotVal = step.rotation !== undefined ? Number(step.rotation) : 0;
    const opVal = step.opacity !== undefined ? Number(step.opacity) : 1;
    const zVal = step.zOrder !== undefined ? Number(step.zOrder) : "";
    const flipVal = step.flip !== undefined ? Boolean(step.flip) : element.classList.contains("flip");

    element.style.left = `${xVal}%`;
    element.style.bottom = `${yVal}%`;
    element.style.opacity = String(opVal);
    if (zVal !== "") element.style.zIndex = String(zVal);
    element.style.transformOrigin = step.anchor === "center" ? "center center" : "bottom center";
    element.style.transform = `translateX(-50%) scale(${scaleVal}) rotate(${rotVal}deg)`;
    element.classList.toggle("flip", flipVal);
    setSprite(element, character, step.sprite || element.dataset.sprite || Object.keys(character.sprites || {})[0] || "normal");
  }

  function setSprite(element, character, spriteKey) {
    if (element.dataset.sprite === spriteKey) return;
    element.dataset.sprite = spriteKey;
    element.replaceChildren();
    const imagePath = character.sprites && (character.sprites[spriteKey] || Object.values(character.sprites)[0]);
    const showPlaceholder = () => {
      const placeholder = document.createElement("div");
      placeholder.className = "placeholder";
      placeholder.style.setProperty("--sprite-color", character.color || "#d9731f");
      const label = document.createElement("b");
      label.textContent = character.name || "Character";
      placeholder.appendChild(label);
      element.replaceChildren(placeholder);
    };
    if (!imagePath) { showPlaceholder(); return; }
    const image = new Image();
    image.alt = character.name || "Character";
    image.draggable = false;
    image.onerror = showPlaceholder;
    image.src = imagePath;
    element.appendChild(image);
  }

  function say(step) {
    const character = project.characters[step.say];
    if (character && step.sprite && onStage[step.say]) setSprite(onStage[step.say], character, step.sprite);
    Object.keys(onStage).forEach((id) => onStage[id].classList.toggle("dim", id !== step.say && Boolean(character)));
    nameEl.textContent = character ? character.name : "";
    nameEl.style.background = character ? (character.color || "var(--sky)") : "";
    box.style.borderLeftColor = character ? (character.color || "var(--sky)") : "var(--sky)";
    const baseStyle = window.FVProject.getEffectiveDialogueStyle(project, currentSceneId);
    const style = {
      ...baseStyle,
      ...(step.typeSpeed ? { typeSpeed: step.typeSpeed } : {}),
      ...(step.animType ? { animType: step.animType } : {}),
      ...(step.animDuration !== undefined ? { animDuration: step.animDuration } : {})
    };
    window.FVProject.applyDialogueStyle({ box, nameEl, txtEl: txt }, style, {
      isNarration: !character,
      speakerColor: character ? (character.color || "var(--sky)") : ""
    });
    box.style.visibility = "visible";
    fullText = String(step.text ?? "");
    history.push({ name: character ? character.name : "", text: fullText });
    txt.textContent = "";
    more.style.opacity = "0";
    typing = true;
    timedAdvance = step.waitForInput === false;
    currentStepDuration = Number(step.duration) || 0;
    if (style.typeSpeed === "instant") {
      finishTyping();
      return;
    }
    const speedMap = { slow: 48, normal: 26, fast: 10 };
    const delay = skip ? 4 : (speedMap[style.typeSpeed] ?? SPEEDS[speedIdx][1]);
    let count = 0;
    clearInterval(typeTimer);
    typeTimer = setInterval(() => {
      txt.textContent = fullText.slice(0, ++count);
      if (count >= fullText.length) finishTyping();
    }, delay);
  }

  function finishTyping() {
    clearInterval(typeTimer);
    txt.textContent = fullText;
    typing = false;
    more.style.opacity = "1";
    if (waiting || finished) return;
    if (skip) autoTimer = setTimeout(next, 90);
    else if (timedAdvance) autoTimer = setTimeout(next, currentStepDuration > 0 ? currentStepDuration * 1000 : 900 + fullText.length * 45);
    else if (auto) autoTimer = setTimeout(next, 900 + fullText.length * 45);
  }

  function showChoices(list) {
    waiting = true;
    setMode("skip", false);
    choicesEl.replaceChildren();
    choicesEl.style.display = "flex";
    const style = window.FVProject.getEffectiveDialogueStyle(project, currentSceneId);
    window.FVProject.applyDialogueStyle({ choicesEl }, style);
    const visible = list.filter((o) => condOk(o.if, o.is));
    (visible.length ? visible : list).forEach((option) => {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = option.text;
      button.addEventListener("click", (event) => {
        event.stopPropagation();
        history.push({ name: "Choice", text: option.text });
        if (option.set) vars[option.set] = true;
        choicesEl.style.display = "none";
        waiting = false;
        play(option.goto);
      });
      choicesEl.appendChild(button);
    });
    choicesEl.querySelector("button")?.focus();
  }

  function endStory(summaryText = "You reached the finish of this story.") {
    clearInterval(typeTimer);
    clearTimeout(autoTimer);
    typing = false;
    waiting = false;
    finished = true;
    setMode("auto", false);
    setMode("skip", false);
    stage.classList.add("story-ended");
    music.pause();
    box.style.visibility = "hidden";
    choicesEl.style.display = "none";
    titleEl.hidden = true;
    $("#endHeading").textContent = "The End";
    $("#endSummary").textContent = summaryText;
    endScreenEl.hidden = false;
    if (progressBar) progressBar.style.width = "100%";
  }

  function setMode(mode, enabled) {
    if (mode === "auto") {
      auto = enabled;
      $("#bAuto").classList.toggle("on", enabled);
      $("#bAuto").setAttribute("aria-pressed", String(enabled));
    }
    if (mode === "skip") {
      skip = enabled;
      $("#bSkip").classList.toggle("on", enabled);
      $("#bSkip").setAttribute("aria-pressed", String(enabled));
    }
    if (enabled && !typing && !waiting && !finished) next();
  }

  function openLog() {
    const logIn = $("#logIn");
    logIn.replaceChildren();
    history.forEach((entry) => {
      const paragraph = document.createElement("p");
      if (entry.name) {
        const speaker = document.createElement("b");
        speaker.textContent = entry.name;
        paragraph.appendChild(speaker);
      }
      paragraph.appendChild(document.createTextNode(entry.text));
      logIn.appendChild(paragraph);
    });
    $("#log").style.display = "flex";
    logIn.scrollTop = logIn.scrollHeight;
    $("#logX").focus();
  }

  function startPlayback(overrideScene = null) {
    titleEl.hidden = true;
    endScreenEl.hidden = true;
    finished = false;
    waiting = false;
    typing = false;
    stage.classList.remove("story-ended");
    $("#gameTitle").textContent = project.title || "FictionVisuals";
    history = [];
    snapshots = [];
    vars = {};
    setMusic("");
    charsEl.replaceChildren();
    onStage = {};
    const requestedScene = overrideScene || params.get("scene") || location.hash.slice(1);
    play(project.scenes[requestedScene] ? requestedScene : (project.start || "start"));
  }

  stage.addEventListener("click", (event) => {
    if (event.target.closest("button, a, #log, #title, #endScreen")) return;
    if (finished || !titleEl.hidden || !endScreenEl.hidden) return;
    if (stage.classList.contains("ui-hidden")) {
      stage.classList.remove("ui-hidden");
      return;
    }
    next();
  });

  window.addEventListener("keydown", (event) => {
    if (["BUTTON", "A", "INPUT", "TEXTAREA", "SELECT"].includes(document.activeElement.tagName)) return;
    if (event.code === "Space" || event.code === "Enter" || event.code === "ArrowRight") {
      if (finished || !titleEl.hidden || !endScreenEl.hidden) return;
      event.preventDefault();
      next();
    } else if (event.code === "ArrowLeft") {
      if (!titleEl.hidden || !endScreenEl.hidden) return;
      event.preventDefault();
      stepBack();
    } else if (event.key.toLowerCase() === "h") {
      if (finished || !titleEl.hidden || !endScreenEl.hidden) return;
      stage.classList.toggle("ui-hidden");
    } else if (event.key === "Escape" && ($("#log").style.display === "flex" || $("#slots")?.style.display === "flex")) {
      $("#log").style.display = "none"; if ($("#slots")) $("#slots").style.display = "none";
    }
  });

  $("#bBack")?.addEventListener("click", (e) => { e.stopPropagation(); stepBack(); });
  $("#bAuto").addEventListener("click", (e) => { e.stopPropagation(); setMode("auto", !auto); });
  $("#bSkip").addEventListener("click", (e) => { e.stopPropagation(); setMode("skip", !skip); });
  const speedBtn = $("#bSpeed");
  const paintSpeed = () => { if (speedBtn) speedBtn.textContent = "Text: " + SPEEDS[speedIdx][0]; };
  paintSpeed();
  speedBtn?.addEventListener("click", (e) => {
    e.stopPropagation();
    speedIdx = (speedIdx + 1) % 3;
    localStorage.setItem(SPEED_KEY, String(speedIdx));
    paintSpeed();
  });
  $("#bFull")?.addEventListener("click", (e) => {
    e.stopPropagation();
    if (document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen?.();
  });
  $("#bMute")?.addEventListener("click", (e) => {
    e.stopPropagation(); muted = !muted; music.muted = muted;
    $("#bMute").textContent = muted ? "Sound: Off" : "Sound: On";
  });
  // ---- save slots ----
  const readSlots = () => { try { return JSON.parse(localStorage.getItem(SLOTS_KEY)) || {}; } catch (e) { return {}; } };
  function renderSlots() {
    const data = readSlots(), host = $("#slotList");
    host.replaceChildren();
    for (let n = 1; n <= 3; n++) {
      const slot = data[n], row = document.createElement("div");
      row.className = "slot-row";
      const label = document.createElement("span");
      label.textContent = slot ? `Slot ${n} · ${slot.scene} · ${new Date(slot.time).toLocaleString()}` : `Slot ${n} · empty`;
      const save = document.createElement("button"), load = document.createElement("button");
      save.type = load.type = "button"; save.textContent = "Save"; load.textContent = "Load"; load.disabled = !slot;
      save.addEventListener("click", (e) => {
        e.stopPropagation();
        if (finished || !titleEl.hidden) return showToast("Nothing to save right now");
        const snap = snapshots[snapshots.length - 1] || captureSnapshot();
        const all = readSlots(); all[n] = { snap, scene: snap.sceneId, time: Date.now() };
        try { localStorage.setItem(SLOTS_KEY, JSON.stringify(all)); } catch (err) { return showToast("Could not save (storage full)"); }
        renderSlots(); showToast(`Saved to slot ${n}`);
      });
      load.addEventListener("click", (e) => {
        e.stopPropagation(); snapshots = [];
        if (restoreSnapshot(slot.snap)) { $("#slots").style.display = "none"; showToast(`Loaded slot ${n}`); }
      });
      row.append(label, save, load); host.appendChild(row);
    }
  }
  $("#bSlots")?.addEventListener("click", (e) => { e.stopPropagation(); renderSlots(); $("#slots").style.display = "flex"; });
  $("#slotsX")?.addEventListener("click", (e) => { e.stopPropagation(); $("#slots").style.display = "none"; });
  $("#slots")?.addEventListener("click", (e) => e.stopPropagation());
  $("#bLog").addEventListener("click", (e) => { e.stopPropagation(); openLog(); });
  $("#bHide")?.addEventListener("click", (e) => { e.stopPropagation(); stage.classList.toggle("ui-hidden"); });
  $("#bSave")?.addEventListener("click", (e) => {
    e.stopPropagation();
    const snap = snapshots[snapshots.length - 1] || captureSnapshot();
    localStorage.setItem(BOOKMARK_KEY, JSON.stringify(snap));
    refreshContinueBtn();
    showToast("Bookmark saved!");
  });
  $("#bLoad")?.addEventListener("click", (e) => {
    e.stopPropagation();
    const raw = localStorage.getItem(BOOKMARK_KEY);
    if (!raw) return showToast("No bookmark saved yet");
    snapshots = [];
    if (restoreSnapshot(JSON.parse(raw))) showToast("Bookmark loaded!");
  });
  $("#continueSaved")?.addEventListener("click", (e) => {
    e.stopPropagation();
    const raw = localStorage.getItem(BOOKMARK_KEY);
    snapshots = [];
    if (raw && restoreSnapshot(JSON.parse(raw))) showToast("Resumed bookmark");
  });

  $("#logX").addEventListener("click", (e) => { e.stopPropagation(); $("#log").style.display = "none"; });
  $("#log").addEventListener("click", (e) => e.stopPropagation());
  $("#start").addEventListener("click", (e) => {
    e.stopPropagation();
    startPlayback();
  });
  $("#restartStory")?.addEventListener("click", (e) => {
    e.stopPropagation();
    startPlayback(project.start || "start");
  });
  $("#endReviewLog")?.addEventListener("click", (e) => {
    e.stopPropagation();
    openLog();
  });

  if (params.get("autoplay") === "1") {
    startPlayback();
  }
})();
