const LINE_RE = new RegExp(
  "^" +
    "\\s*" +
    "(?:export)?" +
    "\\s*" +
    "([\\w./]+)" +
    "\\s*=[\\f\\t\\v]*" +
    "(" +
    "\\s*'(?:\\\\'|[^'])*'|" +
    '\\s*"(?:\\\\"|[^"])*"|' +
    "[^#\\r\\n]*" +
    ")?" +
    "\\s*" +
    "(?:#[^\\n]*)?" +
    "$",
  "gms",
);

const ESCAPE_SEQUENCES_TO_CHARACTERS = {
  "\\n": "\n",
  "\\r": "\r",
  "\\t": "\t",
  "\\v": "\v",
  "\\\\": "\\",
  "\\'": "'",
  '\\"': '"',
};
const ALL_ESCAPE_SEQUENCES_RE = /\\[nrtv\\'"]/g;

const CHARACTERS_TO_ESCAPE_SEQUENCES = {
  "\n": "\\n",
  "\r": "\\r",
  "\t": "\\t",
  "\v": "\\v",
  "\\": "\\\\",
  "'": "\\'",
  '"': '\\"',
};
const ALL_ESCAPABLE_CHARACTERS_RE = /[\n\r\t\v\\'"]/g;
const QUOTE_IF_RE = /[\s#=]/;

export function trimPulledValue(value) {
  return value.replace(/\r?\n$/, "");
}

export function parse(data) {
  const envs = {};
  const errors = [];
  const text = data.replace(/\r\n?/g, "\n");
  LINE_RE.lastIndex = 0;
  let match = LINE_RE.exec(text);
  while (match) {
    let [, key, value] = match;
    value = (value || "").trim();
    const quotesMatch = /^(["'])(.*)\1$/ms.exec(value);
    if (quotesMatch) {
      value = quotesMatch[2];
      if (quotesMatch[1] === '"') {
        value = value.replace(
          ALL_ESCAPE_SEQUENCES_RE,
          (sequence) => ESCAPE_SEQUENCES_TO_CHARACTERS[sequence],
        );
      }
    }
    envs[key] = value;
    match = LINE_RE.exec(text);
  }
  LINE_RE.lastIndex = 0;
  const nonmatches = text.replace(LINE_RE, "");
  for (const rawLine of nonmatches.split(/[\r\n]+/)) {
    const line = rawLine.trim();
    if (line.startsWith("#") || line.length === 0) continue;
    errors.push(line);
  }
  if (errors.length > 0) {
    throw new Error(`invalid dotenv (${errors.length} lines)`);
  }
  return envs;
}

export function serialize(envs) {
  const lines = [];
  for (const key of Object.keys(envs).sort()) {
    lines.push(formatLine(key, envs[key]));
  }
  return lines.join("");
}

function formatLine(key, value) {
  const escaped = value.replace(
    ALL_ESCAPABLE_CHARACTERS_RE,
    (character) => CHARACTERS_TO_ESCAPE_SEQUENCES[character],
  );
  if (escaped !== value || QUOTE_IF_RE.test(value)) {
    return `${key}="${escaped}"\n`;
  }
  return `${key}=${escaped}\n`;
}
