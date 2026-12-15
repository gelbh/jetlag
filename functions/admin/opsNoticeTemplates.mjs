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
  const existing = await collection.get();
  if (!existing.empty) {
    return { seeded: false };
  }

  const updatedAt = new Date().toISOString();
  for (let index = 0; index < SEED_OPS_NOTICE_TEMPLATES.length; index += 1) {
    const seed = SEED_OPS_NOTICE_TEMPLATES[index];
    await collection.doc(seed.id).set({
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
}

export async function listOpsNoticeTemplates(db, { includeArchived = false } = {}) {
  const snap = await db.collection("opsNoticeTemplates").get();
  const templates = snap.docs
    .map((doc) => toPublicTemplate(doc))
    .filter((template) => includeArchived || template.active === true)
    .sort((left, right) => left.sortOrder - right.sortOrder);
  return { templates };
}
