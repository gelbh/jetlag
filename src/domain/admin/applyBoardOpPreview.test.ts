import { describe, expect, it } from "vitest";
import type { AnnotationRecord } from "@/domain/map/annotations";
import { applyBoardOpPreview } from "./applyBoardOpPreview";

function annotation(id: string, status: AnnotationRecord["status"] = "active"): AnnotationRecord {
  return {
    id,
    sessionId: "session-1",
    type: "pin",
    status,
    geometry: {
      type: "Feature",
      properties: {},
      geometry: { type: "Point", coordinates: [0, 0] },
    },
    metadata: { createdAt: "2026-01-01T00:00:00.000Z" },
  };
}

describe("applyBoardOpPreview", () => {
  it("soft-delete preview marks three annotation ids deleted", () => {
    const next = applyBoardOpPreview(
      [annotation("a1"), annotation("a2"), annotation("a3"), annotation("a4")],
      { action: "softDeleteAnnotations", annotationIds: ["a1", "a2", "a3"] },
    );

    expect(next.find((row) => row.id === "a1")?.status).toBe("deleted");
    expect(next.find((row) => row.id === "a2")?.status).toBe("deleted");
    expect(next.find((row) => row.id === "a3")?.status).toBe("deleted");
    expect(next.find((row) => row.id === "a4")?.status).toBe("active");
  });

  it("restore preview marks every listed id active", () => {
    const next = applyBoardOpPreview(
      [annotation("a1", "deleted"), annotation("a2", "deleted"), annotation("a3")],
      { action: "restoreAnnotations", annotationIds: ["a1", "a2"] },
    );

    expect(next.find((row) => row.id === "a1")?.status).toBe("active");
    expect(next.find((row) => row.id === "a2")?.status).toBe("active");
    expect(next.find((row) => row.id === "a3")?.status).toBe("active");
  });

  it("undo preview restores each before entry and drops absent fields", () => {
    const live: AnnotationRecord = {
      ...annotation("t1"),
      type: "thermometer",
      metadata: { createdAt: "x", thermometerAnswer: "hotter", hotterTowards: "b" },
    };
    const [next] = applyBoardOpPreview([live], {
      action: "undoSessionOp",
      opId: "op-1",
      annotationIds: ["t1"],
      before: [{ id: "t1", status: "deleted", thermometerAnswer: null, hotterTowards: null }],
    });
    expect(next.status).toBe("deleted");
    expect(next.metadata).toEqual({ createdAt: "x" });
  });
});
