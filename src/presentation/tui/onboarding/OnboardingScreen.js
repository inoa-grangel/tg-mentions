import { sanitizeText } from "#domain/policies/TextSanitizer.js";
import { padOrTruncate, stringWidth, term } from "../shared/TerminalHelpers.js";

/**
 * Interactive setup and Telegram authentication screen rendered inside TuiShell.
 * Bridges async credential/TDLib prompt callbacks with an inline TUI input flow.
 */
export class OnboardingScreen {
  constructor() {
    this.shell = null;
    this.isUnmounted = false;

    this.stage = "CONNECTING"; // "API_CREDENTIALS" | "TELEGRAM_LOGIN" | "CONNECTING"
    this.completedNotes = [];
    this.statusMsg = "Initializing encrypted vault and Telegram session...";
    this.statusIsError = false;

    this.activePrompt = null; // { label, echo, validate, resolve, reject }
    this.inputBuffer = "";
  }

  mount(shell) {
    this.shell = shell;
    this.isUnmounted = false;
    this.shell.retainSpinner();
  }

  unmount() {
    this.isUnmounted = true;
    if (this.activePrompt) {
      const { reject } = this.activePrompt;
      this.activePrompt = null;
      reject(new Error("Onboarding cancelled."));
    }
    this.shell?.releaseSpinner();
    this.shell = null;
  }

  notify(message) {
    const clean = sanitizeText(message).trim();
    if (!clean) return;
    this.statusMsg = clean;
    this.statusIsError = false;
    this.completedNotes.push(clean);
    if (this.completedNotes.length > 4) {
      this.completedNotes.shift();
    }
    this.shell?.requestRender();
  }

  setStatus(message, isError = false) {
    this.statusMsg = sanitizeText(message);
    this.statusIsError = isError;
    this.shell?.requestRender();
  }

