// Editable configuration for JKSSB AHTO Mock Test
window.APP_CONFIG = {
  appName: "JKSSB AHTO Mock Test",
  version: "2.0.0",
  versionCode: 2,
  disclaimer: "Not affiliated with JKSSB",

  // Marking scheme
  marking: {
    correct: 1,
    wrong: -0.25,
    skipped: 0,
  },

  // Full mock configuration (edit counts here anytime)
  fullMock: {
    title: "Full Mock Test",
    totalQuestions: 120,
    durationMinutes: 120,
    split: {
      "General Awareness (with Special Reference to UT of J&K)": 24,
      "General English & Comprehension": 24,
      "General Intelligence & Reasoning": 24,
      "Quantitative Aptitude": 18,
      "Basic Knowledge of Computers": 30,
    },
  },

  // Quick 20 configuration
  quick20: {
    title: "Quick 20",
    totalQuestions: 20,
    durationMinutes: 20,
  },

  // Timer turns red in the last 5 minutes (300 seconds)
  timerWarningSeconds: 300,

  // Local storage keys (keeps existing attempt history key intact)
  storageKeys: {
    attempts: "jkssb_offline_attempts_v1",
    activeSession: "jkssb_active_session_v1",
    bookmarks: "jkssb_bookmarks_v1",
    theme: "jkssb_theme_v1",
  },
};
