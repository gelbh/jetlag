import { describe, expect, it, vi } from "vitest";
import { createProgressRoot, type ProgressNode } from "@/domain/progress/progressTree";
import {
  OverpassPayloadTooLargeError,
  OverpassQueryTooExpensiveError,
  OverpassSplitBudgetExceededError,
  OverpassUnavailableError,
  overpassErrorMessage,
} from "../../core/overpass/overpassClient";
import {
  mergeOverpassElementPayloads,
  OVERPASS_SPLIT_MIN_SPAN_DEG,
  queryOverpassWithBboxSplit,
} from "./overpassBboxSplit";

describe("queryOverpassWithBboxSplit", () => {
  it("retries 413 with four child bboxes and merges elements", async () => {
    type Payload = { elements: { id: number }[] };
    const query = vi
      .fn<(ql: string) => Promise<Payload>>()
      .mockRejectedValueOnce(new OverpassPayloadTooLargeError())
      .mockResolvedValueOnce({ elements: [{ id: 1 }] })
      .mockResolvedValueOnce({ elements: [{ id: 2 }] })
      .mockResolvedValueOnce({ elements: [{ id: 3 }] })
      .mockResolvedValueOnce({ elements: [{ id: 4 }] });

    const merged = await queryOverpassWithBboxSplit(
      (bbox) => `${bbox.south},${bbox.west},${bbox.north},${bbox.east}`,
      { south: 0, west: 0, north: 1, east: 1 },
      query,
      mergeOverpassElementPayloads,
    );

    expect(query.mock.calls.length).toBeGreaterThan(1);
    expect(merged.elements.map((el) => el.id).sort()).toEqual([1, 2, 3, 4]);
  });

  it("rethrows 413 when bbox is already at minimum span", async () => {
    type Payload = { elements: { id: number }[] };
    const query = vi
      .fn<(ql: string) => Promise<Payload>>()
      .mockRejectedValue(new OverpassPayloadTooLargeError());
    await expect(
      queryOverpassWithBboxSplit(
        () => "q",
        {
          south: 0,
          west: 0,
          north: OVERPASS_SPLIT_MIN_SPAN_DEG,
          east: OVERPASS_SPLIT_MIN_SPAN_DEG,
        },
        query,
        mergeOverpassElementPayloads,
      ),
    ).rejects.toBeInstanceOf(OverpassPayloadTooLargeError);
    expect(query).toHaveBeenCalledTimes(1);
  });

  it("retries too-expensive errors with four child bboxes and merges elements", async () => {
    type Payload = { elements: { id: number }[] };
    const query = vi
      .fn<(ql: string) => Promise<Payload>>()
      .mockRejectedValueOnce(new OverpassQueryTooExpensiveError())
      .mockResolvedValueOnce({ elements: [{ id: 1 }] })
      .mockResolvedValueOnce({ elements: [{ id: 2 }] })
      .mockResolvedValueOnce({ elements: [{ id: 3 }] })
      .mockResolvedValueOnce({ elements: [{ id: 4 }] });

    const merged = await queryOverpassWithBboxSplit(
      (bbox) => `${bbox.south},${bbox.west},${bbox.north},${bbox.east}`,
      { south: 0, west: 0, north: 1, east: 1 },
      query,
      mergeOverpassElementPayloads,
    );

    expect(query.mock.calls.length).toBe(5);
    expect(merged.elements.map((el) => el.id).sort()).toEqual([1, 2, 3, 4]);
  });

  it("does not split OverpassUnavailableError", async () => {
    type Payload = { elements: { id: number }[] };
    const query = vi
      .fn<(ql: string) => Promise<Payload>>()
      .mockRejectedValue(new OverpassUnavailableError());
    await expect(
      queryOverpassWithBboxSplit(
        () => "q",
        { south: 0, west: 0, north: 1, east: 1 },
        query,
        mergeOverpassElementPayloads,
      ),
    ).rejects.toBeInstanceOf(OverpassUnavailableError);
    expect(query).toHaveBeenCalledTimes(1);
  });
});