  async promptApiId() {
    this.stage = "API_CREDENTIALS";
    this.setStatus("Telegram API credentials required (step 1 of 2)");

    const value = await this.#askInput({
      label: "Enter your TG_API_ID:",
      echo: true,
      validate: (raw) => {
        const parsed = Number(raw.trim());
        if (!Number.isInteger(parsed) || parsed <= 0) {
          return "Invalid TG_API_ID: must be a positive integer.";
        }
        return null;
      },
    });

    this.completedNotes.push("TG_API_ID validated");
    this.setStatus("TG_API_ID accepted");
    return value.trim();
  }

  async promptApiHash() {
    this.stage = "API_CREDENTIALS";
    this.setStatus("Telegram API hash required (step 2 of 2)");

    const value = await this.#askInput({
      label: "Enter your TG_API_HASH:",
      echo: false,
      validate: (raw) => {
        const trimmed = raw.trim();
        if (!/^[0-9a-fA-F]{32}$/.test(trimmed)) {
          return "Invalid TG_API_HASH: expected a 32-character hex string.";
        }
        return null;
      },
    });

    this.completedNotes.push("TG_API_HASH validated");
    this.setStatus("Saving credentials to OS credential store...");
    return value.trim();
  }

  async promptTelegramLogin(label, { echo = true } = {}) {
    this.stage = "TELEGRAM_LOGIN";
    const cleanLabel =
      sanitizeText(label).trim() || "Enter Telegram authentication input:";
    this.setStatus("Telegram authentication required");

    const value = await this.#askInput({
      label: cleanLabel,
      echo,
      validate: (raw) => {
        const check = echo ? raw.trim() : raw;
        if (check.length === 0) {
          return "Input cannot be empty.";
        }
        return null;
      },
    });

    this.setStatus("Verifying with Telegram...");
    return echo ? value.trim() : value;
  }

  #askInput({ label, echo = true, validate = null }) {
    if (this.isUnmounted) {
      return Promise.reject(new Error("Onboarding screen is closed."));
    }

    return new Promise((resolve, reject) => {
      this.inputBuffer = "";
      this.activePrompt = {
        label,
        echo,
        validate,
        resolve,
        reject,
      };
      this.shell?.requestRender();
    });
  }

  handleKey(name, data) {
    if (name === "CTRL_C") {
      if (this.activePrompt) {
        const { reject } = this.activePrompt;
        this.activePrompt = null;
        reject(new Error("Onboarding cancelled by user."));
      }
      this.shell?.dispose();
      return;
    }

    if (!this.activePrompt) return;

    if (name === "CTRL_U") {
      this.inputBuffer = "";
      this.shell?.requestRender();
      return;
    }

    if (name === "BACKSPACE") {
      if (this.inputBuffer.length > 0) {
        this.inputBuffer = this.inputBuffer.slice(0, -1);
        this.shell?.requestRender();
      }
      return;
    }

    if (name === "ENTER" || name === "KP_ENTER") {
      const current = this.activePrompt;
      const submitted = this.inputBuffer;

      if (typeof current.validate === "function") {
        const errorMsg = current.validate(submitted);
        if (errorMsg) {
          this.statusMsg = errorMsg;
          this.statusIsError = true;
          this.shell?.requestRender();
          return;
        }
      }

      this.activePrompt = null;
      this.inputBuffer = "";
      this.statusIsError = false;
      current.resolve(submitted);
      this.shell?.requestRender();
      return;
    }

    if (data?.isCharacter && typeof name === "string" && name.length >= 1) {
      const printable = name.replace(/[\x00-\x1f\x7f]/g, "");
      if (printable.length > 0) {
        this.inputBuffer += printable;
        if (this.statusIsError) {
          this.statusIsError = false;
        }
        this.shell?.requestRender();
      }
    }
  }

  #buildViewportLines(cols, spinnerFrame) {
    const lines = [];

    if (this.stage === "API_CREDENTIALS") {
      lines.push({
        type: "title",
        text: "  Telegram API Credentials Setup",
      });
      lines.push({
        type: "dim",
        text: "  Credentials were not found in your OS credential store.",
      });
      lines.push({
        type: "dim",
        text: "  Obtain api_id and api_hash at: https://my.telegram.org -> API development tools",
      });
      lines.push({
        type: "dim",
        text: "  Secrets are stored exclusively in your OS vault (never in plaintext .env).",
      });
      lines.push({ type: "blank", text: "" });
    } else if (this.stage === "TELEGRAM_LOGIN") {
      lines.push({
        type: "title",
        text: "  Telegram Session Authentication",
      });
      lines.push({
        type: "dim",
        text: "  Complete TDLib login (phone with country code, login code, and optional 2FA).",
      });
      lines.push({ type: "blank", text: "" });
    } else {
      lines.push({
        type: "title",
        text: "  Starting tg-mentions",
      });
      lines.push({ type: "blank", text: "" });
    }

    for (const note of this.completedNotes) {
      lines.push({
        type: "ok",
        text: `  ✓ ${note}`,
      });
    }

    if (this.completedNotes.length > 0) {
      lines.push({ type: "blank", text: "" });
    }

    if (this.activePrompt) {
      lines.push({
        type: "promptLabel",
        text: `  ${this.activePrompt.label}`,
      });

      const rawDisplay = this.activePrompt.echo
        ? this.inputBuffer
        : "•".repeat(this.inputBuffer.length);
      const maxInputCols = Math.max(10, cols - 6);
      const visibleInput =
        stringWidth(rawDisplay) > maxInputCols
          ? rawDisplay.slice(-maxInputCols)
          : rawDisplay;

      lines.push({
        type: "promptInput",
        text: `  > ${visibleInput}`,
        cursorCol: Math.min(cols, 5 + stringWidth(visibleInput)),
      });
    } else {
      lines.push({
        type: "spinner",
        text: `  ${spinnerFrame} ${this.statusMsg}`,
      });
    }

    return lines;
  }

  render({ cols, rows, viewportHeight }) {
    const spinnerFrame = this.shell?.spinnerFrame ?? "⠋";
    const allLines = this.#buildViewportLines(cols, spinnerFrame);
    const visibleLines =
      allLines.length > viewportHeight
        ? allLines.slice(allLines.length - viewportHeight)
        : allLines;

    term.moveTo(1, 1);
    term.bgWhite.black.bold(
      padOrTruncate(" tg-mentions • Setup & Authentication", cols),
    );
    term.styleReset();

    let cursorTarget = null;

    for (let r = 0; r < viewportHeight; r++) {
      term.moveTo(1, 2 + r).eraseLine();
      const line = visibleLines[r];

      if (!line) {
        term.blue("~");
        term.styleReset();
        continue;
      }

      const padded = padOrTruncate(line.text, cols);
      switch (line.type) {
        case "title":
          term.yellow.bold(padded);
          break;
        case "dim":
          term.dim(padded);
          break;
        case "ok":
          term.green(padded);
          break;
        case "promptLabel":
          term.cyan.bold(padded);
          break;
        case "promptInput":
          term.bold(padded);
          cursorTarget = { col: line.cursorCol, row: 2 + r };
          break;
        case "spinner":
          term.cyan.bold(padded);
          break;
        default:
          term(padded);
          break;
      }
      term.styleReset();
    }

    const stepBadge =
      this.stage === "API_CREDENTIALS"
        ? " STEP 1/2 "
        : this.stage === "TELEGRAM_LOGIN"
          ? " STEP 2/2 "
          : " INIT ";

    term.moveTo(1, rows - 1).eraseLine();
    if (this.activePrompt) {
      term.bgYellow.black.bold(" INPUT ");
    } else {
      term.bgCyan.black.bold(" ONBOARDING ");
    }
    term.styleReset();

    const leftBadgeWidth = this.activePrompt ? 7 : 12;
    const middleWidth = Math.max(0, cols - leftBadgeWidth - stepBadge.length);
    const middleText = padOrTruncate(` ${this.statusMsg}`, middleWidth);

    if (this.statusIsError) {
      term.red(middleText);
    } else {
      term(middleText);
    }
    term.styleReset();
    term.bgWhite.black.bold(stepBadge);
    term.styleReset();

    term.moveTo(1, rows).eraseLine();
    if (this.activePrompt) {
      term.dim("Enter: submit • Backspace: delete • Ctrl+U: clear • Ctrl+C: quit");
    } else {
      term.dim("Connecting to Telegram... • Ctrl+C: quit");
    }
    term.styleReset();

    if (cursorTarget) {
      term.moveTo(cursorTarget.col, cursorTarget.row);
      term.hideCursor(false);
    } else {
      term.hideCursor(true);
    }
  }
}
