import { sanitizeText } from "#domain/policies/TextSanitizer.js";
import { formatSnoozeRemaining } from "#domain/value-objects/SnoozeSchedule.js";
import { formatTimestamp } from "#presentation/formatters/TimestampFormatter.js";
import { TopicListState } from "#presentation/state/TopicListState.js";
import { AllowlistLoadingScreen } from "../allowlist/AllowlistChecklistTui.js";
import { TuiShell } from "../shell/TuiShell.js";
import { TopicsTuiRenderer } from "./TopicsTuiRenderer.js";
import { VimKeymapHandler } from "./VimKeymapHandler.js";

export class TopicsScreen {
  constructor({
    initialItems = [],
    initialShowAll = false,
    initialSyncPromise = null,
    onReload,
    onHide,
    onUnhide,
    onOpenUri,
    onCopyLink,
    onOpenAllowlist = null,
  }) {
    this.onReload = onReload;
    this.onHide = onHide;
    this.onUnhide = onUnhide;
    this.onOpenUri = onOpenUri;
    this.onCopyLink = onCopyLink;
    this.onOpenAllowlist = onOpenAllowlist;

    this.shell = null;
    this.isUnmounted = false;
    this.hasSpinnerRetained = false;
    this.isOpeningAllowlist = false;

    this.loadingProgress = "";
    this.statusMsg = initialSyncPromise
      ? initialItems.length > 0
        ? "Loaded from encrypted cache • syncing latest topics..."
        : "Syncing topics from Telegram..."
      : "j/k: move • Enter: open • gt/gT: switch view • h: hide • s: snooze • :allowlist • r: reload";
    this.statusIsError = false;

    this.listState = new TopicListState({
      initialItems,
      initialBufferIdx: initialShowAll ? 1 : 0,
      isReloading: Boolean(initialSyncPromise),
    });
    this.renderer = new TopicsTuiRenderer();
    this.keymap = new VimKeymapHandler({
      listState: this.listState,
      dispatchAction: (action) => this.#dispatchAction(action),
    });

    if (initialSyncPromise) {
      this.attachInitialSync(initialSyncPromise);
    }
  }

  mount(shell) {
    this.shell = shell;
    this.isUnmounted = false;
    this.#syncSpinnerState();
  }

  unmount() {
    this.isUnmounted = true;
    if (this.hasSpinnerRetained && this.shell) {
      this.shell.releaseSpinner();
      this.hasSpinnerRetained = false;
    }
    this.shell = null;
  }

