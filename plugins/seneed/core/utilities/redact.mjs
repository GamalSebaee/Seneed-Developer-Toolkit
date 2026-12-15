// Secret detection and redaction. Used for review findings (evidence must never
// echo a secret), API outputs and execution logs.

export const SECRET_PATTERNS = [
  { id: 'aws-access-key', re: /\b(AKIA|ASIA)[0-9A-Z]{16}\b/g },
  { id: 'github-token', re: /\b(ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{36,}\b/g },
  { id: 'github-fine-grained', re: /\bgithub_pat_[A-Za-z0-9_]{60,}\b/g },
  { id: 'google-api-key', re: /\bAIza[0-9A-Za-z\-_]{35}\b/g },
  { id: 'slack-token', re: /\bxox[abposr]-[A-Za-z0-9-]{10,}\b/g },
  { id: 'stripe-secret', re: /\b(sk|rk)_live_[0-9a-zA-Z]{20,}\b/g },
  { id: 'private-key', re: /-----BEGIN (?:RSA |EC |DSA |OPENSSH |PGP )?PRIVATE KEY(?: BLOCK)?-----/g },
  { id: 'jwt', re: /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g },
  { id: 'bearer-token', re: /\b[Bb]earer\s+[A-Za-z0-9\-._~+/]{20,}=*/g },
  {
    id: 'assigned-secret',
    // password = "...", apiKey: '...', client_secret => "..."
    re: /\b(pass(?:word|wd)?|secret|api[_-]?key|apikey|access[_-]?token|auth[_-]?token|client[_-]?secret|private[_-]?key)\b(\s*[:=]>?\s*|\s*=>\s*)(['"])([^'"\s]{6,})\3/gi,
    valueGroup: 4,
  },
];

const PLACEHOLDER = /^(\$\{.*\}|\{\{.*\}\}|<.*>|x+|\*+|changeme|your[_-].*|example.*|dummy.*|test.*|placeholder.*|null|none|todo)$/i;

/**
 * In a label such as `"Password:"),x?h("code")`, the quote after the colon ends the label, so what follows
 * is code, not a value. Both signs are required: only words between the previous same quote and the key,
 * and a "value" that starts like code. `user="a" password="s3cret1"` is still a secret.
 */
function isLabel(text, index, quote, value) {
  return /^[),;+\]}]/.test(value) && new RegExp(`${quote}[\\w \\-]*$`).test(text.slice(Math.max(0, index - 60), index));
}

/** Yields { id, start, end } of each secret value, skipping placeholders and labels. */
function* secretSpans(text, p) {
  p.re.lastIndex = 0;
  let m;
  while ((m = p.re.exec(text)) !== null) {
    if (!p.valueGroup) {
      yield { id: p.id, index: m.index, start: m.index, end: m.index + m[0].length };
      continue;
    }
    const value = m[p.valueGroup];
    const end = m.index + m[0].length - 1; // before the closing quote
    const start = end - value.length;
    if (isLabel(text, m.index, m[3], value)) p.re.lastIndex = start; // a real secret may follow in the same code
    else if (!PLACEHOLDER.test(value)) yield { id: p.id, index: m.index, start, end };
  }
}

/** Finds likely secrets in text. Returns [{ id, line, column }] without the secret value. */
export function findSecrets(text) {
  const results = [];
  String(text).split(/\r?\n/).forEach((line, idx) => {
    for (const p of SECRET_PATTERNS) for (const s of secretSpans(line, p)) results.push({ id: s.id, line: idx + 1, column: s.index + 1 });
  });
  return results;
}

/** Replaces secret values with "[REDACTED]". */
export function redact(text) {
  let out = String(text);
  for (const p of SECRET_PATTERNS) {
    let next = '';
    let from = 0;
    for (const s of secretSpans(out, p)) {
      next += out.slice(from, s.start) + '[REDACTED]';
      from = s.end;
    }
    out = next + out.slice(from);
  }
  return out;
}

export const SENSITIVE_FILE_GLOBS = [
  '**/.env',
  '**/.env.*',
  '**/*.jks',
  '**/*.keystore',
  '**/*.p12',
  '**/*.pfx',
  '**/*.pem',
  '**/*.key',
  '**/*.mobileprovision',
  '**/key.properties',
  '**/local.properties',
  '**/secrets.*',
  '**/credentials*.json',
  '**/service-account*.json',
];
