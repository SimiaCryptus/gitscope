/**
 * Detect Monaco editor language ID from a file path (and optional file content for shebangs).
 */
const EXTENSION_TO_LANGUAGE: Record<string, string> = {
  // JavaScript / TypeScript
  js: "javascript",
  jsx: "javascript",
  mjs: "javascript",
  cjs: "javascript",
  ts: "typescript",
  tsx: "typescript",
  mts: "typescript",
  cts: "typescript",

  // Data & Config
  json: "json",
  jsonc: "json",
  json5: "json",
  geojson: "json",
  webmanifest: "json",
  yaml: "yaml",
  yml: "yaml",
  toml: "ini",
  ini: "ini",
  cfg: "ini",
  conf: "ini",
  properties: "ini",
  env: "ini",

  // Shell & Scripts
  sh: "shell",
  bash: "shell",
  zsh: "shell",
  ksh: "shell",
  ash: "shell",
  dash: "shell",
  command: "shell",
  ps1: "powershell",
  psm1: "powershell",
  psd1: "powershell",
  bat: "bat",
  cmd: "bat",

  // Web
  css: "css",
  scss: "scss",
  less: "less",
  html: "html",
  htm: "html",
  xhtml: "html",
  xml: "xml",
  svg: "xml",
  plist: "xml",
  xsd: "xml",
  xsl: "xml",
  md: "markdown",
  markdown: "markdown",
  mdown: "markdown",
  mdx: "mdx",

  // Systems & Backend
  py: "python",
  pyi: "python",
  pyw: "python",
  rs: "rust",
  go: "go",
  java: "java",
  kt: "kotlin",
  kts: "kotlin",
  c: "cpp",
  h: "cpp",
  cc: "cpp",
  cpp: "cpp",
  cxx: "cpp",
  hpp: "cpp",
  hh: "cpp",
  hxx: "cpp",
  cs: "csharp",
  rb: "ruby",
  rake: "ruby",
  gemspec: "ruby",
  php: "php",
  sql: "sql",
  swift: "swift",
  scala: "scala",
  sc: "scala",
  dart: "dart",
  lua: "lua",
  pl: "perl",
  pm: "perl",
  r: "r",

  // Infra / Schema
  dockerfile: "dockerfile",
  tf: "hcl",
  tfvars: "hcl",
  hcl: "hcl",
  graphql: "graphql",
  gql: "graphql",
  proto: "protobuf",
};

const BASENAME_TO_LANGUAGE: Record<string, string> = {
  dockerfile: "dockerfile",
  containerfile: "dockerfile",
  makefile: "shell",
  gnumakefile: "shell",
  justfile: "shell",
  vagrantfile: "ruby",
  gemfile: "ruby",
  rakefile: "ruby",
  podfile: "ruby",
  brewfile: "ruby",
  ".bashrc": "shell",
  ".bash_profile": "shell",
  ".bash_logout": "shell",
  ".zshrc": "shell",
  ".zprofile": "shell",
  ".profile": "shell",
  ".env": "ini",
  ".editorconfig": "ini",
  ".gitconfig": "ini",
  ".gitmodules": "ini",
  ".npmrc": "ini",
  ".yarnrc": "yaml",
  ".prettierrc": "json",
  ".eslintrc": "json",
  ".babelrc": "json",
  ".swcrc": "json",
  ".jshintrc": "json",
  "tsconfig.json": "json",
  "jsconfig.json": "json",
  "package.json": "json",
  "cargo.toml": "ini",
  "cargo.lock": "ini",
};

const GIT_HOOK_NAMES = new Set([
  "applypatch-msg",
  "pre-applypatch",
  "post-applypatch",
  "pre-commit",
  "pre-merge-commit",
  "prepare-commit-msg",
  "commit-msg",
  "post-commit",
  "pre-rebase",
  "post-checkout",
  "post-merge",
  "pre-push",
  "pre-receive",
  "update",
  "proc-receive",
  "post-receive",
  "post-update",
  "reference-transaction",
  "push-to-checkout",
  "pre-auto-gc",
  "post-rewrite",
  "sendemail-validate",
  "fsmonitor-watchman",
  "p4-changelist",
  "p4-prepare-changelist",
  "p4-post-changelist",
  "p4-pre-submit",
  "post-index-change",
]);

function detectFromShebang(content?: string): string | null {
  if (!content) return null;
  const firstLine = content.split(/\r?\n/, 1)[0]?.trim() || "";
  if (!firstLine.startsWith("#!")) return null;
  const lower = firstLine.toLowerCase();
  if (
    /\b(sh|bash|zsh|ksh|dash|ash)\b/.test(lower) ||
    lower.endsWith("/sh") ||
    lower.endsWith("/bash")
  ) {
    return "shell";
  }
  if (/\bpython\d*(\.\d+)?\b/.test(lower)) return "python";
  if (/\b(node|nodejs|deno|bun)\b/.test(lower)) return "javascript";
  if (/\b(tsx|ts-node)\b/.test(lower)) return "typescript";
  if (/\bruby\b/.test(lower)) return "ruby";
  if (/\bperl\b/.test(lower)) return "perl";
  if (/\bphp\b/.test(lower)) return "php";
  if (/\b(pwsh|powershell)\b/.test(lower)) return "powershell";
  return null;
}

export function detectLanguage(path: string, content?: string): string {
  const normalized = (path || "").trim().replace(/\\/g, "/");
  const basename = normalized.split("/").pop() || "";
  const lowerBase = basename.toLowerCase();

  if (lowerBase) {
    if (BASENAME_TO_LANGUAGE[lowerBase]) {
      return BASENAME_TO_LANGUAGE[lowerBase];
    }
    if (lowerBase.startsWith("dockerfile.") || lowerBase.endsWith(".dockerfile")) {
      return "dockerfile";
    }
    if (lowerBase.startsWith(".env.")) {
      return "ini";
    }
    if (lowerBase.endsWith(".sample")) {
      const stripped = lowerBase.slice(0, -".sample".length);
      if (GIT_HOOK_NAMES.has(stripped)) {
        return detectFromShebang(content) || "shell";
      }
    }
    const dotIdx = lowerBase.lastIndexOf(".");
    if (dotIdx > 0 && dotIdx < lowerBase.length - 1) {
      const ext = lowerBase.slice(dotIdx + 1);
      if (EXTENSION_TO_LANGUAGE[ext]) {
        return EXTENSION_TO_LANGUAGE[ext];
      }
    }
  }

  const fromShebang = detectFromShebang(content);
  if (fromShebang) return fromShebang;

  if (lowerBase && GIT_HOOK_NAMES.has(lowerBase)) {
    return "shell";
  }

  return "plaintext";
}
