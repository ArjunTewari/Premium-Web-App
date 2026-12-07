const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const cli = require("../src/pipeline/codex-cli.js");

const home = fs.mkdtempSync(path.join(os.tmpdir(), "codex-report-test-"));
const saved = Object.fromEntries(["CODEX_HOME", "CODEX_AUTH_JSON", "DATABASE_URL", "APIDIRECT_KEY", "OPENAI_API_KEY"].map((k) => [k, process.env[k]]));
try {
  process.env.CODEX_HOME = home;
  process.env.DATABASE_URL = "postgres://private";
  process.env.APIDIRECT_KEY = "private";
  process.env.OPENAI_API_KEY = "private";
  process.env.CODEX_AUTH_JSON = JSON.stringify({ auth_mode: "chatgpt", tokens: { access_token: "dummy" } });
  const env = cli.childEnv();
  assert.equal(env.CODEX_HOME, home);
  assert.equal(fs.existsSync(path.join(home, "auth.json")), true);
  for (const key of ["DATABASE_URL", "APIDIRECT_KEY", "OPENAI_API_KEY", "CODEX_AUTH_JSON"]) assert.equal(env[key], undefined, `${key} leaked to the model process`);

  fs.rmSync(path.join(home, "auth.json"));
  process.env.CODEX_AUTH_JSON = JSON.stringify({ auth_mode: "apikey", OPENAI_API_KEY: "dummy" });
  assert.throws(() => cli.childEnv(), /ChatGPT sign-in/);
  console.log("Codex sign-in and report secrets: PASS");
} finally {
  for (const [key, value] of Object.entries(saved)) {
    if (value === undefined) delete process.env[key]; else process.env[key] = value;
  }
  fs.rmSync(home, { recursive: true, force: true });
}
