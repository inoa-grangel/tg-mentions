import { getSnoozePresets } from "#domain/value-objects/SnoozeSchedule.js";
import { TOPIC_BUFFERS } from "#presentation/state/TopicListState.js";
import { parseVimCommand } from "./VimCommandParser.js";

export class VimKeymapHandler {
  constructor({ listState, dispatchAction }) {
    this.listState = listState;
    this.dispatchAction = dispatchAction;

    this.mode = "NORMAL";
    this.commandBuffer = "";
    this.pendingG = false;
    this.pendingCount = "";
    this.pendingBracket = null;

    this.cursor = 0;
    this.scrollOffset = 0;
    this.snoozeCursor = 0;
    this.activeSnoozePresets = [];
  }

  resetPosition() {
    this.cursor = 0;
    this.scrollOffset = 0;
  }

  clampCursor(visibleLength) {
    if (this.cursor >= visibleLength) {
      this.cursor = Math.max(0, visibleLength - 1);
    }
  }

  adjustScroll(displayRows, viewportHeight) {
    const selectedRowIdx = displayRows.findIndex(
      (r) => r.type === "item" && r.itemIndex === this.cursor,
    );
    const activeRow = selectedRowIdx !== -1 ? selectedRowIdx : 0;

    if (activeRow < this.scrollOffset) {
      this.scrollOffset = activeRow;
    }
    if (activeRow >= this.scrollOffset + viewportHeight) {
      this.scrollOffset = activeRow - viewportHeight + 1;
    }
    if (this.scrollOffset === 1 && displayRows[0]?.type === "header") {
      this.scrollOffset = 0;
    }
  }

  openSnoozeMenu() {
    this.activeSnoozePresets = getSnoozePresets();
    this.snoozeCursor = 0;
    this.mode = "SNOOZE_DATE";
    this.dispatchAction({ type: "RENDER" });
  }

  async handleKey(name, data) {
    if (name === "CTRL_C") {
      await this.dispatchAction({ type: "QUIT" });
      return;
    }

    if (this.mode === "COMMAND" || this.mode === "SEARCH") {
      await this.#handlePromptKey(name, data);
      return;
    }

    if (this.mode === "SNOOZE_DATE") {
      await this.#handleSnoozeKey(name);
      return;
    }

    await this.#handleNormalKey(name);
  }

  async #handlePromptKey(name, data) {
    if (name === "ESCAPE") {
      if (this.mode === "SEARCH") {
        this.listState.clearSearchQuery();
      }
      this.commandBuffer = "";
      this.mode = "NORMAL";
      await this.dispatchAction({ type: "RENDER" });
      return;
    }

    if (name === "ENTER" || name === "KP_ENTER") {
      const entered = this.commandBuffer;
      this.commandBuffer = "";

      if (this.mode === "SEARCH") {
        this.listState.setSearchQuery(entered);
        this.resetPosition();
        this.mode = "NORMAL";
        await this.dispatchAction({
          type: "STATUS",
          message: entered ? `Filter: /${entered}` : "Filter cleared",
          isError: false,
        });
      } else {
        const { visible } = this.listState.getVisibleData();
        const action = parseVimCommand(entered, {
          currentItem: visible[this.cursor],
          visibleCount: visible.length,
          listState: this.listState,
        });
        this.mode = "NORMAL";
        await this.dispatchAction(action);
      }
      return;
    }

    if (name === "BACKSPACE") {
      if (this.commandBuffer.length === 0) {
        this.mode = "NORMAL";
      } else {
        this.commandBuffer = this.commandBuffer.slice(0, -1);
        if (this.mode === "SEARCH") {
          this.listState.setSearchQuery(this.commandBuffer);
          this.resetPosition();
        }
      }
      await this.dispatchAction({ type: "RENDER" });
      return;
    }

