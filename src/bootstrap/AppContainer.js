import { ConfigureAllowlist } from "#application/ConfigureAllowlist.js";
import { FetchMentionedTopics } from "#application/FetchMentionedTopics.js";
import { HideTopic } from "#application/HideTopic.js";
import { PurgeLocalData } from "#application/PurgeLocalData.js";
import { TopicFeedService } from "#application/TopicFeedService.js";
import { UnhideTopic } from "#application/UnhideTopic.js";

import { CredentialProvisioner } from "#bootstrap/CredentialProvisioner.js";

import { resolveAppPaths } from "#infrastructure/os/AppPaths.js";
import { ProcessLock } from "#infrastructure/os/ProcessLock.js";
import { EnvFileStore } from "#infrastructure/persistence/EnvFileStore.js";
import { SqliteTopicRepository } from "#infrastructure/persistence/SqliteTopicRepository.js";
import { CryptoService } from "#infrastructure/security/CryptoService.js";
import { ensurePrivateDir } from "#infrastructure/security/FilePermissions.js";
import { HashChainAuditLogger } from "#infrastructure/security/HashChainAuditLogger.js";
import { KeychainVault } from "#infrastructure/security/KeychainVault.js";
import { PolicyLoader } from "#infrastructure/security/PolicyLoader.js";
import { TdlibClientFactory } from "#infrastructure/telegram/TdlibClientFactory.js";
import { TdlibTelegramGateway } from "#infrastructure/telegram/TdlibTelegramGateway.js";

export class AppContainer {
  constructor() {
    this.policyLoader = new PolicyLoader();
    const envPolicyConfig = this.policyLoader.loadRawPolicy();
    this.paths = resolveAppPaths(envPolicyConfig.lockConfigDir);

    ensurePrivateDir(this.paths.configDir);
    ensurePrivateDir(this.paths.dbPath);
    ensurePrivateDir(this.paths.filesPath);
    ensurePrivateDir(this.paths.dataDir);

    try {
      process.loadEnvFile(this.paths.envPath);
    } catch (err) {
      if (err?.code !== "ENOENT") throw err;
    }

    this.policy = this.policyLoader.buildCorporatePolicy(process.env);
    this.vault = new KeychainVault({ baseDir: this.paths.configDir });
    this.envStore = new EnvFileStore(this.paths.envPath);
    this.credentialProvisioner = new CredentialProvisioner({
      vault: this.vault,
      envStore: this.envStore,
    });

    this.processLock = null;
    this.dbMasterKeyBuf = null;
    this.cryptoService = null;
    this.auditLogger = null;
    this.topicRepository = null;
    this.tdlibClient = null;
    this.telegramGateway = null;
    this.useCases = null;
  }

  createPurgeUseCase() {
    return new PurgeLocalData({
      vault: this.vault,
      paths: this.paths,
    });
  }

  acquireLock() {
    if (!this.processLock) {
      this.processLock = new ProcessLock(this.paths.configDir);
    }
    this.processLock.acquire();
  }

  /**
   * Initializes cryptographic services, SQLite, TDLib session, and all use cases.
   */
  async init({
    onPromptApiId,
    onPromptApiHash,
    onPromptTelegramLogin,
    onNotify = () => {},
  } = {}) {
    const { apiId, apiHash } =
      await this.credentialProvisioner.provisionApiCredentials({
        onPromptApiId,
        onPromptApiHash,
        onNotify,
      });

    this.dbMasterKeyBuf = await this.credentialProvisioner.provisionMasterKey({
      onNotify,
    });

    this.cryptoService = new CryptoService(this.dbMasterKeyBuf);

    this.auditLogger = new HashChainAuditLogger({
      auditLogPath: this.paths.auditLogPath,
      retentionMs: this.policy.retentionMs,
      cryptoService: this.cryptoService,
    });
    await this.auditLogger.init();

    this.topicRepository = new SqliteTopicRepository({
      dbPath: this.paths.sqlitePath,
      retentionMs: this.policy.retentionMs,
      cryptoService: this.cryptoService,
    });

    const clientFactory = new TdlibClientFactory({
      dbPath: this.paths.dbPath,
      filesPath: this.paths.filesPath,
      proxy: this.policy.proxy,
    });

    this.tdlibClient = await clientFactory.createAndLogin({
      masterKeyBuf: this.dbMasterKeyBuf,
      apiId,
      apiHash,
      promptLine: onPromptTelegramLogin,
    });

    this.telegramGateway = new TdlibTelegramGateway(this.tdlibClient);

    const fetchMentionedTopics = new FetchMentionedTopics({
      telegramGateway: this.telegramGateway,
      topicRepository: this.topicRepository,
      cryptoService: this.cryptoService,
      auditLogger: this.auditLogger,
    });

    this.useCases = {
      fetchMentionedTopics,
      topicFeedService: new TopicFeedService({ fetchMentionedTopics }),
      hideTopic: new HideTopic({
        topicRepository: this.topicRepository,
        auditLogger: this.auditLogger,
      }),
      unhideTopic: new UnhideTopic({
        topicRepository: this.topicRepository,
        auditLogger: this.auditLogger,
      }),
      createConfigureAllowlist: (selectForumsUi) =>
        new ConfigureAllowlist({
          telegramGateway: this.telegramGateway,
          envStore: this.envStore,
          auditLogger: this.auditLogger,
          selectForumsUi,
        }),
    };

    return this.useCases;
  }

  /**
   * Synchronous memory & lock cleanup (safe to call from process 'exit' / signal handlers).
   */
  cleanupMemoryAndLock() {
    if (Buffer.isBuffer(this.dbMasterKeyBuf)) {
      this.dbMasterKeyBuf.fill(0);
    }
    this.cryptoService?.zeroAll();
    this.processLock?.release();
  }

  /**
   * Full graceful shutdown (closes SQLite, TDLib client, zeroes keys, releases PID lock).
   */
  async dispose() {
    this.topicRepository?.close();
    if (this.tdlibClient) {
      try {
        await this.tdlibClient.close();
      } catch {
        // Ignore close errors on shutdown
      }
      this.tdlibClient = null;
    }
    this.cleanupMemoryAndLock();
  }
}
