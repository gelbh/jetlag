import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = path.resolve(import.meta.dirname, "../..");
const CALL_RE = /\bdefineSecret\s*\(/g;
const envKeyCache = new Map();

export function listDefineSecretNames(options = {}) {
  envKeyCache.clear();
  const root = resolveScanRoot(options);
  if (!fs.existsSync(root) || !fs.statSync(root).isDirectory()) {
    throw new Error(`secret scan root not found: ${root}`);
  }
  const names = new Set();
  const failures = [];
  walk(root, (file) => {
    scanFile(file, names, failures);
  });
  if (failures.length > 0) {
    throw new Error(failures.join("\n"));
  }
  return [...names].sort();
}

function resolveScanRoot(options) {
  if (options.root) return path.resolve(options.root);
  if (process.env.JETLAG_SECRET_SCAN_ROOT) {
    return path.resolve(process.env.JETLAG_SECRET_SCAN_ROOT);
  }
  return path.join(repoRoot, "functions");
}

function walk(dir, visit) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "node_modules") continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walk(full, visit);
      continue;
    }
    if (entry.isFile() && isSourceFile(entry.name)) visit(full);
  }
}

function isSourceFile(name) {
  if (name.endsWith(".d.ts")) return false;
  return name.endsWith(".mjs") || name.endsWith(".js") || name.endsWith(".ts");
}

function scanFile(file, names, failures) {
  const source = fs.readFileSync(file, "utf8");
  const aliases = aliasMap(source, path.dirname(file));
  CALL_RE.lastIndex = 0;
  let match = CALL_RE.exec(source);
  while (match) {
    const start = match.index;
    if (!/\bfunction\s*$/.test(source.slice(0, start))) {
      const open = start + match[0].length - 1;
      const args = extractArgs(source, open);
      const resolved = args == null ? null : resolveArgument(firstArg(args).trim(), aliases);
      if (resolved == null) {
        failures.push(`unresolved defineSecret() in ${file}`);
      } else {
        names.add(resolved);
      }
    }
    match = CALL_RE.exec(source);
  }
}

function aliasMap(source, fileDir) {
  const aliases = new Map();
  const importRe = /import\s*\{([^}]+)\}\s*from\s*(['"])([^'"]+)\2/g;
  let match = importRe.exec(source);
  while (match) {
    const spec = match[3];
    if (spec.includes("overpassL2Env")) {
      const resolved = resolveModule(fileDir, spec);
      for (const part of match[1].split(",")) {
        const bits = part.trim().split(/\s+as\s+/);
        const imported = bits[0]?.trim();
        if (imported !== "OVERPASS_L2_ENV_KEYS") continue;
        const alias = (bits[1] ?? imported).trim();
        if (alias && resolved) aliases.set(alias, resolved);
      }
    }
    match = importRe.exec(source);
  }
  return aliases;
}

function resolveModule(fileDir, spec) {
  const abs = path.resolve(fileDir, spec);
  if (fs.existsSync(abs) && fs.statSync(abs).isFile()) return abs;
  if (fs.existsSync(`${abs}.mjs`) && fs.statSync(`${abs}.mjs`).isFile()) return `${abs}.mjs`;
  return null;
}

function resolveArgument(argument, aliases) {
  const literal = /^(['"])([A-Za-z0-9_]+)\1$/.exec(argument);
  if (literal) return literal[2];

  const member = /^([A-Za-z_$][\w$]*)\.([A-Za-z_$][\w$]*)$/.exec(argument);
  if (member) return lookupMember(aliases, member[1], member[2]);

  const bracket = /^([A-Za-z_$][\w$]*)\[\s*(['"])([A-Za-z0-9_]+)\2\s*\]$/.exec(argument);
  if (bracket) return lookupMember(aliases, bracket[1], bracket[3]);

  return null;
}

function lookupMember(aliases, alias, member) {
  const envPath = aliases.get(alias);
  if (!envPath) return null;
  const keys = loadEnvKeys(envPath);
  if (!keys || !Object.hasOwn(keys, member)) return null;
  return keys[member];
}

function loadEnvKeys(envPath) {
  if (envKeyCache.has(envPath)) return envKeyCache.get(envPath);
  let text;
  try {
    text = fs.readFileSync(envPath, "utf8");
  } catch {
    envKeyCache.set(envPath, null);
    return null;
  }
  const body = /OVERPASS_L2_ENV_KEYS\s*=\s*Object\.freeze\(\{([\s\S]*?)\}\)/.exec(text);
  if (!body) {
    envKeyCache.set(envPath, null);
    return null;
  }
  const keys = {};
  const pairRe = /([A-Za-z0-9_]+)\s*:\s*(['"])([^'"]*)\2/g;
  let match = pairRe.exec(body[1]);
  while (match) {
    keys[match[1]] = match[3];
    match = pairRe.exec(body[1]);
  }
  envKeyCache.set(envPath, keys);
  return keys;
}

function extractArgs(source, openIndex) {
  let depth = 1;
  let quote = null;
  const start = openIndex + 1;
  for (let i = start; i < source.length; i++) {
    const character = source[i];
    if (quote) {
      if (character === "\\") {
        i += 1;
        continue;
      }
      if (character === quote) quote = null;
      continue;
    }
    if (character === "'" || character === '"') {
      quote = character;
      continue;
    }
    if (character === "(") depth += 1;
    else if (character === ")") {
      depth -= 1;
      if (depth === 0) return source.slice(start, i);
    }
  }
  return null;
}

function firstArg(args) {
  let depth = 0;
  let quote = null;
  for (let i = 0; i < args.length; i++) {
    const character = args[i];
    if (quote) {
      if (character === "\\") {
        i += 1;
        continue;
      }
      if (character === quote) quote = null;
      continue;
    }
    if (character === "'" || character === '"') {
      quote = character;
      continue;
    }
    if (character === "(") depth += 1;
    else if (character === ")" && depth > 0) depth -= 1;
    else if (character === "," && depth === 0) return args.slice(0, i);
  }
  return args;
}

function parseRootArg(argv) {
  let root;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--root") {
      root = argv[i + 1];
      if (!root) {
        console.error("missing --root value");
        process.exit(1);
      }
      i += 1;
      continue;
    }
    console.error("unknown argument");
    process.exit(1);
  }
  return { root };
}

function isDirectRun() {
  const entry = process.argv[1];
  if (!entry) return false;
  return path.resolve(entry) === fileURLToPath(import.meta.url);
}

if (isDirectRun()) {
  try {
    const { root } = parseRootArg(process.argv.slice(2));
    const names = listDefineSecretNames({ root });
    if (names.length > 0) process.stdout.write(`${names.join("\n")}\n`);
  } catch (error) {
    const message = error instanceof Error ? error.message : "secret key discovery failed";
    console.error(message);
    process.exit(1);
  }
}
