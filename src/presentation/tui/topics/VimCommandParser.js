import { parseDateOrDurationInput } from "#domain/value-objects/SnoozeSchedule.js";
import { TOPIC_BUFFERS } from "#presentation/state/TopicListState.js";

/**
 * Pure parser for Vim ':' commands.
 * Returns an action descriptor object for the TUI controller to execute.
 */
export function parseVimCommand(
  rawCmd,
  { currentItem, visibleCount, listState },
) {
  const trimmed = rawCmd.trim();
  const [cmd, ...args] = trimmed.split(/\s+/);
  const argStr = args.join(" ");

  switch (cmd) {
    case "":
      return { type: "NOOP" };

    case "q":
    case "quit":
    case "exit":
      return { type: "QUIT" };

    case "r":
    case "reload":
    case "refresh":
      return { type: "RELOAD" };

    case "o":
    case "open":
      if (!currentItem) {
        return { type: "STATUS", message: "No topic selected", isError: true };
      }
      return { type: "OPEN", topic: currentItem, useWeb: false };

    case "h":
    case "hide":
    case "d":
    case "archive":
      if (!currentItem) {
        return { type: "STATUS", message: "No topic selected", isError: true };
      }
      return {
        type: "HIDE",
        topic: currentItem,
        hideMode: "forever",
        hideUntil: null,
      };

    case "s":
    case "snooze": {
      if (!currentItem) {
        return { type: "STATUS", message: "No topic selected", isError: true };
      }
      if (!argStr) {
        return { type: "OPEN_SNOOZE_MENU" };
      }
      const until = parseDateOrDurationInput(argStr);
      if (!until) {
        return {
          type: "STATUS",
          message: `Invalid option "${argStr}" (try tomorrow, nw, 18:30, or 45m)`,
          isError: true,
        };
      }
      return {
        type: "HIDE",
        topic: currentItem,
        hideMode: "snooze",
        hideUntil: until,
      };
    }

    case "m":
      if (!currentItem) {
        return { type: "STATUS", message: "No topic selected", isError: true };
      }
      return {
        type: "HIDE",
        topic: currentItem,
        hideMode: "until_message",
        hideUntil: null,
      };

    case "M":
    case "mention":
      if (!currentItem) {
        return { type: "STATUS", message: "No topic selected", isError: true };
      }
      return {
        type: "HIDE",
        topic: currentItem,
        hideMode: "until_mention",
        hideUntil: null,
      };

    case "u":
    case "unhide":
    case "unsnooze":
    case "unarchive":
      if (!currentItem || currentItem.hideMode === null) {
        return {
          type: "STATUS",
          message: "Selected topic is not hidden",
          isError: true,
        };
      }
      return { type: "UNHIDE", topic: currentItem };

    case "a":
    case "all":
      return {
        type: "SWITCH_BUFFER",
        index: listState.activeBufferIdx === 1 ? 0 : 1,
      };

    case "bn":
    case "bnext":
      return { type: "SWITCH_BUFFER", index: listState.activeBufferIdx + 1 };

    case "bp":
    case "bprev":
    case "bprevious":
      return { type: "SWITCH_BUFFER", index: listState.activeBufferIdx - 1 };

    case "bf":
    case "bfirst":
      return { type: "SWITCH_BUFFER", index: 0 };

    case "bl":
    case "blast":
      return { type: "SWITCH_BUFFER", index: TOPIC_BUFFERS.length - 1 };

    case "b":
    case "buffer": {
      if (!argStr) {
        return {
          type: "STATUS",
          message: `Current buffer: ${listState.currentBuffer.name}`,
          isError: false,
        };
      }
      if (argStr === "#") {
        return { type: "SWITCH_BUFFER", index: listState.previousBufferIdx };
      }
      if (/^\d+$/.test(argStr)) {
        const idx = Number(argStr) - 1;
        if (idx >= 0 && idx < TOPIC_BUFFERS.length) {
          return { type: "SWITCH_BUFFER", index: idx };
        }
        return {
          type: "STATUS",
          message: `E86: Buffer ${argStr} does not exist`,
          isError: true,
        };
      }
      const needle = argStr.toLowerCase();
      const foundIdx = TOPIC_BUFFERS.findIndex(
        (b) => b.id.includes(needle) || b.name.toLowerCase().includes(needle),
      );
      if (foundIdx !== -1) {
        return { type: "SWITCH_BUFFER", index: foundIdx };
      }
      return {
        type: "STATUS",
        message: `E94: No matching buffer for ${argStr}`,
        isError: true,
      };
    }

    case "ls":
    case "buffers": {
      const list = TOPIC_BUFFERS.map((b, idx) => {
        const flag =
          idx === listState.activeBufferIdx
            ? "%a"
            : idx === listState.previousBufferIdx
              ? "#"
              : " ";
        return `${idx + 1} ${flag} "${b.name}"`;
      }).join("  |  ");
      return { type: "STATUS", message: list, isError: false };
    }

    case "chats":
    case "groups":
    case "allowlist":
      return {
        type: "STATUS",
        message:
          "Run `tg-mentions --select-chats` anytime to update allowed groups",
        isError: false,
      };

    case "clear":
      return { type: "CLEAR_FILTER" };

    case "sort": {
      const tokens = args.map((a) => a.toLowerCase());
      let nextBy = listState.sortBy;
      let nextDir =
        tokens.length === 0
          ? listState.sortDir === "desc"
            ? "asc"
            : "desc"
          : listState.sortDir;

      for (const t of tokens) {
        if (t === "msg" || t === "message") nextBy = "msg";
        else if (t === "mention" || t === "@") nextBy = "mention";
        else if (t === "asc" || t === "desc") nextDir = t;
        else {
          return {
            type: "STATUS",
            message: `Invalid sort "${argStr}" (use [msg|mention] [asc|desc])`,
            isError: true,
          };
        }
      }

      return { type: "SET_SORT", sortBy: nextBy, sortDir: nextDir };
    }

    case "help":
      return {
        type: "STATUS",
        message:
          ":b [1|2|3|mentions|all|unread] | :bn/:bp | :ls | :hide | :sort [msg|mention] [asc|desc] | :r | :q",
        isError: false,
      };

    case "y":
    case "copy":
    case "link":
      return {
        type: "COPY_LINK",
        topic: currentItem,
        useWeb: argStr === "web",
      };

    case "i":
    case "info":
    case "status":
      return { type: "INFO", topic: currentItem };

    default:
      if (/^\d+$/.test(cmd)) {
        const targetIdx = Number(cmd) - 1;
        if (targetIdx >= 0 && targetIdx < visibleCount) {
          return {
            type: "JUMP_CURSOR",
            cursor: targetIdx,
            message: `Jumped to line ${cmd}`,
          };
        }
        return {
          type: "STATUS",
          message: `Line ${cmd} out of range`,
          isError: true,
        };
      }
      return {
        type: "STATUS",
        message: `Unknown command: :${cmd}`,
        isError: true,
      };
  }
}
