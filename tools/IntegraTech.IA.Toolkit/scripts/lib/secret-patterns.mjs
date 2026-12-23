export function scanText(text) {
  const rules = {
    github_token: /\b(?:gh[pousr]_[a-zA-Z0-9]{30,}|github_pat_[a-zA-Z0-9_]{40,})\b/,
    aws_access_key: /\bAKIA[A-Z0-9]{16}\b/,
    private_key: /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/,
    bearer_token: /\bBearer\s+[a-zA-Z0-9._~-]{24,}/,
    credential_url: /(?<![a-z0-9+.-])[a-z][a-z0-9+.-]*:\/\/[^\s/@:]+:[^\s/@]+@/i
  };
  return Object.entries(rules).filter(([, pattern]) => pattern.test(text)).map(([name]) => name);
}