describe("queryOverpassWithBboxSplit cancellation and progress", () => {
  type Payload = { elements: { id: number }[] };
  const bbox = { south: 0, west: 0, north: 1, east: 1 };

  it("never splits on a cancel", async () => {
    const controller = new AbortController();
    const query = vi.fn<(ql: string) => Promise<Payload>>().mockImplementation(async () => {
      controller.abort(new DOMException("Cancelled.", "AbortError"));
      throw new OverpassQueryTooExpensiveError();
    });
    await expect(
      queryOverpassWithBboxSplit(() => "q", bbox, query, mergeOverpassElementPayloads, {
        signal: controller.signal,
      }),
    ).rejects.toMatchObject({ name: "AbortError" });
    expect(query).toHaveBeenCalledTimes(1);
  });

  it("stops remaining quadrants after a cancel between children", async () => {
    const controller = new AbortController();
    const query = vi
      .fn<(ql: string) => Promise<Payload>>()
      .mockRejectedValueOnce(new OverpassQueryTooExpensiveError())
      .mockImplementationOnce(async () => {
        controller.abort(new DOMException("Cancelled.", "AbortError"));
        return { elements: [{ id: 1 }] };
      })
      .mockResolvedValue({ elements: [{ id: 2 }] });
    await expect(
      queryOverpassWithBboxSplit(() => "q", bbox, query, mergeOverpassElementPayloads, {
        signal: controller.signal,
      }),
    ).rejects.toMatchObject({ name: "AbortError" });
    expect(query).toHaveBeenCalledTimes(2);
  });

  it("splits the progress node into quadrant stages and finishes it", async () => {
    let now = 0;
    const root = createProgressRoot("Task", { now: () => now, expectedMs: () => 1_000 });
    const node = root.stage({ kind: "fetch", label: "Searching map data", historyKey: "x" });
    const seen: Array<ProgressNode | undefined> = [];
    const query = vi
      .fn<(ql: string, child?: ProgressNode) => Promise<Payload>>()
      .mockImplementationOnce(async () => {
        now += 500;
        throw new OverpassQueryTooExpensiveError();
      })
      .mockImplementation(async (_ql, child) => {
        seen.push(child);
        child?.start().finish();
        return { elements: [{ id: seen.length }] };
      });
    await queryOverpassWithBboxSplit(() => "q", bbox, query, mergeOverpassElementPayloads, {
      node,
    });
    expect(node.children).toHaveLength(4);
    expect(seen).toEqual(node.children);
    expect(node.isFinished).toBe(true);
    expect(node.label).toBe("Searching map data");
  });

  it("labels each part on the running child stage, nesting part numbers", async () => {
    const root = createProgressRoot("Task", { now: () => 0, expectedMs: () => 1_000 });
    const node = root.stage({ kind: "fetch", label: "Searching map data", historyKey: "x" });
    const labels: string[] = [];
    let calls = 0;
    const query = vi
      .fn<(ql: string, child?: ProgressNode) => Promise<Payload>>()
      .mockImplementation(async (_ql, child) => {
        calls += 1;
        // Top level and the first quadrant are too big; everything else succeeds.
        if (calls <= 2) {
          throw new OverpassQueryTooExpensiveError();
        }
        labels.push(child?.label ?? "");
        child?.start().finish();
        return { elements: [] };
      });
    await queryOverpassWithBboxSplit(() => "q", bbox, query, mergeOverpassElementPayloads, {
      node,
    });
    expect(labels[0]).toBe("Searching map data (part 1 of 4, 1 of 4)");
    expect(labels).toContain("Searching map data (part 2 of 4)");
  });
});

const NEUTRAL_BUDGET_MESSAGE = "Overpass query split budget exceeded.";
const PLACES_BUDGET_MESSAGE =
  "Places in the play area didn't load. Try again or pick another category.";

const DEFAULT_OVERPASS_ERROR_FALLBACK = "Map data didn't load.";

function assertNeutralBudgetError(error: unknown): boolean {
  expect(error).toMatchObject({
    name: "OverpassSplitBudgetExceededError",
    message: NEUTRAL_BUDGET_MESSAGE,
  });
  expect(error).toBeInstanceOf(OverpassSplitBudgetExceededError);
  expect((error as Error).message).not.toBe(PLACES_BUDGET_MESSAGE);
  expect(overpassErrorMessage(error)).toBe(DEFAULT_OVERPASS_ERROR_FALLBACK);
  expect(overpassErrorMessage(error)).not.toBe(PLACES_BUDGET_MESSAGE);
  expect(overpassErrorMessage(error, "Coastline not found.")).toBe("Coastline not found.");
  return true;
}

