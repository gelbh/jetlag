const PR_URL_RE = /github\.com\/.+\/pull\/\d+/;

export function usablePrUrl(value) {
  return typeof value === "string" && PR_URL_RE.test(value) ? value : null;
}

function branchPrUrls(git) {
  const branches = Array.isArray(git?.branches) ? git.branches : [];
  const urls = [];
  for (const branch of branches) {
    const prUrl = usablePrUrl(branch?.prUrl);
    if (prUrl) {
      urls.push(prUrl);
    }
  }
  return urls;
}

export function extractCursorBranchPrUrl(payload) {
  if (!payload || typeof payload !== "object") {
    return null;
  }
  const direct = branchPrUrls(payload.git);
  if (direct[0]) {
    return direct[0];
  }
  const runs = Array.isArray(payload.runs) ? payload.runs : [];
  for (const run of runs) {
    const found = branchPrUrls(run?.git);
    if (found[0]) {
      return found[0];
    }
  }
  return null;
}

function existingPrUrl(incident) {
  return (
    usablePrUrl(incident?.fixCase?.prUrl) ||
    usablePrUrl(incident?.agent?.prUrl) ||
    usablePrUrl(incident?.agent?.pullRequestUrl) ||
    extractCursorBranchPrUrl(incident?.agent)
  );
}

export function parseHotfixRepoSlug(repoUrl) {
  const fallback = "gelbh/jetlag";
  const explicit = typeof repoUrl === "string" ? repoUrl.trim() : "";
  const fromEnv =
    typeof process.env.CURSOR_HOTFIX_REPO_URL === "string"
      ? process.env.CURSOR_HOTFIX_REPO_URL.trim()
      : "";
  const candidate = explicit || fromEnv;
  if (!candidate) {
    return fallback;
  }
  try {
    const withProtocol = candidate.includes("://") ? candidate : `https://${candidate}`;
    const url = new URL(withProtocol);
    const parts = url.pathname.split("/").filter(Boolean);
    if (parts.length < 2) {
      return fallback;
    }
    const name = parts[1].replace(/\.git$/, "");
    if (!parts[0] || !name) {
      return fallback;
    }
    return `${parts[0]}/${name}`;
  } catch {
    return fallback;
  }
}

function readGithubToken(explicit) {
  if (typeof explicit === "string" && explicit.trim()) {
    return explicit.trim();
  }
  const fromEnv = process.env.GITHUB_TOKEN || process.env.GH_TOKEN;
  if (typeof fromEnv === "string" && fromEnv.trim()) {
    return fromEnv.trim();
  }
  return "";
}

