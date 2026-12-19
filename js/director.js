// Interactive Pre-Render Research & Storyboard Director
let draftState = null;

async function fetchBrowserResearch(topic, limit = 3) {
  const stop = new Set(["the","this","that","what","when","where","why","how","did","does","with","into","from","about","every","town","would","could"]);
  const words = (topic.match(/[A-Za-z0-9$%-]+/g) || []).filter(w => w.length > 2 && !stop.has(w.toLowerCase()));
  const q = words.slice(0, 5).join(" ") || topic;
  const briefs = [];

  try {
    const sRes = await fetch(`https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(q)}&srlimit=${limit}&format=json&origin=*`);
    if (sRes.ok) {
      const hits = (await sRes.json())?.query?.search || [];
      const titles = hits.map(h => h.title).filter(Boolean).slice(0, limit);
      if (titles.length) {
        const pRes = await fetch(`https://en.wikipedia.org/w/api.php?action=query&prop=extracts|info&explaintext=1&exchars=2400&inprop=url&titles=${encodeURIComponent(titles.join("|"))}&format=json&origin=*`);
        if (pRes.ok) {
          const pages = (await pRes.json())?.query?.pages || {};
          Object.values(pages).forEach(pg => {
            if (pg?.extract) {
              briefs.push({
                title: pg.title || q,
                summary: pg.extract.replace(/\s+/g, " ").slice(0, 1100),
                url: pg.fullurl || `https://en.wikipedia.org/wiki/${encodeURIComponent((pg.title || "").replace(/ /g, "_"))}`
              });
            }
          });
        }
      }
    }
  } catch (_) {}

  return briefs;
}

function defaultNicheForShow(showId) {
  if (showId === "roblox") return "in_this_town";
  if (showId === "zack") return "zack_style";
  return selectedQuickNiche || "epic_discoveries";
}

