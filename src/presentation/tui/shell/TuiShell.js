import { term } from "#presentation/tui/shared/TerminalHelpers.js";

const SPINNER_FRAMES = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"];

/**
 * Single terminal lifecycle manager for the interactive TUI.
 * Owns alternateScreenBuffer, grabInput, resize/key listeners,
 * screen stack transitions, and shared spinner animation frames.
 */
export class TuiShell {
  constructor() {
    this.screenStack = [];
    this.isStarted = false;
    this.isDisposed = false;

    this.spinnerRefCount = 0;
    this.spinnerFrameIdx = 0;
    this.spinnerTimer = null;

    this.closePromise = null;
    this.resolveClose = null;
    this.rejectClose = null;

    this.#initClosePromise();

    this.onKey = (name, matches, data) => {
      if (this.isDisposed) return;
      const active = this.activeScreen;
      if (!active || typeof active.handleKey !== "function") return;

      Promise.resolve(active.handleKey(name, data, matches)).catch((err) => {
        this.fail(err);
      });
    };

    this.onResize = () => {
      this.requestRender();
    };
  }

  #initClosePromise() {
    this.closePromise = new Promise((resolve, reject) => {
      this.resolveClose = resolve;
      this.rejectClose = reject;
    });
  }

  get activeScreen() {
    return this.screenStack.length > 0
      ? this.screenStack[this.screenStack.length - 1]
      : null;
  }

  get spinnerFrame() {
    return SPINNER_FRAMES[this.spinnerFrameIdx];
  }

  get isSpinning() {
    return this.spinnerRefCount > 0;
  }

  getDimensions() {
    const cols = Math.max(40, term.width || 80);
    const rows = Math.max(12, term.height || 24);
    const viewportHeight = Math.max(3, rows - 3);
    return { cols, rows, viewportHeight };
  }

  /**
   * Acquires the terminal alternate screen buffer and starts listening to input/resize.
   */
  start() {
    if (this.isStarted || this.isDisposed) return;
    if (!process.stdin.isTTY) {
      throw new Error("Interactive TUI requires a TTY terminal.");
    }

    this.isStarted = true;
    term.alternateScreenBuffer(true);
    term.grabInput(true);
    term.on("key", this.onKey);
    term.on("resize", this.onResize);

    if (this.activeScreen) {
      term.clear();
      this.requestRender();
    }
  }

  /**
   * Returns a promise that resolves when dispose() is called, or rejects on fatal screen error.
   */
  waitForClose() {
    return this.closePromise;
  }

  /**
   * Replaces the entire screen stack with a new primary screen.
   */
  setScreen(screen) {
    if (this.isDisposed) return;

    while (this.screenStack.length > 0) {
      const prev = this.screenStack.pop();
      prev?.unmount?.();
    }

    if (screen) {
      this.screenStack.push(screen);
      screen.mount?.(this);
    }

    if (this.isStarted) {
      term.clear();
      this.requestRender();
    }
  }

  /**
   * Pushes a modal/sub-screen on top of the current screen without destroying its state.
   */
  pushScreen(screen) {
    if (this.isDisposed || !screen) return;

    this.screenStack.push(screen);
    screen.mount?.(this);

    if (this.isStarted) {
      term.clear();
      this.requestRender();
    }
  }

  /**
   * Removes the top screen and restores rendering to the underlying screen.
   */
  popScreen() {
    if (this.isDisposed || this.screenStack.length <= 1) {
      return false;
    }

    const popped = this.screenStack.pop();
    popped?.unmount?.();

    if (this.isStarted) {
      term.clear();
      this.requestRender();
    }

    return true;
  }

  /**
   * Reference-counted spinner ticker so screens can animate loading states cleanly.
   */
  retainSpinner() {
    if (this.isDisposed) return;
    this.spinnerRefCount += 1;

    if (!this.spinnerTimer) {
      this.spinnerTimer = setInterval(() => {
        if (this.isDisposed || this.spinnerRefCount <= 0) return;
        this.spinnerFrameIdx =
          (this.spinnerFrameIdx + 1) % SPINNER_FRAMES.length;
        this.requestRender();
      }, 80);
    }
  }

  releaseSpinner() {
    this.spinnerRefCount = Math.max(0, this.spinnerRefCount - 1);
    if (this.spinnerRefCount === 0 && this.spinnerTimer) {
      clearInterval(this.spinnerTimer);
      this.spinnerTimer = null;
    }
  }

  /**
   * Renders the currently active screen if the shell is mounted and open.
   */
  requestRender() {
    if (!this.isStarted || this.isDisposed) return;
    const active = this.activeScreen;
    if (!active || typeof active.render !== "function") return;

    active.render(this.getDimensions());
  }

  /**
   * Restores normal terminal state and resolves waitForClose().
   */
  dispose(result = undefined) {
    if (this.isDisposed) return;
    this.isDisposed = true;

    if (this.spinnerTimer) {
      clearInterval(this.spinnerTimer);
      this.spinnerTimer = null;
    }
    this.spinnerRefCount = 0;

    while (this.screenStack.length > 0) {
      const screen = this.screenStack.pop();
      screen?.unmount?.();
    }

    if (this.isStarted) {
      term.removeListener("key", this.onKey);
      term.removeListener("resize", this.onResize);
      term.grabInput(false);
      term.hideCursor(false);
      term.styleReset();
      term.alternateScreenBuffer(false);
      this.isStarted = false;
    }

    this.resolveClose?.(result);
  }

  /**
   * Restores terminal state cleanly before rejecting waitForClose() on fatal errors.
   */
  fail(err) {
    if (this.isDisposed) return;
    const reject = this.rejectClose;
    this.resolveClose = null;
    this.rejectClose = null;
    this.dispose();
    reject?.(err);
  }
}
