// Studio App State & Orchestration
let cachedHistory = { uploaded: [], last_niche_index: -1 };
let cachedPendingUploads = [];
let cachedNiches = null;
let cachedNichesSha = "";
let cachedWorkflowState = "unknown";
let activeVideoTab = "scheduled";
let selectedShowMix = new Set(["roblox", "animation", "zack"]);
let selectedQuality = "2k";
let selectedBatch = "1";
let selectedQuickNiche = "";
let pollTimer = null;

const PAGE_TITLES = {
  create: "Create Studio",
  schedule: "Schedule & Videos",
  director: "Director Rules",
  vault: "AI Vault & Access"
};

function navTo(page) {
  document.querySelectorAll(".page").forEach(el => el.classList.remove("active"));
  document.querySelectorAll(".nav-btn").forEach(el => el.classList.toggle("active", el.dataset.page === page));
  $(`page-${page}`)?.classList.add("active");
  if ($("pageHeaderTitle")) $("pageHeaderTitle").textContent = PAGE_TITLES[page] || "Studio";
}

function toggleLogsDrawer(open) {
  $("logsDrawer").classList.toggle("open", Boolean(open));
}

function enterApp() {
  $("gateView").style.display = "none";
  $("appShell").classList.add("active");
  $("repoLabel").textContent = sessionAuth.repo;
  renderProviderVault();
  syncAll(false);
}

// ---------- Countdown & Apple Meter ----------
function updateCountdown() {
  const now = new Date();
  const ist = new Date(now.getTime() + 330 * 60000);
  const mins = ist.getUTCHours() * 60 + ist.getUTCMinutes();
  const rawSlots = cachedNiches?.user_overrides?.schedule_slots_ist || ["12:00", "19:00"];
  const targets = rawSlots.map(s => { const [h, m] = String(s).split(":").map(Number); return (h || 0) * 60 + (m || 0); }).sort((a, b) => a - b);
  const nextM = targets.find(t => t > mins) ?? targets[0];
  const diff = nextM > mins ? nextM - mins : (24 * 60 - mins + nextM);
  const hrs = Math.floor(diff / 60), rem = diff % 60;
  const hh24 = Math.floor(nextM / 60), mm = nextM % 60;
  const ampm = hh24 >= 12 ? "PM" : "AM";
  const slot = `${hh24 % 12 || 12}:${String(mm).padStart(2, "0")} ${ampm} IST`;
  if ($("countdownText")) $("countdownText").textContent = `${slot} · ${hrs}h ${rem}m`;
}
setInterval(updateCountdown, 30000);
updateCountdown();

function setMeter(pct) {
  const clamped = Math.max(0, Math.min(100, Math.round(pct)));
  if ($("meterPct")) $("meterPct").textContent = `${clamped}%`;
  const bars = $("meterBars")?.children || [];
  const lit = Math.round((clamped / 100) * bars.length);
  for (let i = 0; i < bars.length; i++) bars[i].classList.toggle("on", i < lit);
}

// ---------- Master Sync ----------
async function syncAll(manual = false) {
  if ($("syncIcon")) $("syncIcon").classList.add("spin");
  try {
    const info = await ghFetch("");
    $("connBadge").className = "badge ok";
    $("connBadge").innerHTML = `<span class="dot"></span>${info.private ? "Connected" : "Public Connected"}`;
    await Promise.allSettled([syncHistory(), syncNiches(), syncModelHealth(), syncWorkflowToggle(), syncRunsAndLogs()]);
    if (manual) showToast("Studio synced cleanly", "ok");
  } catch (err) {
    $("connBadge").className = "badge bad";
    $("connBadge").innerHTML = `<span class="dot"></span>Sync Error`;
    if (manual) reportError("Sync Failed", err);
  }
  if ($("syncIcon")) $("syncIcon").classList.remove("spin");
}

async function syncHistory() {
  const { text } = await readRepoFileMeta("state/history.json");
  cachedHistory = JSON.parse(text);
  try { cachedPendingUploads = JSON.parse((await readRepoFileMeta("state/pending_yt_uploads.json")).text); } catch (_) { cachedPendingUploads = []; }
  const uploaded = cachedHistory.uploaded || [];
  if ($("statTotal")) $("statTotal").textContent = String(uploaded.length);
  if ($("capPill")) {
    $("capPill").className = cachedPendingUploads.length ? "badge warn" : "badge ok";
    $("capPill").textContent = cachedPendingUploads.length ? `${cachedPendingUploads.length} Queued in Drive` : "YouTube Ready";
  }
  renderWeekCalendar();
  renderVideosTab();
}