async function openScriptDirector(presetTopic = "", presetNiche = "") {
  const topic = (presetTopic || $("quickTopicInput").value || "").trim();
  if (!topic) { showToast("Enter a topic in the command capsule first", "warn"); $("quickTopicInput").focus(); return; }

  const activeMix = getSelectedShowMix();
  const inferredShow = presetNiche === "in_this_town" ? "roblox" : presetNiche === "zack_style" ? "zack" : (activeMix[0] || "animation");
  const nicheKey = presetNiche || defaultNicheForShow(inferredShow);
  const nicheObj = cachedNiches?.niches?.[nicheKey] || Object.values(cachedNiches?.niches || {})[0] || {
    label: "3D Storyworld",
    tone: "cinematic documentary storytelling",
    default_theme: "city",
    default_landmark: "tower",
    default_mood: "caper",
    category_id: "27"
  };

  const ov = cachedNiches?.user_overrides || {};
  const depth = ov.story_depth || "viral_60";
  const lineGoal = depth === "cinematic" ? "14 to 17" : depth === "deep" ? "12 to 14" : "11 to 13 (~50-58s around 1 min, strictly >= 10 lines)";
  const hasAnyAi = AI_PROVIDERS.some(p => getProviderKeys(p.id).length > 0);

  $("directorWorkshop").style.display = "grid";
  $("directorStatusBadge").className = "badge info";
  $("directorStatusBadge").textContent = "Researching facts...";
  $("directorSources").innerHTML = '<div class="t-sub">Pulling verified Wikipedia sources...</div>';
  $("directorBeats").innerHTML = '<div class="t-sub">Drafting grounded storyboard...</div>';
  $("directorWorkshop").scrollIntoView({ behavior: "smooth", block: "nearest" });

  const facts = await fetchBrowserResearch(topic, 3);
  $("directorStatusBadge").textContent = hasAnyAi ? "Writing grounded script..." : "Draft template ready";

  let sb = null;
  if (hasAnyAi) {
    try {
      const prompt = `Create a gripping YouTube Shorts 3D storyboard about: "${topic}".
Niche: ${nicheKey} (${nicheObj.label}). Tone: ${nicheObj.tone}.
Character style: ${inferredShow === "roblox" ? "roblox_r6" : "cartoon"}.
Verified Facts to anchor the story cleanly with exact dates/numbers/mechanisms:
${JSON.stringify(facts)}

Rules:
- lines: ${lineGoal} crisp spoken lines (8-16 words each, minimum 10 beats!). Beat 1 MUST be an unstoppable 3-second mid-crisis hook (zero filler!). Include mid-twist around Beat 6, real numbers/mechanisms, and seamless callback loop ending.
- cast: 3 distinct characters with id, suitColor, pantsColor, hat (tophat|cap|shako|bonnet|hair|none), emblem (bolt|star|shield|crown|atom|diamond|web|none), skin hex.
- shots: exact same count as lines (minimum 10!), rotating ALL camPresets ('dutch_surge','tight_face','rec_cam','cctv_cam','orbit_reveal','overhead_drop','dramatic_low','closeup_left','closeup_right','dialogue_two','hero_wide','tracking_side','establish_high') — NEVER repeat consecutive angles! Include relevant props (shop|stand|eiffel_tower|bed|bars|mirror|clock|radar|rocket|vault|monitor|podium|gold_pile|cash_suitcase|table|crates|car|train|fence) matching exact nouns in narration!
- Also return title (<=54 chars, high-curiosity zero '#Shorts'), description (2 punchy lines, zero URLs), seo_keywords (14 items), seo_hashtags (5 items starting #Shorts), theme (city|paris|lab|space|town|outback), landmark (tower|barn|rocket|museum|factory|none), musicMood (caper|march|mystery|comedy), voice (en-US-AndrewNeural).
Strict JSON only.`;
      sb = await askSavedAiJson(prompt, 0.78);
    } catch (err) {
      showToast(`AI draft fell back (${err.message})`, "warn");
    }
  }

  if (!sb || !Array.isArray(sb.lines) || sb.lines.length < 4) {
    const cleanTitle = topic.length <= 54 ? topic : topic.slice(0, 54).replace(/\s+\S*$/, "");
    const factPieces = (facts[0]?.summary || "").split(". ").filter(s => s.trim().length > 15);
    const baseLines = [
      `Stop scrolling — what happens if ${topic.toLowerCase()}?`,
      "Inside sixty seconds, the hidden truth flips everything upside down.",
      factPieces[0] || "Most people assume this is impossible until you see the real evidence.",
      factPieces[1] || "At first, everyone ignored the warning signs right in front of them.",
      "Within moments, one tiny detail changed the entire outcome completely.",
      factPieces[2] || "Experts rushed in trying to reverse the chain reaction before it spread.",
      "Wait — here is the twist almost nobody noticed at the start.",
      "The exact mechanism works like a domino chain locked inside a sealed room.",
      "By the time anyone realized what happened, there was no way to undo it.",
      "And once you understand this hidden rule, the entire world looks different."
    ];
    const camsAll = ["dutch_surge", "tight_face", "orbit_reveal", "overhead_drop", "dramatic_low", "closeup_left", "closeup_right", "dialogue_two", "hero_wide", "tracking_side"];
    sb = {
      _template_fallback: true,
      title: cleanTitle,
      description: `${topic}\n\nWhat would you do in this situation? Comment below!`,
      category_id: nicheObj.category_id || "24",
      seo_keywords: [topic, nicheObj.label, "youtube shorts", "true story", "viral facts"],
      seo_hashtags: ["#Shorts", "#Storytime", "#Facts", "#Mystery", "#Animation"],
      characterStyle: inferredShow === "roblox" ? "roblox_r6" : "cartoon",
      theme: nicheObj.default_theme || "city",
      landmark: nicheObj.default_landmark || "tower",
      musicMood: nicheObj.default_mood || "caper",
      voice: ov.voice_override && ov.voice_override !== "auto" ? ov.voice_override : "en-US-AndrewNeural",
      voiceRate: "+8%",
      lines: baseLines,
      cast: [
        { id: "lead", suitColor: "#315b8c", pantsColor: "#242936", hat: "hair", emblem: "bolt", skin: "#ffe2c2" },
        { id: "rival", suitColor: "#8b3a4a", pantsColor: "#1f2430", hat: "tophat", emblem: "shield", skin: "#f4cba8" },
        { id: "witness", suitColor: "#3c7a5c", pantsColor: "#222630", hat: "cap", emblem: "atom", skin: "#e8b48c" }
      ],
      shots: baseLines.map((_, idx) => ({
        id: idx + 1,
        camPreset: camsAll[idx % camsAll.length],
        light: idx % 3 === 0 ? "night" : "day",
        chapter: idx === 0 ? "01 THE HOOK" : idx === 3 ? "02 THE TRAP" : idx === 6 ? "03 TWIST" : idx === 8 ? "04 PAYOFF" : "",
        actors: [{ castId: idx % 2 === 0 ? "lead" : "rival", x: 0, z: 0.5, expr: idx === 0 ? "shock" : "stern", walk: idx % 2 === 1 }],
        props: [["vault", "monitor", "table", "podium", "gold_pile", "crates"][idx % 6]],
        fx: inferredShow === "zack" ? [{ kind: "meter", text: "CRITICAL", x: 1.1, y: 2.3, z: 0.5 }] : [{ kind: "badge", text: "FACT", x: 0.9, y: 2.4, z: 0.3 }]
      }))
    };
  }

  sb.characterStyle = sb.characterStyle || (inferredShow === "roblox" ? "roblox_r6" : "cartoon");
  draftState = { niche: nicheKey, topic, facts, storyboard: sb };
  $("directorStatusBadge").className = "badge ok";
  $("directorStatusBadge").textContent = `${sb.lines.length} Beats · ${facts.length} Sources`;
  renderDirectorWorkshop();
}

