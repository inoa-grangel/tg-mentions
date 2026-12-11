## Layered Hexagonal Architecture

```text
┌─────────────────────────────────────────────────────────────────┐
│                    Bootstrap / Composition Root                 │
│           AppContainer.js  •  CredentialProvisioner.js          │
└───────────────────────────────┬─────────────────────────────────┘
                                │
┌───────────────────────────────▼─────────────────────────────────┐
│                        Presentation Layer                       │
│   cli/ (CliArgs, CliRunner)  •  state/ (TopicListState)         │
│   formatters/ (TimestampFormatter)                              │
│   tui/ (shell/TuiShell, onboarding/OnboardingScreen,            │
│         topics/TopicsScreen, allowlist/AllowlistChecklistScreen)│
└───────────────────────────────┬─────────────────────────────────┘
                                │
┌───────────────────────────────▼─────────────────────────────────┐
│                        Application Layer                        │
│  TopicFeedService • FetchMentionedTopics • ConfigureAllowlist   │
│  HideTopic • UnhideTopic • PurgeLocalData                       │
└───────────────┬───────────────────────────────┬─────────────────┘
                │                               │
┌───────────────▼───────────────┐ ┌─────────────▼─────────────────┐
│         Domain Layer          │ │     Infrastructure Layer      │
│  MentionedTopic • DeepLink    │ │  TdlibTelegramGateway         │
│  CorporatePolicy • TopicKey   │ │  SqliteTopicRepository        │
│  SnoozeSchedule • Ports       │ │  KeychainVault • CryptoService│
│  TextSanitizer                │ │  ProcessLock                  │
└───────────────────────────────┘ └───────────────────────────────┘

```

---

## Single-Instance Process Locking (`ProcessLock`)

Before initializing TDLib or SQLite, `tg-mentions` acquires an exclusive `0600` lockfile (`<configDir>/tg-mentions.lock`) containing the active process PID. If an existing lockfile is present, `ProcessLock` checks process liveness (`process.kill(pid, 0)`) to prevent concurrent TDLib database access while automatically reclaiming stale locks left by crashed processes.

---

## Cryptographic Key Hierarchy

1. **Master Key (`db-encryption-key`):** A 256-bit random secret generated via `crypto.randomBytes(32)` on first run and stored exclusively in the OS credential store (`com.corp.tg-mentions`).
2. **TDLib Encryption:** Passed as a base64 key to TDLib's `databaseEncryptionKey` parameter; the raw buffer is immediately zeroed in memory (`fill(0)`).
3. **HKDF-SHA256 Subkey Derivation (`CryptoService`):**

- `tg-mentions-sqlite-metadata-v1` → **AES-256-GCM** key used to encrypt hidden topic metadata (`chatId`, `topicId`, `topicName`, `groupTitle`) and cached topic snapshots (`topics_cache`) with random 96-bit IVs (`enc:v1:<iv>:<tag>:<ciphertext>`).
- `tg-mentions-sqlite-index-v1` → **HMAC-SHA256** key used to generate deterministic 64-char hex blind indexes (`TopicKey`) for primary-key lookups in SQLite without exposing raw chat/topic IDs in plaintext columns, as well as allowlist hashes for cache invalidation.
- `tg-mentions-audit-hmac-v1` → **HMAC-SHA256** key used to sign audit log entries and generate 16-char redacted identifiers (`topicHash`, `uriHash`).

4. **Memory Hygiene:** `SIGINT`, `SIGTERM`, and normal exit handlers invoke `cleanupResources()` to zero all derived subkey buffers and release the process lock.

---

## Tamper-Evident Audit Log (`audit.jsonl`)

Every security-relevant event (`ALLOWLIST_UPDATED`, `HIDE_TOPIC`, `UNHIDE_TOPIC`, `OPEN_TOPIC_URI`) is appended to `data/audit.jsonl` as a canonical JSON line containing:

- `ts`: ISO-8601 timestamp
- `user`: OS username
- `pid`: Process ID
- `action`: Event type
- `prevHash`: `hmac` of the preceding log entry (starting from 64 zeros)
- Redacted metadata (`topicHash`, `uriHash`, `hideMode`, `hideUntil`, `count`)
- `hmac`: `HMAC-SHA256(auditHmacKey, canonicalPayload)`

When `audit.jsonl` reaches **5 MB**, `HashChainAuditLogger` atomically rotates the file, pruning entries older than `TG_RETENTION_DAYS` and keeping up to the most recent 2,000 entries.