describe("queryOverpassWithBboxSplit budget", () => {
  type Payload = { elements: { id: number }[] };
  const bbox = { south: 0, west: 0, north: 1, east: 1 };

  it("rejects with a neutral budget error at the default max depth", async () => {
    const query = vi
      .fn<(ql: string) => Promise<Payload>>()
      .mockRejectedValue(new OverpassQueryTooExpensiveError());
    await expect(
      queryOverpassWithBboxSplit(() => "q", bbox, query, mergeOverpassElementPayloads),
    ).rejects.toSatisfy(assertNeutralBudgetError);
    expect(query).toHaveBeenCalledTimes(3);
  });

  it("rejects at an explicit maxDepth without querying further children", async () => {
    const query = vi
      .fn<(ql: string) => Promise<Payload>>()
      .mockRejectedValue(new OverpassQueryTooExpensiveError());
    await expect(
      queryOverpassWithBboxSplit(() => "q", bbox, query, mergeOverpassElementPayloads, {
        maxDepth: 1,
      }),
    ).rejects.toSatisfy(assertNeutralBudgetError);
    expect(query).toHaveBeenCalledTimes(2);
  });

  it("rejects before further children when the deadline is already past", async () => {
    const query = vi
      .fn<(ql: string) => Promise<Payload>>()
      .mockRejectedValue(new OverpassQueryTooExpensiveError());
    await expect(
      queryOverpassWithBboxSplit(() => "q", bbox, query, mergeOverpassElementPayloads, {
        deadlineMs: -1,
        maxDepth: 5,
      }),
    ).rejects.toSatisfy(assertNeutralBudgetError);
    expect(query).toHaveBeenCalledTimes(1);
  });

  it("shares one deadline so a nested split stops before its children", async () => {
    vi.useFakeTimers();
    const start = 1_700_000_000_000;
    vi.setSystemTime(start);
    try {
      let calls = 0;
      const query = vi.fn<(ql: string) => Promise<Payload>>().mockImplementation(async () => {
        calls += 1;
        if (calls === 1) {
          throw new OverpassQueryTooExpensiveError();
        }
        vi.setSystemTime(start + 500);
        throw new OverpassQueryTooExpensiveError();
      });
      await expect(
        queryOverpassWithBboxSplit(() => "q", bbox, query, mergeOverpassElementPayloads, {
          deadlineMs: 500,
          maxDepth: 5,
        }),
      ).rejects.toSatisfy(assertNeutralBudgetError);
      expect(query).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it("stops before the next child when the default deadline has elapsed", async () => {
    vi.useFakeTimers();
    const start = 1_700_000_000_000;
    vi.setSystemTime(start);
    try {
      let calls = 0;
      const query = vi.fn<(ql: string) => Promise<Payload>>().mockImplementation(async () => {
        calls += 1;
        if (calls === 1) {
          throw new OverpassQueryTooExpensiveError();
        }
        vi.setSystemTime(start + 90_000);
        return { elements: [{ id: 1 }] };
      });
      await expect(
        queryOverpassWithBboxSplit(() => "q", bbox, query, mergeOverpassElementPayloads),
      ).rejects.toSatisfy(assertNeutralBudgetError);
      expect(query).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it("still merges a shallow split that succeeds inside the budget", async () => {
    const query = vi
      .fn<(ql: string) => Promise<Payload>>()
      .mockRejectedValueOnce(new OverpassQueryTooExpensiveError())
      .mockResolvedValueOnce({ elements: [{ id: 1 }] })
      .mockResolvedValueOnce({ elements: [{ id: 2 }] })
      .mockResolvedValueOnce({ elements: [{ id: 3 }] })
      .mockResolvedValueOnce({ elements: [{ id: 4 }] });
    const merged = await queryOverpassWithBboxSplit(
      () => "q",
      bbox,
      query,
      mergeOverpassElementPayloads,
      { maxDepth: 2, deadlineMs: 90_000 },
    );
    expect(query).toHaveBeenCalledTimes(5);
    expect(merged.elements.map((el) => el.id).sort()).toEqual([1, 2, 3, 4]);
  });

  it("still short-circuits abort before a budget error", async () => {
    const controller = new AbortController();
    const query = vi.fn<(ql: string) => Promise<Payload>>().mockImplementation(async () => {
      controller.abort(new DOMException("Cancelled.", "AbortError"));
      throw new OverpassQueryTooExpensiveError();
    });
    await expect(
      queryOverpassWithBboxSplit(() => "q", bbox, query, mergeOverpassElementPayloads, {
        signal: controller.signal,
        deadlineMs: -1,
        maxDepth: 0,
      }),
    ).rejects.toMatchObject({ name: "AbortError" });
    expect(query).toHaveBeenCalledTimes(1);
  });

  it("passes through non-split errors without a budget wrap", async () => {
    const query = vi
      .fn<(ql: string) => Promise<Payload>>()
      .mockRejectedValue(new OverpassUnavailableError());
    await expect(
      queryOverpassWithBboxSplit(() => "q", bbox, query, mergeOverpassElementPayloads, {
        deadlineMs: -1,
        maxDepth: 0,
      }),
    ).rejects.toBeInstanceOf(OverpassUnavailableError);
    expect(query).toHaveBeenCalledTimes(1);
  });
});
