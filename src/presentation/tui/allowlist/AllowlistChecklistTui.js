import { sanitizeText } from "#domain/policies/TextSanitizer.js";
import { padOrTruncate, term } from "../shared/TerminalHelpers.js";
import { TuiShell } from "../shell/TuiShell.js";

/**
 * Loading screen shown inside TuiShell while Telegram forum supergroups are fetched.
 */
export class AllowlistLoadingScreen {
  constructor({ message = "Fetching forum supergroups from Telegram..." } = {}) {
    this.message = sanitizeText(message);
    this.shell = null;
  }

  mount(shell) {
    this.shell = shell;
    this.shell.retainSpinner();
  }

  unmount() {
    this.shell?.releaseSpinner();
    this.shell = null;
  }

  handleKey(name) {
    if (name === "CTRL_C") {
      this.shell?.dispose();
    }
  }

  render({ cols, rows, viewportHeight }) {
    const frame = this.shell?.spinnerFrame ?? "⠋";
    const midRow = Math.max(0, Math.floor(viewportHeight / 2) - 1);

    term.hideCursor(true);
    term.moveTo(1, 1);
    term.bgWhite.black.bold(
      padOrTruncate(" Configure Corporate Groups (loading...)", cols),
    );
    term.styleReset();

    for (let r = 0; r < viewportHeight; r++) {
      term.moveTo(1, 2 + r).eraseLine();
      if (r === midRow) {
        term.cyan.bold(padOrTruncate(`  ${frame} ${this.message}`, cols));
      } else {
        term.blue("~");
      }
      term.styleReset();
    }

    term.moveTo(1, rows - 1).eraseLine();
    term.bgCyan.black.bold(" ALLOWLIST ");
    term.styleReset();
    const posLabel = " 0/0 ";
    const middleWidth = Math.max(0, cols - 11 - posLabel.length);
    term(padOrTruncate(` ${this.message}`, middleWidth));
    term.styleReset();
    term.bgWhite.black.bold(posLabel);
    term.styleReset();

    term.moveTo(1, rows).eraseLine();
    term.dim("Ctrl+C: quit");
    term.styleReset();
  }
}

/**
 * Interactive checklist screen for selecting allowlisted Telegram forum supergroups.
 */
export class AllowlistChecklistScreen {
  constructor({ forums, existingAllowedIds, onComplete }) {
    this.forums = forums.map((f) => ({
      ...f,
      title: sanitizeText(f.title),
    }));
    this.selectedIds = new Set(
      this.forums
        .map((f) => f.chatId)
        .filter((id) => existingAllowedIds?.has(id)),
    );
    this.onComplete = onComplete;

    this.shell = null;
    this.cursor = 0;
    this.scrollOffset = 0;
    this.statusMsg =
      "Space: toggle • a: check/uncheck all • Enter: save to .env • q/Esc: cancel";
    this.statusIsError = false;
    this.isDone = false;
  }

  get totalRows() {
    return this.forums.length + 1;
  }

  mount(shell) {
    this.shell = shell;
  }

  unmount() {
    this.shell = null;
  }