function renderDirectorWorkshop() {
  if (!draftState) return;
  const { storyboard: sb, facts } = draftState;
  $("dirTitleInput").value = sb.title || "";
  $("dirDescInput").value = sb.description || "";
  $("dirStyleSelect").value = sb.characterStyle || "cartoon";
  $("dirThemeSelect").value = sb.theme || "city";
  $("dirMoodSelect").value = sb.musicMood || "caper";
  $("dirVoiceSelect").value = sb.voice || "en-US-AndrewNeural";

  $("directorSources").innerHTML = (facts || []).map(f => `
    <a class="fact-chip" href="${esc(f.url)}" target="_blank" rel="noopener">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
        <strong style="font-size:0.82rem;color:#bfdbfe;">${esc(f.title)}</strong>
        <svg class="svg-ic svg-sm" style="color:var(--ink-3);"><use href="#ic-ext"/></svg>
      </div>
      <div class="t-sub" style="font-size:0.76rem;">${esc((f.summary || "").slice(0, 210))}...</div>
    </a>
  `).join("") || '<div class="t-sub">No Wikipedia match found — edit lines directly below.</div>';

  const cams = ["dutch_surge", "tight_face", "rec_cam", "cctv_cam", "orbit_reveal", "overhead_drop", "dramatic_low", "closeup_left", "closeup_right", "dialogue_two", "hero_wide", "tracking_side", "establish_high"];
  $("directorBeats").innerHTML = (sb.lines || []).map((line, i) => {
    const sh = sb.shots?.[i] || {};
    return `
      <div class="beat-card">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
          <div style="display:flex;align-items:center;gap:6px;">
            <span class="badge">Beat ${i + 1}</span>
            <input class="input" style="padding:4px 9px;width:130px;font-size:0.74rem;" value="${esc(sh.chapter || "")}" placeholder="Chapter tag..." onchange="updateDraftShot(${i},'chapter',this.value)" />
            <select class="input" style="padding:4px 9px;width:auto;font-size:0.74rem;" onchange="updateDraftShot(${i},'camPreset',this.value)">
              ${cams.map(c => `<option value="${c}" ${sh.camPreset === c ? "selected" : ""}>${c}</option>`).join("")}
            </select>
          </div>
          <button class="btn sm danger" onclick="deleteDraftBeat(${i})">Delete</button>
        </div>
        <textarea class="input" style="min-height:54px;font-size:0.84rem;" oninput="updateDraftLine(${i},this.value)">${esc(line)}</textarea>
      </div>
    `;
  }).join("");
}

