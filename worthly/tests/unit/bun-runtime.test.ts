import { describe, expect, it } from "vitest";

describe("Bun test runtime", () => {
  it("executes unit tests with Bun rather than Node.js", () => {
    expect(process.versions.bun).toBeDefined();
  });
});
