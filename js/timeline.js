(() => {
  "use strict";

  const $ = (sel) => document.querySelector(sel);

  function init(opts) {
    const { getProject, getActiveSceneId, onProjectMutated, onScrubTime, onSelectClip } = opts;
    let pxPerSec = 60;
    let currentTime = 0;
    let playing = false;
    let playRaf = null;
    let lastTick = 0;
    let selectedClips = new Set(); // "trackKey::clipId"
    let activeTrackKey = "dialogue";

    const getScene = () => {
      const p = getProject();
      return p?.scenes?.[getActiveSceneId()] || null;
    };

    const getTrackMeta = (scene, key) => {
      if (!scene.trackMeta) scene.trackMeta = {};
      if (!scene.trackMeta[key]) scene.trackMeta[key] = { muted: false, locked: false, collapsed: false };
      return scene.trackMeta[key];
    };

    function getTrackEntries(scene) {
      if (!scene || !scene.tracks) return [];
      const entries = [];
      const push = (key, label, list) => entries.push({ key, label: scene.trackMeta?.[key]?.name || label, list });
      push("background", "Background", scene.tracks.background || []);
      Object.entries(scene.tracks.characters || {}).forEach(([cid, list]) => {
        const chName = getProject()?.characters?.[cid]?.name || cid;
        push(`char:${cid}`, `Char: ${chName}`, list || []);
      });
      push("dialogue", "Dialogue", scene.tracks.dialogue || []);
      push("music", "Music", scene.tracks.music || []);
      push("sfx", "Sound FX", scene.tracks.sfx || []);
      push("effects", "Effects", scene.tracks.effects || []);
      push("camera", "Camera", scene.tracks.camera || []);
      return entries;
    }

    function recomputeDuration(scene) {
      let maxT = 4;
      getTrackEntries(scene).forEach(({ list }) => {
        list.forEach((c) => {
          const end = (Number(c.start) || 0) + (Number(c.duration) || 1);
          if (end > maxT) maxT = end;
        });
      });
      scene.duration = Math.ceil(maxT);
      return scene.duration;
    }

    function snapTime(t) {
      const snap = $("#tlSnapToggle")?.checked;
      return snap ? Math.round(t * 4) / 4 : Math.round(t * 100) / 100;
    }

    function updatePlayheadUI(scene) {
      const dur = scene ? Math.max(4, scene.duration || 0) : 4;
      const readout = $("#tlTimeReadout");
      if (readout) readout.textContent = `${currentTime.toFixed(2)}s / ${dur.toFixed(2)}s`;
      const ph = $("#tlPlayhead");
      if (ph) ph.style.left = `${currentTime * pxPerSec}px`;
    }

    function setTime(t, scrub = true) {
      const scene = getScene();
      const dur = scene ? Math.max(4, scene.duration || 0) : 4;
      currentTime = Math.max(0, Math.min(dur, t));
      updatePlayheadUI(scene);
      if (scrub && onScrubTime) onScrubTime(currentTime);
    }

    function render() {
      const scene = getScene();
      const headersEl = $("#tlHeaders");
      const lanesEl = $("#tlLanes");
      const rulerEl = $("#tlRuler");
      const emptyEl = $("#tlEmptyState");
      const bodyEl = $("#tlBody");
      if (!headersEl || !lanesEl || !rulerEl) return;

      const entries = getTrackEntries(scene);
      if (!scene || !entries.length) {
        if (emptyEl) emptyEl.hidden = false;
        if (bodyEl) bodyEl.style.display = "none";
        updatePlayheadUI(scene);
        return;
      }
      if (emptyEl) emptyEl.hidden = true;
      if (bodyEl) bodyEl.style.display = "grid";

      const dur = Math.max(8, recomputeDuration(scene));
      const totalWidth = Math.max(600, dur * pxPerSec + 80);

      rulerEl.style.width = `${totalWidth}px`;
      lanesEl.style.width = `${totalWidth}px`;
      rulerEl.replaceChildren();
      const stepSec = pxPerSec >= 80 ? 0.5 : pxPerSec >= 35 ? 1 : 2;
      for (let t = 0; t <= dur; t += stepSec) {
        const tick = document.createElement("div");
        tick.className = "tl-tick";
        tick.style.left = `${t * pxPerSec}px`;
        tick.textContent = `${t}s`;
        rulerEl.appendChild(tick);
      }

      headersEl.replaceChildren();
      lanesEl.replaceChildren();

      entries.forEach(({ key, label, list }) => {
        const meta = getTrackMeta(scene, key);
        const hRow = document.createElement("div");
        hRow.className = `tl-header-row${meta.collapsed ? " collapsed" : ""}`;
        hRow.innerHTML = `
          <span class="tl-header-name" title="Double-click to rename">${label}</span>
          <span class="tl-header-btns">
            <button type="button" data-act="mute" title="Mute / Hide">${meta.muted ? "🔇" : "👁"}</button>
            ${(key === "music" || key === "sfx") ? `<button type="button" data-act="solo" title="Solo">${meta.solo ? "🟡" : "S"}</button>` : ""}
            <button type="button" data-act="lock" title="Lock / Unlock">${meta.locked ? "🔒" : "🔓"}</button>
            <button type="button" data-act="collapse" title="Collapse">${meta.collapsed ? "▸" : "▾"}</button>
          </span>
        `;
        hRow.querySelector(".tl-header-name").addEventListener("dblclick", () => {
          const next = window.prompt("Rename track:", label);
          if (next && next.trim()) {
            meta.name = next.trim();
            onProjectMutated();
            render();
          }
        });
        hRow.querySelectorAll("[data-act]").forEach((btn) => {
          btn.addEventListener("click", () => {
            const act = btn.dataset.act;
            if (act === "mute") meta.muted = !meta.muted;
            if (act === "solo") meta.solo = !meta.solo;
            if (act === "lock") meta.locked = !meta.locked;
            if (act === "collapse") meta.collapsed = !meta.collapsed;
            onProjectMutated();
            render();
          });
        });
        headersEl.appendChild(hRow);

        const lane = document.createElement("div");
        lane.className = `tl-lane${meta.collapsed ? " collapsed" : ""}`;
        lane.addEventListener("click", () => { activeTrackKey = key; });

        list.forEach((clip) => {
          const clipKey = `${key}::${clip.id}`;
          const start = Number(clip.start) || 0;
          const duration = Math.max(0.2, Number(clip.duration) || 1);
          const fullScreenFx = new Set(["fade", "crossfade", "slide"]);
          const hasOverlap = (key === "dialogue" || (key === "effects" && fullScreenFx.has(clip.type))) && list.some((other) => {
            if (other === clip) return false;
            if (key === "effects" && !fullScreenFx.has(other.type)) return false;
            const os = Number(other.start) || 0;
            const od = Math.max(0.2, Number(other.duration) || 1);
            return start < os + od && os < start + duration;
          });
          const el = document.createElement("div");
          el.className = `tl-clip${selectedClips.has(clipKey) ? " selected" : ""}${meta.locked ? " locked" : ""}${hasOverlap ? " overlap" : ""}`;
          el.style.left = `${start * pxPerSec}px`;
          el.style.width = `${Math.max(20, duration * pxPerSec)}px`;
          if (key === "dialogue") {
            const spk = clip.speaker ? (getProject()?.characters?.[clip.speaker]?.name || clip.speaker) : "Narration";
            el.textContent = `${hasOverlap ? "⚠ " : ""}[${spk}] ${clip.text || ""}`;
            if (hasOverlap) el.title = "Warning: overlaps another dialogue clip";
          } else {
            el.textContent = clip.text || clip.asset || clip.type || clip.speaker || "Clip";
          }

          const resizeHandle = document.createElement("div");
          resizeHandle.className = "tl-clip-resize";
          el.appendChild(resizeHandle);

          el.addEventListener("pointerdown", (e) => {
            e.preventDefault();
            e.stopPropagation();
            activeTrackKey = key;
            if (!e.shiftKey) selectedClips.clear();
            selectedClips.add(clipKey);
            render();
            if (onSelectClip) onSelectClip(key, clip, currentTime);
            if (meta.locked) return;

            const isResize = e.target === resizeHandle;
            const startX = e.clientX;
            const origStart = start;
            const origDur = duration;

            const onMove = (ev) => {
              const dt = (ev.clientX - startX) / pxPerSec;
              if (isResize) {
                clip.duration = Math.max(0.2, snapTime(origDur + dt));
                el.style.width = `${Math.max(20, clip.duration * pxPerSec)}px`;
              } else {
                clip.start = Math.max(0, snapTime(origStart + dt));
                el.style.left = `${clip.start * pxPerSec}px`;
              }
            };
            const onUp = () => {
              window.removeEventListener("pointermove", onMove);
              window.removeEventListener("pointerup", onUp);
              recomputeDuration(scene);
              onProjectMutated();
              render();
            };
            window.addEventListener("pointermove", onMove);
            window.addEventListener("pointerup", onUp);
          });

          lane.appendChild(el);
        });
        lanesEl.appendChild(lane);
      });

      updatePlayheadUI(scene);
    }

    // Ruler scrubbing
    const rulerEl = $("#tlRuler");
    if (rulerEl) {
      const scrubFromEvent = (e) => {
        const rect = rulerEl.getBoundingClientRect();
        const x = Math.max(0, e.clientX - rect.left);
        setTime(snapTime(x / pxPerSec), true);
      };
      rulerEl.addEventListener("pointerdown", (e) => {
        e.preventDefault();
        scrubFromEvent(e);
        const onMove = (ev) => scrubFromEvent(ev);
        const onUp = () => {
          window.removeEventListener("pointermove", onMove);
          window.removeEventListener("pointerup", onUp);
        };
        window.addEventListener("pointermove", onMove);
        window.addEventListener("pointerup", onUp);
      });
    }

    // Transport controls
    const stopPlayback = () => {
      playing = false;
      cancelAnimationFrame(playRaf);
      const btn = $("#tlPlayBtn");
      if (btn) btn.textContent = "▶ Play";
    };

    $("#tlPlayBtn")?.addEventListener("click", () => {
      if (playing) return stopPlayback();
      playing = true;
      $("#tlPlayBtn").textContent = "⏸ Pause";
      lastTick = performance.now();
      const step = (now) => {
        if (!playing) return;
        const dt = (now - lastTick) / 1000;
        lastTick = now;
        const scene = getScene();
        const dur = scene ? Math.max(4, scene.duration || 0) : 4;
        if (currentTime + dt >= dur) {
          setTime(dur, true);
          stopPlayback();
          return;
        }
        setTime(currentTime + dt, true);
        playRaf = requestAnimationFrame(step);
      };
      playRaf = requestAnimationFrame(step);
    });

    $("#tlStopBtn")?.addEventListener("click", () => { stopPlayback(); setTime(0, true); });
    $("#tlStartBtn")?.addEventListener("click", () => { stopPlayback(); setTime(0, true); });
    $("#tlEndBtn")?.addEventListener("click", () => {
      stopPlayback();
      const scene = getScene();
      setTime(scene ? Math.max(4, scene.duration || 0) : 4, true);
    });
    $("#tlPrevBtn")?.addEventListener("click", () => { stopPlayback(); setTime(currentTime - 0.5, true); });
    $("#tlNextBtn")?.addEventListener("click", () => { stopPlayback(); setTime(currentTime + 0.5, true); });

    // Zoom & Fit
    $("#tlZoomIn")?.addEventListener("click", () => { pxPerSec = Math.min(200, Math.round(pxPerSec * 1.25)); render(); });
    $("#tlZoomOut")?.addEventListener("click", () => { pxPerSec = Math.max(20, Math.round(pxPerSec * 0.8)); render(); });
    $("#tlFitBtn")?.addEventListener("click", () => {
      const wrap = $("#tlLanesWrap");
      const scene = getScene();
      const dur = Math.max(4, scene?.duration || 8);
      if (wrap) pxPerSec = Math.max(20, Math.min(200, Math.floor((wrap.clientWidth - 40) / dur)));
      render();
    });

    // Add Track / Add Clip / Duplicate / Delete
    $("#tlAddTrackBtn")?.addEventListener("click", () => {
      const scene = getScene();
      if (!scene) return;
      const type = $("#tlNewTrackType")?.value || "dialogue";
      if (type === "character") {
        const cid = Object.keys(getProject().characters || {})[0];
        if (cid && !scene.tracks.characters[cid]) scene.tracks.characters[cid] = [];
      } else if (!scene.tracks[type]) {
        scene.tracks[type] = [];
      }
      onProjectMutated();
      render();
    });

    $("#tlAddClipBtn")?.addEventListener("click", () => {
      const scene = getScene();
      if (!scene) return;
      const entries = getTrackEntries(scene);
      const target = entries.find((e) => e.key === activeTrackKey) || entries[0];
      if (!target) return;
      const clip = { id: window.FVProject.createId("clip"), start: snapTime(currentTime), duration: 1.5, order: target.list.length };
      if (target.key === "dialogue") { clip.speaker = ""; clip.text = "New timed line"; }
      else if (target.key === "background") { clip.asset = Object.keys(getProject().backgrounds || {})[0] || ""; }
      else if (target.key.startsWith("char:")) { clip.character = target.key.slice(5); clip.action = "show"; clip.at = "center"; }
      else if (target.key === "effects") { clip.type = "fade"; clip.color = "#000000"; clip.opacity = 1; clip.direction = "in"; clip.intensity = 8; }
      target.list.push(clip);
      recomputeDuration(scene);
      onProjectMutated();
      render();
    });

    $("#tlDupClipBtn")?.addEventListener("click", () => {
      const scene = getScene();
      if (!scene || !selectedClips.size) return;
      const entries = getTrackEntries(scene);
      selectedClips.forEach((ck) => {
        const [tKey, cId] = ck.split("::");
        const tr = entries.find((e) => e.key === tKey);
        const orig = tr?.list.find((c) => c.id === cId);
        if (orig) tr.list.push({ ...JSON.parse(JSON.stringify(orig)), id: window.FVProject.createId("clip"), start: (Number(orig.start) || 0) + (Number(orig.duration) || 1) });
      });
      recomputeDuration(scene);
      onProjectMutated();
      render();
    });

    $("#tlDelClipBtn")?.addEventListener("click", () => {
      const scene = getScene();
      if (!scene || !selectedClips.size) return;
      const entries = getTrackEntries(scene);
      selectedClips.forEach((ck) => {
        const [tKey, cId] = ck.split("::");
        const tr = entries.find((e) => e.key === tKey);
        if (tr) {
          const idx = tr.list.findIndex((c) => c.id === cId);
          if (idx >= 0) tr.list.splice(idx, 1);
        }
      });
      selectedClips.clear();
      recomputeDuration(scene);
      onProjectMutated();
      render();
    });

    return { render, setTime, getCurrentTime: () => currentTime };
  }

  window.FVTimeline = { init };
})();
