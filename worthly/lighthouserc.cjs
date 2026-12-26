module.exports = {
  ci: {
    collect: {
      numberOfRuns: 2,
      startServerCommand:
        "VITE_BASE_PATH=/ bun run preview -- --host 127.0.0.1 --port 4173 --strictPort",
      startServerReadyPattern: "127.0.0.1:4173",
      url: ["http://127.0.0.1:4173/"],
      settings: {
        preset: "desktop",
        throttlingMethod: "provided",
        onlyCategories: [
          "performance",
          "accessibility",
          "best-practices",
          "seo",
        ],
      },
    },
    assert: {
      assertions: {
        "categories:performance": ["warn", { minScore: 0.75 }],
        "categories:accessibility": ["error", { minScore: 0.9 }],
        "categories:best-practices": ["warn", { minScore: 0.85 }],
        "categories:seo": ["warn", { minScore: 0.85 }],
      },
    },
    upload: {
      target: "filesystem",
      outputDir: "./lighthouse-reports",
    },
  },
};