    if (data?.isCharacter && name.length === 1) {
      this.commandBuffer += name;
      if (this.mode === "SEARCH") {
        this.listState.setSearchQuery(this.commandBuffer);
        this.resetPosition();
      }
      await this.dispatchAction({ type: "RENDER" });
    }
  }

  async #handleSnoozeKey(name) {
    const selectPreset = async (index) => {
      const preset = this.activeSnoozePresets[index];
      const { visible } = this.listState.getVisibleData();
      const target = visible[this.cursor];
      this.mode = "NORMAL";

      if (preset && target) {
        await this.dispatchAction({
          type: "HIDE",
          topic: target,
          hideMode: preset.hideMode,
          hideUntil: preset.until,
        });
      } else {
        await this.dispatchAction({ type: "RENDER" });
      }
    };

    if (name === ":") {
      this.mode = "COMMAND";
      this.commandBuffer = "snooze ";
      await this.dispatchAction({ type: "RENDER" });
    } else if (name === "UP" || name === "k") {
      this.snoozeCursor =
        (this.snoozeCursor - 1 + this.activeSnoozePresets.length) %
        this.activeSnoozePresets.length;
      await this.dispatchAction({ type: "RENDER" });
    } else if (name === "DOWN" || name === "j") {
      this.snoozeCursor =
        (this.snoozeCursor + 1) % this.activeSnoozePresets.length;
      await this.dispatchAction({ type: "RENDER" });
    } else if (/^[1-9]$/.test(name)) {
      const idx = Number(name) - 1;
      if (idx < this.activeSnoozePresets.length) {
        await selectPreset(idx);
      }
    } else if (name === "ESCAPE" || name === "q") {
      this.mode = "NORMAL";
      await this.dispatchAction({
        type: "STATUS",
        message: "Cancelled",
        isError: false,
      });
    } else if (name === "ENTER" || name === "KP_ENTER") {
      await selectPreset(this.snoozeCursor);
    }
  }

  async #handleNormalKey(name) {
    if (/^[1-9]$/.test(name) && !this.pendingG && !this.pendingBracket) {
      this.pendingCount += name;
      return;
    }

    if (name === "g") {
      if (this.pendingG) {
        this.cursor = 0;
        this.pendingG = false;
        this.pendingCount = "";
        await this.dispatchAction({ type: "RENDER" });
      } else {
        this.pendingG = true;
      }
      return;
    }

    if (this.pendingG) {
      this.pendingG = false;
      const count = this.pendingCount ? Number(this.pendingCount) : null;
      this.pendingCount = "";

      if (name === "t") {
        const targetIdx =
          count !== null && count >= 1 && count <= TOPIC_BUFFERS.length
            ? count - 1
            : this.listState.activeBufferIdx + 1;
        await this.dispatchAction({ type: "SWITCH_BUFFER", index: targetIdx });
        return;
      }
      if (name === "T") {
        await this.dispatchAction({
          type: "SWITCH_BUFFER",
          index: this.listState.activeBufferIdx - 1,
        });
        return;
      }
    }

    if (name === "]" || name === "[") {
      this.pendingBracket = name;
      this.pendingCount = "";
      return;
    }

    if (this.pendingBracket) {
      const bracket = this.pendingBracket;
      this.pendingBracket = null;
      if (name === "b") {
        await this.dispatchAction({
          type: "SWITCH_BUFFER",
          index: this.listState.activeBufferIdx + (bracket === "]" ? 1 : -1),
        });
        return;
      }
    }

    this.pendingCount = "";

    if (name === "CTRL_6" || name === "CTRL_CARET") {
      await this.dispatchAction({
        type: "SWITCH_BUFFER",
        index: this.listState.previousBufferIdx,
      });
      return;
    }

    const { visible } = this.listState.getVisibleData();
    const current = visible[this.cursor];

    if (name === "G") {
      this.cursor = Math.max(0, visible.length - 1);
      await this.dispatchAction({ type: "RENDER" });
    } else if (name === "UP" || name === "k") {
      if (visible.length > 0) {
        this.cursor = (this.cursor - 1 + visible.length) % visible.length;
        await this.dispatchAction({ type: "RENDER" });
      }
    } else if (name === "DOWN" || name === "j") {
      if (visible.length > 0) {
        this.cursor = (this.cursor + 1) % visible.length;
        await this.dispatchAction({ type: "RENDER" });
      }
    } else if (
      name === "ENTER" ||
      name === "RETURN" ||
      name === "KP_ENTER" ||
      name === "o"
    ) {
      if (current) {
        await this.dispatchAction({
          type: "OPEN",
          topic: current,
          useWeb: false,
        });
      }
    } else if (name === "O") {
      if (current) {
        await this.dispatchAction({
          type: "OPEN",
          topic: current,
          useWeb: true,
        });
      }
    } else if (name === "r") {
      await this.dispatchAction({ type: "RELOAD" });
    } else if (name === "h") {
      if (current) {
        await this.dispatchAction({
          type: "HIDE",
          topic: current,
          hideMode: "forever",
          hideUntil: null,
        });
      }
    } else if (name === "s") {
      if (current) {
        this.openSnoozeMenu();
      }
    } else if (name === "m") {
      if (current) {
        await this.dispatchAction({
          type: "HIDE",
          topic: current,
          hideMode: "until_message",
          hideUntil: null,
        });
      }
    } else if (name === "M") {
      if (current) {
        await this.dispatchAction({
          type: "HIDE",
          topic: current,
          hideMode: "until_mention",
          hideUntil: null,
        });
      }
    } else if (name === "S") {
      await this.dispatchAction({ type: "CYCLE_SORT" });
    } else if (name === "u") {
      if (current && current.hideMode !== null) {
        await this.dispatchAction({ type: "UNHIDE", topic: current });
      }
    } else if (name === "a") {
      await this.dispatchAction({
        type: "SWITCH_BUFFER",
        index: this.listState.activeBufferIdx === 1 ? 0 : 1,
      });
    } else if (name === ":") {
      this.mode = "COMMAND";
      this.commandBuffer = "";
      await this.dispatchAction({ type: "RENDER" });
    } else if (name === "/") {
      this.mode = "SEARCH";
      this.commandBuffer = this.listState.searchQuery;
      await this.dispatchAction({ type: "RENDER" });
    } else if (name === "ESCAPE") {
      if (this.listState.searchQuery) {
        await this.dispatchAction({ type: "CLEAR_FILTER" });
      }
    } else if (name === "q") {
      await this.dispatchAction({ type: "QUIT" });
    } else if (name === "y") {
      await this.dispatchAction({
        type: "COPY_LINK",
        topic: current,
        useWeb: false,
      });
    } else if (name === "Y") {
      await this.dispatchAction({
        type: "COPY_LINK",
        topic: current,
        useWeb: true,
      });
    } else if (name === "i") {
      await this.dispatchAction({ type: "INFO", topic: current });
    }
  }
}