function githubHeaders(token) {
  const headers = {
    Accept: "application/vnd.github+json",
    "User-Agent": "jetlag-fix-case",
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  return headers;
}

function pullStateFromPayload(payload) {
  const mergedAt = payload?.merged_at;
  if (typeof mergedAt === "string" && mergedAt) {
    return "merged";
  }
  if (payload?.state === "open") {
    return "open";
  }
  if (payload?.state === "closed") {
    return "closed";
  }
  return null;
}

export async function fetchGithubPullState(input = {}) {
  const prUrl = usablePrUrl(input.prUrl);
  if (!prUrl) {
    return { state: null, prUrl: null };
  }
  const match = prUrl.match(/github\.com\/([^/]+)\/([^/]+)\/pull\/(\d+)/);
  if (!match) {
    return { state: null, prUrl };
  }
  const fetchImpl = input.fetch ?? globalThis.fetch;
  if (typeof fetchImpl !== "function") {
    return { state: null, prUrl };
  }
  const [, owner, repo, number] = match;
  let response;
  try {
    response = await fetchImpl(
      `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/pulls/${number}`,
      { headers: githubHeaders(readGithubToken(input.githubToken)) },
    );
  } catch {
    return { state: null, prUrl };
  }
  if (!response?.ok || typeof response.json !== "function") {
    return { state: null, prUrl };
  }
  let payload = null;
  try {
    payload = await response.json();
  } catch {
    return { state: null, prUrl };
  }
  return { state: pullStateFromPayload(payload), prUrl };
}

function classifySearchItem(item) {
  const prUrl = usablePrUrl(item?.html_url);
  if (!prUrl) {
    return null;
  }
  const mergedAt = item?.pull_request?.merged_at;
  if (typeof mergedAt === "string" && mergedAt) {
    return { state: "merged", prUrl };
  }
  if (item?.state === "open") {
    return { state: "open", prUrl };
  }
  return null;
}

export async function findGithubMergedOrOpenFix(input = {}) {
  const incidentId = typeof input.incidentId === "string" ? input.incidentId.trim() : "";
  if (!incidentId) {
    return null;
  }
  const slug = parseHotfixRepoSlug(input.repoUrl);
  const hints = Array.isArray(input.queryHints)
    ? input.queryHints.filter((hint) => typeof hint === "string" && hint.trim())
    : [];
  const q = [`repo:${slug}`, "type:pr", incidentId, ...hints.map((hint) => hint.trim())].join(" ");
  const fetchImpl = input.fetch ?? globalThis.fetch;
  if (typeof fetchImpl !== "function") {
    throw new Error("fix_case_github_search_failed");
  }
  let response;
  try {
    response = await fetchImpl(
      `https://api.github.com/search/issues?q=${encodeURIComponent(q)}&per_page=10`,
      { headers: githubHeaders(readGithubToken(input.githubToken)) },
    );
  } catch {
    throw new Error("fix_case_github_search_failed");
  }
  if (!response?.ok) {
    throw new Error("fix_case_github_search_failed");
  }
  let payload = null;
  try {
    payload = await response.json();
  } catch {
    throw new Error("fix_case_github_search_failed");
  }
  const items = Array.isArray(payload?.items) ? payload.items : [];
  let open = null;
  for (const item of items) {
    const classified = classifySearchItem(item);
    if (!classified) {
      continue;
    }
    if (classified.state === "merged") {
      return classified;
    }
    if (!open) {
      open = classified;
    }
  }
  return open;
}

export async function dedupeFixCaseCode(input = {}) {
  const incident = input.incident ?? {};
  const handoff = input.handoff ?? {};
  let releasedPrUrl = null;
  const existing = existingPrUrl(incident);
  if (existing) {
    const pull = await fetchGithubPullState({
      prUrl: existing,
      githubToken: input.githubToken,
      fetch: input.fetch,
    });
    if (pull.state === "merged") {
      return {
        action: "skip_already_fixed",
        prUrl: pull.prUrl || existing,
        reason: "merged",
      };
    }
    if (pull.state === "closed") {
      releasedPrUrl = existing;
    } else {
      return { action: "skip_in_flight", prUrl: existing, reason: "existing_pr" };
    }
  }

  const incidentId =
    (typeof handoff.incidentId === "string" && handoff.incidentId) ||
    (typeof incident.id === "string" && incident.id) ||
    "";

  const github = input.github;
  if (typeof github?.findMergedOrOpenFix === "function") {
    const found = await github.findMergedOrOpenFix({
      incidentId,
      queryHints: Array.isArray(input.queryHints) ? input.queryHints : [],
    });
    if (found?.state === "merged") {
      const prUrl = usablePrUrl(found.prUrl);
      return {
        action: "skip_already_fixed",
        ...(prUrl ? { prUrl } : {}),
        reason: "merged",
      };
    }
    if (found?.state === "open") {
      const prUrl = usablePrUrl(found.prUrl);
      return {
        action: "skip_in_flight",
        ...(prUrl ? { prUrl } : {}),
        reason: "open_pr",
      };
    }
  }

  const cursor = input.cursor;
  if (typeof cursor?.findCodePrForIncident === "function") {
    const found = await cursor.findCodePrForIncident({ incidentId, incident });
    const prUrl =
      usablePrUrl(found?.prUrl) ||
      usablePrUrl(typeof found === "string" ? found : null) ||
      extractCursorBranchPrUrl(found);
    if (prUrl && prUrl !== releasedPrUrl) {
      return { action: "skip_in_flight", prUrl, reason: "cursor_agent" };
    }
  } else {
    const prUrl = extractCursorBranchPrUrl(incident.agent);
    if (prUrl && prUrl !== releasedPrUrl) {
      return { action: "skip_in_flight", prUrl, reason: "cursor_agent" };
    }
  }

  return { action: "launch", reason: "none" };
}
