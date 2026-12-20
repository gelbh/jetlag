import { HttpsError } from "firebase-functions/v2/https";
import {
  clampNoticeTtlSeconds,
  normalizeNoticeText,
  normalizeNoticeTone,
  SESSION_NOTICE_TEXT_MAX,
} from "./publishSessionNotice.mjs";

export const OPS_NOTICE_TEMPLATE_LABEL_MAX = 32;
export const OPS_NOTICE_TEMPLATE_ACTIVE_MAX = 20;

export const SEED_OPS_NOTICE_TEMPLATES = [
  {
    id: "pause",
    label: "Pause",
    text: "Pause play. Support is checking the board.",
    tone: "warn",
    ttlSeconds: 60,
  },
  {
    id: "resume",
    label: "Resume",
    text: "You can resume. The board is back in play.",
    tone: "info",
    ttlSeconds: 30,
  },
  {
    id: "fair-play",
    label: "Fair play",
    text: "Stay in bounds and keep answers honest.",
    tone: "warn",
    ttlSeconds: 45,
  },
  {
    id: "hold",
    label: "Hold position",
    text: "Hold your position. Do not move until support says so.",
    tone: "warn",
    ttlSeconds: 90,
  },
  {
    id: "wrap-up",
    label: "Wrap up",
    text: "This round is wrapping up. Head to the meetup point.",
    tone: "info",
    ttlSeconds: 60,
  },
];

export function toPublicTemplate(doc) {
  const data = doc.data();
  return {
    id: doc.id,
    label: data.label,
    text: data.text,
    tone: data.tone,
    ttlSeconds: data.ttlSeconds,
    active: data.active,
    sortOrder: data.sortOrder,
    updatedAt: data.updatedAt,
    updatedByUid: data.updatedByUid,
  };
}

export async function seedOpsNoticeTemplatesIfEmpty(db, adminUid) {
  const collection = db.collection("opsNoticeTemplates");
  return db.runTransaction(async (tx) => {
    const existing = await tx.get(collection);
    if (!existing.empty) {
      return { seeded: false };
    }

    const updatedAt = new Date().toISOString();
    for (let index = 0; index < SEED_OPS_NOTICE_TEMPLATES.length; index += 1) {
      const seed = SEED_OPS_NOTICE_TEMPLATES[index];
      tx.set(collection.doc(seed.id), {
        label: seed.label,
        text: seed.text,
        tone: seed.tone,
        ttlSeconds: seed.ttlSeconds,
        active: true,
        sortOrder: index,
        updatedAt,
        updatedByUid: adminUid,
      });
    }

    return { seeded: true };
  });
}

export async function listOpsNoticeTemplates(db, { includeArchived = false } = {}) {
  const snap = await db.collection("opsNoticeTemplates").get();
  const templates = snap.docs
    .map((doc) => toPublicTemplate(doc))
    .filter((template) => includeArchived || template.active === true)
    .sort((left, right) => left.sortOrder - right.sortOrder);
  return { templates };
}

function normalizeTemplateLabel(label) {
  if (typeof label !== "string") {
    return null;
  }
  const trimmed = label.trim();
  if (trimmed.length === 0 || trimmed.length > OPS_NOTICE_TEMPLATE_LABEL_MAX) {
    return null;
  }
  return trimmed;
}

function normalizeTemplateId(id) {
  if (typeof id !== "string") {
    return null;
  }
  const trimmed = id.trim();
  if (trimmed.length === 0 || trimmed.length > 200) {
    return null;
  }
  if (trimmed.includes("/") || trimmed === "." || trimmed === "..") {
    return null;
  }
  // ponytail: Firestore reserves __*__ document IDs; reject them as input errors, not internal failures.
  if (/^__.*__$/.test(trimmed)) {
    return null;
  }
  return trimmed;
}

function resolveNoticeTtlSeconds(value) {
  if (value == null) {
    return clampNoticeTtlSeconds(value);
  }
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new HttpsError("invalid-argument", "ttlSeconds must be a number.");
  }
  return clampNoticeTtlSeconds(value);
}

