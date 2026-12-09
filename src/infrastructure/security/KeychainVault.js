import { Entry } from "@napi-rs/keyring";
import { rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { SecretVault } from "#domain/ports/SecretVault.js";

export const SERVICE_NAME = "com.corp.tg-mentions";
const LEGACY_SERVICE = "tg-mentions-corp";
const ACCOUNT_REGEX = /^[a-zA-Z0-9._-]{1,64}$/;

export function validateAccount(account) {
  if (typeof account !== "string" || !ACCOUNT_REGEX.test(account)) {
    throw new Error(
      "Invalid account identifier: must be 1-64 alphanumeric, dot, underscore, or hyphen characters.",
    );
  }
  return account;
}

export class KeychainVault extends SecretVault {
  constructor({ baseDir } = {}) {
    super();
    this.baseDir = baseDir;
  }

  getSecret(account) {
    const safeAccount = validateAccount(account);
    try {
      const raw = new Entry(SERVICE_NAME, safeAccount).getPassword();
      if (!raw) return null;

      // Retrocompatibilidade com entradas antigas gravadas no macOS
      if (raw.startsWith("hex:v1:")) {
        return Buffer.from(raw.slice(7), "hex").toString("utf8");
      }
      return raw;
    } catch {
      return null;
    }
  }

  setSecret(account, secretValue) {
    const safeAccount = validateAccount(account);
    if (typeof secretValue !== "string" || secretValue.length === 0) {
      throw new Error("Secret value must be a non-empty string.");
    }
    new Entry(SERVICE_NAME, safeAccount).setPassword(secretValue);
  }

  deleteSecret(account) {
    const safeAccount = validateAccount(account);
    try {
      new Entry(SERVICE_NAME, safeAccount).deletePassword();
    } catch {
      // Ignora se a entrada não existir
    }
  }

  purgeLegacySecrets(account, overrideBaseDir = this.baseDir) {
    const safeAccount = validateAccount(account);
    try {
      new Entry(LEGACY_SERVICE, safeAccount).deletePassword();
    } catch {
      // Ignora se não existir no cofre nativo
    }

    // Limpeza dos arquivos .dpapi antigos no Windows
    if (process.platform === "win32") {
      const root =
        overrideBaseDir ||
        path.join(
          process.env.APPDATA || path.join(os.homedir(), "AppData", "Roaming"),
          "tg-mentions",
        );
      rmSync(path.join(root, `${safeAccount}.dpapi`), { force: true });
    }
  }

  getMasterKeyBuffer(account) {
    const hex = this.getSecret(account);
    if (!hex || !/^[0-9a-fA-F]{64}$/.test(hex)) {
      return null;
    }
    return Buffer.from(hex, "hex");
  }

  setMasterKeyBuffer(account, keyBuf) {
    if (!Buffer.isBuffer(keyBuf) || keyBuf.length !== 32) {
      throw new Error("Invalid 256-bit key buffer");
    }
    this.setSecret(account, keyBuf.toString("hex"));
    return true;
  }

  purgeAll(accounts) {
    for (const account of accounts) {
      this.deleteSecret(account);
      this.purgeLegacySecrets(account);
      if (process.platform === "win32") {
        this.purgeLegacySecrets(account, null);
      }
    }
  }
}
