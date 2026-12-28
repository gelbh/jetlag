#!/usr/bin/env node
import { readdirSync, readFileSync } from "node:fs";
import { dirname, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { OVERPASS_L2_ENV_KEYS } from "../../functions/proxies/overpassL2Env.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const FUNCTIONS_DIR = resolve(ROOT, "functions");
const DOTENV_PATH = resolve(FUNCTIONS_DIR, ".env.jet-lag-map-companion");
const OVERPASS_L2_SECRETS_REL = "functions/proxies/overpassL2Secrets.mjs";

function parseDotenvKeys(text) {
  const keys = new Set();
  for (const rawLine of text.split("\n")) {
    const line = rawLine.replace(/\r$/, "").trim();
    if (line === "" || line.startsWith("#")) continue;
    const match = /^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=/.exec(line);
    if (match) keys.add(match[1]);
  }
  return keys;
}

function listMjsFiles(dir, out) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "node_modules") continue;
    if (dir === FUNCTIONS_DIR && entry.name === "test") continue;
    const full = resolve(dir, entry.name);
    if (entry.isDirectory()) listMjsFiles(full, out);
    else if (entry.isFile() && entry.name.endsWith(".mjs")) out.push(full);
  }
}

function toRepoPath(fullPath) {
  return relative(ROOT, fullPath).split(sep).join("/");
}

function isIdentStart(ch) {
  return (ch >= "A" && ch <= "Z") || (ch >= "a" && ch <= "z") || ch === "_" || ch === "$";
}

function isIdentPart(ch) {
  return isIdentStart(ch) || (ch >= "0" && ch <= "9");
}

function skipLineComment(source, i, line) {
  let j = i + 2;
  while (j < source.length && source[j] !== "\n") j += 1;
  return { i: j, line };
}

function skipBlockComment(source, i, line) {
  let j = i + 2;
  let nextLine = line;
  while (j < source.length && !(source[j] === "*" && source[j + 1] === "/")) {
    if (source[j] === "\n") nextLine += 1;
    j += 1;
  }
  return { i: Math.min(source.length, j + 2), line: nextLine };
}

function skipQuoted(source, i, line) {
  const quote = source[i];
  let j = i + 1;
  let nextLine = line;
  while (j < source.length) {
    const ch = source[j];
    if (ch === "\\") {
      if (source[j + 1] === "\n") nextLine += 1;
      j += 2;
      continue;
    }
    j += 1;
    if (ch === quote) break;
    if (ch === "\n") nextLine += 1;
  }
  return { i: j, line: nextLine };
}

function skipWs(source, i, line) {
  let j = i;
  let nextLine = line;
  while (j < source.length && /\s/.test(source[j])) {
    if (source[j] === "\n") nextLine += 1;
    j += 1;
  }
  return { i: j, line: nextLine };
}

function readIdent(source, i, line) {
  const start = i;
  let j = i + 1;
  while (j < source.length && isIdentPart(source[j])) j += 1;
  if (source[start - 1] === ".") return { i: j, line };
  return { i: j, line, ident: source.slice(start, j), identLine: line };
}

function scanRegion(source, start, startLine, stopOnBrace, calls) {
  let i = start;
  let line = startLine;
  let brace = 0;
  while (i < source.length) {
    if (stopOnBrace && brace === 0 && source[i] === "}") {
      return { i: i + 1, line };
    }
    const step = consume(source, i, line, calls);
    if (step.brace) brace = Math.max(0, brace + step.brace);
    if (step.ident === "defineString") {
      const paren = skipWs(source, step.i, step.line);
      if (source[paren.i] === "(") {
        calls.push({ line: step.identLine, argAt: paren.i + 1 });
      }
      i = paren.i;
      line = paren.line;
      continue;
    }
    i = step.i;
    line = step.line;
  }
  return { i, line };
}

