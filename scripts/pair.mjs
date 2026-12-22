import { randomBytes } from "node:crypto";
import {
  readFileSync,
  writeFileSync,
  appendFileSync,
  existsSync,
} from "node:fs";
import { parseEnv } from "node:util";
import { resolve } from "node:path";
const root = resolve(process.argv[2] || "../Knowee-Content-Manager");
const cms = root + "/.env";
if (
  !existsSync(cms) ||
  JSON.parse(readFileSync(root + "/package.json", "utf8")).name !==
    "knowee-content-manager" ||
  !existsSync(root + "/apps/api/src/catalog.ts")
)
  throw Error("Sprawdź katalog CMS, jego wersję i plik .env");
const read = (p) => parseEnv(readFileSync(p, "utf8")).AI_STUDIO_READ_KEY;
const old = read(cms),
  local = existsSync(".env") ? read(".env") : undefined;
if (
  (old && local && old !== local) ||
  [old, local].some(
    (k) => k !== undefined && !/^[a-zA-Z0-9_-]{32,128}$/.test(k),
  )
)
  throw Error("Sprawdź zgodność AI_STUDIO_READ_KEY w obu plikach .env");
const key = old || local || randomBytes(32).toString("hex");
const line = "\nAI_STUDIO_READ_KEY=" + key + "\n";
if (!existsSync(root + "/apps/api/src/import-studio.ts"))
  throw Error("Najpierw zaktualizuj CMS do etapu 5.");
if (!existsSync(".env")) {
  const pass = randomBytes(24).toString("hex");
  writeFileSync(
    ".env",
    `POSTGRES_USER=kai
POSTGRES_DB=knowee_ai_studio
POSTGRES_PASSWORD=${pass}
DATABASE_URL=postgresql://kai:${pass}@127.0.0.1:5434/knowee_ai_studio` + line,
    { mode: 0o600, flag: "wx" },
  );
} else if (!local) appendFileSync(".env", line);
if (!old) appendFileSync(cms, line);
const writeKey = (p) => parseEnv(readFileSync(p, "utf8")).AI_STUDIO_WRITE_KEY;
const a = writeKey(cms),
  b = writeKey(".env");
if (
  (a && b && a !== b) ||
  [a, b].some(
    (v) => v !== undefined && (v === key || !/^[a-zA-Z0-9_-]{32,128}$/.test(v)),
  )
)
  throw Error(
    "Sprawdź AI_STUDIO_WRITE_KEY. Wymagany odrębny, zgodny klucz importu.",
  );
const entry =
  "\nAI_STUDIO_WRITE_KEY=" + (a || b || randomBytes(32).toString("hex")) + "\n";
if (!a) appendFileSync(cms, entry);
if (!b) appendFileSync(".env", entry);
console.log(
  "Połączono konfiguracje. Uruchom ponownie CMS, następnie w Studio wykonaj pnpm start.",
);
