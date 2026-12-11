import fs from "node:fs";
import path from "node:path";
import {
  enforcePrivateFile,
  ensurePrivateDir,
} from "../security/FilePermissions.js";

function isProcessAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return err?.code === "EPERM";
  }
}

export class ProcessLock {
  constructor(configDir, filename = "tg-mentions.lock") {
    ensurePrivateDir(configDir);
    this.lockPath = path.join(configDir, filename);
    this.acquired = false;
  }

  acquire() {
    if (this.acquired) return;

    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const fd = fs.openSync(this.lockPath, "wx", 0o600);
        try {
          fs.writeFileSync(
            fd,
            JSON.stringify({ pid: process.pid, startedAt: Date.now() }),
            "utf8",
          );
        } finally {
          fs.closeSync(fd);
        }
        enforcePrivateFile(this.lockPath);
        this.acquired = true;
        return;
      } catch (err) {
        if (err?.code !== "EEXIST") throw err;

        let existingPid = null;
        try {
          const raw = fs.readFileSync(this.lockPath, "utf8");
          existingPid = JSON.parse(raw)?.pid ?? null;
        } catch {
          // Arquivo corrompido ou em escrita
        }

        if (existingPid && existingPid !== process.pid && isProcessAlive(existingPid)) {
          throw new Error(
            `Another instance of tg-mentions is already running (PID ${existingPid}). ` +
              `Close it first or remove ${this.lockPath} if stale.`,
          );
        }

        // Lock órfão de um crash anterior: remove e tenta novamente
        try {
          fs.unlinkSync(this.lockPath);
        } catch (unlinkErr) {
          if (unlinkErr?.code !== "ENOENT") throw unlinkErr;
        }
      }
    }
  }

  release() {
    if (!this.acquired) return;
    this.acquired = false;
    try {
      const raw = fs.readFileSync(this.lockPath, "utf8");
      const ownerPid = JSON.parse(raw)?.pid;
      if (ownerPid === process.pid) {
        fs.unlinkSync(this.lockPath);
      }
    } catch {
      // Ignora se já foi removido
    }
  }
}