function skipTemplate(source, i, line, calls) {
  let j = i + 1;
  let nextLine = line;
  while (j < source.length) {
    const ch = source[j];
    if (ch === "\\") {
      if (source[j + 1] === "\n") nextLine += 1;
      j += 2;
      continue;
    }
    if (ch === "`") return { i: j + 1, line: nextLine };
    if (ch === "$" && source[j + 1] === "{") {
      const inner = scanRegion(source, j + 2, nextLine, true, calls);
      j = inner.i;
      nextLine = inner.line;
      continue;
    }
    if (ch === "\n") nextLine += 1;
    j += 1;
  }
  return { i: j, line: nextLine };
}

function consume(source, i, line, calls) {
  const ch = source[i];
  const next = source[i + 1];
  if (ch === "\n") return { i: i + 1, line: line + 1 };
  if (ch === "/" && next === "/") return skipLineComment(source, i, line);
  if (ch === "/" && next === "*") return skipBlockComment(source, i, line);
  if (ch === "'" || ch === '"') return skipQuoted(source, i, line);
  if (ch === "`") return skipTemplate(source, i, line, calls);
  if (ch === "{") return { i: i + 1, line, brace: 1 };
  if (ch === "}") return { i: i + 1, line, brace: -1 };
  if (isIdentStart(ch)) return readIdent(source, i, line);
  return { i: i + 1, line };
}

function findDefineStringCalls(source) {
  const calls = [];
  scanRegion(source, 0, 1, false, calls);
  return calls;
}

function readStringLiteral(source, i) {
  const quote = source[i];
  if (quote !== "'" && quote !== '"') return null;
  let name = "";
  for (let j = i + 1; j < source.length; j += 1) {
    const ch = source[j];
    if (ch === "\\" || ch === "\n" || ch === "\r") return null;
    if (ch === quote) return name;
    name += ch;
  }
  return null;
}

function readKProp(source, i) {
  if (source[i] !== "K" || source[i + 1] !== ".") return null;
  const start = i + 2;
  if (!isIdentStart(source[start] ?? "")) return null;
  let j = start + 1;
  while (j < source.length && isIdentPart(source[j])) j += 1;
  if (source[j] === ".") return null;
  return source.slice(start, j);
}

function firstArgEnd(source, afterExpr) {
  const next = skipWs(source, afterExpr, 1).i;
  const ch = source[next];
  return ch === ")" || ch === ",";
}

function resolveCallName(relPath, source, call) {
  const i = skipWs(source, call.argAt, call.line).i;
  const literal = readStringLiteral(source, i);
  if (literal !== null) {
    if (literal.length === 0) return null;
    const end = i + literal.length + 2;
    return firstArgEnd(source, end) ? literal : null;
  }
  if (relPath !== OVERPASS_L2_SECRETS_REL) return null;
  const prop = readKProp(source, i);
  if (prop === null) return null;
  const name = OVERPASS_L2_ENV_KEYS[prop];
  if (typeof name !== "string" || name.length === 0) return null;
  const end = i + 2 + prop.length;
  return firstArgEnd(source, end) ? name : null;
}

function fail(lines) {
  for (const line of lines) console.error(line);
  process.exit(1);
}

function main() {
  let dotenvText;
  try {
    dotenvText = readFileSync(DOTENV_PATH, "utf8");
  } catch {
    fail(["failed to read functions/.env.jet-lag-map-companion"]);
  }

  const keys = parseDotenvKeys(dotenvText);
  const files = [];
  listMjsFiles(FUNCTIONS_DIR, files);
  files.sort();

  const unresolved = [];
  const names = new Set();
  let callCount = 0;
  for (const file of files) {
    const source = readFileSync(file, "utf8");
    const relPath = toRepoPath(file);
    for (const call of findDefineStringCalls(source)) {
      callCount += 1;
      const name = resolveCallName(relPath, source, call);
      if (name === null) unresolved.push(`${relPath}:${call.line}`);
      else names.add(name);
    }
  }

  if (unresolved.length > 0) {
    unresolved.sort();
    fail(unresolved.map((site) => `unresolved defineString( at ${site}`));
  }

  const missing = [...names].filter((name) => !keys.has(name)).sort();
  if (missing.length > 0) {
    fail(missing.map((name) => `missing dotenv key ${name}`));
  }

  console.log(`ok: ${callCount} defineString calls`);
}

main();