async function syncNiches() {
  const { text, sha } = await readRepoFileMeta("niches.json");
  cachedNiches = JSON.parse(text);
  cachedNichesSha = sha;
  const ov = cachedNiches.user_overrides || {};
  const allNiches = Object.keys(cachedNiches.niches || {});
  const enabled = (ov.enabled_niches && ov.enabled_niches.length) ? ov.enabled_niches.filter(k => allNiches.includes(k)) : (cachedNiches.rotation_order || allNiches);
  const nextIdx = (Number(cachedHistory.last_niche_index ?? -1) + 1) % Math.max(1, enabled.length);
  const nextNicheKey = enabled[nextIdx] || enabled[0] || "";
  if ($("statNextNiche")) $("statNextNiche").textContent = cachedNiches.niches?.[nextNicheKey]?.label || nextNicheKey;
  if ($("statQueued")) $("statQueued").textContent = String((ov.custom_ideas || []).length);

  if ($("quickNicheSelect")) {
    $("quickNicheSelect").innerHTML = `<option value="">Show: Auto Mix</option>` + allNiches.map(k => `<option value="${esc(k)}">${esc(cachedNiches.niches[k].label || k)}</option>`).join("");
  }

  selectedQuality = ov.default_resolution || "2k";
  renderQuickFormatPills();

  const savedMix = (ov.enabled_styles && ov.enabled_styles.length) ? ov.enabled_styles : ["roblox", "animation", "zack"];
  selectedShowMix = new Set(savedMix);
  renderShowCards();

  // Director controls sync
  setPillGroup("depthPills", ov.story_depth || "viral_60");
  setPillGroup("castPills", String(ov.cast_min || "3"));
  setPillGroup("stylePills", ov.character_style_override || "auto");
  setPillGroup("themePills", ov.theme_override || "auto");
  setPillGroup("moodPills", ov.mood_override || "auto");
  setPillGroup("dirResPills", ov.default_resolution || "2k");
  setPillGroup("dirPrivPills", ov.default_privacy || "scheduled");
  if ($("custVoiceOv")) $("custVoiceOv").value = ov.voice_override || "auto";
  if ($("custVoiceRateOv")) $("custVoiceRateOv").value = ov.voice_rate_override || "auto";
  if ($("custCaptionsOn")) $("custCaptionsOn").checked = ov.captions_enabled !== false;
  if ($("custStoryRules")) $("custStoryRules").value = ov.custom_story_rules || "";
  if ($("custSlotsIst")) $("custSlotsIst").value = (ov.schedule_slots_ist || ["12:00", "19:00"]).join(", ");
  if ($("custDescFooter")) $("custDescFooter").value = ov.description_footer || "";
  updateCountdown();

  renderCustomEditor();
  renderNichesControls();
}

async function syncModelHealth() {
  try {
    const { text } = await readRepoFileMeta("state/model_health.json");
    const h = JSON.parse(text);
    const lines = Object.entries(h).map(([k, v]) => `[${v.status || "ok"}] ${k} · ${v.last_ok || v.cooldown_until || "active"}`);
    if ($("cloudModelHealth")) $("cloudModelHealth").textContent = lines.join("\n") || "All models healthy.";
  } catch (_) {
    if ($("cloudModelHealth")) $("cloudModelHealth").textContent = "Health metrics populate cleanly after the next cloud build.";
  }
}

async function syncWorkflowToggle() {
  try {
    const wf = await ghFetch("/actions/workflows/daily-shorts.yml");
    cachedWorkflowState = wf.state;
    const active = wf.state === "active";
    if ($("autoStateText")) $("autoStateText").textContent = active ? "ON · 2x Daily" : "Paused";
    if ($("autoToggleBtn")) {
      $("autoToggleBtn").textContent = active ? "Pause" : "Resume";
      $("autoToggleBtn").className = active ? "btn sm ok" : "btn sm warn";
    }
  } catch (_) {}
}

async function syncRunsAndLogs() {
  const runsData = await ghFetch("/actions/runs?per_page=8");
  const runs = runsData.workflow_runs || [];
  if ($("runSelect")) {
    $("runSelect").innerHTML = runs.map(r => `<option value="${r.id}">#${r.run_number} · ${esc(r.status)} ${r.conclusion ? `(${esc(r.conclusion)})` : ""}</option>`).join("") || '<option value="">No runs</option>';
  }
  if (runs.length) await loadRunSteps(runs[0].id, runs[0]);

  try {
    const files = await ghFetch("/contents/logs");
    const mds = (Array.isArray(files) ? files : []).filter(f => f.name.endsWith(".md")).sort((a, b) => b.name.localeCompare(a.name));
    if ($("logFileSelect")) {
      $("logFileSelect").innerHTML = mds.map(f => `<option value="${esc(f.name)}">${esc(f.name)}</option>`).join("") || '<option value="">No logs</option>';
    }
    if (mds.length) await loadLogFile(mds[0].name);
  } catch (_) {}

  const hasActive = runs.some(r => r.status === "in_progress" || r.status === "queued");
  clearTimeout(pollTimer);
  if (hasActive) pollTimer = setTimeout(() => syncRunsAndLogs().catch(() => {}), 10000);
}

