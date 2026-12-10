const WORK_START_HOUR = 9;
const EVENING_HOUR = 17;

function atHour(baseDate, hour, minute = 0) {
  const d = new Date(baseDate.getTime());
  d.setHours(hour, minute, 0, 0);
  return d;
}

function addDays(baseDate, days) {
  const d = new Date(baseDate.getTime());
  d.setDate(d.getDate() + days);
  return d;
}

function skipWeekend(date) {
  const day = date.getDay();
  if (day === 6) return addDays(date, 2);
  if (day === 0) return addDays(date, 1);
  return date;
}

function formatDayLabel(date) {
  return date.toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
  });
}

function formatTimeLabel(date) {
  return date.toLocaleTimeString("en-US", {
    hour: "numeric",
    minute: "2-digit",
  });
}

export function getSnoozePresets(nowMs = Date.now()) {
  const now = new Date(nowMs);
  const dayOfWeek = now.getDay();
  const rawPresets = [];

  const laterToday = atHour(now, EVENING_HOUR);
  if (laterToday.getTime() - nowMs >= 60 * 60 * 1000) {
    rawPresets.push({
      key: "today",
      hideMode: "snooze",
      aliases: ["lt", "later", "later today"],
      label: `Later today (${formatTimeLabel(laterToday)})`,
      until: laterToday.getTime(),
    });
  }

  const tomorrow = atHour(addDays(now, 1), WORK_START_HOUR);
  rawPresets.push({
    key: "tomorrow",
    hideMode: "snooze",
    aliases: ["tm", "tom", "tomorrow"],
    label: `Tomorrow (${formatDayLabel(tomorrow)}, ${formatTimeLabel(tomorrow)})`,
    until: tomorrow.getTime(),
  });

  if (dayOfWeek >= 1 && dayOfWeek <= 3) {
    const daysUntilThursday = 4 - dayOfWeek;
    const laterThisWeek = atHour(addDays(now, daysUntilThursday), WORK_START_HOUR);
    rawPresets.push({
      key: "this-week",
      hideMode: "snooze",
      aliases: ["tw", "later this week"],
      label: `Later this week (${formatDayLabel(laterThisWeek)})`,
      until: laterThisWeek.getTime(),
    });
  }

  if (dayOfWeek >= 1 && dayOfWeek <= 5) {
    const daysUntilSaturday = 6 - dayOfWeek;
    const weekend = atHour(addDays(now, daysUntilSaturday), 10);
    rawPresets.push({
      key: "weekend",
      hideMode: "snooze",
      aliases: ["we", "wknd", "this weekend"],
      label: `This weekend (${formatDayLabel(weekend)})`,
      until: weekend.getTime(),
    });
  }

  const daysUntilNextMonday = ((8 - dayOfWeek) % 7) || 7;
  const nextWeek = atHour(addDays(now, daysUntilNextMonday), WORK_START_HOUR);
  rawPresets.push({
    key: "next-week",
    hideMode: "snooze",
    aliases: ["nw", "next week"],
    label: `Next week (${formatDayLabel(nextWeek)})`,
    until: nextWeek.getTime(),
  });

  const currentDay = now.getDate();
  const daysInMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();

  if (daysInMonth - currentDay >= 5) {
    const targetDay = Math.min(currentDay + 10, daysInMonth - 1);
    const baseDate = new Date(now.getFullYear(), now.getMonth(), targetDay, WORK_START_HOUR, 0, 0, 0);
    const laterThisMonth = skipWeekend(baseDate);

    rawPresets.push({
      key: "this-month",
      hideMode: "snooze",
      aliases: ["tmth", "later this month"],
      label: `Later this month (${formatDayLabel(laterThisMonth)})`,
      until: laterThisMonth.getTime(),
    });
  } else {
    const baseDate = new Date(now.getFullYear(), now.getMonth() + 1, 1, WORK_START_HOUR, 0, 0, 0);
    const nextMonth = skipWeekend(baseDate);

    rawPresets.push({
      key: "next-month",
      hideMode: "snooze",
      aliases: ["nm", "next month"],
      label: `Next month (${formatDayLabel(nextMonth)})`,
      until: nextMonth.getTime(),
    });
  }

  // Opção permanente no final da lista
  rawPresets.push({
    key: "forever",
    hideMode: "forever",
    aliases: ["inf", "perm", "permanent", "forever"],
    label: "Forever (hide permanently)",
    until: null,
  });

  const withShortcuts = rawPresets.map((preset, index) => ({
    ...preset,
    shortcut: String(index + 1),
  }));

  return Object.freeze(withShortcuts);
}

export function parseDateOrDurationInput(raw, now = Date.now()) {
  const value = raw.trim();
  const lower = value.toLowerCase();

  const presets = getSnoozePresets(now);
  const preset = presets.find(
    (item) =>
      item.hideMode === "snooze" &&
      (item.shortcut === lower ||
        item.key === lower ||
        item.aliases.includes(lower) ||
        item.label.toLowerCase().startsWith(lower)),
  );
  if (preset) {
    return preset.until;
  }

  const relMatch = lower.match(/^(\d+)\s*(m|min|h|hr|d|w)$/);
  if (relMatch) {
    const amount = Number(relMatch[1]);
    const unit = relMatch[2];
    const multipliers = {
      m: 60 * 1000,
      min: 60 * 1000,
      h: 60 * 60 * 1000,
      hr: 60 * 60 * 1000,
      d: 24 * 60 * 60 * 1000,
      w: 7 * 24 * 60 * 60 * 1000,
    };
    return now + amount * multipliers[unit];
  }

  const timeMatch = value.match(/^(\d{1,2}):(\d{2})$/);
  if (timeMatch) {
    const hh = Number(timeMatch[1]);
    const mm = Number(timeMatch[2]);
    if (hh >= 0 && hh <= 23 && mm >= 0 && mm <= 59) {
      const target = new Date(now);
      target.setHours(hh, mm, 0, 0);
      if (target.getTime() <= now) {
        target.setDate(target.getDate() + 1);
      }
      return target.getTime();
    }
  }

  const dateMatch = value.match(
    /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T\s]+(\d{1,2}):(\d{2}))?$/,
  );
  if (dateMatch) {
    const year = Number(dateMatch[1]);
    const month = Number(dateMatch[2]) - 1;
    const day = Number(dateMatch[3]);
    const hh = dateMatch[4] !== undefined ? Number(dateMatch[4]) : 9;
    const mm = dateMatch[5] !== undefined ? Number(dateMatch[5]) : 0;
    const target = new Date(year, month, day, hh, mm, 0, 0);
    if (!Number.isNaN(target.getTime()) && target.getTime() > now) {
      return target.getTime();
    }
  }

  return null;
}

export function formatSnoozeRemaining(untilMs, nowMs = Date.now()) {
  if (!untilMs) return "";

  const diffMs = untilMs - nowMs;
  const target = new Date(untilMs);
  const dateStr = target.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });

  if (diffMs <= 0) {
    return `${dateStr} (expired)`;
  }

  const totalMins = Math.floor(diffMs / 60000);
  const days = Math.floor(totalMins / (60 * 24));
  const hours = Math.floor((totalMins % (60 * 24)) / 60);
  const mins = totalMins % 60;

  let relative = "";
  if (days > 0) relative = `${days}d ${hours}h`;
  else if (hours > 0) relative = `${hours}h ${mins}m`;
  else relative = `${mins}m`;

  return `${dateStr} • in ${relative}`;
}
