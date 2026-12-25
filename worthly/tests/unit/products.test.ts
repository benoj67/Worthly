import { afterEach, describe, expect, it, vi } from "vitest";
import {
  getProductById,
  getProductCategories,
  getProducts,
  trackAffiliateClick,
} from "../../src/api/products";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("product API client", () => {
  it("builds a normalized, encoded product search request", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => [{ id: 7, name: "Wireless headphones" }],
    });
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      getProducts("  wireless headphones  ", 20, 10, "Audio", "newest"),
    ).resolves.toEqual([{ id: 7, name: "Wireless headphones" }]);

    const requestedUrl = new URL(fetchMock.mock.calls[0][0] as string);
    expect(requestedUrl.pathname).toBe("/api/products");
    expect(requestedUrl.searchParams.get("search")).toBe("wireless headphones");
    expect(requestedUrl.searchParams.get("limit")).toBe("20");
    expect(requestedUrl.searchParams.get("offset")).toBe("10");
    expect(requestedUrl.searchParams.get("category")).toBe("Audio");
    expect(requestedUrl.searchParams.get("sort_by")).toBe("newest");
  });

  it("omits blank searches and optional categories", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue({ ok: true, json: async () => [] });
    vi.stubGlobal("fetch", fetchMock);

    await getProducts("   ");

    const requestedUrl = new URL(fetchMock.mock.calls[0][0] as string);
    expect(requestedUrl.searchParams.has("search")).toBe(false);
    expect(requestedUrl.searchParams.has("category")).toBe(false);
    expect(requestedUrl.searchParams.get("sort_by")).toBe("name");
  });

  it("returns a clear error when the product endpoint fails", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({ ok: false, status: 503 }),
    );
    await expect(getProducts("laptop")).rejects.toThrow(
      "Unable to retrieve products",
    );
  });

  it("returns product categories from the API", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ["Audio", "Computers"],
      }),
    );
    await expect(getProductCategories()).resolves.toEqual([
      "Audio",
      "Computers",
    ]);
  });

  it("uses a specific message when a saved product no longer exists", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({ ok: false, status: 404 }),
    );
    await expect(getProductById(404)).rejects.toThrow(
      "Saved product is no longer available",
    );
  });

  it("records affiliate clicks without allowing analytics failure to interrupt navigation", async () => {
    const fetchMock = vi.fn().mockRejectedValue(new Error("offline"));
    vi.stubGlobal("fetch", fetchMock);

    expect(() =>
      trackAffiliateClick({
        product_id: 12,
        retailer: "Example Retailer",
        placement: "product_comparison",
      }),
    ).not.toThrow();

    expect(fetchMock).toHaveBeenCalledWith(
      "https://worthly-api.onrender.com/api/affiliate-clicks",
      expect.objectContaining({
        method: "POST",
        keepalive: true,
        headers: { "Content-Type": "application/json" },
      }),
    );
  });
});
