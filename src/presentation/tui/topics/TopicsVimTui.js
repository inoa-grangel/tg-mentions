import { sanitizeText } from "#domain/policies/TextSanitizer.js";
import { formatSnoozeRemaining } from "#domain/value-objects/SnoozeSchedule.js";
import { formatTimestamp } from "#presentation/formatters/TimestampFormatter.js";
import { TopicListState } from "#presentation/state/TopicListState.js";
import { term } from "../shared/TerminalHelpers.js";
import { TopicsTuiRenderer } from "./TopicsTuiRenderer.js";
import { VimKeymapHandler } from "./VimKeymapHandler.js";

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
    let isClosed = false;
    let statusMsg = initialSyncPromise
      ? "Loaded from encrypted cache • syncing latest topics..."
      : "j/k: move • Enter: open • gt/gT: switch view • h: hide • s: snooze • r: reload";
    let statusIsError = false;

    const listState = new TopicListState({
      initialItems,
      initialBufferIdx: initialShowAll ? 1 : 0,
      isReloading: Boolean(initialSyncPromise),
    });
    const renderer = new TopicsTuiRenderer();

    const setStatus = (msg, isError = false) => {
      statusMsg = sanitizeText(msg);
      statusIsError = isError;
    };

    const render = () => {
      if (isClosed) return;
      const rows = Math.max(12, term.height || 24);
      const viewportHeight = Math.max(3, rows - 3);
      const { visible, rows: displayRows } = listState.getVisibleData();

      keymap.clampCursor(visible.length);
      keymap.adjustScroll(displayRows, viewportHeight);

      renderer.render({
        listState,
        visible,
        displayRows,
        cursor: keymap.cursor,
        scrollOffset: keymap.scrollOffset,
        mode: keymap.mode,
        commandBuffer: keymap.commandBuffer,
        snoozeCursor: keymap.snoozeCursor,
        activeSnoozePresets: keymap.activeSnoozePresets,
        statusMsg,
        statusIsError,
      });
    };

    const onAuditError = (err) => {
      setStatus(`Audit log write error: ${err?.message || err}`, true);
      render();
    };

    const applyRefreshedItems = (refreshed, previousKey) => {
      const { activeMentions, unreadNoMention } =
        listState.applyRefreshedItems(refreshed);
      const nextVisible = listState.getVisibleData().visible;

      if (previousKey) {
        const keptIdx = nextVisible.findIndex(
          (item) => item.key === previousKey,
        );
        keymap.cursor = keptIdx !== -1 ? keptIdx : 0;
      } else {
        keymap.cursor = 0;
      }
      keymap.scrollOffset = 0;

      const timeStr = formatTimestamp(Math.floor(Date.now() / 1000)).split(
        " ",
      )[1];
      setStatus(
        `Synced at ${timeStr} (${activeMentions} mentions, ${unreadNoMention} unread)`,
      );
    };

    const triggerReload = async () => {
      if (listState.isReloading) return;
      listState.isReloading = true;
      const previousKey =
        listState.getVisibleData().visible[keymap.cursor]?.key;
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
        listState.isReloading = false;
        render();
      }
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

    const dispatchAction = async (action) => {
      switch (action.type) {
        case "NOOP":
          break;
        case "RENDER":
          break;
        case "QUIT":
          cleanup();
          return;
        case "STATUS":
          setStatus(action.message, Boolean(action.isError));
          break;
        case "RELOAD":
          await triggerReload();
          return;
        case "OPEN_SNOOZE_MENU":
          keymap.openSnoozeMenu();
          return;
        case "OPEN": {
          const uri = action.useWeb ? action.topic.webLink : action.topic.link;
          try {
            onOpenUri(uri, onAuditError);
            const label = action.useWeb
              ? "web"
              : uri.startsWith("tg://")
                ? "app"
                : "web";
            setStatus(`Opened (${label}): ${action.topic.topicName}`);
          } catch (err) {
            setStatus(err?.message || String(err), true);
          }
          break;
        }
        case "HIDE":
          applyHide(action.topic, action.hideMode, action.hideUntil);
          break;
        case "UNHIDE":
          onUnhide(action.topic, onAuditError);
          action.topic.clearHide();
          setStatus(`Unhidden: ${action.topic.topicName}`);
          break;
        case "SWITCH_BUFFER": {
          const { changed, buffer } = listState.switchBuffer(action.index);
          if (changed) {
            keymap.resetPosition();
            setStatus(`"${buffer.name}" (${buffer.title})`);
          }
          break;
        }
        case "CLEAR_FILTER":
          listState.clearSearchQuery();
          keymap.resetPosition();
          setStatus("Filter cleared");
          break;
        case "SET_SORT":
          listState.setSort(action.sortBy, action.sortDir);
          keymap.resetPosition();
          setStatus(`Sorted by ${action.sortBy} date (${action.sortDir})`);
          break;
        case "CYCLE_SORT": {
          const { sortBy, sortDir } = listState.cycleSort();
          keymap.resetPosition();
          setStatus(`Sorted by ${sortBy} date (${sortDir})`);
          break;
        }
        case "JUMP_CURSOR":
          keymap.cursor = action.cursor;
          setStatus(action.message);
          break;
        case "COPY_LINK":
          copyAndShowLink(action.topic, action.useWeb);
          break;
        case "INFO":
          showTopicHideInfo(action.topic);
          break;
      }

      render();
    };

    const keymap = new VimKeymapHandler({ listState, dispatchAction });

    const onKey = (name, _matches, data) => {
      keymap.handleKey(name, data);
    };

    if (initialSyncPromise) {
      initialSyncPromise
        .then((refreshed) => {
          if (isClosed) return;
          const previousKey =
            listState.getVisibleData().visible[keymap.cursor]?.key;
          applyRefreshedItems(refreshed, previousKey);
        })
        .catch((err) => {
          if (isClosed) return;
          setStatus(`Background sync failed: ${err?.message || err}`, true);
        })
        .finally(() => {
          listState.isReloading = false;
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