async function loadRunSteps(runId, runObj = null) {
  if (!runId) return;
  const run = runObj || await ghFetch(`/actions/runs/${runId}`);
  const jobsData = await ghFetch(`/actions/runs/${runId}/jobs`);
  const steps = jobsData.jobs?.[0]?.steps || [];
  const activeStep = steps.find(s => s.status === "in_progress");
  const failedStep = steps.find(s => s.conclusion === "failure");

  const nodes = ["st-research", "st-script", "st-voice", "st-3d", "st-publish"];
  nodes.forEach(id => { if ($(id)) $(id).className = "stage-node"; });

  let pct = 0;
  if (run.status === "completed") {
    if (run.conclusion === "success") {
      pct = 100;
      nodes.forEach(id => $(id)?.classList.add("done"));
      $("runStateBadge").className = "badge ok";
      $("runStateBadge").textContent = "Published";
      $("heroActionTitle").textContent = `Build #${run.run_number} Complete`;
      $("heroActionSub").textContent = "Latest Short is scheduled & safely archived in Google Drive.";
    } else {
      pct = 20;
      nodes.forEach((id, idx) => $(id)?.classList.add(idx === 4 ? "fail" : "done"));
      $("runStateBadge").className = "badge bad";
      $("runStateBadge").textContent = "Attention Needed";
      $("heroActionTitle").textContent = `Build #${run.run_number} Interrupted`;
      $("heroActionSub").textContent = failedStep ? `Stopped on: ${failedStep.name}` : "Check Logs drawer for exact details.";
    }
  } else {
    const stepName = (activeStep?.name || "Starting Cloud Engine").toLowerCase();
    let idxActive = 0;
    if (stepName.includes("install") || stepName.includes("setup") || stepName.includes("cache")) { idxActive = 0; pct = 22; }
    else if (stepName.includes("autopilot")) { idxActive = 3; pct = 64; }
    else if (stepName.includes("upload") || stepName.includes("commit")) { idxActive = 4; pct = 90; }
    nodes.forEach((id, i) => $(id)?.classList.add(i < idxActive ? "done" : i === idxActive ? "run" : ""));
    $("runStateBadge").className = "badge info";
    $("runStateBadge").textContent = "Building Live";
    $("heroActionTitle").textContent = idxActive >= 3 ? "Filming & Rendering 3D Short" : "Preparing Cloud Studio";
    $("heroActionSub").textContent = `You can close all devices safely — cloud finishes automatically.`;
  }
  setMeter(pct);

  if ($("runStepsSummary")) {
    $("runStepsSummary").innerHTML = steps.slice(0, 12).map(s => {
      const mark = s.conclusion === "success" ? "OK" : s.conclusion === "failure" ? "ERR" : s.status === "in_progress" ? "RUN" : "...";
      const cls = s.conclusion === "failure" ? "color:#fda4af" : s.status === "in_progress" ? "color:#93c5fd" : s.conclusion === "success" ? "color:#6ee7b7" : "color:var(--ink-3)";
      return `<div style="display:flex;justify-content:space-between;gap:10px;"><span style="${cls};font-weight:700;">[${mark}]</span><span style="flex:1;">${esc(s.name)}</span><span class="t-dim">${s.status}</span></div>`;
    }).join("");
  }
}

async function loadLogFile(name) {
  if (!name) return;
  try {
    const { text } = await readRepoFileMeta(`logs/${name}`);
    if ($("logBox")) $("logBox").textContent = text;
  } catch (e) { if ($("logBox")) $("logBox").textContent = `Could not read ${name}: ${e.message}`; }
}

// ---------- Show Tiles & Tactile Pills ----------
function renderShowCards() {
  ["roblox", "animation", "zack"].forEach(s => {
    const card = $(`showCard-${s}`);
    const tag = $(`showTag-${s}`);
    const on = selectedShowMix.has(s);
    if (card) card.classList.toggle("active", on);
    if (tag) { tag.textContent = on ? "Active" : "Off"; tag.className = on ? "badge ok" : "badge"; }
  });
}

async function toggleShowCard(showId) {
  if (selectedShowMix.has(showId)) {
    if (selectedShowMix.size <= 1) { showToast("Keep at least 1 show active", "warn"); return; }
    selectedShowMix.delete(showId);
  } else {
    selectedShowMix.add(showId);
  }
  renderShowCards();
  if (cachedNiches) {
    cachedNiches.user_overrides = cachedNiches.user_overrides || {};
    cachedNiches.user_overrides.enabled_styles = [...selectedShowMix];
    await saveNichesOverrides(true);
  }
}

function getSelectedShowMix() { return ["roblox", "animation", "zack"].filter(s => selectedShowMix.has(s)); }

function setQuickQuality(q) { selectedQuality = q; renderQuickFormatPills(); }
function setQuickBatch(b) { selectedBatch = String(b); renderQuickFormatPills(); }
function renderQuickFormatPills() {
  setPillGroup("quickQualityPills", selectedQuality);
  setPillGroup("quickBatchPills", selectedBatch);
}

function setPillGroup(groupId, activeVal) {
  const el = $(groupId);
  if (!el) return;
  el.querySelectorAll("[data-val]").forEach(b => b.classList.toggle("active", b.dataset.val === String(activeVal)));
}

