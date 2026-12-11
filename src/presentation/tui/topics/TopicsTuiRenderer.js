import { formatTimestamp } from "#presentation/formatters/TimestampFormatter.js";
import { TOPIC_BUFFERS } from "#presentation/state/TopicListState.js";
import { padOrTruncate, stringWidth, term } from "../shared/TerminalHelpers.js";

function formatTopicRow(item, cols, bufferId, effectiveSortBy) {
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

  const dateLabel =
    effectiveSortBy === "mention"
      ? formatTimestamp(item.lastMentionDate ?? item.lastMessageDate)
      : item.lastMsgFormatted;
  const dateCol = padOrTruncate(dateLabel, 16);

  const groupColWidth = Math.max(14, Math.min(24, Math.floor(cols * 0.22)));
  const groupCol = padOrTruncate(item.groupTitle, groupColWidth);

  const hasStatusCol = bufferId === "all" || statusBadge.length > 0;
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
}

function renderHeader({
  cols,
  activeBufferIdx,
  visibleCount,
  totalCount,
  effectiveSortBy,
  sortDir,
  searchQuery,
  isReloading,
  spinnerFrame,
}) {
  const bufferTabs = TOPIC_BUFFERS.map((b, idx) =>
    idx === activeBufferIdx ? `[${b.name}]` : ` ${b.name} `,
  ).join("");

  const filterBadge = searchQuery ? ` [/${searchQuery}]` : "";
  const reloadBadge = isReloading ? ` [${spinnerFrame} syncing...]` : "";
  const sortBadge = ` [${effectiveSortBy} ${sortDir === "asc" ? "↑" : "↓"}]`;
  const headerText = ` ${bufferTabs} (${visibleCount}/${totalCount})${sortBadge}${filterBadge}${reloadBadge}`;

  term.moveTo(1, 1);
  term.bgWhite.black.bold(padOrTruncate(headerText, cols));
  term.bgWhite.eraseLineAfter();
  term.styleReset();
}

function renderSnoozeMenu({
  cols,
  viewportHeight,
  targetTopic,
  presets,
  snoozeCursor,
}) {
  const snoozeRows = [
    {
      type: "title",
      text: padOrTruncate(`  Snooze topic: ${targetTopic.topicName}`, cols),
    },
    {
      type: "sub",
      text: padOrTruncate(
        "  Wakes early on new message, or once the selected date/time passes",
        cols,
      ),
    },
    { type: "blank", text: "" },
    ...presets.map((p, i) => ({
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
}

function renderTopicRows({
  cols,
  viewportHeight,
  displayRows,
  visibleCount,
  scrollOffset,
  cursor,
  bufferId,
  effectiveSortBy,
  isReloading,
  spinnerFrame,
  loadingProgress,
}) {
  const emptyMidRow = Math.max(0, Math.floor(viewportHeight / 2) - 1);

  for (let r = 0; r < viewportHeight; r++) {
    term.moveTo(1, 2 + r).eraseLine();
    const idx = scrollOffset + r;

    if (idx >= displayRows.length) {
      if (visibleCount === 0 && isReloading && r === emptyMidRow) {
        const msg = loadingProgress || "Syncing topics from Telegram...";
        term.cyan.bold(padOrTruncate(`  ${spinnerFrame} ${msg}`, cols));
      } else if (visibleCount === 0 && isReloading && r === emptyMidRow + 1) {
        term.dim(
          padOrTruncate(
            "    You can switch views (gt/gT) or run :allowlist while syncing.",
            cols,
          ),
        );
      } else if (visibleCount === 0 && !isReloading && r === 0) {
        term.dim(
          padOrTruncate(
            "  No topics in this buffer. Press 'gt' to switch view, 'r' to reload, ':allowlist' for groups, or Esc to clear filter.",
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
    const { leftTitle, rightMeta } = formatTopicRow(
      item,
      cols,
      bufferId,
      effectiveSortBy,
    );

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

function renderStatusBar({
  cols,
  rows,
  mode,
  visibleCount,
  cursor,
  statusMsg,
  statusIsError,
}) {
  term.moveTo(1, rows - 1).eraseLine();
  const badgeText = mode === "SNOOZE_DATE" ? " SNOOZE " : ` ${mode} `;
  if (mode === "NORMAL") term.bgCyan.black.bold(badgeText);
  else if (mode === "SEARCH") term.bgMagenta.black.bold(badgeText);
  else term.bgYellow.black.bold(badgeText);
  term.styleReset();

  const posLabel =
    visibleCount > 0 ? ` ${cursor + 1}/${visibleCount} ` : " 0/0 ";
  const middleWidth = Math.max(0, cols - badgeText.length - posLabel.length);
  const middleText = padOrTruncate(` ${statusMsg}`, middleWidth);

  if (statusIsError) {
    term.red(middleText);
  } else {
    term(middleText);
  }
  term.styleReset();
  term.bgWhite.black.bold(posLabel);
  term.styleReset();
}

function renderCommandBar({ cols, rows, mode, commandBuffer, presetsCount }) {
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
      `1-${presetsCount} or ↑/↓: choose • ':' custom date/duration • Enter: confirm • Esc: cancel`,
    );
    term.styleReset();
  } else {
    term.dim(
      "gt/gT: view • :allowlist • y/Y: copy • h: hide • s: snooze • m/M: msg/@ • S: sort • r: reload",
    );
    term.styleReset();
  }
}

export class TopicsTuiRenderer {
  render(viewState) {
    const cols = viewState.cols ?? Math.max(40, term.width || 80);
    const rows = viewState.rows ?? Math.max(12, term.height || 24);
    const viewportHeight =
      viewState.viewportHeight ?? Math.max(3, rows - 3);

    const {
      listState,
      visible,
      displayRows,
      cursor,
      scrollOffset,
      mode,
      commandBuffer,
      snoozeCursor,
      activeSnoozePresets,
      statusMsg,
      statusIsError,
      spinnerFrame = "⠋",
      loadingProgress = "",
    } = viewState;

    term.hideCursor(true);

    renderHeader({
      cols,
      activeBufferIdx: listState.activeBufferIdx,
      visibleCount: visible.length,
      totalCount: listState.allItems.length,
      effectiveSortBy: listState.effectiveSortBy,
      sortDir: listState.sortDir,
      searchQuery: listState.searchQuery,
      isReloading: listState.isReloading,
      spinnerFrame,
    });

    if (mode === "SNOOZE_DATE" && visible[cursor]) {
      renderSnoozeMenu({
        cols,
        viewportHeight,
        targetTopic: visible[cursor],
        presets: activeSnoozePresets,
        snoozeCursor,
      });
    } else {
      renderTopicRows({
        cols,
        viewportHeight,
        displayRows,
        visibleCount: visible.length,
        scrollOffset,
        cursor,
        bufferId: listState.currentBuffer.id,
        effectiveSortBy: listState.effectiveSortBy,
        isReloading: listState.isReloading,
        spinnerFrame,
        loadingProgress,
      });
    }

    renderStatusBar({
      cols,
      rows,
      mode,
      visibleCount: visible.length,
      cursor,
      statusMsg,
      statusIsError,
    });

    renderCommandBar({
      cols,
      rows,
      mode,
      commandBuffer,
      presetsCount: activeSnoozePresets.length,
    });
  }
}
