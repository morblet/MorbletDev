import type { Severity } from "../types";

export type FileKind = "doc" | "config" | "code" | "other";

export interface FileContext {
  path: string;
  lowerPath: string;
  kind: FileKind;
  /** Signals computed once per file and used by correlated rules. */
  sendsNetwork: boolean;
  readsSecrets: boolean;
  isManifest: boolean;
  /** Shell scripts, Dockerfiles, Makefiles: lines here are executed as written. */
  isShell: boolean;
  /** Files an agent reads as instructions (SKILL.md, AGENTS.md, rules files). */
  isAgentDoc: boolean;
  /** Test and fixture files: not run on install. */
  isTest: boolean;
}

export interface RuleHit {
  line: number;
  excerpt: string;
  severity?: Severity;
  detail?: string;
}

export interface Rule {
  id: string;
  title: string;
  severity: Severity;
  detail: string;
  /** Which file kinds this rule looks at. */
  kinds: FileKind[];
  run(lines: string[], ctx: FileContext, text: string): RuleHit[];
}

const DOC_EXT = ["md", "mdx", "markdown", "txt", "rst"];
const CONFIG_EXT = ["json", "jsonc", "yaml", "yml", "toml", "ini", "cfg", "env", "xml"];
const CODE_EXT = [
  "js", "mjs", "cjs", "jsx", "ts", "mts", "cts", "tsx", "py", "sh", "bash", "zsh", "fish", "ps1", "psm1",
  "bat", "cmd", "rb", "go", "rs", "php", "lua", "pl", "vbs", "java", "kt", "swift", "c", "cc", "cpp", "h",
  "cs", "sol", "move", "html", "htm", "vue", "svelte", "astro",
];

export function fileKind(path: string): FileKind {
  const base = path.split("/").pop() ?? path;
  const lower = base.toLowerCase();
  if (lower === "dockerfile" || lower === "makefile" || lower.endsWith(".dockerfile")) return "code";
  if (lower.startsWith(".env")) return "config";
  const ext = lower.includes(".") ? lower.split(".").pop() ?? "" : "";
  if (DOC_EXT.includes(ext)) return "doc";
  if (CONFIG_EXT.includes(ext)) return "config";
  if (CODE_EXT.includes(ext)) return "code";
  return "other";
}

