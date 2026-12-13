import { randomUUID } from "node:crypto";
import { readFixCase } from "./fixCase.mjs";
import { appendSupportThreadMessage } from "./sessionOpsThread.mjs";

function effectId(value) {
  return typeof value === "string" ? value.trim() : "";
}

function asFixCase(fixCase) {
  return fixCase && typeof fixCase === "object" && !Array.isArray(fixCase) ? fixCase : {};
}

function pendingEffectList(fixCase) {
  return Array.isArray(fixCase?.pendingEffects) ? fixCase.pendingEffects : [];
}

export function supportNoticeId(generateId) {
  if (typeof generateId === "function") {
    const value = generateId();
    if (typeof value === "string" && value.trim()) {
      return value.trim();
    }
  }
  return randomUUID();
}

export function buildSupportNoticeEffect({ id, text, runId, kind, createdAt } = {}) {
  const effect = {
    id: effectId(id),
    type: "support_notice",
    kind: typeof kind === "string" && kind.trim() ? kind.trim() : "status",
    text: typeof text === "string" ? text : "",
  };
  if (typeof runId === "string" && runId.trim()) {
    effect.runId = runId.trim();
  }
  if (typeof createdAt === "string" && createdAt.trim()) {
    effect.createdAt = createdAt.trim();
  }
  return effect;
}

export function withPendingEffect(fixCase, effect) {
  const base = asFixCase(fixCase);
  const pendingEffects = pendingEffectList(base).filter(
    (item) => effectId(item?.id) !== effectId(effect?.id),
  );
  pendingEffects.push(effect);
  return {
    ...base,
    pendingEffects,
    hasPendingEffects: pendingEffects.length > 0,
  };
}

export function clearPendingEffect(fixCase, effectIdToClear) {
  const base = asFixCase(fixCase);
  const target = effectId(effectIdToClear);
  const pendingEffects = pendingEffectList(base).filter((item) => effectId(item?.id) !== target);
  return {
    ...base,
    pendingEffects,
    hasPendingEffects: pendingEffects.length > 0,
  };
}

export function attachSupportNotice(fixCase, notice, generateId, now = () => new Date()) {
  const clock = typeof now === "function" ? now : () => new Date();
  const effect = buildSupportNoticeEffect({
    id: effectId(notice?.id) || supportNoticeId(generateId),
    text: notice?.text,
    runId: notice?.runId,
    kind: notice?.kind,
    createdAt:
      typeof notice?.createdAt === "string" && notice.createdAt.trim()
        ? notice.createdAt.trim()
        : clock().toISOString(),
  });
  return { effect, fixCase: withPendingEffect(fixCase, effect) };
}

export function supportNoticeMessage(effect, now = () => new Date()) {
  const clock = typeof now === "function" ? now : () => new Date();
  return {
    id: effect.id,
    sender: "system",
    kind: effect.kind || "status",
    visibility: "support",
    text: effect.text,
    createdAt:
      typeof effect.createdAt === "string" && effect.createdAt.trim()
        ? effect.createdAt.trim()
        : clock().toISOString(),
  };
}

function supportNotices(fixCase) {
  return pendingEffectList(fixCase).filter(
    (effect) =>
      effect &&
      effect.type === "support_notice" &&
      effectId(effect.id) &&
      typeof effect.text === "string" &&
      effect.text.length > 0,
  );
}

function warnNotice(label, error) {
  const detail = error instanceof Error ? error.message : String(error);
  console.warn(`[fixCasePendingEffects] ${label}:`, detail);
}

export async function deliverAttachedSupportNotice({
  effect,
  fixCase,
  appendSupportMessage,
  writeIncident,
  now,
  db,
  incidentId,
  deps,
}) {
  const clock = now ?? (() => new Date());
  if (!effect || typeof effect.id !== "string" || !effect.id.trim()) {
    return { delivered: false, fixCase };
  }
  try {
    await appendSupportMessage(supportNoticeMessage(effect, clock));
  } catch (error) {
    warnNotice("support notice append failed", error);
    return { delivered: false, fixCase };
  }
  const updatedAt =
    typeof fixCase?.updatedAt === "string" && fixCase.updatedAt
      ? fixCase.updatedAt
      : clock().toISOString();
  try {
    await clearRelayedEffect({
      db,
      incidentId,
      incident: { fixCase },
      targetId: effect.id,
      deps: deps ?? {},
      writeIncident,
      now: clock,
    });
  } catch (error) {
    warnNotice("support notice clear failed", error);
    return { delivered: true, fixCase };
  }
  return {
    delivered: true,
    fixCase: { ...clearPendingEffect(fixCase, effect.id), updatedAt },
  };
}

function resolveRunTransaction(db, deps) {
  if (typeof deps?.runTransaction === "function") {
    return deps.runTransaction;
  }
  if (typeof db?.runTransaction === "function") {
    return (fn) => db.runTransaction(fn);
  }
  return null;
}

