import { describe, expect, it } from "vitest";
import { normalizeTemplateLabel, OPS_NOTICE_TEMPLATE_LABEL_MAX } from "./opsNoticeTemplates";

describe("normalizeTemplateLabel", () => {
  it("trims and accepts short labels", () => {
    expect(normalizeTemplateLabel("  Pause  ")).toBe("Pause");
  });

  it("rejects empty or over-max labels", () => {
    expect(normalizeTemplateLabel("")).toBeNull();
    expect(normalizeTemplateLabel("x".repeat(OPS_NOTICE_TEMPLATE_LABEL_MAX + 1))).toBeNull();
  });
});
