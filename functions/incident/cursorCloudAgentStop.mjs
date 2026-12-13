const CURSOR_API_DEFAULT_BASE_URL = "https://api.cursor.com";

function nonEmpty(value) {
  return typeof value === "string" && value.trim() ? value.trim() : "";
}

function resolveBaseUrl(baseUrl) {
  return (
    typeof baseUrl === "string" && baseUrl.trim() ? baseUrl.trim() : CURSOR_API_DEFAULT_BASE_URL
  ).replace(/\/+$/, "");
}

function basicAuthHeader(apiKey) {
  return `Basic ${Buffer.from(`${apiKey}:`, "utf8").toString("base64")}`;
}

/**
 * Best-effort DELETE of a Cloud Agent. Missing key, id, or fetch is a no-op.
 *
 * @param {{ apiKey?: string, agentId?: string, baseUrl?: string }} [input]
 * @param {{ fetch?: typeof fetch }} [deps]
 * @returns {Promise<{ ok: boolean, reason?: string }>}
 */
export async function stopCursorCloudAgent(input = {}, deps = {}) {
  const apiKey = nonEmpty(input.apiKey);
  const agentId = nonEmpty(input.agentId);
  if (!apiKey || !agentId) {
    return { ok: false, reason: "misconfigured" };
  }
  const fetchImpl = deps.fetch ?? globalThis.fetch;
  if (typeof fetchImpl !== "function") {
    return { ok: false, reason: "unsupported" };
  }
  const baseUrl = resolveBaseUrl(input.baseUrl);
  try {
    const response = await fetchImpl(`${baseUrl}/v1/agents/${encodeURIComponent(agentId)}`, {
      method: "DELETE",
      headers: {
        Authorization: basicAuthHeader(apiKey),
      },
    });
    if (response?.status === 404) {
      return { ok: true, reason: "not_found" };
    }
    if (response?.ok) {
      return { ok: true };
    }
    return { ok: false, reason: "stop_failed" };
  } catch {
    return { ok: false, reason: "stop_failed" };
  }
}
