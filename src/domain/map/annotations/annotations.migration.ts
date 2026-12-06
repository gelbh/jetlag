import type { AnnotationRecord } from "./annotations";

export function migrateAnnotationRecord(annotation: AnnotationRecord): AnnotationRecord {
  if (annotation.type === "thermometer" && annotation.metadata.measuringSubject) {
    return {
      ...annotation,
      type: "measuring",
    };
  }

  return annotation;
}

export function migrateAnnotations(annotations: readonly AnnotationRecord[]): AnnotationRecord[] {
  return annotations.map(migrateAnnotationRecord);
}
