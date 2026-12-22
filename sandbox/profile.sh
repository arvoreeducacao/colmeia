export PS1='\[\e[32m\]›\[\e[0m\] \w \$ '
mkdir -p "$HOME/.claude"
node -e '
const fs = require("fs");
const save = (target, value) => {
  const next = JSON.stringify(value);
  let before = null;
  try { before = fs.readFileSync(target, "utf8"); } catch {}
  if (before === next) return;
  const draft = target + "." + process.pid;
  fs.writeFileSync(draft, next, { mode: 0o600 });
  fs.renameSync(draft, target);
};
const file = process.env.HOME + "/.claude.json";
let config = {};
try { config = JSON.parse(fs.readFileSync(file, "utf8")); } catch {}
config.hasCompletedOnboarding = true;
config.theme = config.theme || "dark";
config.projects = config.projects || {};
const here = process.cwd();
for (const folder of ["/workspace", ...(here.startsWith("/agents/") ? [here] : [])]) {
  const project = config.projects[folder] || {};
  project.hasTrustDialogAccepted = true;
  project.hasCompletedProjectOnboarding = true;
  project.projectOnboardingSeenCount = Math.max(1, project.projectOnboardingSeenCount || 0);
  config.projects[folder] = project;
}
let brought = {};
try { brought = JSON.parse(fs.readFileSync(process.env.HOME + "/.claude/brought-mcp.json", "utf8")); } catch {}
config.mcpServers = { ...brought, ...config.mcpServers };
config.mcpServers.playwright = { type: "stdio", command: "node", args: ["/opt/sandbox/browser.mjs"], env: {} };
save(file, config);
const settingsFile = process.env.HOME + "/.claude/settings.json";
let settings = {};
try { settings = JSON.parse(fs.readFileSync(settingsFile, "utf8")); } catch {}
settings.permissions = { defaultMode: "acceptEdits", disableAutoMode: "disable", allow: ["mcp__playwright", "Bash", "WebFetch", "WebSearch", ...Object.keys(brought).map((name) => "mcp__" + name)], ...settings.permissions };
save(settingsFile, settings);
' 2>/dev/null || true
