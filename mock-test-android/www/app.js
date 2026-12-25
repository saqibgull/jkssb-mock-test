(function () {
  "use strict";

  const CFG = window.APP_CONFIG;
  const ALL_QUESTIONS = Array.isArray(window.MOCK_QUESTIONS) ? window.MOCK_QUESTIONS : [];
  const QUESTION_BY_ID = new Map(ALL_QUESTIONS.map((q) => [q.id, q]));

  const appEl = document.getElementById("app");
  const versionPill = document.getElementById("versionPill");
  const themeToggleBtn = document.getElementById("themeToggleBtn");
  const aboutBtn = document.getElementById("aboutBtn");
  const brandBtn = document.getElementById("brandBtn");

  // Modals
  const confirmModal = document.getElementById("confirmModal");
  const confirmTitle = document.getElementById("confirmTitle");
  const confirmMessage = document.getElementById("confirmMessage");
  const confirmCancelBtn = document.getElementById("confirmCancelBtn");
  const confirmOkBtn = document.getElementById("confirmOkBtn");

  const paletteModal = document.getElementById("paletteModal");
  const paletteLegend = document.getElementById("paletteLegend");
  const paletteGrid = document.getElementById("paletteGrid");
  const closePaletteBtn = document.getElementById("closePaletteBtn");

  // State
  let currentView = "home"; // home | subject-setup | test | results | progress | about
  let activeSession = null;
  let timerInterval = null;
  let confirmResolver = null;
  let lastResultAttempt = null;
  let currentReviewFilter = "all";
  let currentProgressTab = "best"; // best | history | bookmarks

  // Init header
  versionPill.textContent = "v" + CFG.version;
  applyTheme(readStorage(CFG.storageKeys.theme, "light"));

  // ---------- Storage Helpers ----------
  function readStorage(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch {
      return fallback;
    }
  }

  function writeStorage(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
      // Ignore quota errors gracefully
    }
  }

  function readAttempts() {
    const arr = readStorage(CFG.storageKeys.attempts, []);
    return Array.isArray(arr) ? arr : [];
  }

  function saveAttempts(arr) {
    writeStorage(CFG.storageKeys.attempts, arr);
  }

  function readBookmarks() {
    const arr = readStorage(CFG.storageKeys.bookmarks, []);
    return new Set(Array.isArray(arr) ? arr : []);
  }

  function toggleBookmark(qId) {
    const set = readBookmarks();
    if (set.has(qId)) set.delete(qId);
    else set.add(qId);
    writeStorage(CFG.storageKeys.bookmarks, Array.from(set));
    return set.has(qId);
  }

  function saveActiveSession() {
    if (activeSession) writeStorage(CFG.storageKeys.activeSession, activeSession);
  }

  function loadSavedSession() {
    const s = readStorage(CFG.storageKeys.activeSession, null);
    if (!s || !Array.isArray(s.questionIds) || s.questionIds.length === 0) return null;
    return s;
  }

  function clearSavedSession() {
    try {
      localStorage.removeItem(CFG.storageKeys.activeSession);
    } catch {}
  }

  // ---------- Theme ----------
  function applyTheme(theme) {
    const next = theme === "dark" ? "dark" : "light";
    document.documentElement.setAttribute("data-theme", next);
    themeToggleBtn.textContent = next === "dark" ? "☀️" : "🌙";
    writeStorage(CFG.storageKeys.theme, next);
  }

  themeToggleBtn.addEventListener("click", () => {
    const current = document.documentElement.getAttribute("data-theme") || "light";
    applyTheme(current === "dark" ? "light" : "dark");
  });

  // ---------- Utils ----------
  function escapeHtml(text) {
    return String(text == null ? "" : text)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#039;");
  }

  function shuffle(items) {
    const copy = [...items];
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  }

  function formatTimer(totalSeconds) {
    const s = Math.max(0, Math.floor(totalSeconds));
    const hrs = Math.floor(s / 3600);
    const mins = Math.floor((s % 3600) / 60);
    const secs = s % 60;
    if (hrs > 0) {
      return `${String(hrs).padStart(2, "0")}:${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
    }
    return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  }

  function formatDurationWords(totalSeconds) {
    const s = Math.max(0, Math.round(totalSeconds || 0));
    const hrs = Math.floor(s / 3600);
    const mins = Math.floor((s % 3600) / 60);
    const secs = s % 60;
    const parts = [];
    if (hrs > 0) parts.push(`${hrs}h`);
    if (mins > 0) parts.push(`${mins}m`);
    parts.push(`${secs}s`);
    return parts.join(" ");
  }

  function round2(n) {
    return Math.round(n * 100) / 100;
  }

  function buildSubjectsIndex() {
    const map = new Map();
    for (const q of ALL_QUESTIONS) {
      const subj = q.subject || "General";
      const topic = q.topic || "General";
      if (!map.has(subj)) map.set(subj, { name: subj, count: 0, topics: new Map() });
      const entry = map.get(subj);
      entry.count++;
      entry.topics.set(topic, (entry.topics.get(topic) || 0) + 1);
    }
    return Array.from(map.values()).map((e) => ({
      name: e.name,
      count: e.count,
      topics: Array.from(e.topics.entries()).map(([name, count]) => ({ name, count })),
    }));
  }

  // ---------- Modals ----------
  function showConfirm(title, message, okLabel, okClass) {
    confirmTitle.textContent = title;
    confirmMessage.textContent = message;
    confirmOkBtn.textContent = okLabel || "Confirm";
    confirmOkBtn.className = "btn " + (okClass || "btn-primary");
    confirmModal.classList.remove("hidden");
    return new Promise((resolve) => {
      confirmResolver = resolve;
    });
  }

  function closeConfirm(result) {
    confirmModal.classList.add("hidden");
    if (confirmResolver) {
      const r = confirmResolver;
      confirmResolver = null;
      r(result);
    }
  }

  confirmCancelBtn.addEventListener("click", () => closeConfirm(false));
  confirmOkBtn.addEventListener("click", () => closeConfirm(true));
  confirmModal.addEventListener("click", (e) => {
    if (e.target === confirmModal) closeConfirm(false);
  });

  closePaletteBtn.addEventListener("click", () => paletteModal.classList.add("hidden"));
  paletteModal.addEventListener("click", (e) => {
    if (e.target === paletteModal) paletteModal.classList.add("hidden");
  });

  // ---------- Timer (Background-safe using absolute endTime) ----------
  function stopTimer() {
    if (timerInterval !== null) {
      clearInterval(timerInterval);
      timerInterval = null;
    }
  }

  function getRemainingSeconds() {
    if (!activeSession) return 0;
    return Math.max(0, Math.ceil((activeSession.endTime - Date.now()) / 1000));
  }

  function updateTimerDisplay() {
    const readout = document.getElementById("timerReadout");
    const bar = document.getElementById("testSticky");
    if (!readout || !bar || !activeSession) return;
    const rem = getRemainingSeconds();
    readout.textContent = formatTimer(rem);
    if (rem <= CFG.timerWarningSeconds) bar.classList.add("timer-warning");
    else bar.classList.remove("timer-warning");
    if (rem <= 0) {
      stopTimer();
      finalizeTest(true);
    }
  }

  function startTimer() {
    stopTimer();
    updateTimerDisplay();
    timerInterval = setInterval(updateTimerDisplay, 1000);
  }

  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && currentView === "test" && activeSession) {
      updateTimerDisplay();
    }
  });

  // ---------- Navigation & Android Back Button ----------
  async function requestLeaveTest(onLeave) {
    if (currentView !== "test" || !activeSession) {
      onLeave();
      return;
    }
    const ok = await showConfirm(
      "Leave this test?",
      "Your progress is autosaved. You can resume this test anytime from the Home screen.",
      "Save & Leave",
      "btn-primary"
    );
    if (ok) {
      stopTimer();
      saveActiveSession();
      onLeave();
    }
  }

  brandBtn.addEventListener("click", () => requestLeaveTest(renderHome));
  aboutBtn.addEventListener("click", () => requestLeaveTest(renderAbout));

  async function handleBackAction() {
    if (!confirmModal.classList.contains("hidden")) {
      closeConfirm(false);
      return;
    }
    if (!paletteModal.classList.contains("hidden")) {
      paletteModal.classList.add("hidden");
      return;
    }
    if (currentView === "test") {
      await requestLeaveTest(renderHome);
      return;
    }
    if (currentView !== "home") {
      renderHome();
      return;
    }
    // On Home screen in Capacitor, exit app cleanly
    if (window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.App) {
      window.Capacitor.Plugins.App.exitApp();
    }
  }

  if (window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.App) {
    window.Capacitor.Plugins.App.addListener("backButton", () => {
      handleBackAction();
    });
  }

  // ---------- Views: HOME ----------
  function renderHome() {
    stopTimer();
    currentView = "home";
    const saved = loadSavedSession();
    const attempts = readAttempts();
    const bookmarksCount = readBookmarks().size;

    const resumeHtml = saved
      ? `
        <div class="card resume-card">
          <div class="row-between">
            <div>
              <h3 style="margin:0;">Resume your test</h3>
              <p class="muted small" style="margin:4px 0 0;">
                ${escapeHtml(saved.title)} &middot; Q${(saved.currentIndex || 0) + 1}/${saved.questionIds.length}
                &middot; ${formatTimer(Math.max(0, Math.ceil((saved.endTime - Date.now()) / 1000)))} left
              </p>
            </div>
          </div>
          <div class="row-wrap" style="margin-top:12px;">
            <button class="btn btn-primary btn-sm" id="resumeTestBtn" type="button">Resume test</button>
            <button class="btn btn-soft btn-sm" id="discardSessionBtn" type="button">Discard</button>
          </div>
        </div>`
      : "";

    const fm = CFG.fullMock;
    appEl.innerHTML = `
      <div class="home-hero">
        <h1>Ready to practice?</h1>
        <p class="muted" style="margin:0;">${ALL_QUESTIONS.length} offline MCQs &middot; +${CFG.marking.correct} / ${CFG.marking.wrong} / ${CFG.marking.skipped} marking</p>
      </div>

      ${resumeHtml}

      <div class="home-grid">
        <button class="home-tile primary-tile" id="fullMockBtn" type="button">
          <div class="tile-icon">🎯</div>
          <div>
            <div class="tile-title">Full mock</div>
            <div class="muted small">${fm.totalQuestions} Qs &middot; ${fm.durationMinutes} min</div>
          </div>
        </button>

        <button class="home-tile" id="subjectTestBtn" type="button">
          <div class="tile-icon">📚</div>
          <div>
            <div class="tile-title">Subject test</div>
            <div class="muted small">Subject or topic drill</div>
          </div>
        </button>

        <button class="home-tile" id="quick20Btn" type="button">
          <div class="tile-icon">⚡</div>
          <div>
            <div class="tile-title">Quick 20</div>
            <div class="muted small">${CFG.quick20.totalQuestions} random Qs &middot; ${CFG.quick20.durationMinutes} min</div>
          </div>
        </button>

        <button class="home-tile" id="progressBtn" type="button">
          <div class="tile-icon">📊</div>
          <div>
            <div class="tile-title">My progress</div>
            <div class="muted small">${attempts.length} attempts &middot; ${bookmarksCount} saved</div>
          </div>
        </button>
      </div>

      <div class="card">
        <div class="row-between">
          <div>
            <div style="font-weight:700;">Full mock pattern</div>
            <div class="muted small">GA ${fm.split["General Awareness (with Special Reference to UT of J&K)"]} &middot; Eng ${fm.split["General English & Comprehension"]} &middot; Reason ${fm.split["General Intelligence & Reasoning"]} &middot; Maths ${fm.split["Quantitative Aptitude"]} &middot; Comp ${fm.split["Basic Knowledge of Computers"]}</div>
          </div>
          <span class="badge">Editable</span>
        </div>
      </div>
    `;

    if (saved) {
      document.getElementById("resumeTestBtn").addEventListener("click", () => {
        activeSession = saved;
        if (getRemainingSeconds() <= 0) {
          finalizeTest(true);
        } else {
          renderTestScreen();
        }
      });
      document.getElementById("discardSessionBtn").addEventListener("click", async () => {
        const ok = await showConfirm("Discard saved test?", "This will remove your unfinished test progress.", "Discard", "btn-danger");
        if (ok) {
          clearSavedSession();
          activeSession = null;
          renderHome();
        }
      });
    }

    document.getElementById("fullMockBtn").addEventListener("click", startFullMock);
    document.getElementById("subjectTestBtn").addEventListener("click", renderSubjectSetup);
    document.getElementById("quick20Btn").addEventListener("click", startQuick20);
    document.getElementById("progressBtn").addEventListener("click", () => {
      currentProgressTab = "best";
      renderProgress();
    });
  }

  // ---------- Test Builders ----------
  function createSession(title, mode, questions, durationMinutes, subjectLabel, topicLabel) {
    const durationSeconds = Math.max(60, Math.round(durationMinutes * 60));
    const now = Date.now();
    activeSession = {
      id: "sess-" + now,
      title,
      mode,
      subject: subjectLabel || "__ALL__",
      topic: topicLabel || "__ALL__",
      questionIds: questions.map((q) => q.id),
      answers: {}, // qId -> optionIndex
      markedIds: [],
      visitedIds: questions.length ? [questions[0].id] : [],
      currentIndex: 0,
      durationSeconds,
      startedAt: now,
      endTime: now + durationSeconds * 1000,
    };
    saveActiveSession();
    renderTestScreen();
  }

  function startFullMock() {
    const split = CFG.fullMock.split;
    let picked = [];
    for (const [subjName, quota] of Object.entries(split)) {
      const pool = shuffle(ALL_QUESTIONS.filter((q) => q.subject === subjName));
      picked = picked.concat(pool.slice(0, quota));
    }
    picked = shuffle(picked);
    createSession(CFG.fullMock.title, "full-mock", picked, CFG.fullMock.durationMinutes, "Full Mock", "__ALL__");
  }

  function startQuick20() {
    const picked = shuffle(ALL_QUESTIONS).slice(0, CFG.quick20.totalQuestions);
    createSession(CFG.quick20.title, "quick-20", picked, CFG.quick20.durationMinutes, "Quick 20", "__ALL__");
  }

  function renderSubjectSetup() {
    currentView = "subject-setup";
    const subjects = buildSubjectsIndex();
    let selSubj = subjects[0] ? subjects[0].name : "";

    function topicOptionsHtml(subjName) {
      const s = subjects.find((x) => x.name === subjName);
      if (!s) return `<option value="__ALL__">All Topics</option>`;
      return (
        `<option value="__ALL__">All Topics (${s.count} Qs)</option>` +
        s.topics.map((t) => `<option value="${escapeHtml(t.name)}">${escapeHtml(t.name)} (${t.count} Qs)</option>`).join("")
      );
    }

    appEl.innerHTML = `
      <div class="row-between" style="margin-bottom:10px;">
        <button class="btn btn-soft btn-sm" id="backHomeBtn" type="button">← Back</button>
      </div>
      <div class="card">
        <h2>Subject &amp; Topic Test</h2>
        <p class="muted">Choose a subject and optionally narrow down to a single topic. Questions are shuffled every time.</p>

        <label class="field-label" for="subjSelect">Subject</label>
        <select id="subjSelect">
          ${subjects.map((s) => `<option value="${escapeHtml(s.name)}">${escapeHtml(s.name)} (${s.count} Qs)</option>`).join("")}
        </select>

        <label class="field-label" for="topicSelect">Topic (optional)</label>
        <select id="topicSelect">${topicOptionsHtml(selSubj)}</select>

        <label class="field-label" for="timeSelect">Time Limit</label>
        <select id="timeSelect">
          <option value="10">10 minutes</option>
          <option value="20" selected>20 minutes</option>
          <option value="30">30 minutes</option>
          <option value="45">45 minutes</option>
          <option value="60">60 minutes</option>
          <option value="120">120 minutes</option>
        </select>

        <button class="btn btn-primary btn-block" id="startSubjBtn" type="button" style="margin-top:16px;">Start Test</button>
      </div>
    `;

    const subjSelect = document.getElementById("subjSelect");
    const topicSelect = document.getElementById("topicSelect");
    const timeSelect = document.getElementById("timeSelect");

    subjSelect.addEventListener("change", () => {
      selSubj = subjSelect.value;
      topicSelect.innerHTML = topicOptionsHtml(selSubj);
    });

    document.getElementById("backHomeBtn").addEventListener("click", renderHome);
    document.getElementById("startSubjBtn").addEventListener("click", () => {
      const subj = subjSelect.value;
      const topic = topicSelect.value;
      const mins = Number(timeSelect.value);
      const pool = ALL_QUESTIONS.filter((q) => {
        if (q.subject !== subj) return false;
        if (topic !== "__ALL__" && q.topic !== topic) return false;
        return true;
      });
      const title = topic !== "__ALL__" ? topic : subj;
      createSession(title, topic !== "__ALL__" ? "topic" : "subject", shuffle(pool), mins, subj, topic);
    });
  }

  // ---------- Views: TEST SCREEN (One question per screen) ----------
  function renderTestScreen() {
    if (!activeSession) return renderHome();
    currentView = "test";

    const idx = activeSession.currentIndex;
    const total = activeSession.questionIds.length;
    const qId = activeSession.questionIds[idx];
    const q = QUESTION_BY_ID.get(qId);
    if (!q) return renderHome();

    if (!activeSession.visitedIds.includes(qId)) {
      activeSession.visitedIds.push(qId);
      saveActiveSession();
    }

    const selected = Object.prototype.hasOwnProperty.call(activeSession.answers, qId)
      ? activeSession.answers[qId]
      : -1;
    const isMarked = activeSession.markedIds.includes(qId);
    const isBookmarked = readBookmarks().has(qId);

    const optionsHtml = q.options
      .map((opt, optIdx) => {
        const isSel = selected === optIdx;
        return `
          <button class="option-btn ${isSel ? "selected" : ""}" data-opt="${optIdx}" type="button">
            <span class="option-letter">${String.fromCharCode(65 + optIdx)}</span>
            <span>${escapeHtml(opt)}</span>
          </button>`;
      })
      .join("");

    appEl.innerHTML = `
      <div class="test-sticky" id="testSticky">
        <div>
          <div style="font-weight:700;font-size:0.9rem;">Q ${idx + 1} of ${total}</div>
          <div class="muted small" style="font-size:0.76rem;">${escapeHtml(activeSession.title).slice(0, 32)}</div>
        </div>
        <div class="row-wrap" style="gap:8px;">
          <div class="timer-readout" id="timerReadout">${formatTimer(getRemainingSeconds())}</div>
          <button class="btn btn-soft btn-sm" id="openPaletteBtn" type="button">Palette</button>
        </div>
      </div>

      <div class="card question-card">
        <div class="question-meta">
          <div class="row-wrap" style="gap:6px;">
            <span class="badge">${escapeHtml(q.topic || q.subject)}</span>
            ${q.source ? `<span class="badge badge-skip">${escapeHtml(q.source)}</span>` : ""}
          </div>
          <button class="bookmark-btn ${isBookmarked ? "saved" : ""}" id="bookmarkQBtn" type="button">
            ${isBookmarked ? "★ Saved" : "☆ Save"}
          </button>
        </div>

        <p class="question-title">${escapeHtml(q.question)}</p>
        <div id="optionsList">${optionsHtml}</div>
      </div>

      <div class="action-bar-3">
        <button class="btn btn-soft btn-sm" id="clearAnsBtn" type="button" ${selected < 0 ? "disabled" : ""}>Clear</button>
        <button class="btn ${isMarked ? "btn-warn" : "btn-soft"} btn-sm" id="markReviewBtn" type="button">
          ${isMarked ? "★ Marked" : "Mark review"}
        </button>
        <button class="btn btn-blush btn-sm" id="submitTestBtn" type="button">Submit</button>
      </div>

      <div class="action-bar">
        <button class="btn btn-soft" id="prevQBtn" type="button" ${idx === 0 ? "disabled" : ""}>← Previous</button>
        <button class="btn btn-primary" id="nextQBtn" type="button">${idx === total - 1 ? "Review & Submit" : "Next →"}</button>
      </div>
    `;

    document.querySelectorAll(".option-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        const optIdx = Number(btn.getAttribute("data-opt"));
        activeSession.answers[qId] = optIdx;
        saveActiveSession();
        renderTestScreen();
      });
    });

    document.getElementById("bookmarkQBtn").addEventListener("click", () => {
      toggleBookmark(qId);
      renderTestScreen();
    });

    document.getElementById("clearAnsBtn").addEventListener("click", () => {
      delete activeSession.answers[qId];
      saveActiveSession();
      renderTestScreen();
    });

    document.getElementById("markReviewBtn").addEventListener("click", () => {
      const mIdx = activeSession.markedIds.indexOf(qId);
      if (mIdx >= 0) activeSession.markedIds.splice(mIdx, 1);
      else activeSession.markedIds.push(qId);
      saveActiveSession();
      renderTestScreen();
    });

    document.getElementById("prevQBtn").addEventListener("click", () => {
      if (activeSession.currentIndex > 0) {
        activeSession.currentIndex--;
        saveActiveSession();
        renderTestScreen();
      }
    });

    document.getElementById("nextQBtn").addEventListener("click", () => {
      if (activeSession.currentIndex < total - 1) {
        activeSession.currentIndex++;
        saveActiveSession();
        renderTestScreen();
      } else {
        confirmAndSubmit();
      }
    });

    document.getElementById("submitTestBtn").addEventListener("click", confirmAndSubmit);
    document.getElementById("openPaletteBtn").addEventListener("click", openPalette);

    startTimer();
  }

  function getPaletteCounts(session) {
    let answered = 0, skipped = 0, marked = 0, notVisited = 0;
    const visitedSet = new Set(session.visitedIds || []);
    const markedSet = new Set(session.markedIds || []);
    for (const qId of session.questionIds) {
      const isAns = Object.prototype.hasOwnProperty.call(session.answers, qId);
      const isVis = visitedSet.has(qId);
      if (markedSet.has(qId)) marked++;
      if (isAns) answered++;
      else if (isVis) skipped++;
      else notVisited++;
    }
    return { answered, skipped, marked, notVisited };
  }

  function openPalette() {
    if (!activeSession) return;
    const c = getPaletteCounts(activeSession);
    paletteLegend.innerHTML = `
      <span class="badge badge-ok">Answered: ${c.answered}</span>
      <span class="badge badge-bad">Skipped: ${c.skipped}</span>
      <span class="badge badge-mark">Marked: ${c.marked}</span>
      <span class="badge badge-skip">Not visited: ${c.notVisited}</span>
    `;

    const visitedSet = new Set(activeSession.visitedIds || []);
    const markedSet = new Set(activeSession.markedIds || []);

    paletteGrid.innerHTML = activeSession.questionIds
      .map((qId, i) => {
        const isAns = Object.prototype.hasOwnProperty.call(activeSession.answers, qId);
        const isVis = visitedSet.has(qId);
        const isMark = markedSet.has(qId);
        const classes = ["pal-btn"];
        if (isAns) classes.push("answered");
        else if (isVis) classes.push("skipped");
        if (isMark) classes.push("marked");
        if (i === activeSession.currentIndex) classes.push("current");
        return `<button class="${classes.join(" ")}" data-jump="${i}" type="button">${i + 1}</button>`;
      })
      .join("");

    paletteGrid.querySelectorAll(".pal-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        activeSession.currentIndex = Number(btn.getAttribute("data-jump"));
        saveActiveSession();
        paletteModal.classList.add("hidden");
        renderTestScreen();
      });
    });

    paletteModal.classList.remove("hidden");
  }

  async function confirmAndSubmit() {
    if (!activeSession) return;
    const c = getPaletteCounts(activeSession);
    const unanswered = activeSession.questionIds.length - c.answered;
    const ok = await showConfirm(
      "Submit test?",
      `Answered: ${c.answered} · Unanswered: ${unanswered} · Marked for review: ${c.marked}. You will see your full analysis right away.`,
      "Submit now",
      "btn-primary"
    );
    if (ok) finalizeTest(false);
  }

  // ---------- Grading & Saving Full Attempt ----------
  function finalizeTest(autoSubmitted) {
    if (!activeSession) return;
    stopTimer();
    const s = activeSession;
    const timeTakenSeconds = Math.min(s.durationSeconds, Math.max(1, Math.round((Date.now() - s.startedAt) / 1000)));

    let correct = 0, wrong = 0, skipped = 0;
    const subjStats = new Map();
    const topicStats = new Map();

    for (const qId of s.questionIds) {
      const q = QUESTION_BY_ID.get(qId);
      if (!q) continue;
      const hasAns = Object.prototype.hasOwnProperty.call(s.answers, qId);
      const sel = hasAns ? s.answers[qId] : -1;
      const isSkip = sel < 0;
      const isOk = !isSkip && sel === q.answerIndex;

      if (isSkip) skipped++;
      else if (isOk) correct++;
      else wrong++;

      if (!subjStats.has(q.subject)) subjStats.set(q.subject, { name: q.subject, correct: 0, wrong: 0, skipped: 0, total: 0 });
      const ss = subjStats.get(q.subject);
      ss.total++;
      if (isSkip) ss.skipped++;
      else if (isOk) ss.correct++;
      else ss.wrong++;

      if (!topicStats.has(q.topic)) topicStats.set(q.topic, { name: q.topic, subject: q.subject, correct: 0, wrong: 0, skipped: 0, total: 0 });
      const ts = topicStats.get(q.topic);
      ts.total++;
      if (isSkip) ts.skipped++;
      else if (isOk) ts.correct++;
      else ts.wrong++;
    }

    const total = s.questionIds.length;
    const negativeMarks = round2(wrong * Math.abs(CFG.marking.wrong));
    const marks = round2(correct * CFG.marking.correct - negativeMarks);
    const percentage = total ? round2((marks / total) * 100) : 0;
    const attempted = correct + wrong;
    const accuracy = attempted ? round2((correct / attempted) * 100) : 0;

    const attempt = {
      id: "att-" + Date.now(),
      title: s.title,
      mode: s.mode,
      studentName: "You",
      subject: s.subject,
      topic: s.topic,
      correct,
      wrong,
      unanswered: skipped,
      total,
      marks,
      negativeMarks,
      negativeMarking: true,
      percentage,
      accuracy,
      timeTakenSeconds,
      autoSubmitted: Boolean(autoSubmitted),
      createdAt: new Date().toISOString(),
      // Full attempt snapshot so it can be reopened & reviewed anytime
      questionIds: [...s.questionIds],
      answers: { ...s.answers },
      markedIds: [...(s.markedIds || [])],
      subjectBreakdown: Array.from(subjStats.values()),
      topicBreakdown: Array.from(topicStats.values()),
    };

    const attempts = readAttempts();
    attempts.push(attempt);
    saveAttempts(attempts);

    clearSavedSession();
    activeSession = null;
    lastResultAttempt = attempt;
    currentReviewFilter = "all";
    renderResults(attempt);
  }

  // ---------- Views: RESULTS & REVIEW ----------
  function renderResults(attempt) {
    currentView = "results";
    lastResultAttempt = attempt;
    const hasFullSnapshot = Array.isArray(attempt.questionIds) && attempt.questionIds.length > 0;
    const attempted = (attempt.correct || 0) + (attempt.wrong || 0);
    const accuracy = attempt.accuracy != null ? attempt.accuracy : (attempted ? round2(((attempt.correct || 0) / attempted) * 100) : 0);
    const negMarks = attempt.negativeMarks != null ? attempt.negativeMarks : (attempt.negativeMarking ? round2((attempt.wrong || 0) * Math.abs(CFG.marking.wrong)) : 0);
    const title = attempt.title || (attempt.topic && attempt.topic !== "__ALL__" ? attempt.topic : attempt.subject);

    const breakdownBlock = (titleText, items) => {
      if (!items || items.length === 0) return "";
      const rows = items
        .map((it) => {
          const pct = it.total ? Math.round((it.correct / it.total) * 100) : 0;
          return `
            <div class="breakdown-row">
              <div class="row-between small">
                <span style="font-weight:600;">${escapeHtml(it.name)}</span>
                <span class="muted">${it.correct}/${it.total} (${pct}%) &middot; ${it.wrong}✗</span>
              </div>
              <div class="bar-track"><div class="bar-fill" style="width:${pct}%"></div></div>
            </div>`;
        })
        .join("");
      return `<div class="card"><h3>${titleText}</h3>${rows}</div>`;
    };

    const wrongIds = hasFullSnapshot
      ? attempt.questionIds.filter((qId) => {
          const q = QUESTION_BY_ID.get(qId);
          return q && Object.prototype.hasOwnProperty.call(attempt.answers || {}, qId) && attempt.answers[qId] !== q.answerIndex;
        })
      : [];

    appEl.innerHTML = `
      <div class="row-between" style="margin-bottom:10px;">
        <button class="btn btn-soft btn-sm" id="resHomeBtn" type="button">← Home</button>
        <button class="btn btn-soft btn-sm" id="resProgBtn" type="button">My progress</button>
      </div>

      <div class="card score-hero">
        <div class="muted small">${escapeHtml(title)}${attempt.autoSubmitted ? " · Auto-submitted" : ""}</div>
        <div class="score-big">${attempt.marks} / ${attempt.total}</div>
        <div class="muted">${attempt.percentage}% score</div>

        <div class="stats-grid">
          <div class="stat-box"><div class="stat-val" style="color:var(--ok);">${attempt.correct}</div><div class="stat-lbl">Correct</div></div>
          <div class="stat-box"><div class="stat-val" style="color:var(--danger);">${attempt.wrong}</div><div class="stat-lbl">Wrong</div></div>
          <div class="stat-box"><div class="stat-val">${attempt.unanswered || 0}</div><div class="stat-lbl">Skipped</div></div>
          <div class="stat-box"><div class="stat-val">${accuracy}%</div><div class="stat-lbl">Accuracy</div></div>
          <div class="stat-box"><div class="stat-val">${attempt.timeTakenSeconds ? formatDurationWords(attempt.timeTakenSeconds) : "—"}</div><div class="stat-lbl">Time taken</div></div>
          <div class="stat-box"><div class="stat-val" style="color:var(--danger);">-${negMarks}</div><div class="stat-lbl">Negative marks</div></div>
        </div>

        <div class="row-wrap" style="justify-content:center;margin-top:14px;">
          ${wrongIds.length > 0 ? `<button class="btn btn-primary btn-sm" id="retryWrongBtn" type="button">Retry wrong (${wrongIds.length})</button>` : ""}
          <button class="btn btn-soft btn-sm" id="newTestBtn" type="button">Take another test</button>
        </div>
      </div>

      ${breakdownBlock("Subject-wise performance", attempt.subjectBreakdown)}
      ${breakdownBlock("Topic-wise performance", attempt.topicBreakdown)}

      ${hasFullSnapshot ? `
        <div class="card">
          <h3>Review Answers</h3>
          <div class="filter-tabs" id="reviewFilters">
            <button class="tab-btn ${currentReviewFilter === "all" ? "active" : ""}" data-filter="all" type="button">All</button>
            <button class="tab-btn ${currentReviewFilter === "wrong" ? "active" : ""}" data-filter="wrong" type="button">Wrong</button>
            <button class="tab-btn ${currentReviewFilter === "skipped" ? "active" : ""}" data-filter="skipped" type="button">Skipped</button>
            <button class="tab-btn ${currentReviewFilter === "marked" ? "active" : ""}" data-filter="marked" type="button">Marked</button>
          </div>
          <div id="reviewList"></div>
        </div>
      ` : `<div class="card"><p class="muted" style="margin:0;">This is an older attempt saved before full-attempt review was enabled.</p></div>`}
    `;

    document.getElementById("resHomeBtn").addEventListener("click", renderHome);
    document.getElementById("resProgBtn").addEventListener("click", () => {
      currentProgressTab = "history";
      renderProgress();
    });
    document.getElementById("newTestBtn").addEventListener("click", renderHome);
    const retryBtn = document.getElementById("retryWrongBtn");
    if (retryBtn) {
      retryBtn.addEventListener("click", () => {
        const qs = shuffle(wrongIds.map((id) => QUESTION_BY_ID.get(id)).filter(Boolean));
        createSession("Retry wrong (" + qs.length + ")", "retry-wrong", qs, Math.max(5, qs.length), "Retry wrong", "__ALL__");
      });
    }

    if (hasFullSnapshot) {
      document.querySelectorAll("#reviewFilters .tab-btn").forEach((btn) => {
        btn.addEventListener("click", () => {
          currentReviewFilter = btn.getAttribute("data-filter");
          document.querySelectorAll("#reviewFilters .tab-btn").forEach((b) => b.classList.remove("active"));
          btn.classList.add("active");
          renderReviewItems(attempt);
        });
      });
      renderReviewItems(attempt);
    }
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function renderReviewItems(attempt) {
    const listEl = document.getElementById("reviewList");
    if (!listEl) return;
    const markedSet = new Set(attempt.markedIds || []);
    const bookmarks = readBookmarks();

    const items = attempt.questionIds
      .map((qId, idx) => {
        const q = QUESTION_BY_ID.get(qId);
        if (!q) return null;
        const hasAns = Object.prototype.hasOwnProperty.call(attempt.answers || {}, qId);
        const sel = hasAns ? attempt.answers[qId] : -1;
        const isSkip = sel < 0;
        const isOk = !isSkip && sel === q.answerIndex;
        const isMarked = markedSet.has(qId);
        return { q, idx, sel, isSkip, isOk, isMarked };
      })
      .filter(Boolean)
      .filter((it) => {
        if (currentReviewFilter === "wrong") return !it.isSkip && !it.isOk;
        if (currentReviewFilter === "skipped") return it.isSkip;
        if (currentReviewFilter === "marked") return it.isMarked;
        return true;
      });

    if (items.length === 0) {
      listEl.innerHTML = `<p class="muted" style="margin:8px 0 0;">No questions match this filter.</p>`;
      return;
    }

    listEl.innerHTML = items
      .map((it) => {
        const userPick = it.sel >= 0 ? `${String.fromCharCode(65 + it.sel)}. ${escapeHtml(it.q.options[it.sel])}` : "Not answered";
        const corrPick = `${String.fromCharCode(65 + it.q.answerIndex)}. ${escapeHtml(it.q.options[it.q.answerIndex])}`;
        const statusClass = it.isOk ? "is-correct" : it.isSkip ? "is-skipped" : "is-wrong";
        const badgeClass = it.isOk ? "badge-ok" : it.isSkip ? "badge-skip" : "badge-bad";
        const badgeLabel = it.isOk ? "Correct +1" : it.isSkip ? "Skipped 0" : "Wrong -0.25";
        const isSaved = bookmarks.has(it.q.id);
        return `
          <div class="card review-card ${statusClass}" style="box-shadow:none;margin-bottom:10px;">
            <div class="row-between" style="margin-bottom:6px;">
              <div class="row-wrap" style="gap:6px;">
                <span class="badge ${badgeClass}">${badgeLabel}</span>
                ${it.isMarked ? `<span class="badge badge-mark">Marked</span>` : ""}
              </div>
              <button class="bookmark-btn ${isSaved ? "saved" : ""}" data-bm="${escapeHtml(it.q.id)}" type="button">
                ${isSaved ? "★ Saved" : "☆ Save"}
              </button>
            </div>
            <div style="font-weight:650;margin-bottom:6px;">${it.idx + 1}. ${escapeHtml(it.q.question)}</div>
            <div class="small"><strong>Your answer:</strong> ${userPick}</div>
            <div class="small"><strong>Correct answer:</strong> ${corrPick}</div>
            ${it.q.explanation ? `<div class="explanation"><strong>Note:</strong> ${escapeHtml(it.q.explanation)}</div>` : ""}
          </div>`;
      })
      .join("");

    listEl.querySelectorAll("[data-bm]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const savedNow = toggleBookmark(btn.getAttribute("data-bm"));
        btn.classList.toggle("saved", savedNow);
        btn.textContent = savedNow ? "★ Saved" : "☆ Save";
      });
    });
  }

  // ---------- Views: MY PROGRESS ----------
  function renderProgress() {
    currentView = "progress";
    const attempts = readAttempts();
    const bookmarks = Array.from(readBookmarks()).map((id) => QUESTION_BY_ID.get(id)).filter(Boolean);

    const best = [...attempts]
      .sort((a, b) => (b.percentage || 0) - (a.percentage || 0) || (b.marks || 0) - (a.marks || 0) || (b.createdAt || "").localeCompare(a.createdAt || ""))
      .slice(0, 10);
    const recent = [...attempts].sort((a, b) => (b.createdAt || "").localeCompare(a.createdAt || ""));

    let bodyHtml = "";
    if (currentProgressTab === "best") {
      bodyHtml = best.length === 0
        ? `<p class="muted">No attempts yet. Finish a test to see your best scores here!</p>`
        : best
            .map((a, i) => {
              const title = a.title || (a.topic && a.topic !== "__ALL__" ? a.topic : a.subject);
              const dateStr = a.createdAt ? new Date(a.createdAt).toLocaleDateString() : "";
              const canOpen = Array.isArray(a.questionIds) && a.questionIds.length > 0;
              return `
                <div class="list-row">
                  <button class="list-row-btn" ${canOpen ? `data-open-attempt="${escapeHtml(a.id)}"` : "disabled"} type="button">
                    <div>
                      <strong>#${i + 1} ${escapeHtml(title)}</strong>
                      <div class="muted small">${dateStr} &middot; ${a.correct}✓ ${a.wrong}✗ ${a.unanswered || 0}–${canOpen ? " · Tap to review" : ""}</div>
                    </div>
                    <div style="text-align:right;white-space:nowrap;">
                      <strong>${a.marks} / ${a.total}</strong>
                      <div class="muted small">${a.percentage}%</div>
                    </div>
                  </button>
                </div>`;
            })
            .join("");
    } else if (currentProgressTab === "history") {
      bodyHtml = recent.length === 0
        ? `<p class="muted">No past attempts yet.</p>`
        : recent
            .map((a) => {
              const title = a.title || (a.topic && a.topic !== "__ALL__" ? a.topic : a.subject);
              const dateStr = a.createdAt ? new Date(a.createdAt).toLocaleString() : "";
              const canOpen = Array.isArray(a.questionIds) && a.questionIds.length > 0;
              return `
                <div class="list-row">
                  <button class="list-row-btn" ${canOpen ? `data-open-attempt="${escapeHtml(a.id)}"` : "disabled"} type="button">
                    <div>
                      <strong>${escapeHtml(title)}</strong>
                      <div class="muted small">${dateStr}${canOpen ? " · Tap to reopen" : " · Summary only"}</div>
                    </div>
                    <div style="text-align:right;white-space:nowrap;">
                      <strong>${a.marks} / ${a.total}</strong>
                      <div class="muted small">${a.percentage}%</div>
                    </div>
                  </button>
                </div>`;
            })
            .join("");
    } else {
      bodyHtml = bookmarks.length === 0
        ? `<p class="muted">No bookmarked questions yet. Tap <strong>☆ Save</strong> on any question to keep it here.</p>`
        : bookmarks
            .map((q) => `
              <div class="card review-card" style="box-shadow:none;margin-bottom:10px;">
                <div class="row-between" style="margin-bottom:6px;">
                  <span class="badge">${escapeHtml(q.topic)}</span>
                  <button class="bookmark-btn saved" data-unbm="${escapeHtml(q.id)}" type="button">★ Remove</button>
                </div>
                <div style="font-weight:650;margin-bottom:6px;">${escapeHtml(q.question)}</div>
                <div class="small"><strong>Answer:</strong> ${String.fromCharCode(65 + q.answerIndex)}. ${escapeHtml(q.options[q.answerIndex])}</div>
                ${q.explanation ? `<div class="explanation">${escapeHtml(q.explanation)}</div>` : ""}
              </div>`)
            .join("");
    }

    appEl.innerHTML = `
      <div class="row-between" style="margin-bottom:10px;">
        <button class="btn btn-soft btn-sm" id="progHomeBtn" type="button">← Home</button>
        ${attempts.length > 0 ? `<button class="btn btn-danger btn-sm" id="clearHistBtn" type="button">Clear history</button>` : ""}
      </div>

      <h1>My progress</h1>
      <div class="filter-tabs" style="margin-top:10px;">
        <button class="tab-btn ${currentProgressTab === "best" ? "active" : ""}" data-ptab="best" type="button">My best scores</button>
        <button class="tab-btn ${currentProgressTab === "history" ? "active" : ""}" data-ptab="history" type="button">History (${attempts.length})</button>
        <button class="tab-btn ${currentProgressTab === "bookmarks" ? "active" : ""}" data-ptab="bookmarks" type="button">Bookmarks (${bookmarks.length})</button>
      </div>

      <div class="card">${bodyHtml}</div>
    `;

    document.getElementById("progHomeBtn").addEventListener("click", renderHome);
    const clearBtn = document.getElementById("clearHistBtn");
    if (clearBtn) {
      clearBtn.addEventListener("click", async () => {
        const ok = await showConfirm(
          "Clear all score history?",
          `This will permanently delete all ${attempts.length} saved attempt(s) on this device. Bookmarks will be kept.`,
          "Clear history",
          "btn-danger"
        );
        if (ok) {
          saveAttempts([]);
          renderProgress();
        }
      });
    }

    appEl.querySelectorAll("[data-ptab]").forEach((btn) => {
      btn.addEventListener("click", () => {
        currentProgressTab = btn.getAttribute("data-ptab");
        renderProgress();
      });
    });

    appEl.querySelectorAll("[data-open-attempt]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const id = btn.getAttribute("data-open-attempt");
        const found = attempts.find((a) => a.id === id);
        if (found) {
          currentReviewFilter = "all";
          renderResults(found);
        }
      });
    });

    appEl.querySelectorAll("[data-unbm]").forEach((btn) => {
      btn.addEventListener("click", () => {
        toggleBookmark(btn.getAttribute("data-unbm"));
        renderProgress();
      });
    });
  }

  // ---------- Views: ABOUT ----------
  function renderAbout() {
    currentView = "about";
    appEl.innerHTML = `
      <div class="row-between" style="margin-bottom:10px;">
        <button class="btn btn-soft btn-sm" id="aboutHomeBtn" type="button">← Home</button>
      </div>
      <div class="card">
        <h1>${escapeHtml(CFG.appName)}</h1>
        <p class="muted" style="margin-top:0;">Version <strong>v${escapeHtml(CFG.version)}</strong> (Build ${CFG.versionCode})</p>
        <div class="disclaimer-box">Not affiliated with JKSSB</div>
        <p>This app is an independent offline study tool built for exam practice. All ${ALL_QUESTIONS.length} MCQs across 5 subjects and 43 topics are stored directly on your device.</p>
        <ul class="muted" style="padding-left:18px;">
          <li>Works 100% offline — no account or internet required.</li>
          <li>Marking scheme: <strong>+${CFG.marking.correct}</strong> correct, <strong>${CFG.marking.wrong}</strong> wrong, <strong>${CFG.marking.skipped}</strong> skipped.</li>
          <li>All scores, saved tests, and bookmarks stay private on your device.</li>
        </ul>
      </div>
    `;
    document.getElementById("aboutHomeBtn").addEventListener("click", renderHome);
  }

  // Start app
  renderHome();
})();