  #finish(result) {
    if (this.isDone) return;
    this.isDone = true;
    this.onComplete?.(result);
  }

  #toggleAll() {
    if (this.selectedIds.size === this.forums.length) {
      this.selectedIds.clear();
      this.statusMsg = "Unchecked all groups";
    } else {
      for (const f of this.forums) this.selectedIds.add(f.chatId);
      this.statusMsg = `Checked all ${this.forums.length} groups`;
    }
    this.statusIsError = false;
  }

  handleKey(name) {
    if (name === "CTRL_C" || name === "ESCAPE" || name === "q") {
      this.#finish(null);
      return;
    }

    if (name === "UP" || name === "k") {
      this.cursor = (this.cursor - 1 + this.totalRows) % this.totalRows;
      this.shell?.requestRender();
    } else if (name === "DOWN" || name === "j") {
      this.cursor = (this.cursor + 1) % this.totalRows;
      this.shell?.requestRender();
    } else if (name === "g") {
      this.cursor = 0;
      this.shell?.requestRender();
    } else if (name === "G") {
      this.cursor = Math.max(0, this.totalRows - 1);
      this.shell?.requestRender();
    } else if (name === "a" || name === "A") {
      this.#toggleAll();
      this.shell?.requestRender();
    } else if (name === " ") {
      if (this.cursor === 0) {
        this.#toggleAll();
      } else {
        const target = this.forums[this.cursor - 1];
        if (this.selectedIds.has(target.chatId)) {
          this.selectedIds.delete(target.chatId);
          this.statusMsg = `Unchecked: ${target.title}`;
        } else {
          this.selectedIds.add(target.chatId);
          this.statusMsg = `Checked: ${target.title}`;
        }
        this.statusIsError = false;
      }
      this.shell?.requestRender();
    } else if (name === "ENTER" || name === "KP_ENTER") {
      if (this.selectedIds.size === 0) {
        this.statusMsg = "Select at least one corporate group before saving";
        this.statusIsError = true;
        this.shell?.requestRender();
        return;
      }
      this.#finish(new Set(this.selectedIds));
    }
  }

  render({ cols, rows, viewportHeight }) {
    if (this.cursor < this.scrollOffset) {
      this.scrollOffset = this.cursor;
    }
    if (this.cursor >= this.scrollOffset + viewportHeight) {
      this.scrollOffset = this.cursor - viewportHeight + 1;
    }

    term.hideCursor(true);
    term.moveTo(1, 1);
    const header = ` Configure Corporate Groups (${this.selectedIds.size}/${this.forums.length} selected)`;
    term.bgWhite.black.bold(padOrTruncate(header, cols));
    term.styleReset();

    const allChecked =
      this.forums.length > 0 && this.selectedIds.size === this.forums.length;

    for (let r = 0; r < viewportHeight; r++) {
      term.moveTo(1, 2 + r).eraseLine();
      const rowIdx = this.scrollOffset + r;

      if (rowIdx >= this.totalRows) {
        term.blue("~");
        term.styleReset();
        continue;
      }

      const isFocused = rowIdx === this.cursor;
      const caret = isFocused ? "> " : "  ";

      if (rowIdx === 0) {
        const box = allChecked ? "[x]" : "[ ]";
        const label = `${box} Check All (${this.forums.length} forum supergroups)`;
        const body = padOrTruncate(label, cols - 2);
        if (isFocused) {
          term.yellow.bold(caret);
          term.bgYellow.black.bold(body);
        } else {
          term(caret);
          term.bold(body);
        }
        term.styleReset();
      } else {
        const forum = this.forums[rowIdx - 1];
        const checked = this.selectedIds.has(forum.chatId);
        const box = checked ? "[x]" : "[ ]";
        const idTag = ` (${forum.chatId})`;
        const maxNameWidth = Math.max(10, cols - 2 - 4 - idTag.length);
        const titlePart = padOrTruncate(forum.title, maxNameWidth);
        const line = `${box} ${titlePart}${idTag}`;
        const body = padOrTruncate(line, cols - 2);

        if (isFocused) {
          term.cyan.bold(caret);
          term.cyan.bold(body);
        } else if (checked) {
          term(caret);
          term.green(body);
        } else {
          term(caret);
          term(body);
        }
        term.styleReset();
      }
    }

    term.moveTo(1, rows - 1).eraseLine();
    term.bgCyan.black.bold(" ALLOWLIST ");
    term.styleReset();
    const posLabel = ` ${this.cursor + 1}/${this.totalRows} `;
    const middleWidth = Math.max(0, cols - 11 - posLabel.length);
    const middleText = padOrTruncate(` ${this.statusMsg}`, middleWidth);
    if (this.statusIsError) {
      term.red(middleText);
    } else {
      term(middleText);
    }
    term.styleReset();
    term.bgWhite.black.bold(posLabel);
    term.styleReset();

    term.moveTo(1, rows).eraseLine();
    term.dim(
      "↑/↓ or j/k: move • Space: check/uncheck • a: check all • Enter: save • Esc: cancel",
    );
    term.styleReset();
  }
}

/**
 * Creates a selectForumsUi callback bound to an active TuiShell.
 * - mode: "replace" sets the screen as primary (initial setup)
 * - mode: "modal" pushes over the current screen and pops on finish (in-TUI :allowlist)
 */
export function createShellAllowlistSelector(shell, { mode = "replace" } = {}) {
  return (forums, existingAllowedIds) =>
    new Promise((resolve) => {
      const screen = new AllowlistChecklistScreen({
        forums,
        existingAllowedIds,
        onComplete: (result) => {
          if (mode === "modal") {
            shell.popScreen();
          }
          resolve(result);
        },
      });

      if (mode === "modal") {
        shell.pushScreen(screen);
      } else {
        shell.setScreen(screen);
      }
    });
}

/**
 * Standalone wrapper preserved for compatibility when invoked outside an existing TuiShell.
 */
export function runAllowlistChecklistTui(forums, existingAllowedIds) {
  if (!process.stdin.isTTY) {
    return Promise.reject(
      new Error("Interactive allowlist selector requires a TTY terminal."),
    );
  }

  const shell = new TuiShell();
  return new Promise((resolve) => {
    const screen = new AllowlistChecklistScreen({
      forums,
      existingAllowedIds,
      onComplete: (result) => {
        shell.dispose();
        resolve(result);
      },
    });
    shell.setScreen(screen);
    shell.start();
  });
}