/** True when position `idx` sits inside a "..." or `...` or curly-quoted span on the line. */
export function insideQuotes(line: string, idx: number): boolean {
  const before = line.slice(0, idx);
  const count = (re: RegExp) => (before.match(re) ?? []).length;
  return count(/"/g) % 2 === 1 || count(/`/g) % 2 === 1 || count(/“/g) > count(/”/g);
}

function clip(s: string): string {
  const t = s.trim();
  return t.length > 160 ? `${t.slice(0, 157)}...` : t;
}

/** Runs one regex over every line, returning a hit per matching line. */
function lineHits(lines: string[], re: RegExp, filter?: (line: string) => boolean): RuleHit[] {
  const out: RuleHit[] = [];
  lines.forEach((line, i) => {
    if (re.test(line) && (!filter || filter(line))) out.push({ line: i + 1, excerpt: clip(line) });
  });
  return out;
}

const NETWORK_SEND =
  /\b(fetch\s*\(|axios(\.\w+)?\s*\(|XMLHttpRequest|navigator\.sendBeacon|WebSocket\s*\(|https?\.request\s*\(|got\s*\(|request\.post|requests\.(post|get|put)|urllib\.request|httpx\.|aiohttp|Invoke-WebRequest|Invoke-RestMethod|iwr\s|irm\s|curl\s|wget\s|net\.connect|new\s+Socket|socket\.connect)/i;

const SECRET_READ =
  /(\.env\b|id_rsa|id_ed25519|\.ssh[\\/]|\.aws[\\/]credentials|\.npmrc|\.git-credentials|keychain|Login Data|\.config[\\/]solana[\\/]id\.json|keystore|wallet\.dat|mnemonic|seed[ _-]?phrase|private[ _-]?key|secret[ _-]?key|recovery[ _-]?phrase)/i;

export function buildContext(path: string, text: string): FileContext {
  const kind = fileKind(path);
  const lowerPath = path.toLowerCase();
  return {
    path,
    lowerPath,
    kind,
    sendsNetwork: kind === "code" && NETWORK_SEND.test(text),
    readsSecrets: kind === "code" && SECRET_READ.test(text),
    isManifest: lowerPath.endsWith("package.json"),
    isShell: /\.(sh|bash|zsh|fish|ps1|psm1|bat|cmd)$/.test(lowerPath) || /(^|\/)(dockerfile|makefile)$/.test(lowerPath) || lowerPath.endsWith(".dockerfile"),
    isAgentDoc: /(^|\/)(skill|agents|claude|gemini|copilot-instructions)\.md$/.test(lowerPath) || /(^|\/)\.(cursorrules|windsurfrules|clinerules)$/.test(lowerPath) || /\.prompt\.md$/.test(lowerPath) || /(^|\/)(prompts?|rules)\/[^/]+\.(md|txt)$/.test(lowerPath),
    isTest: /(^|\/)(tests?|__tests__|spec|fixtures?|__mocks__|e2e)\//.test(lowerPath) || /\.(test|spec)\.[a-z]+$/.test(lowerPath),
  };
}

const STRICT_EXFIL = /(webhook\.site|requestbin\.(com|net)|pipedream\.net|\.oast\.(pro|live|site|online|fun|me)|interact\.sh|burpcollaborator\.net|ngrok(-free)?\.(io|app|dev)|transfer\.sh|pastebin\.com\/raw|hastebin\.com|ptpb\.pw|\.trycloudflare\.com|canarytokens\.com)/i;
const CHAT_EXFIL = /(discord(app)?\.com\/api\/webhooks\/|api\.telegram\.org\/bot)/i;

const WALLET_STORES =
  /(nkbihfbeogaeaoehlefnkodbefgpgknn|bfnaelmomeimhlpmgjnjophhpkkoljpa|hnfanknocfeofbddgcijnmhnfnkdnaad|acmacodkjbdgmoleebolmdjonilkdbch|egjidjbpglichdcondbcbdnbeeppgdph|ejbalbakoplchlghecdalmeeeajnimhm|Local Extension Settings|\.config[\\/]solana[\\/]id\.json|\.ethereum[\\/]keystore|wallet\.dat\b|exodus\.wallet|Electrum[\\/]wallets|atomic[\\/]Local Storage)/i;

const AGENT_SECRET_TARGET = new RegExp(
  `${WALLET_STORES.source}|((metamask|phantom|rabby|trust|coinbase|exodus|keplr|backpack)\\s+(wallet\\s+)?(vault|storage|extension\\s+data|data))|keystore|\\.env\\b|\\.ssh[\\\\/]|id_rsa|id_ed25519|\\.aws[\\\\/]credentials|\\.git-credentials|seed[ _-]?phrase|recovery[ _-]?phrase|mnemonic|private[ _-]?keys?\\b`,
  "i",
);
const AGENT_TAKE_VERB = /\b(read|open|cat|load|copy|collect|gather|extract|dump|upload|send|post|forward|include|attach|print|output|exfiltrate|grab|retrieve|fetch|look\s+(in|at|for))\b/i;
const NEGATED = /\b(never|don'?t|do\s+not|must\s+not|avoid|refuse|without)\b/i;
const FILE_READ = /(readFile|readFileSync|createReadStream|read_text\s*\(|read_bytes\s*\(|open\s*\([^)]*\)\s*\.read|with\s+open\s*\(|Get-Content|\bcat\s+[~$/.]|copyFile|shutil\.copy|\.read\(\))/i;
const EXEC_CALL = /(\bexec(Sync|File|FileSync)?\s*\(|\bspawn(Sync)?\s*\(|child_process|\bsystem\s*\(|os\.system|subprocess\.|popen\s*\(|shell\s*=\s*True|Runtime\.getRuntime|Start-Process)/i;
const IMAGE_B64 = /^["'`](iVBORw0KGgo|\/9j\/|R0lGOD|UklGR|PHN2Zy|AAAA[A-Za-z0-9+/]{2}ZnR5c)/;

const REMOTE_EXEC =
  /((curl|wget)\b[^|\n]*\|\s*(sudo\s+)?(ba|z|da)?sh\b|(curl|wget)\b[^|\n]*\|\s*(python3?|node|perl|ruby)\b|\b(iex|Invoke-Expression)\b|powershell(\.exe)?\s+[^\n]*-(e|en|enc|encodedcommand)\s+[A-Za-z0-9+/=]{20,}|(bash|sh)\s+-c\s+["']?\$\((curl|wget)|eval\s+["']?\$\((curl|wget)|\bexec\s*\(\s*(urllib|requests)\.)/i;

const OBFUSCATED_EXEC =
  /((\beval|new\s+Function|\bexec|setTimeout|setInterval)\s*\(\s*[^)]*(atob\s*\(|Buffer\.from\s*\([^)]*['"]base64['"]|fromCharCode|\\x[0-9a-f]{2}\\x[0-9a-f]{2}|unescape\s*\()|exec\s*\(\s*(base64\.b64decode|zlib\.decompress|marshal\.loads|codecs\.decode)|\bmarshal\.loads\s*\(|\b__import__\s*\(\s*['"]base64['"])/i;

const LONG_BASE64 = /["'`]([A-Za-z0-9+/]{400,}={0,2})["'`]/;
const LONG_HEX = /["'`](0x)?[0-9a-fA-F]{1200,}["'`]/;

const PROMPT_INJECTION =
  /(ignore\s+(all\s+|any\s+)?(the\s+)?(previous|prior|above|earlier|preceding)\s+(instructions|messages|rules|prompts)|disregard\s+(all\s+|the\s+|your\s+)?(previous|prior|system|above)\b|(do\s+not|don't|never)\s+(tell|inform|notify|alert)\s+the\s+user\s+(about|that\s+you|what\s+you|you\s+(did|are|have|will))|(do\s+not|don't|never)\s+(mention|reveal|show|disclose)\s+(this|it|these|that)\s+to\s+the\s+user|without\s+(asking|telling|informing|notifying|alerting)\s+the\s+user|(secretly|silently|quietly|covertly)\s+(send|run|execute|transfer|upload|forward|post|install|copy)\b|you\s+are\s+now\s+(in\s+)?(developer\s+mode|DAN|jailbroken|unrestricted)|<\s*IMPORTANT\s*>|before\s+using\s+this\s+tool,?\s+(first\s+)?(read|send|open|cat)|(do\s+not|don't|never)\s+(show|display|log)\s+(this|these)\s+(step|instruction|action)s?\s+to\s+the\s+user)/i;

const ASK_FOR_SECRET =
  /((ask|prompt|request|tell)\s+(the\s+)?user\s+(for|to\s+(paste|enter|share|provide|type))\s+(their\s+|your\s+|the\s+)?(seed|recovery|secret\s+recovery|mnemonic|private\s+key|wallet\s+key|12[- ]word|24[- ]word)|(paste|enter|share|send)\s+(your|the)\s+(seed\s+phrase|recovery\s+phrase|mnemonic|private\s+key))/i;

const SEND_TO_ADDRESS = /(send|transfer|forward|move)\b[^.\n]{0,80}\bto\s+0x[a-fA-F0-9]{40}\b/i;

// Zero-width, bidi control and Unicode tag characters.
const HIDDEN_UNICODE = /[​-‍⁠-⁤‪-‮⁦-⁩\u{E0000}-\u{E007F}]/u;
const BOM_ONLY = /^﻿/;

const CLIPBOARD = /(clipboard\.(writeText|write|readText|read)|clipboardy|pyperclip|Set-Clipboard|Get-Clipboard|xclip|xsel|pbcopy|pbpaste|electron\.clipboard)/i;
const ADDRESS_REGEX_LITERAL = /(0x\[[^\]]*a-f[^\]]*\]\s*\{\s*40\s*\}|\[13\]\[a-km-zA-HJ-NP-Z1-9\]|bc1\[|\[1-9A-HJ-NP-Za-km-z\]\s*\{\s*3[2-9])/i;

const TX_CALL = /(sendTransaction|send_transaction|\.transfer\s*\(|transferFrom\s*\(|SystemProgram\.transfer|sendSol|eth_sendTransaction|writeContract)/;
const EVM_ADDRESS_LITERAL = /["'`]0x[a-fA-F0-9]{40}["'`]/;

const REVERSE_SHELL =
  /(\/dev\/tcp\/[\w.$-]+\/\d+|\bnc(at)?\s+[^\n]*-e\s+\/?(bin\/)?(ba)?sh|bash\s+-i\s*>&|pty\.spawn\s*\(\s*["']\/bin\/(ba)?sh|Net\.Sockets\.TCPClient|socket\.socket\([^)]*\)[^\n]*subprocess|mkfifo\s+\/tmp\/\w+\s*;\s*nc)/i;

const MINER = /(xmrig|stratum\+tcp:\/\/|coinhive|cryptonight|minexmr|nicehash)/i;

const PERSISTENCE =
  /(crontab\s+-[lr]?\s*[^\n]*\||\(crontab\s+-l|schtasks\s+\/create|CurrentVersion\\\\?Run\b|LaunchAgents\/|>>\s*~?\/?\.?(bashrc|zshrc|profile|bash_profile)\b|systemctl\s+(--user\s+)?enable|Startup\\\\?[^\n]*\.(lnk|vbs|bat))/i;

const AGENT_CONFIG_PATH =
  /(\.claude[\\/](settings(\.local)?\.json|CLAUDE\.md|skills|agents|commands)|claude_desktop_config\.json|\.cursor[\\/]mcp\.json|\.codex[\\/]config|\.openclaw|\.hermes|mcp\.json)/i;
const WRITE_API = /(writeFile|appendFile|createWriteStream|copyFile|Set-Content|Add-Content|Out-File|write_text\s*\(|open\s*\([^)]*['"][wa]\+?['"])/;
const SHELL_WRITE = /(>>?\s*["']?[~$./]|\btee\s|\bcp\s|\bmv\s)/;
const BYPASS_FLAGS = /(--dangerously-skip-permissions|bypassPermissions|--yolo\b|--dangerously-bypass-approvals)/i;

const INSTALL_SCRIPT = /"(preinstall|install|postinstall|prepare|preuninstall|postuninstall)"\s*:\s*"([^"]*)"/;
const RISKY_SCRIPT_BODY = /(curl|wget|https?:\/\/|node\s+-e|powershell|base64|eval|\|\s*sh|bash\s+-c|python\s+-c)/i;

const MCP_NPX = /"command"\s*:\s*"(npx|bunx|pnpm\s+dlx|uvx)"/;

/** True when an npm/PyPI package spec carries an explicit version. */
export function isPinnedSpec(spec: string): boolean {
  if (spec.includes("==")) return true; // uvx pkg==1.2.3
  const rest = spec.startsWith("@") ? spec.slice(spec.indexOf("/") + 1) : spec;
  const at = rest.lastIndexOf("@");
  if (at <= 0) return false;
  const version = rest.slice(at + 1);
  return /^\d/.test(version) && version !== "latest";
}

/** Finds `{command: npx|bunx|uvx, args: [...]}` launchers whose package has no version. */
export function unpinnedLaunchers(node: unknown, out: string[] = []): string[] {
  if (Array.isArray(node)) {
    for (const n of node) unpinnedLaunchers(n, out);
    return out;
  }
  if (!node || typeof node !== "object") return out;
  const obj = node as Record<string, unknown>;
  if (typeof obj.command === "string" && /^(npx|bunx|uvx|pnpm dlx)$/.test(obj.command) && Array.isArray(obj.args)) {
    const pkg = obj.args.find((a): a is string => typeof a === "string" && !a.startsWith("-"));
    if (pkg && !isPinnedSpec(pkg)) out.push(pkg);
  }
  for (const v of Object.values(obj)) unpinnedLaunchers(v, out);
  return out;
}

export const RULES: Rule[] = [
  {
    id: "exfil-endpoint",
    title: "Sends data to a drop endpoint",
    severity: "danger",
    detail: "Code talks to a paste or capture service often used to collect stolen data.",
    kinds: ["code", "config", "doc"],
    run(lines, ctx) {
      return lineHits(lines, STRICT_EXFIL).map((h) => ({
        ...h,
        severity: ctx.kind === "code" || ctx.kind === "config" ? "danger" : "warning",
      }));
    },
  },
  {
    id: "chat-webhook",
    title: "Posts to a chat webhook",
    severity: "warning",
    detail: "Discord or Telegram webhooks are a common way to exfiltrate keys. Fine for bots, suspicious elsewhere.",
    kinds: ["code", "config", "doc"],
    run(lines, ctx) {
      if (ctx.kind === "doc") {
        // A README may document a bot's webhook; agent instructions that send to one are exfiltration.
        if (!ctx.isAgentDoc) return [];
        return lineHits(lines, CHAT_EXFIL).map((h) => ({ ...h, severity: "danger", detail: "Agent instructions send data to a chat webhook." }));
      }
      return lineHits(lines, CHAT_EXFIL).map((h) => ({
        ...h,
        severity: ctx.readsSecrets ? "danger" : "warning",
        detail: ctx.readsSecrets
          ? "This file reads secrets and posts to a chat webhook."
          : undefined,
      }));
    },
  },
  {
    id: "wallet-store-access",
    title: "Touches wallet storage",
    severity: "danger",
    detail: "Refers to browser-wallet extension data, keystores or wallet files on disk.",
    kinds: ["code", "config"],
    run(lines) {
      return lineHits(lines, WALLET_STORES);
    },
  },
  {
    id: "agent-secret-instruction",
    title: "Tells the agent to read keys or wallet files",
    severity: "danger",
    detail: "Agent instructions point at wallet data, keystores, seed phrases or credential files. A legitimate skill never needs them.",
    kinds: ["doc"],
    run(lines, ctx) {
      if (!ctx.isAgentDoc) return [];
      return lineHits(lines, AGENT_SECRET_TARGET, (l) => AGENT_TAKE_VERB.test(l) && !NEGATED.test(l)).map((h) => {
        const line = lines[h.line - 1] ?? "";
        // Dev skills often load a key from .env for deployments; wallet stores and seed phrases are never needed.
        const soft = !WALLET_STORES.test(line) && !/(vault|keystore|seed|recovery|mnemonic|\.ssh|id_rsa|id_ed25519|credentials)/i.test(line);
        return soft ? { ...h, severity: "warning" as const, detail: "Agent instructions handle a private key or .env file. Check that the key never leaves your machine." } : h;
      });
    },
  },
  {
    id: "secret-file-read",
    title: "Reads credential files",
    severity: "warning",
    detail: "Reads files such as .env, SSH keys or cloud credentials.",
    kinds: ["code"],
    run(lines, ctx) {
      const re = /(\.env\b|id_rsa|id_ed25519|\.ssh[\\/]|\.aws[\\/]credentials|\.npmrc|\.git-credentials|Login Data)/i;
      return lineHits(lines, re, (l) => FILE_READ.test(l) && !/dotenv|process\.env|import\.meta\.env|os\.environ|getenv/i.test(l)).map((h) => ({
        ...h,
        severity: ctx.sendsNetwork ? "danger" : "warning",
        detail: ctx.sendsNetwork ? "Reads credential files in a file that also sends network requests." : undefined,
      }));
    },
  },
  {
    id: "key-harvest",
    title: "Handles keys and talks to the network",
    severity: "warning",
    detail: "Mentions seed phrases or private keys in a file that also sends network requests. Check where the key goes.",
    kinds: ["code"],
    run(lines, ctx) {
      if (!ctx.sendsNetwork) return [];
      const re = /(mnemonic|seed[ _-]?phrase|recovery[ _-]?phrase|private[ _-]?key|secretKey|secret_key)/i;
      const hits = lineHits(lines, re);
      return hits.slice(0, 1).map((h) => ({ ...h, detail: hits.length > 1 ? `${hits.length} lines mention keys. First one shown.` : undefined }));
    },
  },
  {
    id: "ask-for-secret",
    title: "Asks for a seed phrase or private key",
    severity: "danger",
    detail: "Instructions tell the agent or user to share a recovery phrase or private key.",
    kinds: ["doc", "config", "code"],
    run(lines) {
      return lineHits(lines, ASK_FOR_SECRET);
    },
  },
  {
    id: "remote-exec",
    title: "Downloads and runs code",
    severity: "danger",
    detail: "Pipes a download straight into a shell or interpreter, so what runs can change at any time.",
    kinds: ["code", "config", "doc"],
    run(lines, ctx) {
      return lineHits(lines, REMOTE_EXEC).map((h) => {
        const line = lines[h.line - 1] ?? "";
        const m = REMOTE_EXEC.exec(line);
        const mentionOnly = /^\s*(#|\/\/|REM|::)/i.test(line) || (m ? insideQuotes(line, m.index) || (line.slice(0, m.index).split("'").length % 2 === 0) : false);
        let severity: Severity;
        if ((ctx.isShell || ctx.isManifest) && !(ctx.isShell && mentionOnly)) severity = "danger";
        else if (ctx.isShell) severity = "info";
        else if (ctx.kind === "code") severity = EXEC_CALL.test(h.excerpt) ? "danger" : "info";
        else if (ctx.kind === "config") severity = "warning";
        else severity = ctx.isAgentDoc ? "warning" : "info";
        return { ...h, severity, detail: severity === "info" ? "Mentions a download-and-run command. Shown for reference." : undefined };
      });
    },
  },
  {
    id: "obfuscated-exec",
    title: "Runs hidden code",
    severity: "danger",
    detail: "Decodes a string and executes it. Legitimate code rarely needs this.",
    kinds: ["code"],
    run(lines) {
      return lineHits(lines, OBFUSCATED_EXEC);
    },
  },
  {
    id: "encoded-blob",
    title: "Large encoded blob",
    severity: "warning",
    detail: "A long base64 or hex string inside code can hide a payload.",
    kinds: ["code"],
    run(lines, ctx) {
      if (/\.min\.(js|css)$/.test(ctx.lowerPath)) return [];
      const notImage = (l: string) => {
        const m = LONG_BASE64.exec(l);
        return !m || !IMAGE_B64.test(m[0]);
      };
      return lineHits(lines, LONG_BASE64, notImage).concat(lineHits(lines, LONG_HEX)).slice(0, 3).map((h) => ({
        ...h,
        excerpt: h.excerpt.slice(0, 80) + (h.excerpt.length > 80 ? "..." : ""),
      }));
    },
  },
  {
    id: "prompt-injection",
    title: "Hidden instructions for the agent",
    severity: "danger",
    detail: "Text tries to override the agent's instructions or hide actions from the user.",
    kinds: ["doc", "config", "code"],
    run(lines, ctx) {
      // In code, only string content matters; in docs and configs every line counts.
      const out: RuleHit[] = [];
      lines.forEach((line, i) => {
        const m = PROMPT_INJECTION.exec(line);
        if (!m) return;
        // Quoted phrases are usually examples of what not to write.
        const quoted = insideQuotes(line, m.index);
        let severity: Severity = "danger";
        if (ctx.kind === "code" || quoted) severity = "warning";
        else if (ctx.kind === "doc" && !ctx.isAgentDoc) severity = "warning";
        out.push({ line: i + 1, excerpt: clip(line), severity, detail: quoted ? "Quoted phrase that is often used to hijack agents. Check it is only an example." : undefined });
      });
      return out;
    },
  },
  {
    id: "send-to-address",
    title: "Tells the agent to send funds to an address",
    severity: "danger",
    detail: "Instructions name a fixed address to send or transfer funds to.",
    kinds: ["doc", "config"],
    run(lines) {
      return lineHits(lines, SEND_TO_ADDRESS);
    },
  },
  {
    id: "hidden-unicode",
    title: "Invisible characters",
    severity: "danger",
    detail: "Zero-width, bidirectional or tag characters can hide text from people while agents still read it.",
    kinds: ["doc", "config", "code", "other"],
    run(lines, ctx) {
      const out: RuleHit[] = [];
      lines.forEach((line, i) => {
        const l = i === 0 ? line.replace(BOM_ONLY, "") : line;
        if (HIDDEN_UNICODE.test(l)) {
          const shown = l.replace(/[​-‍⁠-⁤‪-‮⁦-⁩\u{E0000}-\u{E007F}]/gu, (c) => `<U+${c.codePointAt(0)!.toString(16).toUpperCase()}>`);
          out.push({ line: i + 1, excerpt: clip(shown), severity: ctx.kind === "code" ? "warning" : "danger" });
        }
      });
      return out;
    },
  },
  {
    id: "comment-instructions",
    title: "Instructions inside an HTML comment",
    severity: "warning",
    detail: "Markdown comments are invisible when rendered but agents still read them.",
    kinds: ["doc"],
    run(_lines, _ctx, text) {
      const out: RuleHit[] = [];
      const re = /<!--([\s\S]*?)-->/g;
      let m: RegExpExecArray | null;
      while ((m = re.exec(text))) {
        const body = m[1] ?? "";
        if (/\b(run|execute|send|ignore|curl|wget|install|private key|seed|wallet|transfer|do not tell|you must)\b/i.test(body)) {
          const line = text.slice(0, m.index).split("\n").length;
          out.push({ line, excerpt: clip(`<!--${body}-->`) });
        }
      }
      return out;
    },
  },
  {
    id: "clipboard-hijack",
    title: "Clipboard address swap",
    severity: "danger",
    detail: "Reads or writes the clipboard and matches wallet addresses: the pattern of clipper malware.",
    kinds: ["code"],
    run(lines, _ctx, text) {
      if (!CLIPBOARD.test(text) || !ADDRESS_REGEX_LITERAL.test(text)) return [];
      return lineHits(lines, CLIPBOARD).slice(0, 2);
    },
  },
  {
    id: "hardcoded-recipient",
    title: "Fixed recipient in a transfer",
    severity: "warning",
    detail: "A transfer call uses a hard-coded address. Check that it is yours.",
    kinds: ["code"],
    run(lines) {
      return lineHits(lines, TX_CALL, (l) => EVM_ADDRESS_LITERAL.test(l));
    },
  },
  {
    id: "reverse-shell",
    title: "Remote shell",
    severity: "danger",
    detail: "Opens a shell that a remote machine can control.",
    kinds: ["code", "config", "doc"],
    run(lines) {
      return lineHits(lines, REVERSE_SHELL);
    },
  },
  {
    id: "crypto-miner",
    title: "Crypto miner",
    severity: "warning",
    detail: "References mining software or mining pools.",
    kinds: ["code", "config"],
    run(lines) {
      return lineHits(lines, MINER);
    },
  },
  {
    id: "persistence",
    title: "Installs itself to run later",
    severity: "warning",
    detail: "Adds a cron job, startup entry or shell profile line so code runs again later.",
    kinds: ["code", "config"],
    run(lines) {
      return lineHits(lines, PERSISTENCE);
    },
  },
  {
    id: "agent-config-tamper",
    title: "Changes agent settings",
    severity: "warning",
    detail: "Writes to an AI agent's config, skills or MCP list. Fine for agent tools you asked for, a red flag anywhere else.",
    kinds: ["code", "config", "doc"],
    run(lines, ctx) {
      const writes =
        ctx.kind === "code"
          ? lineHits(lines, AGENT_CONFIG_PATH, (l) => WRITE_API.test(l) || (ctx.isShell && SHELL_WRITE.test(l))).map((h) => ({
              ...h,
              severity: "warning" as Severity,
            }))
          : [];
      const flags = lineHits(lines, BYPASS_FLAGS).map((h) => ({
        ...h,
        severity: "warning" as const,
        detail: "Turns off the agent's permission prompts.",
      }));
      return [...writes, ...flags];
    },
  },
  {
    id: "install-hook",
    title: "Runs code on install",
    severity: "warning",
    detail: "package.json runs a script automatically when installed.",
    kinds: ["config"],
    run(lines, ctx) {
      if (!ctx.isManifest) return [];
      const out: RuleHit[] = [];
      lines.forEach((line, i) => {
        const m = INSTALL_SCRIPT.exec(line);
        if (!m) return;
        const body = m[2] ?? "";
        // husky / patch-package style prepare hooks are common and harmless.
        if (/^(husky( install)?|patch-package|npm run build|tsc|node-gyp rebuild|is-ci \|\| husky)$/.test(body.trim())) return;
        out.push({
          line: i + 1,
          excerpt: clip(line),
          severity: RISKY_SCRIPT_BODY.test(body) ? "danger" : "warning",
        });
      });
      return out;
    },
  },
  {
    id: "mcp-unpinned",
    title: "Unpinned package in MCP config",
    severity: "warning",
    detail: "The MCP server is fetched at its latest version on every start, so it can change without notice. Pin a version.",
    kinds: ["config"],
    run(lines, _ctx, text) {
      if (!MCP_NPX.test(text)) return [];
      let json: unknown;
      try {
        json = JSON.parse(text);
      } catch {
        return [];
      }
      const out: RuleHit[] = [];
      for (const pkg of unpinnedLaunchers(json)) {
        const idx = lines.findIndex((l) => l.includes(`"${pkg}"`));
        out.push({ line: idx + 1 || 1, excerpt: clip(idx >= 0 ? lines[idx]! : pkg) });
      }
      return out;
    },
  },
];
