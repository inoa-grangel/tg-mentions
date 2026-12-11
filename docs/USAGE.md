# Usage & TUI Keybindings Guide

## Command-Line Interface

```bash
tg-mentions [flags]

```

### Flags

- **`--allowlist`** _(aliases: `-s`, `--select-chats`, `--configure-chats`, `--list-chats`)_
  Fetches all forum supergroups on your Telegram account, opens the interactive checklist inside the TUI to configure `TG_ALLOWED_CHAT_IDS`, and transitions directly into the main topics view upon saving. Blocked when an administrator `policy.json` enforces `allowedChatIds`.
- **`--all`**
  Starts the main TUI on the `2:all.txt` buffer with hidden (`[forever]`, `[until-msg]`, `[until-@]`) and snoozed (`[zzz MMM DD HH:mm]`) topics displayed alongside active topics.
- **`--open`**
  Non-interactively opens the top active mentioned topic in Telegram Desktop (or browser if Desktop is unavailable) and exits.
- **`--web`**
  Forces `https://t.me/...` browser links instead of `tg://` protocol links. Ignored if corporate policy sets `"requireDesktopApp": true`.
- **`--purge`**
  Deletes all stored credentials from the OS credential store and wipes all local databases, logs, and configuration files.

---

## Views & Buffers

The TUI organizes topics into three Vim-style buffers displayed in the top tabline:

- **`1:mentions.txt`** _(default)_ — Active forum topics where you have been mentioned or replied to.
- **`2:all.txt`** — All mentioned topics grouped by priority (`ACTIVE`, `SNOOZED`, `FOLLOWING`, `WAITING MENTION / REPLY`, and `HIDDEN FOREVER`).
- **`3:unread.txt`** — Open forum topics with unread messages where you have **not** been mentioned.

---

## Main TUI (`NORMAL` Mode)

### Navigation & Buffer Switching

| Key                   | Action                                                |
| --------------------- | ----------------------------------------------------- |
| `j` or `↓`            | Move cursor down (wraps around)                       |
| `k` or `↑`            | Move cursor up (wraps around)                         |
| `gg`                  | Jump to the first topic                               |
| `G`                   | Jump to the last topic                                |
| `:<number>` + `Enter` | Jump to a specific row number (e.g., `:5`)            |
| `gt` or `]b`          | Switch to the next view/buffer                        |
| `gT` or `[b`          | Switch to the previous view/buffer                    |
| `{n}gt`               | Jump directly to buffer `n` (`1gt`, `2gt`, `3gt`)     |
| `Ctrl+6` (`Ctrl+^`)   | Switch back to the previously active buffer           |
| `a`                   | Quick-toggle between `1:mentions.txt` and `2:all.txt` |

### Opening, Copying & Refreshing

| Key            | Action                                                                                                                    |
| -------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `Enter` or `o` | Open the selected topic using the default scheme (`tg://` if Telegram Desktop is installed, otherwise `https://t.me/...`) |
| `O`            | Force-open the selected topic in your web browser (`https://t.me/...`)                                                    |
| `y` / `Y`      | Copy default app link (`y`) or web link (`Y`) to clipboard                                                                |
| `S`            | Cycle topic sort mode (`msg` / `mention` and `desc` / `asc`)                                                              |
| `r`            | Reload active mentions and unread topics from Telegram                                                                    |

### Hiding, Snoozing & Inspection

| Key             | Action                                                                               |
| --------------- | ------------------------------------------------------------------------------------ |
| `h`             | Quick-action: **Hide forever** (`[forever]`)                                         |
| `s`             | Open the **Snooze Menu** for the selected topic                                      |
| `m`             | Quick-action: **Hide until a new message arrives** (`[until-msg]`)                   |
| `M`             | Quick-action: **Hide until a new mention or reply arrives** (`[until-@]`)            |
| `i`             | Inspect the selected topic's hide status and remaining snooze time in the status bar |
| `u`             | Unhide / unsnooze the currently selected hidden topic                                |
| `/`             | Enter **Search Mode** to filter topics by topic name or group title                  |
| `Esc`           | Clear active search filter (in `NORMAL` mode) or cancel current prompt               |
| `:`             | Enter **Command Mode**                                                               |
| `q` or `Ctrl+C` | Quit `tg-mentions` and zero in-memory cryptographic keys                             |

---

## Snooze Menu (`s`)

Press `s` to open the Snooze selection menu. Select an option using `1`–`6`, `j`/`k`, or `↑`/`↓` and press `Enter`, or press `:` inside the menu to type a custom `:snooze` duration/date directly:

