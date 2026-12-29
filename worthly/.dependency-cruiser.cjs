module.exports = {
  forbidden: [
    {
      name: "no-circular-dependencies",
      severity: "error",
      comment:
        "Circular dependencies make the frontend harder to reason about and safely refactor.",
      from: {},
      to: {
        circular: true,
      },
    },
    {
      name: "no-orphaned-source-modules",
      severity: "warn",
      comment:
        "Review source modules that are not reachable from an application entry point.",
      from: {
        orphan: true,
        path: "^src/",
      },
      to: {},
    },
  ],
  options: {
    doNotFollow: {
      path: "node_modules",
    },
    exclude: "node_modules|dist|coverage",
    tsConfig: {
      fileName: "tsconfig.app.json",
    },
    enhancedResolveOptions: {
      extensions: [".ts", ".tsx", ".js", ".jsx"],
    },
  },
};
