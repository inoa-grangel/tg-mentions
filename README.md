# tg-mentions

> **Security-hardened terminal UI (TUI) and CLI tool to list, triage, snooze, and open active Telegram forum topics where you have been mentioned or have unread messages.**

Built with Node.js (ESM), native TDLib (`tdl` + `prebuilt-tdlib`), built-in `node:sqlite`, and `terminal-kit`, `tg-mentions` scans your allowlisted Telegram forum supergroups for unread/active mentions and unread topics, presenting them in a Vim-inspired terminal interface with direct `tg://` desktop deep links and `https://t.me` fallbacks.

---

## Features

- **Forum Mention & Unread Triage:** Scans allowlisted Telegram forum supergroups across three Vim-style views (`1:mentions.txt` for active mentions, `2:all.txt` for all mentions grouped by priority, and `3:unread.txt` for unread topics without mentions), sortable by latest message or mention date (`S`).
- **Vim-Style Terminal UI (TUI):** Fast keyboard-driven navigation (`j`/`k`, `gg`/`G`), Vim buffer/tab switching (`gt`/`gT`, `{n}gt`, `]b`/`[b`, `:b`, `:ls`), live fuzzy filtering (`/`), command mode (`:` including in-TUI `:allowlist` group selection), clipboard link copying (`y`/`Y`), and one-key link opening (`Enter`/`o` for Desktop app, `O` for Web).
- **Unified Full-Screen TUI Onboarding & Non-Blocking Loading:** Guides you through `TG_API_ID`/`TG_API_HASH` setup, TDLib authentication (phone, verification code, 2FA), and forum allowlist selection inside a single terminal session, opening the topic view immediately with live background sync progress.
- **Flexible Topic Hiding & Smart Snoozing:**
  - **Hide forever (`h` / `d`)** until retention expiration.
  - **Hide until new message (`m`)** or **until new mention/reply (`M`)** — automatically wakes when relevant activity arrives.
  - **Smart Snooze (`s`)** — context-aware presets (`Later today`, `Tomorrow`, `Later this week`, `This weekend`, `Next week`, `Later this month` / `Next month` with weekend skipping), relative durations (`45m`), 24h times (`18:30`), or ISO timestamps (`2026-11-30 09:00`). Displays inline expiration (`[zzz MMM DD HH:mm]`) and detailed countdowns (`i` / `:info`).
- **Zero-Plaintext Credential Vault:** Stores Telegram API credentials (`TG_API_ID`, `TG_API_HASH`) and a 256-bit master encryption key exclusively in your OS credential store (**macOS Keychain**, **Windows DPAPI**, or **Linux `secret-tool` / `libsecret`**).
- **Encrypted Local State & Tamper-Evident Audit Log:**
  - HKDF-SHA256 subkey derivation for metadata encryption, blind indexing, and audit signing.
  - AES-256-GCM encrypted topic metadata stored in SQLite (`WAL` mode + `secure_delete = ON`) keyed by HMAC-SHA256 blind indexes.
  - Hash-chained JSONL audit log (`audit.jsonl`) with HMAC-SHA256 integrity verification and automatic rotation.
- **Enterprise & Corporate Policy Support:** Supports root/Administrator-enforced `policy.json` to lock group allowlists, enforce Telegram Desktop `tg://` links, disable `TG_MENTIONS_HOME` overrides, and configure SOCKS5/HTTP proxies.
- **TDLib Binary Integrity Verification:** Verifies the SHA-256 checksum of the native `tdjson` library before loading.

---

## Quick Start

### Prerequisites

- **Node.js `>= 22.0.0`** (`.nvmrc` targets `v22.14.0`) — required for built-in `node:sqlite`.
- **Telegram API Credentials:** Obtain your `api_id` and `api_hash` from [my.telegram.org](https://my.telegram.org) under **API development tools**.
- **OS Secret Store Backend:**
  - **macOS:** Built-in Keychain (`/usr/bin/security`)
  - **Windows:** Built-in PowerShell + DPAPI (`System.Security.Cryptography.ProtectedData`)
  - **Linux:** `libsecret` CLI (`secret-tool` at `/usr/bin/secret-tool`)

### Installation

```bash
git clone [https://github.com/](https://github.com/)<owner>/tg-mentions.git
cd tg-mentions
npm ci --ignore-scripts --audit
npm link

```

### First Run & Setup

1. **Launch `tg-mentions`:**

```bash
tg-mentions

```

2. **Enter Telegram API Credentials:** On first launch, the integrated TUI onboarding prompts for your `TG_API_ID` and `TG_API_HASH`, validating them inline and saving them directly to your OS credential vault.
3. **Authenticate with Telegram:** Complete standard TDLib login (phone number with country code, login code, and optional 2FA password) directly inside the TUI.
4. **Select Forum Supergroups:** If `TG_ALLOWED_CHAT_IDS` is not yet configured, the interactive checklist opens inside the TUI so you can select which Telegram forum groups to monitor before transitioning straight to your topics (also accessible anytime via `:allowlist`).

---

## Usage & CLI Flags

```bash
tg-mentions [options]

```

| Flag | Description |
| --- | --- |
| *(no flags)* | Launch the unified TUI, sync active mentioned and unread topics across allowlisted forums, and display them in the Vim interface. |
| `--allowlist` | Open the interactive forum supergroup allowlist selector inside the TUI, save to `.env`, and transition directly to the topics view. *(Aliases: `-s`, `--select-chats`, `--configure-chats`, `--list-chats`)* |
| `--all` | Start the TUI on the `2:all.txt` buffer with hidden and snoozed topics visible. |
| `--open` | Immediately open the highest-priority visible mentioned topic without launching the TUI. |
| `--web` | Force `https://t.me/...` web links instead of `tg://` desktop deep links (unless prohibited by corporate policy). |
| `--purge` | Wipe all local TDLib session databases, cached files, SQLite state, audit logs, `.env`, and OS vault secrets. |

For full keyboard shortcuts, buffer switching, and `:command` mode references, see [docs/USAGE.md](https://www.google.com/search?q=docs/USAGE.md).

---

## Documentation

* **[Usage & TUI Keybindings Guide](https://www.google.com/search?q=docs/USAGE.md)** — Complete reference for Vim navigation, buffer/view switching, hide/snooze workflows, search filters, and `:command` syntax.
* **[Configuration & Enterprise Policy](https://www.google.com/search?q=docs/CONFIGURATION.md)** — Environment variables, storage paths, `policy.json` schema, proxy settings, and TDLib SHA-256 pinning.
* **[Security & Architecture](https://www.google.com/search?q=docs/SECURITY_ARCHITECTURE.md)** — Clean architecture layers, HKDF key hierarchy, SQLite blind indexing, and hash-chained audit logging.
* **[Contributing](CONTRIBUTING.md)** — Development setup, coding conventions, and pull request guidelines.
* **[Security Policy](SECURITY.md)** — Vulnerability reporting and threat model overview.

---

## License

MIT © [Gabriel Rangel de Abreu](https://www.google.com/search?q=LICENSE)
