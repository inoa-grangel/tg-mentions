export class MentionedTopic {
  constructor({
    key,
    chatId,
    topicId,
    groupTitle,
    topicName,
    lastMessageDate,
    lastMentionDate = lastMessageDate,
    lastMsgFormatted,
    unreadCount,
    hasMention = true,
    hideMode = null,
    hideUntil = null,
    link,
    webLink,
  }) {
    this.key = key;
    this.chatId = chatId;
    this.topicId = topicId;
    this.groupTitle = groupTitle;
    this.topicName = topicName;
    this.lastMessageDate = lastMessageDate;
    this.lastMentionDate = lastMentionDate;
    this.lastMsgFormatted = lastMsgFormatted;
    this.unreadCount = unreadCount;
    this.hasMention = hasMention;
    this.hideMode = hideMode;
    this.hideUntil = hideUntil;
    this.link = link;
    this.webLink = webLink;
  }

  get isHidden() {
    return this.hideMode !== null;
  }

  applyHide(hideMode, hideUntil = null) {
    this.hideMode = hideMode;
    this.hideUntil = hideUntil;
  }

  clearHide() {
    this.hideMode = null;
    this.hideUntil = null;
  }
}

export function evaluateHideState(
  record,
  currentLastMessageDate,
  now = Date.now(),
  currentLastMentionDate = currentLastMessageDate,
) {
  if (!record) return null;

  if (record.hideMode === "forever") {
    return { mode: "forever", hideUntil: null };
  }

  if (record.hideMode === "until_mention") {
    return currentLastMentionDate > record.lastMessageDateAtHide
      ? null
      : { mode: "until_mention", hideUntil: null };
  }

  if (currentLastMessageDate > record.lastMessageDateAtHide) {
    return null;
  }

  if (record.hideMode === "until_message") {
    return { mode: "until_message", hideUntil: null };
  }

  if (record.hideMode === "snooze") {
    if (record.hideUntil && now >= record.hideUntil) {
      return null;
    }
    return { mode: "snooze", hideUntil: record.hideUntil };
  }

  return null;
}

export function sortTopics(items, field = "msg", dir = "desc") {
  const key = field === "mention" ? "lastMentionDate" : "lastMessageDate";
  const sign = dir === "asc" ? 1 : -1;
  return [...items].sort(
    (a, b) =>
      ((a[key] ?? a.lastMessageDate) - (b[key] ?? b.lastMessageDate)) * sign ||
      (a.lastMessageDate - b.lastMessageDate) * sign,
  );
}

export const PRIORITY_BUCKETS = Object.freeze([
  { id: "active", label: "ACTIVE" },
  { id: "snooze", label: "SNOOZED (SOONEST FIRST)" },
  { id: "until_message", label: "FOLLOWING (UNTIL NEW MESSAGE)" },
  { id: "until_mention", label: "WAITING MENTION / REPLY" },
  { id: "forever", label: "HIDDEN FOREVER" },
]);

export function groupTopicsByPriority(items, field = "msg", dir = "desc") {
  const baseSorted = sortTopics(items, field, dir);

  const buckets = {
    active: [],
    until_message: [],
    snooze: [],
    until_mention: [],
    forever: [],
  };

  for (const item of baseSorted) {
    const bucketKey = item.hideMode ?? "active";
    if (buckets[bucketKey]) {
      buckets[bucketKey].push(item);
    } else {
      buckets.active.push(item);
    }
  }

  buckets.snooze.sort((a, b) => {
    const aUntil = a.hideUntil ?? Number.POSITIVE_INFINITY;
    const bUntil = b.hideUntil ?? Number.POSITIVE_INFINITY;
    return aUntil - bUntil;
  });

  return PRIORITY_BUCKETS.map((bucket) => ({
    ...bucket,
    items: buckets[bucket.id],
  })).filter((group) => group.items.length > 0);
}