  #syncSpinnerState() {
    if (!this.shell || this.isUnmounted) return;
    if (this.listState.isReloading && !this.hasSpinnerRetained) {
      this.shell.retainSpinner();
      this.hasSpinnerRetained = true;
    } else if (!this.listState.isReloading && this.hasSpinnerRetained) {
      this.shell.releaseSpinner();
      this.hasSpinnerRetained = false;
    }
  }

  setStatus(msg, isError = false) {
    this.statusMsg = sanitizeText(msg);
    this.statusIsError = isError;
  }

  setSyncProgress(msg) {
    const clean = sanitizeText(msg);
    this.loadingProgress = clean;
    if (this.listState.isReloading) {
      this.setStatus(clean, false);
      this.shell?.requestRender();
    }
  }

  attachInitialSync(syncPromise) {
    if (!syncPromise) return;

    this.listState.isReloading = true;
    this.#syncSpinnerState();
    this.shell?.requestRender();

    syncPromise
      .then((refreshed) => {
        if (this.isUnmounted) return;
        const previousKey =
          this.listState.getVisibleData().visible[this.keymap.cursor]?.key;
        this.#applyRefreshedItems(refreshed, previousKey);
      })
      .catch((err) => {
        if (this.isUnmounted) return;
        this.setStatus(
          `Background sync failed: ${err?.message || err}`,
          true,
        );
      })
      .finally(() => {
        if (this.isUnmounted) return;
        this.listState.isReloading = false;
        this.loadingProgress = "";
        this.#syncSpinnerState();
        this.shell?.requestRender();
      });
  }

  async handleKey(name, data) {
    await this.keymap.handleKey(name, data);
  }

  render(dims) {
    if (this.isUnmounted) return;
    const { cols, rows, viewportHeight } = dims;
    const { visible, rows: displayRows } = this.listState.getVisibleData();

    this.keymap.clampCursor(visible.length);
    this.keymap.adjustScroll(displayRows, viewportHeight);

    this.renderer.render({
      cols,
      rows,
      viewportHeight,
      listState: this.listState,
      visible,
      displayRows,
      cursor: this.keymap.cursor,
      scrollOffset: this.keymap.scrollOffset,
      mode: this.keymap.mode,
      commandBuffer: this.keymap.commandBuffer,
      snoozeCursor: this.keymap.snoozeCursor,
      activeSnoozePresets: this.keymap.activeSnoozePresets,
      statusMsg: this.statusMsg,
      statusIsError: this.statusIsError,
      spinnerFrame: this.shell?.spinnerFrame ?? "⠋",
      loadingProgress: this.loadingProgress,
    });
  }

  #onAuditError = (err) => {
    this.setStatus(`Audit log write error: ${err?.message || err}`, true);
    this.shell?.requestRender();
  };

  #applyRefreshedItems(refreshed, previousKey) {
    const { activeMentions, unreadNoMention } =
      this.listState.applyRefreshedItems(refreshed);
    const nextVisible = this.listState.getVisibleData().visible;

    if (previousKey) {
      const keptIdx = nextVisible.findIndex((item) => item.key === previousKey);
      this.keymap.cursor = keptIdx !== -1 ? keptIdx : 0;
    } else {
      this.keymap.cursor = 0;
    }
    this.keymap.scrollOffset = 0;

    const timeStr = formatTimestamp(Math.floor(Date.now() / 1000)).split(
      " ",
    )[1];
    this.setStatus(
      `Synced at ${timeStr} (${activeMentions} mentions, ${unreadNoMention} unread)`,
    );
  }

  async triggerReload() {
    if (this.listState.isReloading) return;
    this.listState.isReloading = true;
    this.#syncSpinnerState();

    const previousKey =
      this.listState.getVisibleData().visible[this.keymap.cursor]?.key;
    this.loadingProgress = "Reloading topics from Telegram...";
    this.setStatus(this.loadingProgress);
    this.shell?.requestRender();

    try {
      const refreshed = await this.onReload((progressText) => {
        this.setSyncProgress(progressText);
      });
      this.#applyRefreshedItems(refreshed, previousKey);
    } catch (err) {
      this.setStatus(`Reload failed: ${err?.message || err}`, true);
    } finally {
      this.listState.isReloading = false;
      this.loadingProgress = "";
      this.#syncSpinnerState();
      this.shell?.requestRender();
    }
  }

  async #openAllowlistModal() {
    if (typeof this.onOpenAllowlist !== "function") {
      this.setStatus("Allowlist is locked by corporate policy", true);
      this.shell?.requestRender();
      return;
    }
    if (this.isOpeningAllowlist || !this.shell) return;

    this.isOpeningAllowlist = true;
    const loadingScreen = new AllowlistLoadingScreen();
    this.shell.pushScreen(loadingScreen);

    let updated = false;
    try {
      const chosen = await this.onOpenAllowlist();
      updated = Boolean(chosen && chosen.size > 0);
      if (updated) {
        this.setStatus(`Saved ${chosen.size} corporate group(s) — syncing...`);
      }
    } catch (err) {
      const msg = err?.message || String(err);
      if (/cancelled/i.test(msg)) {
        this.setStatus("Allowlist unchanged", false);
      } else {
        this.setStatus(msg, true);
      }
    } finally {
      if (this.shell?.activeScreen === loadingScreen) {
        this.shell.popScreen();
      }
      this.isOpeningAllowlist = false;
      this.shell?.requestRender();
    }

    if (updated) {
      await this.triggerReload();
    }
  }

  #applyHide(target, hideMode, hideUntil = null) {
    this.onHide(target, hideMode, hideUntil, this.#onAuditError);
    target.applyHide(hideMode, hideUntil);

    if (hideMode === "forever") {
      this.setStatus(`Hidden forever: "${target.topicName}"`);
    } else if (hideMode === "until_message") {
      this.setStatus(`Hidden until new message: "${target.topicName}"`);
    } else if (hideMode === "until_mention") {
      this.setStatus(`Hidden until new mention/reply: "${target.topicName}"`);
    } else if (hideMode === "snooze" && hideUntil) {
      const untilStr = formatTimestamp(Math.floor(hideUntil / 1000));
      this.setStatus(
        `Hidden until new message or ${untilStr}: "${target.topicName}"`,
      );
    }
  }

  #showTopicHideInfo(item) {
    if (!item) {
      this.setStatus("No topic selected", true);
      return;
    }
    if (item.hideMode === null) {
      this.setStatus(`Active: "${item.topicName}" (not hidden)`);
    } else if (item.hideMode === "forever") {
      this.setStatus(`Hidden forever: "${item.topicName}"`);
    } else if (item.hideMode === "until_message") {
      this.setStatus(`Hidden until next message: "${item.topicName}"`);
    } else if (item.hideMode === "until_mention") {
      this.setStatus(`Hidden until next mention/reply: "${item.topicName}"`);
    } else if (item.hideMode === "snooze") {
      const details = item.hideUntil
        ? formatSnoozeRemaining(item.hideUntil)
        : "unknown date";
      this.setStatus(
        `Snoozed until ${details} (or new message): "${item.topicName}"`,
      );
    }
  }

  #copyAndShowLink(item, useWeb = false) {
    if (!item) {
      this.setStatus("No topic selected", true);
      return;
    }
    const targetUrl = useWeb ? item.webLink : item.link;
    try {
      if (typeof this.onCopyLink === "function") {
        this.onCopyLink(targetUrl);
      }
      this.setStatus(`Copied: ${targetUrl}`);
    } catch (err) {
      this.setStatus(
        `Link (${err?.message || "no clipboard"}): ${targetUrl}`,
        true,
      );
    }
  }

  async #dispatchAction(action) {
    switch (action.type) {
      case "NOOP":
        break;
      case "RENDER":
        break;
      case "QUIT":
        this.shell?.dispose();
        return;
      case "STATUS":
        this.setStatus(action.message, Boolean(action.isError));
        break;
      case "RELOAD":
        await this.triggerReload();
        return;
      case "OPEN_SNOOZE_MENU":
        this.keymap.openSnoozeMenu();
        return;
      case "OPEN_ALLOWLIST":
        await this.#openAllowlistModal();
        return;
      case "OPEN": {
        const uri = action.useWeb ? action.topic.webLink : action.topic.link;
        try {
          this.onOpenUri(uri, this.#onAuditError);
          const label = action.useWeb
            ? "web"
            : uri.startsWith("tg://")
              ? "app"
              : "web";
          this.setStatus(`Opened (${label}): ${action.topic.topicName}`);
        } catch (err) {
          this.setStatus(err?.message || String(err), true);
        }
        break;
      }
      case "HIDE":
        this.#applyHide(action.topic, action.hideMode, action.hideUntil);
        break;
      case "UNHIDE":
        this.onUnhide(action.topic, this.#onAuditError);
        action.topic.clearHide();
        this.setStatus(`Unhidden: ${action.topic.topicName}`);
        break;
      case "SWITCH_BUFFER": {
        const { changed, buffer } = this.listState.switchBuffer(action.index);
        if (changed) {
          this.keymap.resetPosition();
          this.setStatus(`"${buffer.name}" (${buffer.title})`);
        }
        break;
      }
      case "CLEAR_FILTER":
        this.listState.clearSearchQuery();
        this.keymap.resetPosition();
        this.setStatus("Filter cleared");
        break;
      case "SET_SORT":
        this.listState.setSort(action.sortBy, action.sortDir);
        this.keymap.resetPosition();
        this.setStatus(`Sorted by ${action.sortBy} date (${action.sortDir})`);
        break;
      case "CYCLE_SORT": {
        const { sortBy, sortDir } = this.listState.cycleSort();
        this.keymap.resetPosition();
        this.setStatus(`Sorted by ${sortBy} date (${sortDir})`);
        break;
      }
      case "JUMP_CURSOR":
        this.keymap.cursor = action.cursor;
        this.setStatus(action.message);
        break;
      case "COPY_LINK":
        this.#copyAndShowLink(action.topic, action.useWeb);
        break;
      case "INFO":
        this.#showTopicHideInfo(action.topic);
        break;
    }

    this.shell?.requestRender();
  }
}

export function runVimTui(options) {
  if (!process.stdin.isTTY) {
    return Promise.resolve();
  }

  const shell = new TuiShell();
  const screen = new TopicsScreen(options);
  shell.setScreen(screen);
  shell.start();
  return shell.waitForClose();
}