function pickPill(groupId, val, onPick) {
  setPillGroup(groupId, val);
  if (typeof onPick === "function") onPick(val);
}

// ---------- Dispatch & Autopilot Switch ----------
async function toggleAutopilot() {
  const pause = cachedWorkflowState === "active";
  try {
    await ghFetch(`/actions/workflows/daily-shorts.yml/${pause ? "disable" : "enable"}`, { method: "PUT" });
    await syncWorkflowToggle();
    showToast(pause ? "Automatic schedule paused" : "2x Daily schedule active", "ok");
  } catch (e) { reportError("Schedule Toggle Failed", e); }
}

async function dispatchCloudRun({ niche = "", topic = "", resMode = "2k", count = "1", testMode = false, characterStyle = "", styleMix = "", customJob = "" }) {
  try {
    const totalReq = Math.max(1, Math.min(40, parseInt(count || "1", 10) || 1));
    const batches = totalReq <= 20 ? [totalReq] : [Math.ceil(totalReq / 2), Math.floor(totalReq / 2)];
    for (let bi = 0; bi < batches.length; bi++) {
      await ghFetch("/actions/workflows/daily-shorts.yml/dispatches", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ref: "main",
          inputs: {
            niche: bi === 0 ? (niche || "") : "",
            topic: bi === 0 ? (topic || "") : "",
            privacy: "scheduled",
            resolution: resMode || "2k",
            count: String(batches[bi]),
            test_mode: testMode ? "true" : "false",
            character_style: characterStyle || "",
            style_mix: styleMix || getSelectedShowMix().join(","),
            custom_job: bi === 0 ? (customJob || "") : ""
          }
        })
      });
      if (bi + 1 < batches.length) await new Promise(r => setTimeout(r, 1500));
    }
    showToast(customJob ? "Rendering your approved script in cloud!" : totalReq > 20 ? `Queued 2 back-to-back runs (${batches.join(" + ")} = ${totalReq} Shorts)!` : `Cloud Short build (${totalReq}x ${resMode.toUpperCase()}) started!`, "ok");
    setTimeout(() => syncRunsAndLogs(), 3500);
  } catch (e) { reportError("Start Failed", e); }
}

function triggerRunFromBar(testMode = false) {
  dispatchCloudRun({
    niche: $("quickNicheSelect")?.value || "",
    topic: $("quickTopicInput").value.trim(),
    resMode: selectedQuality,
    count: selectedBatch,
    testMode,
    styleMix: getSelectedShowMix().join(",")
  });
}

// ---------- 7-Day Peak IST Calendar & Videos ----------
function renderWeekCalendar() {
  const grid = $("weekCalGrid");
  if (!grid) return;
  const slots = (cachedNiches?.user_overrides?.schedule_slots_ist || ["12:00", "19:00"]).slice(0, 3);
  const uploaded = cachedHistory.uploaded || [];
  const byIst = new Map();
  uploaded.forEach((v, idx) => {
    if (v.publish_at_ist) byIst.set(v.publish_at_ist.trim(), { v, idx });
  });

  const now = new Date();
  const istNow = new Date(now.getTime() + 330 * 60000);
  const days = [];
  let qCursor = 0;

  for (let d = 0; d < 7; d++) {
    const dt = new Date(istNow.getTime() + d * 86400000);
    const yyyy = dt.getUTCFullYear();
    const mm = String(dt.getUTCMonth() + 1).padStart(2, "0");
    const dd = String(dt.getUTCDate()).padStart(2, "0");
    const dayStr = `${yyyy}-${mm}-${dd}`;
    const dayLabel = d === 0 ? "Today" : d === 1 ? "Tomorrow" : dt.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });

    const slotHtml = slots.map(hhmm => {
      const [hNum, mNum] = hhmm.split(":").map(Number);
      const ampm = hNum >= 12 ? "PM" : "AM";
      const h12 = String(hNum % 12 || 12).padStart(2, "0");
      const key = `${dayStr} ${h12}:${String(mNum || 0).padStart(2, "0")} ${ampm} IST`;
      const hit = byIst.get(key);
      if (hit) {
        return `
          <div class="cal-slot filled" onclick="openVideoModal(${hit.idx})">
            <div style="display:flex;justify-content:space-between;align-items:center;">
              <strong style="font-size:0.75rem;color:#a7f3d0;">${esc(hhmm)} IST</strong>
              <span class="badge ok" style="padding:2px 7px;font-size:0.65rem;">Scheduled</span>
            </div>
            <div style="font-size:0.8rem;font-weight:620;line-height:1.3;">${esc(hit.v.title || hit.v.topic)}</div>
          </div>
        `;
      }
      if (qCursor < cachedPendingUploads.length) {
        const pend = cachedPendingUploads[qCursor++];
        return `
          <div class="cal-slot queued" onclick="switchVideoTab('pending')">
            <div style="display:flex;justify-content:space-between;align-items:center;">
              <strong style="font-size:0.75rem;color:#fde68a;">${esc(hhmm)} IST</strong>
              <span class="badge warn" style="padding:2px 7px;font-size:0.65rem;">In Drive</span>
            </div>
            <div style="font-size:0.8rem;font-weight:620;line-height:1.3;">${esc(pend.title || pend.topic)}</div>
          </div>
        `;
      }
      return `
        <div class="cal-slot" onclick="navTo('create');$('quickTopicInput').focus();showToast('Enter a topic to fill ${dayLabel} ${hhmm} IST','info');">
          <div style="display:flex;justify-content:space-between;align-items:center;">
            <strong style="font-size:0.75rem;color:var(--ink-3);">${esc(hhmm)} IST</strong>
            <span class="t-dim" style="font-size:0.7rem;">Open</span>
          </div>
          <div class="t-dim" style="font-size:0.76rem;">+ Tap to create Short</div>
        </div>
      `;
    }).join("");

    days.push(`
      <div class="glass-soft cal-day">
        <div style="display:flex;justify-content:space-between;align-items:center;">
          <strong style="font-size:0.88rem;">${esc(dayLabel)}</strong>
          <span class="t-dim" style="font-size:0.72rem;">${dayStr}</span>
        </div>
        ${slotHtml}
      </div>
    `);
  }
  grid.innerHTML = days.join("");
}