export async function upsertOpsNoticeTemplate(db, input, adminUid) {
  const id = normalizeTemplateId(input?.id);
  if (!id) {
    throw new HttpsError("invalid-argument", "id is required.");
  }

  const label = normalizeTemplateLabel(input?.label);
  if (!label) {
    throw new HttpsError(
      "invalid-argument",
      `label is required (1–${OPS_NOTICE_TEMPLATE_LABEL_MAX} characters).`,
    );
  }

  const text = normalizeNoticeText(input?.text);
  if (!text) {
    throw new HttpsError(
      "invalid-argument",
      `text is required (1–${SESSION_NOTICE_TEXT_MAX} characters).`,
    );
  }

  const tone = normalizeNoticeTone(input?.tone);
  if (!tone) {
    throw new HttpsError("invalid-argument", "tone must be info or warn.");
  }

  const ttlSeconds = resolveNoticeTtlSeconds(input?.ttlSeconds);
  const collection = db.collection("opsNoticeTemplates");
  const updatedAt = new Date().toISOString();

  return db.runTransaction(async (tx) => {
    const snap = await tx.get(collection);
    let existing = null;
    let activeCount = 0;
    let maxSortOrder = -1;
    for (const doc of snap.docs) {
      const data = doc.data();
      if (doc.id === id) {
        existing = data;
      }
      if (data.active === true) {
        activeCount += 1;
      }
      if (typeof data.sortOrder === "number" && data.sortOrder > maxSortOrder) {
        maxSortOrder = data.sortOrder;
      }
    }

    const ref = collection.doc(id);
    if (!existing) {
      if (activeCount >= OPS_NOTICE_TEMPLATE_ACTIVE_MAX) {
        throw new HttpsError(
          "failed-precondition",
          `Active template limit is ${OPS_NOTICE_TEMPLATE_ACTIVE_MAX}.`,
        );
      }
      const created = {
        label,
        text,
        tone,
        ttlSeconds,
        active: true,
        sortOrder: maxSortOrder + 1,
        updatedAt,
        updatedByUid: adminUid,
      };
      tx.set(ref, created);
      return toPublicTemplate({ id, data: () => created });
    }

    if (existing.active !== true && activeCount >= OPS_NOTICE_TEMPLATE_ACTIVE_MAX) {
      throw new HttpsError(
        "failed-precondition",
        `Active template limit is ${OPS_NOTICE_TEMPLATE_ACTIVE_MAX}.`,
      );
    }

    const sortOrder = existing.active === true ? existing.sortOrder : maxSortOrder + 1;
    const patch = {
      label,
      text,
      tone,
      ttlSeconds,
      active: true,
      sortOrder,
      updatedAt,
      updatedByUid: adminUid,
    };
    tx.update(ref, patch);
    return toPublicTemplate({
      id,
      data: () => ({
        label,
        text,
        tone,
        ttlSeconds,
        active: true,
        sortOrder,
        updatedAt,
        updatedByUid: adminUid,
      }),
    });
  });
}

export async function archiveOpsNoticeTemplate(db, templateId, adminUid) {
  const id = normalizeTemplateId(templateId);
  if (!id) {
    throw new HttpsError("invalid-argument", "id is required.");
  }

  const ref = db.collection("opsNoticeTemplates").doc(id);
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) {
      throw new HttpsError("not-found", "Template not found.");
    }

    const data = snap.data();
    if (data.active === false) {
      return toPublicTemplate({ id, data: () => data });
    }

    const updatedAt = new Date().toISOString();
    const patch = {
      active: false,
      updatedAt,
      updatedByUid: adminUid,
    };
    tx.update(ref, patch);
    return toPublicTemplate({
      id,
      data: () => ({
        ...data,
        ...patch,
      }),
    });
  });
}

export async function reorderOpsNoticeTemplates(db, orderedIds, adminUid) {
  if (!Array.isArray(orderedIds)) {
    throw new HttpsError("invalid-argument", "orderedIds must be a list of template ids.");
  }
  if (orderedIds.some((id) => typeof id !== "string" || id.length === 0)) {
    throw new HttpsError("invalid-argument", "orderedIds must be a list of template ids.");
  }
  if (new Set(orderedIds).size !== orderedIds.length) {
    throw new HttpsError("invalid-argument", "orderedIds contains duplicates.");
  }

  const collection = db.collection("opsNoticeTemplates");
  const updatedAt = new Date().toISOString();

  return db.runTransaction(async (tx) => {
    const snap = await tx.get(collection);
    const byId = new Map(snap.docs.map((doc) => [doc.id, doc.data()]));
    const activeCount = snap.docs.filter((doc) => doc.data().active === true).length;

    for (const id of orderedIds) {
      if (!byId.has(id)) {
        throw new HttpsError("invalid-argument", "orderedIds includes an unknown template.");
      }
    }
    for (const id of orderedIds) {
      if (byId.get(id).active !== true) {
        throw new HttpsError("failed-precondition", "orderedIds includes an archived template.");
      }
    }
    if (orderedIds.length !== activeCount) {
      throw new HttpsError(
        "failed-precondition",
        "orderedIds must list every active template once.",
      );
    }

    for (let index = 0; index < orderedIds.length; index += 1) {
      tx.update(collection.doc(orderedIds[index]), {
        sortOrder: index,
        updatedAt,
        updatedByUid: adminUid,
      });
    }

    return { ok: true };
  });
}
