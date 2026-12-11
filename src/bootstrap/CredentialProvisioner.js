import crypto from "node:crypto";

const KEYCHAIN_ACCOUNT = "db-encryption-key";
const API_ID_ACCOUNT = "tg-api-id";
const API_HASH_ACCOUNT = "tg-api-hash";

export class CredentialProvisioner {
  constructor({ vault, envStore, env = process.env }) {
    this.vault = vault;
    this.envStore = envStore;
    this.env = env;
  }

  /**
   * Loads, validates, migrates, or prompts for Telegram API credentials.
   * UI-agnostic: callers provide prompt/notify callbacks (CLI, Web, etc.).
   */
  async provisionApiCredentials({
    onPromptApiId,
    onPromptApiHash,
    onNotify = () => {},
  } = {}) {
    let rawApiId =
      this.vault.getSecret(API_ID_ACCOUNT) || this.env.TG_API_ID?.trim();
    let apiHash =
      this.vault.getSecret(API_HASH_ACCOUNT) || this.env.TG_API_HASH?.trim();
    let apiId = Number(rawApiId);

    if (!apiId || !apiHash) {
      if (
        typeof onPromptApiId !== "function" ||
        typeof onPromptApiHash !== "function"
      ) {
        throw new Error(
          "Telegram API credentials not found in OS credential store and no prompt handler was provided.",
        );
      }

      if (!apiId) {
        const inputId = (await onPromptApiId()).trim();
        apiId = Number(inputId);
        if (!Number.isInteger(apiId) || apiId <= 0) {
          throw new Error("Invalid TG_API_ID: must be a positive integer.");
        }
        this.vault.setSecret(API_ID_ACCOUNT, String(apiId));
      }

      if (!apiHash) {
        apiHash = (await onPromptApiHash()).trim();
        if (!/^[0-9a-fA-F]{32}$/.test(apiHash)) {
          throw new Error(
            "Invalid TG_API_HASH: expected a 32-character hex string.",
          );
        }
        this.vault.setSecret(API_HASH_ACCOUNT, apiHash);
      }

      onNotify("Saved API credentials to OS credential store.");
      return { apiId, apiHash };
    }

    if (!Number.isInteger(apiId) || apiId <= 0) {
      throw new Error("Invalid TG_API_ID: must be a positive integer.");
    }
    if (!/^[0-9a-fA-F]{32}$/.test(apiHash)) {
      throw new Error(
        "Invalid TG_API_HASH: expected a 32-character hex string.",
      );
    }

    this.vault.setSecret(API_ID_ACCOUNT, String(apiId));
    this.vault.setSecret(API_HASH_ACCOUNT, apiHash);

    if (this.env.TG_API_ID || this.env.TG_API_HASH) {
      await this.envStore.removeKey("TG_API_ID");
      await this.envStore.removeKey("TG_API_HASH");
    }

    return { apiId, apiHash };
  }

  /**
   * Loads or generates the 256-bit database master encryption key in the OS vault,
   * migrating any legacy plaintext key from .env and removing it from disk.
   */
  async provisionMasterKey({ onNotify = () => {} } = {}) {
    let dbMasterKeyBuf = this.vault.getMasterKeyBuffer(KEYCHAIN_ACCOUNT);

    if (!dbMasterKeyBuf) {
      const legacyEnvKey = this.env.TG_DB_ENCRYPTION_KEY?.trim();
      dbMasterKeyBuf =
        legacyEnvKey && /^[0-9a-fA-F]{64}$/.test(legacyEnvKey)
          ? Buffer.from(legacyEnvKey, "hex")
          : crypto.randomBytes(32);

      try {
        this.vault.setMasterKeyBuffer(KEYCHAIN_ACCOUNT, dbMasterKeyBuf);
        if (legacyEnvKey) {
          await this.envStore.removeKey("TG_DB_ENCRYPTION_KEY");
          onNotify(
            "Migrated TG_DB_ENCRYPTION_KEY from .env to OS credential store.",
          );
        }
      } catch (err) {
        dbMasterKeyBuf.fill(0);
        throw new Error(
          `Refusing to store DB encryption key in plaintext .env: OS credential store unavailable (${err.message}). ` +
            `Ensure macOS Keychain, Windows DPAPI, or Linux secret-tool (libsecret) is available.`,
        );
      }
    }

    return dbMasterKeyBuf;
  }
}
