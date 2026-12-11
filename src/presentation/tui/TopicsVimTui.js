import {
  sortTopics,
  groupTopicsByPriority,
} from "#domain/entities/MentionedTopic.js";
import {
  formatSnoozeRemaining,
  getSnoozePresets,
  parseDateOrDurationInput,
} from "#domain/value-objects/SnoozeSchedule.js";
import {
  formatTimestamp,
  padOrTruncate,
  stringWidth,
  term,
} from "./TerminalHelpers.js";
import { sanitizeText } from "./TextSanitizer.js";

const BUFFERS = [
  { id: "mentions", name: "1:mentions.txt", title: "Mentions" },
  { id: "all", name: "2:all.txt", title: "All (Grouped)" },
  { id: "unread", name: "3:unread.txt", title: "Unread (No @)" },
];

export function runVimTui({
  initialItems,
  initialShowAll,
  initialSyncPromise = null,
  onReload,
  onHide,
  onUnhide,
  onOpenUri,
  onCopyLink,
}) {
  if (!process.stdin.isTTY) {
    return Promise.resolve();
  }

  return new Promise((resolve) => {
    let allItems = [...initialItems];
    let activeBufferIdx = initialShowAll ? 1 : 0;
    let previousBufferIdx = activeBufferIdx;
    let isReloading = Boolean(initialSyncPromise);
    let isClosed = false;
    let sortBy = "msg";
    let sortDir = "desc";
    let mode = "NORMAL";
    let commandBuffer = "";
    let searchQuery = "";
    let pendingG = false;
    let pendingCount = "";
    let pendingBracket = null;
    let cursor = 0;
    let scrollOffset = 0;
    let snoozeCursor = 0;
    let activeSnoozePresets = [];
    let statusMsg = initialSyncPromise
      ? "Loaded from encrypted cache • syncing latest topics..."
      : "j/k: move • Enter: open • gt/gT: switch view • h: hide • s: snooze • r: reload";
    let statusIsError = false;

    const currentBuffer = () => BUFFERS[activeBufferIdx];

    const setStatus = (msg, isError = false) => {
      statusMsg = sanitizeText(msg);
      statusIsError = isError;
    };

    const switchBuffer = (nextIdx) => {
      const normalized =
        ((nextIdx % BUFFERS.length) + BUFFERS.length) % BUFFERS.length;
      if (normalized === activeBufferIdx) return;
      previousBufferIdx = activeBufferIdx;
      activeBufferIdx = normalized;
      cursor = 0;
      scrollOffset = 0;
      const buf = currentBuffer();
      setStatus(`"${buf.name}" (${buf.title})`);
    };

    const showTopicHideInfo = (item) => {
      if (!item) {
        setStatus("No topic selected", true);
        return;
      }

      if (item.hideMode === null) {
        setStatus(`Active: "${item.topicName}" (not hidden)`);
      } else if (item.hideMode === "forever") {
        setStatus(`Hidden forever: "${item.topicName}"`);
      } else if (item.hideMode === "until_message") {
        setStatus(`Hidden until next message: "${item.topicName}"`);
      } else if (item.hideMode === "until_mention") {
        setStatus(`Hidden until next mention/reply: "${item.topicName}"`);
      } else if (item.hideMode === "snooze") {
        const details = item.hideUntil
          ? formatSnoozeRemaining(item.hideUntil)
          : "unknown date";
        setStatus(
          `Snoozed until ${details} (or new message): "${item.topicName}"`,
        );
      }
    };

    const openSnoozeMenu = () => {
      activeSnoozePresets = getSnoozePresets();
      snoozeCursor = 0;
      mode = "SNOOZE_DATE";
      render();
    };

    const getVisibleData = () => {
      const q = searchQuery.trim().toLowerCase();
      const bufId = currentBuffer().id;

      const filtered = allItems.filter((item) => {
        if (bufId === "mentions") {
          if (!item.hasMention || item.hideMode !== null) return false;
        } else if (bufId === "all") {
          if (!item.hasMention) return false;
        } else if (bufId === "unread") {
          if (item.hasMention || item.unreadCount <= 0 || item.hideMode !== null) {
            return false;
          }
        }

        if (!q) return true;
        return (
          item.topicName.toLowerCase().includes(q) ||
          item.groupTitle.toLowerCase().includes(q)
        );
      });

      if (bufId !== "all") {
        const effectiveSortBy = bufId === "unread" ? "msg" : sortBy;
        const sorted = sortTopics(filtered, effectiveSortBy, sortDir);
        return {
          visible: sorted,
          rows: sorted.map((item, idx) => ({
            type: "item",
            item,
            itemIndex: idx,
          })),
        };
      }

      const groups = groupTopicsByPriority(filtered, sortBy, sortDir);
      const visible = [];
      const rows = [];

      for (const group of groups) {
        rows.push({
          type: "header",
          label: group.label,
          count: group.items.length,
        });
        for (const item of group.items) {
          rows.push({
            type: "item",
            item,
            itemIndex: visible.length,
          });
          visible.push(item);
        }
      }

      return { visible, rows };
    };

    const onAuditError = (err) => {
      setStatus(`Audit log write error: ${err?.message || err}`, true);
      render();
    };

    const copyAndShowLink = (item, useWeb = false) => {
      if (!item) {
        setStatus("No topic selected", true);
        return;
      }
      const targetUrl = useWeb ? item.webLink : item.link;
      try {
        if (typeof onCopyLink === "function") {
          onCopyLink(targetUrl);
        }
        setStatus(`Copied: ${targetUrl}`);
      } catch (err) {
        setStatus(
          `Link (${err?.message || "no clipboard"}): ${targetUrl}`,
          true,
        );
      }
    };

    const formatTopicRow = (item, cols) => {
      let stateTag = "";
      if (item.hideMode === "forever") {
        stateTag = "[forever]";
      } else if (item.hideMode === "until_message") {
        stateTag = "[until-msg]";
      } else if (item.hideMode === "until_mention") {
        stateTag = "[until-@]";
      } else if (item.hideMode === "snooze") {
        if (item.hideUntil) {
          const d = new Date(item.hideUntil);
          const shortDate = d.toLocaleDateString("en-US", {
            month: "short",
            day: "numeric",
          });
          const shortTime = d.toLocaleTimeString("en-US", {
            hour: "2-digit",
            minute: "2-digit",
            hour12: false,
          });
          stateTag = `[zzz ${shortDate} ${shortTime}]`;
        } else {
          stateTag = "[zzz]";
        }
      }

      const unreadTag = item.unreadCount > 0 ? `(${item.unreadCount})` : "";
      const statusBadge = [unreadTag, stateTag].filter(Boolean).join(" ");

      const effectiveSortBy = currentBuffer().id === "unread" ? "msg" : sortBy;
      const dateLabel =
        effectiveSortBy === "mention"
          ? formatTimestamp(item.lastMentionDate ?? item.lastMessageDate)
          : item.lastMsgFormatted;
      const dateCol = padOrTruncate(dateLabel, 16);

      const groupColWidth = Math.max(14, Math.min(24, Math.floor(cols * 0.22)));
      const groupCol = padOrTruncate(item.groupTitle, groupColWidth);

      const hasStatusCol =
        currentBuffer().id === "all" || statusBadge.length > 0;
      const statusColWidth = hasStatusCol ? 18 : 0;
      const statusCol = hasStatusCol
        ? padOrTruncate(statusBadge.padStart(statusColWidth), statusColWidth)
        : "";

      const rightMeta = hasStatusCol
        ? ` ${statusCol} │ ${groupCol} │ ${dateCol}`
        : ` │ ${groupCol} │ ${dateCol}`;

      const maxTitleWidth = Math.max(10, cols - 2 - stringWidth(rightMeta));
      const leftTitle = padOrTruncate(item.topicName, maxTitleWidth);

      return { leftTitle, rightMeta };
    };

    const render = () => {
      if (isClosed) return;
      const cols = Math.max(40, term.width || 80);
      const rows = Math.max(12, term.height || 24);
      const { visible, rows: displayRows } = getVisibleData();

      if (cursor >= visible.length) {
        cursor = Math.max(0, visible.length - 1);
      }

      const viewportHeight = Math.max(3, rows - 3);

      const selectedRowIdx = displayRows.findIndex(
        (r) => r.type === "item" && r.itemIndex === cursor,
      );
      const activeRow = selectedRowIdx !== -1 ? selectedRowIdx : 0;

      if (activeRow < scrollOffset) scrollOffset = activeRow;
      if (activeRow >= scrollOffset + viewportHeight) {
        scrollOffset = activeRow - viewportHeight + 1;
      }
      if (scrollOffset === 1 && displayRows[0]?.type === "header") {
        scrollOffset = 0;
      }

      term.hideCursor(true);
      term.moveTo(1, 1);

      const bufferTabs = BUFFERS.map((b, idx) =>
        idx === activeBufferIdx ? `[${b.name}]` : ` ${b.name} `,
      ).join("");

      const filterBadge = searchQuery ? ` [/${searchQuery}]` : "";
      const reloadBadge = isReloading ? " [syncing...]" : "";
      const effectiveSortBy = currentBuffer().id === "unread" ? "msg" : sortBy;
      const sortBadge = ` [${effectiveSortBy} ${sortDir === "asc" ? "↑" : "↓"}]`;
      const headerText = ` ${bufferTabs} (${visible.length}/${allItems.length})${sortBadge}${filterBadge}${reloadBadge}`;

      term.moveTo(1, 1);
      term.bgWhite.black.bold(padOrTruncate(headerText, cols));
      term.bgWhite.eraseLineAfter();
      term.styleReset();

      if (mode === "SNOOZE_DATE" && visible[cursor]) {
        const target = visible[cursor];
        const snoozeRows = [
          {
            type: "title",
            text: padOrTruncate(`  Snooze topic: ${target.topicName}`, cols),
          },
          {
            type: "sub",
            text: padOrTruncate(
              "  Wakes early on new message, or once the selected date/time passes",
              cols,
            ),
          },
          { type: "blank", text: "" },
          ...activeSnoozePresets.map((p, i) => ({
            type: "preset",
            active: i === snoozeCursor,
            text: `[${p.shortcut}] ${p.label}`,
          })),
          { type: "blank", text: "" },
          {
            type: "sub",
            text: padOrTruncate(
              "  Press ':' for custom date/time (e.g. 18:30, 45m, 2026-12-25) • m = until msg • M = until mention",
              cols,
            ),
          },
        ];

        for (let r = 0; r < viewportHeight; r++) {
          term.moveTo(1, 2 + r).eraseLine();
          const row = snoozeRows[r];
          if (!row) {
            term.blue("~");
          } else if (row.type === "title") {
            term.yellow.bold(row.text);
          } else if (row.type === "sub") {
            term.dim(row.text);
          } else if (row.type === "preset") {
            const caret = row.active ? "> " : "  ";
            const body = padOrTruncate(row.text, cols - 2);
            if (row.active) {
              term.yellow.bold(caret);
              term.bgYellow.black.bold(body);
            } else {
              term(caret);
              term(body);
            }
          }
          term.styleReset();
        }
      } else {
        for (let r = 0; r < viewportHeight; r++) {
          term.moveTo(1, 2 + r).eraseLine();
          const idx = scrollOffset + r;

          if (idx >= displayRows.length) {
            if (visible.length === 0 && r === 0) {
              term.dim(
                padOrTruncate(
                  "  No topics in this buffer. Press 'gt' to switch view, 'r' to reload, or Esc to clear filter.",
                  cols,
                ),
              );
            } else {
              term.blue("~");
            }
            term.styleReset();
            continue;
          }

          const entry = displayRows[idx];
          if (entry.type === "header") {
            const sectionText = ` ── ${entry.label} (${entry.count}) `;
            term.yellow.bold(padOrTruncate(sectionText, cols));
            term.styleReset();
            continue;
          }

          const item = entry.item;
          const selected = entry.itemIndex === cursor;
          const { leftTitle, rightMeta } = formatTopicRow(item, cols);

          if (selected) {
            term.cyan.bold("> ");
            term.cyan.bold(leftTitle);
            term.cyan(rightMeta);
          } else if (item.hideMode !== null) {
            term("  ");
            term.dim(leftTitle + rightMeta);
          } else {
            term("  ");
            term(leftTitle);
            term.dim(rightMeta);
          }
          term.styleReset();
        }
      }

      term.moveTo(1, rows - 1).eraseLine();
      const badgeText = mode === "SNOOZE_DATE" ? " SNOOZE " : ` ${mode} `;
      if (mode === "NORMAL") term.bgCyan.black.bold(badgeText);
      else if (mode === "SEARCH") term.bgMagenta.black.bold(badgeText);
      else term.bgYellow.black.bold(badgeText);
      term.styleReset();

      const posLabel =
        visible.length > 0 ? ` ${cursor + 1}/${visible.length} ` : " 0/0 ";
      const middleWidth = Math.max(
        0,
        cols - badgeText.length - posLabel.length,
      );
      const middleText = padOrTruncate(` ${statusMsg}`, middleWidth);

      if (statusIsError) {
        term.red(middleText);
      } else {
        term(middleText);
      }
      term.styleReset();
      term.bgWhite.black.bold(posLabel);
      term.styleReset();

      term.moveTo(1, rows).eraseLine();
      if (mode === "COMMAND") {
        term(`:${commandBuffer}`);
        term.moveTo(Math.min(cols, commandBuffer.length + 2), rows);
        term.hideCursor(false);
      } else if (mode === "SEARCH") {
        term(`/${commandBuffer}`);
        term.moveTo(Math.min(cols, commandBuffer.length + 2), rows);
        term.hideCursor(false);
      } else if (mode === "SNOOZE_DATE") {
        term.dim(
          `1-${activeSnoozePresets.length} or ↑/↓: choose • ':' custom date/duration • Enter: confirm • Esc: cancel`,
        );
        term.styleReset();
      } else {
        term.dim(
          "gt/gT: switch view • :ls/:b • y/Y: copy link • h: hide • s: snooze • m/M: msg/mention • S: sort • r: reload",
        );
        term.styleReset();
      }
    };

    const applyRefreshedItems = (refreshed, previousKey) => {
      allItems = refreshed;
      const nextVisible = getVisibleData().visible;
      if (previousKey) {
        const keptIdx = nextVisible.findIndex(
          (item) => item.key === previousKey,
        );
        cursor = keptIdx !== -1 ? keptIdx : 0;
      } else {
        cursor = 0;
      }
      scrollOffset = 0;

      const activeMentions = allItems.filter(
        (i) => i.hasMention && i.hideMode === null,
      ).length;
      const unreadNoMention = allItems.filter(
        (i) => !i.hasMention && i.unreadCount > 0 && i.hideMode === null,
      ).length;
      const timeStr = formatTimestamp(Math.floor(Date.now() / 1000)).split(
        " ",
      )[1];
      setStatus(
        `Synced at ${timeStr} (${activeMentions} mentions, ${unreadNoMention} unread)`,
      );
    };

    const cleanup = () => {
      if (isClosed) return;
      isClosed = true;
      term.removeListener("key", onKey);
      term.removeListener("resize", render);
      term.grabInput(false);
      term.hideCursor(false);
      term.alternateScreenBuffer(false);
      resolve();
    };

    const applyHide = (target, hideMode, hideUntil = null) => {
      onHide(target, hideMode, hideUntil, onAuditError);
      target.applyHide(hideMode, hideUntil);

      if (hideMode === "forever") {
        setStatus(`Hidden forever: "${target.topicName}"`);
      } else if (hideMode === "until_message") {
        setStatus(`Hidden until new message: "${target.topicName}"`);
      } else if (hideMode === "until_mention") {
        setStatus(`Hidden until new mention/reply: "${target.topicName}"`);
      } else if (hideMode === "snooze" && hideUntil) {
        const untilStr = formatTimestamp(Math.floor(hideUntil / 1000));
        setStatus(
          `Hidden until new message or ${untilStr}: "${target.topicName}"`,
        );
      }
    };

    const triggerReload = async () => {
      if (isReloading) return;
      isReloading = true;
      const previousKey = getVisibleData().visible[cursor]?.key;
      setStatus("Reloading topics from Telegram...");
      render();

      try {
        const refreshed = await onReload((progressText) => {
          setStatus(progressText);
          render();
        });
        applyRefreshedItems(refreshed, previousKey);
      } catch (err) {
        setStatus(`Reload failed: ${err?.message || err}`, true);
      } finally {
        isReloading = false;
        render();
      }
    };

    const executeCommand = async (rawCmd) => {
      const trimmed = rawCmd.trim();
      const [cmd, ...args] = trimmed.split(/\s+/);
      const argStr = args.join(" ");
      const visible = getVisibleData().visible;
      const current = visible[cursor];

      switch (cmd) {
        case "":
          break;
        case "q":
        case "quit":
        case "exit":
          cleanup();
          return;
        case "r":
        case "reload":
        case "refresh":
          mode = "NORMAL";
          await triggerReload();
          return;
        case "o":
        case "open":
          if (!current) {
            setStatus("No topic selected", true);
          } else {
            try {
              onOpenUri(current.link, onAuditError);
              setStatus(`Opened: ${current.topicName}`);
            } catch (err) {
              setStatus(err?.message || String(err), true);
            }
          }
          break;
        case "h":
        case "hide":
        case "d":
        case "archive":
          if (!current) {
            setStatus("No topic selected", true);
          } else {
            applyHide(current, "forever");
          }
          break;
        case "s":
        case "snooze":
          if (!current) {
            setStatus("No topic selected", true);
          } else if (!argStr) {
            openSnoozeMenu();
            return;
          } else {
            const until = parseDateOrDurationInput(argStr);
            if (!until) {
              setStatus(
                `Invalid option "${argStr}" (try tomorrow, nw, 18:30, or 45m)`,
                true,
              );
            } else {
              applyHide(current, "snooze", until);
            }
          }
          break;
        case "m":
          if (!current) {
            setStatus("No topic selected", true);
          } else {
            applyHide(current, "until_message");
          }
          break;
        case "M":
        case "mention":
          if (!current) {
            setStatus("No topic selected", true);
          } else {
            applyHide(current, "until_mention");
          }
          break;
        case "u":
        case "unhide":
        case "unsnooze":
        case "unarchive":
          if (!current || current.hideMode === null) {
            setStatus("Selected topic is not hidden", true);
          } else {
            onUnhide(current, onAuditError);
            current.clearHide();
            setStatus(`Unhidden: ${current.topicName}`);
          }
          break;
        case "a":
        case "all":
          switchBuffer(activeBufferIdx === 1 ? 0 : 1);
          break;
        case "bn":
        case "bnext":
          switchBuffer(activeBufferIdx + 1);
          break;
        case "bp":
        case "bprev":
        case "bprevious":
          switchBuffer(activeBufferIdx - 1);
          break;
        case "bf":
        case "bfirst":
          switchBuffer(0);
          break;
        case "bl":
        case "blast":
          switchBuffer(BUFFERS.length - 1);
          break;
        case "b":
        case "buffer": {
          if (!argStr) {
            setStatus(`Current buffer: ${currentBuffer().name}`);
          } else if (argStr === "#") {
            switchBuffer(previousBufferIdx);
          } else if (/^\d+$/.test(argStr)) {
            const idx = Number(argStr) - 1;
            if (idx >= 0 && idx < BUFFERS.length) {
              switchBuffer(idx);
            } else {
              setStatus(`E86: Buffer ${argStr} does not exist`, true);
            }
          } else {
            const needle = argStr.toLowerCase();
            const foundIdx = BUFFERS.findIndex(
              (b) =>
                b.id.includes(needle) || b.name.toLowerCase().includes(needle),
            );
            if (foundIdx !== -1) {
              switchBuffer(foundIdx);
            } else {
              setStatus(`E94: No matching buffer for ${argStr}`, true);
            }
          }
          break;
        }
        case "ls":
        case "buffers": {
          const list = BUFFERS.map((b, idx) => {
            const flag =
              idx === activeBufferIdx
                ? "%a"
                : idx === previousBufferIdx
                  ? "#"
                  : " ";
            return `${idx + 1} ${flag} "${b.name}"`;
          }).join("  |  ");
          setStatus(list);
          break;
        }
        case "chats":
        case "groups":
        case "allowlist":
          setStatus(
            "Run `tg-mentions --select-chats` anytime to update allowed groups",
          );
          break;
        case "clear":
          searchQuery = "";
          setStatus("Filter cleared");
          break;
        case "sort": {
          const tokens = args.map((a) => a.toLowerCase());
          let nextBy = sortBy;
          let nextDir =
            tokens.length === 0
              ? sortDir === "desc"
                ? "asc"
                : "desc"
              : sortDir;
          let valid = true;

          for (const t of tokens) {
            if (t === "msg" || t === "message") nextBy = "msg";
            else if (t === "mention" || t === "@") nextBy = "mention";
            else if (t === "asc" || t === "desc") nextDir = t;
            else valid = false;
          }

          if (!valid) {
            setStatus(
              `Invalid sort "${argStr}" (use [msg|mention] [asc|desc])`,
              true,
            );
          } else {
            sortBy = nextBy;
            sortDir = nextDir;
            cursor = 0;
            scrollOffset = 0;
            setStatus(`Sorted by ${sortBy} date (${sortDir})`);
          }
          break;
        }
        case "help":
          setStatus(
            ":b [1|2|3|mentions|all|unread] | :bn/:bp | :ls | :hide | :sort [msg|mention] [asc|desc] | :r | :q",
          );
          break;
        case "y":
        case "copy":
        case "link":
          copyAndShowLink(current, argStr === "web");
          break;
        case "i":
        case "info":
        case "status":
          showTopicHideInfo(current);
          break;
        default:
          if (/^\d+$/.test(cmd)) {
            const targetIdx = Number(cmd) - 1;
            if (targetIdx >= 0 && targetIdx < visible.length) {
              cursor = targetIdx;
              setStatus(`Jumped to line ${cmd}`);
            } else {
              setStatus(`Line ${cmd} out of range`, true);
            }
          } else {
            setStatus(`Unknown command: :${cmd}`, true);
          }
      }

      mode = "NORMAL";
      render();
    };

    const onKey = async (name, matches, data) => {
      if (name === "CTRL_C") {
        cleanup();
        return;
      }

      if (mode === "COMMAND" || mode === "SEARCH") {
        if (name === "ESCAPE") {
          if (mode === "SEARCH") searchQuery = "";
          commandBuffer = "";
          mode = "NORMAL";
          render();
          return;
        }
        if (name === "ENTER" || name === "KP_ENTER") {
          const entered = commandBuffer;
          commandBuffer = "";
          if (mode === "SEARCH") {
            searchQuery = entered;
            cursor = 0;
            scrollOffset = 0;
            mode = "NORMAL";
            setStatus(entered ? `Filter: /${entered}` : "Filter cleared");
            render();
          } else {
            await executeCommand(entered);
          }
          return;
        }
        if (name === "BACKSPACE") {
          if (commandBuffer.length === 0) {
            mode = "NORMAL";
          } else {
            commandBuffer = commandBuffer.slice(0, -1);
            if (mode === "SEARCH") {
              searchQuery = commandBuffer;
              cursor = 0;
              scrollOffset = 0;
            }
          }
          render();
          return;
        }
        if (data?.isCharacter && name.length === 1) {
          commandBuffer += name;
          if (mode === "SEARCH") {
            searchQuery = commandBuffer;
            cursor = 0;
            scrollOffset = 0;
          }
          render();
        }
        return;
      }

      if (mode === "SNOOZE_DATE") {
        const selectHidePreset = (index) => {
          const preset = activeSnoozePresets[index];
          const visible = getVisibleData().visible;
          const target = visible[cursor];
          if (preset && target) {
            applyHide(target, preset.hideMode, preset.until);
          }
          mode = "NORMAL";
          render();
        };

        if (name === ":") {
          mode = "COMMAND";
          commandBuffer = "snooze ";
          render();
        } else if (name === "UP" || name === "k") {
          snoozeCursor =
            (snoozeCursor - 1 + activeSnoozePresets.length) %
            activeSnoozePresets.length;
          render();
        } else if (name === "DOWN" || name === "j") {
          snoozeCursor = (snoozeCursor + 1) % activeSnoozePresets.length;
          render();
        } else if (/^[1-9]$/.test(name)) {
          const idx = Number(name) - 1;
          if (idx < activeSnoozePresets.length) {
            selectHidePreset(idx);
          }
        } else if (name === "ESCAPE" || name === "q") {
          mode = "NORMAL";
          setStatus("Cancelled");
          render();
        } else if (name === "ENTER" || name === "KP_ENTER") {
          selectHidePreset(snoozeCursor);
        }
        return;
      }

      if (/^[1-9]$/.test(name) && !pendingG && !pendingBracket) {
        pendingCount += name;
        return;
      }

      if (name === "g") {
        if (pendingG) {
          cursor = 0;
          pendingG = false;
          pendingCount = "";
          render();
        } else {
          pendingG = true;
        }
        return;
      }

      if (pendingG) {
        pendingG = false;
        const count = pendingCount ? Number(pendingCount) : null;
        pendingCount = "";

        if (name === "t") {
          if (count !== null && count >= 1 && count <= BUFFERS.length) {
            switchBuffer(count - 1);
          } else {
            switchBuffer(activeBufferIdx + 1);
          }
          render();
          return;
        }
        if (name === "T") {
          switchBuffer(activeBufferIdx - 1);
          render();
          return;
        }
      }

      if (name === "]" || name === "[") {
        pendingBracket = name;
        pendingCount = "";
        return;
      }
      if (pendingBracket) {
        const bracket = pendingBracket;
        pendingBracket = null;
        if (name === "b") {
          switchBuffer(activeBufferIdx + (bracket === "]" ? 1 : -1));
          render();
          return;
        }
      }

      pendingCount = "";

      if (name === "CTRL_6" || name === "CTRL_CARET") {
        switchBuffer(previousBufferIdx);
        render();
        return;
      }

      const visible = getVisibleData().visible;

      if (name === "G") {
        cursor = Math.max(0, visible.length - 1);
        render();
      } else if (name === "UP" || name === "k") {
        if (visible.length > 0) {
          cursor = (cursor - 1 + visible.length) % visible.length;
          render();
        }
      } else if (name === "DOWN" || name === "j") {
        if (visible.length > 0) {
          cursor = (cursor + 1) % visible.length;
          render();
        }
      } else if (
        name === "ENTER" ||
        name === "RETURN" ||
        name === "KP_ENTER" ||
        name === "o"
      ) {
        const chosen = visible[cursor];
        if (chosen) {
          try {
            onOpenUri(chosen.link, onAuditError);
            setStatus(
              `Opened (${chosen.link.startsWith("tg://") ? "app" : "web"}): ${chosen.topicName}`,
            );
          } catch (err) {
            setStatus(err?.message || String(err), true);
          }
          render();
        }
      } else if (name === "O") {
        const chosen = visible[cursor];
        if (chosen) {
          try {
            onOpenUri(chosen.webLink, onAuditError);
            setStatus(`Opened (web): ${chosen.topicName}`);
          } catch (err) {
            setStatus(err?.message || String(err), true);
          }
          render();
        }
      } else if (name === "r") {
        await triggerReload();
      } else if (name === "h") {
        const target = visible[cursor];
        if (target) {
          applyHide(target, "forever");
          render();
        }
      } else if (name === "s") {
        if (visible[cursor]) {
          openSnoozeMenu();
        }
      } else if (name === "m") {
        const target = visible[cursor];
        if (target) {
          applyHide(target, "until_message");
          render();
        }
      } else if (name === "M") {
        const target = visible[cursor];
        if (target) {
          applyHide(target, "until_mention");
          render();
        }
      } else if (name === "S") {
        if (sortDir === "desc") {
          sortDir = "asc";
        } else {
          sortDir = "desc";
          sortBy = sortBy === "msg" ? "mention" : "msg";
        }
        cursor = 0;
        scrollOffset = 0;
        setStatus(`Sorted by ${sortBy} date (${sortDir})`);
        render();
      } else if (name === "u") {
        const target = visible[cursor];
        if (target && target.hideMode !== null) {
          onUnhide(target, onAuditError);
          target.clearHide();
          setStatus(`Unhidden: ${target.topicName}`);
          render();
        }
      } else if (name === "a") {
        switchBuffer(activeBufferIdx === 1 ? 0 : 1);
        render();
      } else if (name === ":") {
        mode = "COMMAND";
        commandBuffer = "";
        render();
      } else if (name === "/") {
        mode = "SEARCH";
        commandBuffer = searchQuery;
        render();
      } else if (name === "ESCAPE") {
        if (searchQuery) {
          searchQuery = "";
          setStatus("Filter cleared");
          render();
        }
      } else if (name === "q") {
        cleanup();
      } else if (name === "y") {
        copyAndShowLink(visible[cursor], false);
        render();
      } else if (name === "Y") {
        copyAndShowLink(visible[cursor], true);
        render();
      } else if (name === "i") {
        showTopicHideInfo(visible[cursor]);
        render();
      }
    };

    if (initialSyncPromise) {
      initialSyncPromise
        .then((refreshed) => {
          if (isClosed) return;
          const previousKey = getVisibleData().visible[cursor]?.key;
          applyRefreshedItems(refreshed, previousKey);
        })
        .catch((err) => {
          if (isClosed) return;
          setStatus(`Background sync failed: ${err?.message || err}`, true);
        })
        .finally(() => {
          isReloading = false;
          render();
        });
    }

    term.alternateScreenBuffer(true);
    term.grabInput(true);
    term.on("key", onKey);
    term.on("resize", render);
    render();
  });
}