function switchVideoTab(tab) {
  activeVideoTab = tab;
  document.querySelectorAll("[data-vtab]").forEach(el => el.classList.toggle("active", el.dataset.vtab === tab));
  renderVideosTab();
}

function renderVideosTab() {
  const container = $("videoContainer");
  if (!container) return;
  const all = (cachedHistory.uploaded || []).slice().reverse();

  if (activeVideoTab === "pending") {
    const driveWait = cachedPendingUploads.map(p => ({ topic: p.title || p.topic, niche: p.niche || "auto", kind: "Drive Queue · Auto-Uploads Next Cap Reset", driveUrl: p.drive_url || "" }));
    const customQ = (cachedNiches?.user_overrides?.custom_ideas || []).map((entry, qIdx) => {
      const t = typeof entry === "object" ? (entry.topic || "") : String(entry || "");
      const sh = typeof entry === "object" ? (entry.show || "auto") : "auto";
      return { topic: t, niche: sh === "roblox" ? "in_this_town" : sh === "zack" ? "zack_style" : "custom_queue", kind: `Queued #${qIdx + 1}`, qIdx };
    });
    const combined = [...driveWait, ...customQ];
    $("videoTabCount").textContent = `${combined.length} queued`;
    container.innerHTML = combined.map(it => `
      <div class="glass-soft" style="padding:16px;display:grid;gap:8px;align-content:space-between;">
        <span class="badge ${it.driveUrl ? "warn" : "info"}">${esc(it.kind)}</span>
        <div class="t-title" style="font-size:0.93rem;">${esc(it.topic)}</div>
        <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:4px;">
          ${it.driveUrl ? `<a class="btn sm ok" href="${esc(it.driveUrl)}" target="_blank" rel="noopener">Open in Drive</a>` : `<button class="btn sm solid" onclick="navTo('create');openScriptDirector('${esc(it.topic).replace(/'/g,"\\'")}','${esc(it.niche === 'custom_queue' ? '' : it.niche)}')">Draft Script</button>`}
        </div>
      </div>
    `).join("") || '<div class="t-sub">No videos waiting in Drive or Queue right now.</div>';
    return;
  }

  const items = activeVideoTab === "scheduled" ? all.filter(v => v.publish_at_ist || v.privacy === "private" || v.privacy === "scheduled") : all;
  $("videoTabCount").textContent = `${items.length} videos`;
  if (!items.length) { container.innerHTML = `<div class="t-sub">No ${activeVideoTab} videos yet.</div>`; return; }

  container.innerHTML = items.map(v => {
    const realIdx = cachedHistory.uploaded.indexOf(v);
    return `
      <div class="glass vid-card" onclick="openVideoModal(${realIdx})">
        <div class="vid-thumb" id="vthumb-${realIdx}"><span class="t-dim">Loading...</span></div>
        <div style="display:flex;justify-content:space-between;gap:6px;flex-wrap:wrap;">
          <span class="badge ok">${esc(v.resolution || "2K")}</span>
          <span class="badge">${esc(v.publish_at_ist || v.date)}</span>
        </div>
        <div class="t-title" style="font-size:0.9rem;">${esc(v.title || v.topic)}</div>
        <div class="t-dim">${esc(v.niche)} · ${v.qa_metrics?.lufs ? `${esc(v.qa_metrics.lufs)} LUFS` : "Verified"}</div>
      </div>
    `;
  }).join("");

  items.forEach(v => {
    const realIdx = cachedHistory.uploaded.indexOf(v);
    if (v.preview_img) {
      readRepoImageB64(v.preview_img).then(src => {
        const box = $(`vthumb-${realIdx}`);
        if (box && src) box.innerHTML = `<img src="${src}" alt="${esc(v.title)}" />`;
      }).catch(() => {});
    }
  });
}

async function openVideoModal(idx) {
  const v = cachedHistory.uploaded?.[idx];
  if (!v) return;
  $("mMeta").textContent = `${v.date || ""} · ${v.niche || ""} · ${v.video_id || ""}`;
  $("mTitle").textContent = v.title || v.topic || "Untitled";
  $("mBadges").innerHTML = [
    v.resolution ? `<span class="badge ok">${esc(v.resolution)}</span>` : "",
    v.publish_at_ist ? `<span class="badge info">${esc(v.publish_at_ist)}</span>` : "",
    v.qa_metrics?.lufs ? `<span class="badge">${esc(v.qa_metrics.lufs)} LUFS</span>` : ""
  ].filter(Boolean).join("");
  $("mDesc").textContent = v.description || "";
  $("mTags").innerHTML = [...(v.seo_hashtags || []), ...(v.seo_keywords || [])].map(t => `<span class="tag-chip">${esc(t)}</span>`).join("") || '<span class="t-sub">None</span>';
  $("mScript").textContent = (v.lines || []).join("\n") || "(Script not stored for older upload)";
  $("mSources").innerHTML = (v.facts_used || []).map(f => `<a class="tag-chip" style="text-decoration:none;color:#bfdbfe;" href="${esc(f.url)}" target="_blank" rel="noopener">${esc(f.title)}</a>`).join("") || '<span class="t-dim">Source links stored on newer builds.</span>';
  $("mYtLink").style.display = v.url ? "inline-flex" : "none";
  if (v.url) $("mYtLink").href = v.url;
  $("mDriveLink").style.display = v.drive_url ? "inline-flex" : "none";
  if (v.drive_url) $("mDriveLink").href = v.drive_url;

  $("mQaWrap").style.display = "none";
  $("videoModal").classList.add("open");
  if (v.sheet_img) {
    try {
      const src = await readRepoImageB64(v.sheet_img);
      if (src) { $("mQaImg").src = src; $("mQaWrap").style.display = "grid"; }
    } catch (_) {}
  }
}
function closeVideoModal() { $("videoModal").classList.remove("open"); }

// ---------- Director Rules & Queue CRUD ----------
function switchDirectorTab(tab) {
  document.querySelectorAll("[data-dtab]").forEach(el => el.classList.toggle("active", el.dataset.dtab === tab));
  ["queue", "style", "niches", "seo"].forEach(k => {
    const el = $(`dtab-${k}`);
    if (el) el.style.display = k === tab ? "grid" : "none";
  });
}

function renderCustomEditor() {
  const ov = cachedNiches?.user_overrides || {};
  const ideas = ov.custom_ideas || [];
  if ($("custIdeaCount")) $("custIdeaCount").textContent = String(ideas.length);
  if ($("customIdeaList")) {
    $("customIdeaList").innerHTML = ideas.map((entry, i) => {
      const t = typeof entry === "object" ? (entry.topic || "") : String(entry || "");
      const sh = typeof entry === "object" ? (entry.show || "auto") : "auto";
      const nk = sh === "roblox" ? "in_this_town" : sh === "zack" ? "zack_style" : "";
      return `
        <div class="queue-item">
          <div style="flex:1;min-width:0;display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
            <span style="font-size:0.84rem;word-break:break-word;">${i + 1}. ${esc(t)}</span>
            ${sh !== "auto" ? `<span class="badge info">${esc(sh.toUpperCase())}</span>` : ""}
          </div>
          <div style="display:flex;gap:5px;flex-shrink:0;">
            <button class="btn sm" onclick="navTo('create');openScriptDirector('${esc(t).replace(/'/g,"\\'")}','${esc(nk)}')">Draft</button>
            <button class="btn icon-sq" style="width:30px;height:30px;border-radius:10px;" onclick="moveCustomIdea(${i},-1)" title="Move Up"><svg class="svg-ic svg-sm"><use href="#ic-up"/></svg></button>
            <button class="btn icon-sq" style="width:30px;height:30px;border-radius:10px;" onclick="editCustomIdea(${i})" title="Edit"><svg class="svg-ic svg-sm"><use href="#ic-edit"/></svg></button>
            <button class="btn icon-sq danger" style="width:30px;height:30px;border-radius:10px;" onclick="removeCustomIdea(${i})" title="Delete"><svg class="svg-ic svg-sm"><use href="#ic-trash"/></svg></button>
          </div>
        </div>
      `;
    }).join("") || '<div class="t-sub">No custom ideas queued.</div>';
  }

  if ($("kwChips")) $("kwChips").innerHTML = (ov.custom_keywords || []).map((k, i) => `<span class="tag-chip">${esc(k)}<button onclick="removeChip('custom_keywords',${i})"><svg class="svg-ic svg-sm" style="width:12px;height:12px;"><use href="#ic-x"/></svg></button></span>`).join("") || '<span class="t-dim">None</span>';
  if ($("tagChips")) $("tagChips").innerHTML = (ov.custom_hashtags || []).map((k, i) => `<span class="tag-chip">${esc(k)}<button onclick="removeChip('custom_hashtags',${i})"><svg class="svg-ic svg-sm" style="width:12px;height:12px;"><use href="#ic-x"/></svg></button></span>`).join("") || '<span class="t-dim">None</span>';
}

async function addCustomIdea() {
  const val = $("newIdeaInput").value.trim();
  const show = $("newIdeaShow")?.value || "auto";
  if (!val || !cachedNiches) return;
  cachedNiches.user_overrides = cachedNiches.user_overrides || {};
  cachedNiches.user_overrides.custom_ideas = cachedNiches.user_overrides.custom_ideas || [];
  cachedNiches.user_overrides.custom_ideas.push(show === "auto" ? val : { topic: val, show });
  $("newIdeaInput").value = "";
  renderCustomEditor();
  if ($("queueAutoSave")?.checked) await saveNichesOverrides(true);
}

async function moveCustomIdea(idx, delta) {
  const arr = cachedNiches?.user_overrides?.custom_ideas;
  if (!arr) return;
  const target = idx + delta;
  if (target < 0 || target >= arr.length) return;
  [arr[idx], arr[target]] = [arr[target], arr[idx]];
  renderCustomEditor();
  if ($("queueAutoSave")?.checked) await saveNichesOverrides(true);
}

async function editCustomIdea(idx) {
  const arr = cachedNiches?.user_overrides?.custom_ideas;
  if (!arr) return;
  const cur = typeof arr[idx] === "object" ? (arr[idx].topic || "") : String(arr[idx] || "");
  const updated = prompt("Edit queued story idea:", cur);
  if (updated !== null && updated.trim()) {
    arr[idx] = typeof arr[idx] === "object" ? { ...arr[idx], topic: updated.trim() } : updated.trim();
    renderCustomEditor();
    if ($("queueAutoSave")?.checked) await saveNichesOverrides(true);
  }
}

async function removeCustomIdea(idx) {
  cachedNiches.user_overrides.custom_ideas.splice(idx, 1);
  renderCustomEditor();
  if ($("queueAutoSave")?.checked) await saveNichesOverrides(true);
}

async function queueTopicDirectly(topic) {
  if (!topic || !cachedNiches) return;
  cachedNiches.user_overrides = cachedNiches.user_overrides || {};
  cachedNiches.user_overrides.custom_ideas = cachedNiches.user_overrides.custom_ideas || [];
  cachedNiches.user_overrides.custom_ideas.push(topic);
  renderCustomEditor();
  await saveNichesOverrides(true);
  showToast("Queued to backlog", "ok");
}

async function bulkAddIdeas() {
  const lines = $("bulkIdeasInput").value.split(/\r?\n/).map(s => s.trim()).filter(Boolean);
  if (!lines.length || !cachedNiches) return;
  cachedNiches.user_overrides = cachedNiches.user_overrides || {};
  cachedNiches.user_overrides.custom_ideas = (cachedNiches.user_overrides.custom_ideas || []).concat(lines);
  $("bulkIdeasInput").value = "";
  renderCustomEditor();
  await saveNichesOverrides(true);
  showToast(`Queued ${lines.length} ideas`, "ok");
}

async function aiFillCustomQueue() {
  const hasAny = AI_PROVIDERS.some(p => getProviderKeys(p.id).length > 0);
  $("customAiSuggestWrap").style.display = "grid";
  $("customAiSuggestList").innerHTML = '<div class="t-sub">Generating grounded ideas...</div>';
  const used = [...(cachedHistory.uploaded || []).map(u => u.topic || u.title), ...(cachedNiches?.user_overrides?.custom_ideas || [])].slice(-30);
  const ideas = [];
  if (hasAny) {
    try {
      const parsed = await askSavedAiJson(`Generate 5 fresh, counterintuitive YouTube Shorts story ideas across hidden business, bizarre true history, science, and extreme physics. Avoid: ${JSON.stringify(used)}. Strict JSON: {"ideas":["..."]}`, 0.92);
      (parsed?.ideas || []).forEach(t => ideas.push(String(t)));
    } catch (e) { reportError("AI Idea Brainstorm", e); }
  }
  if (!ideas.length && cachedNiches?.niches) {
    for (const k of (cachedNiches.rotation_order || [])) {
      for (const t of (cachedNiches.niches[k]?.starter_topics || [])) if (!used.includes(t)) ideas.push(t);
    }
  }
  $("customAiSuggestList").innerHTML = ideas.slice(0, 5).map(t => `
    <div class="queue-item">
      <span style="font-size:0.83rem;flex:1;">${esc(t)}</span>
      <button class="btn sm solid" onclick="queueTopicDirectly('${esc(t).replace(/'/g,"\\'")}')">+ Queue</button>
    </div>
  `).join("") || '<div class="t-sub">No suggestions returned.</div>';
}

function renderNichesControls() {
  if (!cachedNiches?.niches) return;
  const keys = Object.keys(cachedNiches.niches);
  const ov = cachedNiches.user_overrides || {};
  const enabled = new Set(ov.enabled_niches?.length ? ov.enabled_niches : keys);
  if ($("enabledNichesList")) {
    $("enabledNichesList").innerHTML = keys.map(k => `
      <label class="queue-item check-row" style="padding:10px 13px;">
        <input type="checkbox" ${enabled.has(k) ? "checked" : ""} onchange="toggleNicheEnabled('${esc(k)}', this.checked)" />
        <div style="flex:1;">
          <div style="font-weight:640;color:var(--ink);">${esc(cachedNiches.niches[k].label || k)}</div>
          <div class="t-dim">${(cachedNiches.niches[k].starter_topics || []).length} starter stories</div>
        </div>
      </label>
    `).join("");
  }
  if ($("nicheEditSelect")) {
    const prev = $("nicheEditSelect").value;
    $("nicheEditSelect").innerHTML = keys.map(k => `<option value="${esc(k)}">${esc(cachedNiches.niches[k].label || k)}</option>`).join("");
    if (prev && keys.includes(prev)) $("nicheEditSelect").value = prev;
    loadSelectedNicheEditor();
  }
}

function toggleNicheEnabled(key, on) {
  const keys = Object.keys(cachedNiches.niches);
  const cur = new Set(cachedNiches.user_overrides.enabled_niches?.length ? cachedNiches.user_overrides.enabled_niches : keys);
  if (on) cur.add(key); else cur.delete(key);
  if (!cur.size) { showToast("Keep at least 1 niche active", "warn"); renderNichesControls(); return; }
  cachedNiches.user_overrides.enabled_niches = [...cur];
}

function loadSelectedNicheEditor() {
  const n = cachedNiches?.niches?.[$("nicheEditSelect")?.value];
  if (!n) return;
  $("nEditLabel").value = n.label || "";
  $("nEditTone").value = n.tone || "";
  $("nEditTopics").value = (n.starter_topics || []).join("\n");
}

async function applyNicheEditsAndSave() {
  const k = $("nicheEditSelect")?.value;
  const n = cachedNiches?.niches?.[k];
  if (!n) return;
  n.label = $("nEditLabel").value.trim() || n.label;
  n.tone = $("nEditTone").value.trim() || n.tone;
  const topics = $("nEditTopics").value.split(/\r?\n/).map(s => s.trim()).filter(Boolean);
  if (topics.length) n.starter_topics = topics;
  await saveNichesOverrides();
}

function addChips(field, inputId) {
  const vals = $(inputId).value.split(",").map(s => s.trim()).filter(Boolean);
  if (!vals.length || !cachedNiches) return;
  const arr = cachedNiches.user_overrides[field] = cachedNiches.user_overrides[field] || [];
  vals.forEach(v => {
    const clean = field === "custom_hashtags" && !v.startsWith("#") ? `#${v.replace(/\s+/g, "")}` : v;
    if (!arr.includes(clean)) arr.push(clean);
  });
  $(inputId).value = "";
  renderCustomEditor();
}