function updateDraftMeta() {
  if (!draftState) return;
  const sb = draftState.storyboard;
  sb.title = $("dirTitleInput").value.trim() || sb.title;
  sb.description = $("dirDescInput").value.trim() || sb.description;
  sb.characterStyle = $("dirStyleSelect").value;
  sb.theme = $("dirThemeSelect").value;
  sb.musicMood = $("dirMoodSelect").value;
  sb.voice = $("dirVoiceSelect").value;
}

function updateDraftLine(idx, val) {
  if (draftState?.storyboard?.lines) draftState.storyboard.lines[idx] = val;
}

function updateDraftShot(idx, field, val) {
  if (!draftState?.storyboard?.shots) return;
  draftState.storyboard.shots[idx] = draftState.storyboard.shots[idx] || { id: idx + 1 };
  draftState.storyboard.shots[idx][field] = val;
}

function addDraftBeat() {
  if (!draftState?.storyboard) return;
  const sb = draftState.storyboard;
  const nextId = sb.lines.length + 1;
  sb.lines.push("And here is the twist nobody saw coming.");
  sb.shots = sb.shots || [];
  sb.shots.push({
    id: nextId,
    camPreset: "dramatic_low",
    light: "night",
    chapter: "",
    actors: [{ castId: sb.cast?.[0]?.id || "lead", x: 0, z: 0.5, expr: "shock", walk: false }],
    props: [],
    fx: []
  });
  renderDirectorWorkshop();
}

function deleteDraftBeat(idx) {
  if (!draftState?.storyboard || draftState.storyboard.lines.length <= 4) { showToast("Keep at least 4 beats", "warn"); return; }
  draftState.storyboard.lines.splice(idx, 1);
  if (draftState.storyboard.shots) draftState.storyboard.shots.splice(idx, 1);
  renderDirectorWorkshop();
}

async function approveAndRenderDraft() {
  if (!draftState?.storyboard) return;
  updateDraftMeta();
  const btn = $("approveRenderBtn");
  btn.disabled = true;
  try {
    const sb = draftState.storyboard;
    sb.lines = sb.lines.map(s => String(s || "").trim()).filter(Boolean);
    while ((sb.shots || []).length < sb.lines.length) {
      sb.shots.push(JSON.parse(JSON.stringify(sb.shots[sb.shots.length - 1] || { id: sb.shots.length + 1, camPreset: "hero_wide", light: "day", actors: [{ castId: "lead", x: 0, z: 0.5, expr: "neutral", walk: false }] })));
    }
    sb.shots = sb.shots.slice(0, sb.lines.length).map((sh, i) => ({ ...sh, id: i + 1 }));

    const payload = JSON.stringify({ niche: draftState.niche, topic: draftState.topic, facts: draftState.facts || [], storyboard: sb }, null, 2) + "\n";
    await writeRepoFile("state/custom_job.json", payload, `Studio Director approved script: ${sb.title.slice(0, 48)}`);
    await dispatchCloudRun({
      niche: draftState.niche,
      topic: draftState.topic,
      resMode: selectedQuality,
      count: "1",
      characterStyle: sb.characterStyle,
      customJob: "state/custom_job.json"
    });
    $("directorWorkshop").style.display = "none";
    showToast("Approved script sent to 3D cloud renderer!", "ok");
  } catch (e) {
    reportError("Render Dispatch Failed", e);
  }
  btn.disabled = false;
}

