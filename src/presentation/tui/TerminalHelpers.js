import termkit from "terminal-kit";

export const { terminal: term, stringWidth } = termkit;

export function formatTimestamp(unixSeconds) {
  const date = new Date(unixSeconds * 1000);
  const yyyy = date.getFullYear();
  const mm = String(date.getMonth() + 1).padStart(2, "0");
  const dd = String(date.getDate()).padStart(2, "0");
  const hh = String(date.getHours()).padStart(2, "0");
  const min = String(date.getMinutes()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd} ${hh}:${min}`;
}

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