function removeChip(field, idx) {
  cachedNiches.user_overrides[field].splice(idx, 1);
  renderCustomEditor();
}

function getActivePill(groupId, fallback) {
  return $(groupId)?.querySelector(".seg-btn.active")?.dataset.val || fallback;
}

async function saveNichesOverrides(silent = false) {
  if (!cachedNiches) return;
  const ov = cachedNiches.user_overrides = cachedNiches.user_overrides || {};
  ov.story_depth = getActivePill("depthPills", "viral_60");
  ov.cast_min = Number(getActivePill("castPills", "3")) || 3;
  ov.character_style_override = getActivePill("stylePills", "auto");
  ov.theme_override = getActivePill("themePills", "auto");
  ov.mood_override = getActivePill("moodPills", "auto");
  ov.default_resolution = getActivePill("dirResPills", "2k");
  ov.default_privacy = getActivePill("dirPrivPills", "scheduled");
  ov.voice_override = $("custVoiceOv")?.value || "auto";
  ov.voice_rate_override = $("custVoiceRateOv")?.value || "auto";
  ov.captions_enabled = $("custCaptionsOn") ? $("custCaptionsOn").checked : true;
  ov.custom_story_rules = $("custStoryRules")?.value.trim() || "";
  ov.description_footer = $("custDescFooter")?.value.trim() || "";
  ov.enabled_styles = getSelectedShowMix();
  const rawSlots = ($("custSlotsIst")?.value || "12:00, 19:00").split(",").map(s => s.trim()).filter(s => /^\d{1,2}:\d{2}$/.test(s));
  if (rawSlots.length) ov.schedule_slots_ist = rawSlots;

  const btn = $("saveCustomBtn");
  if (btn) btn.disabled = true;
  try {
    const jsonStr = JSON.stringify(cachedNiches, null, 2) + "\n";
    const resp = await writeRepoFile("niches.json", jsonStr, "Update Studio Director config via Web UI");
    cachedNichesSha = resp.content.sha;
    if (!silent) showToast("Studio rules saved cleanly", "ok");
    renderWeekCalendar();
  } catch (e) { reportError("Save Failed", e); }
  if (btn) btn.disabled = false;
}