async function searchIdeasLive() {
  const q = $("quickTopicInput").value.trim();
  $("ideaTray").style.display = "grid";
  $("ideaResults").innerHTML = '<div class="t-sub">Researching verified viral angles...</div>';
  const hasAnyAi = AI_PROVIDERS.some(p => getProviderKeys(p.id).length > 0);
  const ideas = [];

  if (hasAnyAi) {
    try {
      const briefs = q ? await fetchBrowserResearch(q, 2) : [];
      const used = (cachedHistory.uploaded || []).map(u => u.topic || u.title).slice(-25);
      const prompt = `Generate 6 counterintuitive viral YouTube Shorts story pitches ${q ? `about "${q}"` : "across in_this_town (Roblox rules), zack_style (extreme physics/body), what_if, epic_discoveries, hidden_business, and untold_heists"}. Ground in real facts: ${JSON.stringify(briefs)}. Avoid: ${JSON.stringify(used)}. Strict JSON: {"ideas":[{"niche":"in_this_town|zack_style|what_if|epic_discoveries|hidden_business|bizarre_history|mindblowing_science|untold_heists","topic":"...","why":"..."}]}`;
      const parsed = await askSavedAiJson(prompt, 0.9);
      (parsed?.ideas || []).forEach(x => ideas.push(x));
    } catch (_) {}
  }

  if (!ideas.length && cachedNiches?.niches) {
    ideas.push(...pickUnseenVaultPool(6));
  }

  renderIdeaTrayCards(ideas.slice(0, 6));
}

const shuffleVisited = new Set();

function pickUnseenVaultPool(count = 6) {
  if (!cachedNiches?.niches) return [];
  const used = new Set([
    ...(cachedHistory.uploaded || []).map(u => String(u.topic || u.title || "").toLowerCase().trim()),
    ...(cachedPendingUploads || []).map(u => String(u.topic || u.title || "").toLowerCase().trim()),
    ...(cachedNiches?.user_overrides?.custom_ideas || []).map(e => String(typeof e === "object" ? e.topic : e).toLowerCase().trim())
  ]);
  const mix = new Set(getSelectedShowMix());
  const showOf = nk => nk === "in_this_town" ? "roblox" : nk === "zack_style" ? "zack" : "animation";
  const pool = [];
  for (const k of Object.keys(cachedNiches.niches)) {
    if (mix.size && !mix.has(showOf(k))) continue;
    for (const t of (cachedNiches.niches[k]?.starter_topics || [])) {
      const low = String(t).toLowerCase().trim();
      if (!used.has(low) && !shuffleVisited.has(low)) pool.push({ niche: k, topic: t, why: cachedNiches.niches[k].label });
    }
  }
  if (!pool.length) { shuffleVisited.clear(); return []; }
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return pool.slice(0, count);
}

function shuffleVaultTopic() {
  const picks = pickUnseenVaultPool(1);
  if (!picks.length) {
    showToast("Sync studio first to shuffle the 300-topic vault", "warn");
    return;
  }
  const hit = picks[0];
  shuffleVisited.add(hit.topic.toLowerCase().trim());
  $("quickTopicInput").value = hit.topic;
  if ($("quickNicheSelect")) $("quickNicheSelect").value = hit.niche;
  selectedQuickNiche = hit.niche;
  showToast(`Shuffled [${hit.why}] — click Draft Script or Make!`, "ok");
}

function shuffleSixTopics() {
  const picks = pickUnseenVaultPool(6);
  if (!picks.length) { showToast("No fresh topics in selection", "warn"); return; }
  $("ideaTray").style.display = "grid";
  renderIdeaTrayCards(picks);
}

function renderIdeaTrayCards(list) {
  $("ideaResults").innerHTML = list.map(it => `
    <div class="glass-soft" style="padding:14px;display:grid;gap:8px;align-content:space-between;">
      <span class="badge info">${esc(it.niche)}</span>
      <div style="font-weight:660;font-size:0.88rem;line-height:1.35;">${esc(it.topic)}</div>
      <div class="t-sub" style="font-size:0.75rem;">${esc(it.why || "")}</div>
      <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:4px;">
        <button class="btn sm solid" onclick="openScriptDirector('${esc(it.topic).replace(/'/g,"\\'")}','${esc(it.niche)}')">Draft Script</button>
        <button class="btn sm" onclick="dispatchCloudRun({niche:'${esc(it.niche)}',topic:'${esc(it.topic).replace(/'/g,"\\'")}',resMode:selectedQuality})">Auto-Make</button>
        <button class="btn sm" onclick="queueTopicDirectly('${esc(it.topic).replace(/'/g,"\\'")}')">+ Queue</button>
      </div>
    </div>
  `).join("") || '<div class="t-sub">No matching ideas found.</div>';
}
