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

/** Finds likely secrets in text. Returns [{ id, line, column }] without the secret value. */
export function findSecrets(text) {
  const results = [];
  const lines = String(text).split(/\r?\n/);
  lines.forEach((line, idx) => {
    for (const p of SECRET_PATTERNS) {
      p.re.lastIndex = 0;
      let m;
      while ((m = p.re.exec(line)) !== null) {
        const value = p.valueGroup ? m[p.valueGroup] : m[0];
        if (p.valueGroup && PLACEHOLDER.test(value)) continue;
        results.push({ id: p.id, line: idx + 1, column: m.index + 1 });
      }
    }
  });
  return results;
}

/** Replaces secret values with "[REDACTED]". */
export function redact(text) {
  let out = String(text);
  for (const p of SECRET_PATTERNS) {
    p.re.lastIndex = 0;
    out = out.replace(p.re, (...m) => {
      if (p.valueGroup) {
        const value = m[p.valueGroup];
        if (PLACEHOLDER.test(value)) return m[0];
        return m[0].replace(value, '[REDACTED]');
      }
      return '[REDACTED]';
    });
  }
  return out;
}

/** Files that must never be read into reports or sent as AI context unless explicitly allowed. */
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