- **`Later today (5:00 PM)`** _(alias: `lt`)_ — Shown when at least 1 hour remains before 5:00 PM.
- **`Tomorrow (9:00 AM)`** _(alias: `tm`)_ — Next morning at 9:00 AM.
- **`Later this week (Thu, 9:00 AM)`** _(alias: `tw`)_ — Shown Monday through Wednesday.
- **`This weekend (Sat, 10:00 AM)`** _(alias: `we`)_ — Shown Monday through Friday.
- **`Next week (Mon, 9:00 AM)`** _(alias: `nw`)_ — Upcoming Monday at 9:00 AM.
- **`Later this month` / `Next month**`*(aliases:`tmth`/`nm`)\* — Targets ~10 days ahead (or the 1st of next month near month-end) at 9:00 AM, automatically skipping weekends to Monday.
- **`Forever (hide permanently)`** _(alias: `forever`)_ — Hides the topic until its retention period expires (default: 90 days).

Snoozed topics display their expiration timestamp inline (`[zzz MMM DD HH:mm]`) and automatically wake early if a new message is posted in the topic, or once the scheduled timestamp passes.

---

## Vim Command Mode (`:`)

Press `:` in `NORMAL` mode to enter commands:

| Command               | Aliases                         | Description                                                                                                                                                                                     |
| --------------------- | ------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `:buffer <target>`    | `:b <target>`                   | Switch to a buffer by number (`1`, `2`, `3`), name (`mentions`, `all`, `unread`), or `#` for the previous buffer                                                                                |
| `:bnext`              | `:bn`                           | Switch to the next buffer                                                                                                                                                                       |
| `:bprev`              | `:bp`, `:bprevious`             | Switch to the previous buffer                                                                                                                                                                   |
| `:bfirst`             | `:bf`                           | Switch to the first buffer (`1:mentions.txt`)                                                                                                                                                   |
| `:blast`              | `:bl`                           | Switch to the last buffer (`3:unread.txt`)                                                                                                                                                      |
| `:buffers`            | `:ls`                           | List all available buffers in the status bar                                                                                                                                                    |
| `:open`               | `:o`                            | Open the selected topic                                                                                                                                                                         |
| `:copy`               | `:y`, `:link`                   | Copy topic link (`:copy web` for `https://t.me/...`)                                                                                                                                            |
| `:reload`             | `:r`, `:refresh`                | Reload topics from Telegram                                                                                                                                                                     |
| `:hide`               | `:h`, `:d`, `:archive`          | Hide the selected topic forever                                                                                                                                                                 |
| `:snooze [spec]`      | `:s [spec]`                     | Open the Snooze Menu, or snooze directly using an alias (`tomorrow`, `nw`, `lt`), duration (`45m`, `2h`, `4d`, `1w`), 24h time (`18:30`), or ISO date/time (`2026-11-30` or `2026-11-30 09:00`) |
| `:info`               | `:i`, `:status`                 | Show detailed hide state and remaining snooze duration for the selected topic                                                                                                                   |
| `:unhide`             | `:u`, `:unsnooze`, `:unarchive` | Unhide the selected topic                                                                                                                                                                       |
| `:sort [field] [dir]` | —                               | Sort by `msg` or `mention` in `asc` or `desc` order                                                                                                                                             |
| `:all`                | `:a`                            | Toggle between `1:mentions.txt` and `2:all.txt`                                                                                                                                                 |
| `:clear`              | —                               | Clear the active `/` search filter                                                                                                                                                              |
| `:allowlist`          | `:chats`, `:groups`             | Open the interactive forum supergroup selector inside the TUI (when not locked by `policy.json`) and reload topics upon saving                                                                  |
| `:help`               | —                               | Display quick command summary in the status bar                                                                                                                                                 |
| `:quit`               | `:q`, `:exit`                   | Exit the application                                                                                                                                                                            |

---

## Allowlist Checklist TUI (`--allowlist` / `:allowlist`)

Opened automatically on first setup, via `--allowlist`, or at any time inside the main TUI using `:allowlist` (`:chats`, `:groups`):

| Key                     | Action                                                            |
| ----------------------- | ----------------------------------------------------------------- |
| `j`/`k` or `↑`/`↓`      | Move cursor through forum supergroups                             |
| `g` / `G`               | Jump to the first or last row in the list                         |
| `Space`                 | Toggle check/uncheck on the focused group (or Check All on row 1) |
| `a`                     | Toggle check/uncheck all forum supergroups                        |
| `Enter`                 | Save selected chat IDs to `TG_ALLOWED_CHAT_IDS` in `.env`         |
| `q`, `Esc`, or `Ctrl+C` | Cancel without modifying `.env`                                   |