async function clearRelayedEffect({
  db,
  incidentId,
  incident,
  targetId,
  deps,
  writeIncident,
  now,
}) {
  const updatedAt = now().toISOString();
  const apply = (currentIncident) => {
    const current = readFixCase(currentIncident);
    const target = effectId(targetId);
    const stillPending = pendingEffectList(current).some((item) => effectId(item?.id) === target);
    if (!stillPending) {
      return null;
    }
    return {
      fixCase: { ...clearPendingEffect(current, targetId), updatedAt },
      updatedAt,
    };
  };
  const runTransaction = resolveRunTransaction(db, deps);
  if (typeof runTransaction !== "function" || typeof db?.collection !== "function") {
    const patch = apply(incident);
    if (!patch) {
      return "absent";
    }
    await writeIncident(patch);
    return "cleared";
  }
  const ref = db.collection("incidents").doc(incidentId);
  const committed = await runTransaction(async (transaction) => {
    const snap = await transaction.get(ref);
    const fresh = snap?.exists ? (snap.data() ?? {}) : incident;
    const patch = apply(fresh);
    if (!patch) {
      return { ok: false };
    }
    await transaction.set(ref, patch, { merge: true });
    return { ok: true, patch };
  });
  if (!committed?.ok) {
    return "absent";
  }
  return "cleared";
}

async function healEmptyPendingEffectsFlag({ db, incidentId, incident, deps, writeIncident, now }) {
  const updatedAt = now().toISOString();
  const apply = (currentIncident) => {
    const current = readFixCase(currentIncident);
    if (supportNotices(current).length > 0) {
      return null;
    }
    const pendingEffects = pendingEffectList(current).filter(
      (effect) =>
        effect &&
        typeof effect.type === "string" &&
        effect.type !== "support_notice" &&
        effectId(effect.id) &&
        typeof effect.text === "string" &&
        effect.text.length > 0,
    );
    if (
      pendingEffects.length === pendingEffectList(current).length &&
      current.hasPendingEffects === pendingEffects.length > 0
    ) {
      return null;
    }
    return {
      fixCase: {
        ...current,
        pendingEffects,
        hasPendingEffects: pendingEffects.length > 0,
        updatedAt,
      },
      updatedAt,
    };
  };
  const runTransaction = resolveRunTransaction(db, deps);
  if (typeof runTransaction !== "function" || typeof db?.collection !== "function") {
    const patch = apply(incident);
    if (!patch) {
      return "noop";
    }
    await writeIncident(patch);
    return "healed";
  }
  const ref = db.collection("incidents").doc(incidentId);
  const committed = await runTransaction(async (transaction) => {
    const snap = await transaction.get(ref);
    const fresh = snap?.exists ? (snap.data() ?? {}) : incident;
    const patch = apply(fresh);
    if (!patch) {
      return { ok: false };
    }
    await transaction.set(ref, patch, { merge: true });
    return { ok: true };
  });
  return committed?.ok ? "healed" : "noop";
}

export async function relayPendingSupportEffects(db, incidentId, incident, deps = {}) {
  const fixCase = readFixCase(incident);
  const effects = supportNotices(fixCase);
  if (effects.length === 0) {
    const now = deps.now ?? (() => new Date());
    const writeIncident =
      deps.writeIncident ??
      (async (patch) => {
        await db.collection("incidents").doc(incidentId).set(patch, { merge: true });
      });
    if (fixCase.hasPendingEffects === true || pendingEffectList(fixCase).length > 0) {
      await healEmptyPendingEffectsFlag({
        db,
        incidentId,
        incident,
        deps,
        writeIncident,
        now,
      });
    }
    return { relayed: 0 };
  }
  const now = deps.now ?? (() => new Date());
  const appendSupportMessage =
    deps.appendSupportMessage ??
    ((message) => appendSupportThreadMessage(db, incidentId, message, deps.generateId));
  const writeIncident =
    deps.writeIncident ??
    (async (patch) => {
      await db.collection("incidents").doc(incidentId).set(patch, { merge: true });
    });

  let current = { fixCase };
  let relayed = 0;
  for (const effect of effects) {
    try {
      await appendSupportMessage(supportNoticeMessage(effect, now));
    } catch (error) {
      warnNotice("support notice relay failed", error);
      break;
    }
    try {
      const cleared = await clearRelayedEffect({
        db,
        incidentId,
        incident: current,
        targetId: effect.id,
        deps,
        writeIncident,
        now,
      });
      if (cleared === "absent") {
        relayed += 1;
        continue;
      }
      current = { fixCase: clearPendingEffect(readFixCase(current), effect.id) };
      relayed += 1;
    } catch (error) {
      warnNotice("support notice clear failed", error);
      break;
    }
  }
  return { relayed };
}
