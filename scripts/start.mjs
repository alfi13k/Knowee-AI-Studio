import { spawnSync, spawn } from "node:child_process";
import { join } from "node:path";
import { existsSync } from "node:fs";
import { setTimeout as wait } from "node:timers/promises";
import { fileURLToPath } from "node:url";
process.chdir(fileURLToPath(new URL("../", import.meta.url)));
const windows = process.platform === "win32";
function run(cmd, args, probe = false) {
  const r = spawnSync(cmd, args, {
    stdio: probe ? "ignore" : "inherit",
    shell: windows && cmd === "pnpm",
    timeout: probe ? 4000 : undefined,
  });
  if (probe) return r.status === 0;
  if (r.status !== 0)
    throw Error(cmd + " " + args.join(" ") + " — sprawdź komunikat powyżej.");
}
const ready = () => run("docker", ["info"], true);
try {
  if (!existsSync(".env"))
    throw Error("Brak .env. Wykonaj pierwszą konfigurację według README.");
  if (!run("docker", ["--version"], true) || !run("pnpm", ["--version"], true))
    throw Error("Sprawdź instalację Docker i pnpm.");
  if (!ready()) {
    if (!windows) throw Error("Uruchom Docker.");
    const exe = join(
      process.env.ProgramFiles || "C:\\Program Files",
      "Docker",
      "Docker",
      "Docker Desktop.exe",
    );
    console.log("Oczekiwanie na Docker Desktop…");
    if (existsSync(exe)) {
      const desktop = spawn(exe, [], { detached: true, stdio: "ignore" });
      desktop.on("error", () => console.warn("Otwórz Docker Desktop ręcznie."));
      desktop.unref();
    } else console.log("Otwórz Docker Desktop ręcznie.");
    const end = Date.now() + 150000;
    while (!ready()) {
      if (Date.now() > end)
        throw Error("Sprawdź Docker Desktop i silnik Linux.");
      await wait(2500);
    }
  }
  run("docker", [
    "compose",
    "up",
    "-d",
    "--wait",
    "--wait-timeout",
    "120",
    "db",
  ]);
  run("pnpm", ["db:deploy"]);
  console.log("Panel po uruchomieniu: http://127.0.0.1:3100");
  run("pnpm", ["dev"]);
} catch (e) {
  console.error(e.message);
  process.exitCode = 1;
}
