import termkit from "terminal-kit";

export const { terminal: term, stringWidth } = termkit;

export function padOrTruncate(str, width) {
  if (width <= 0) return "";
  const w = stringWidth(str);
  if (w > width) {
    const cut =
      width > 1
        ? `${termkit.truncateString(str, width - 1)}…`
        : termkit.truncateString(str, width);
    // A wide char before the cut can leave 1 column slack; pad so output width is exact
    return cut + " ".repeat(Math.max(0, width - stringWidth(cut)));
  }
  return str + " ".repeat(width - w);
}

export async function promptLine(label, { echo = true } = {}) {
  term(label);
  const value = await term.inputField({
    echo,
    cancelable: true,
  }).promise;
  term("\n");
  if (value === undefined) {
    term.processExit(0);
  }
  return value;
}
