import {
  groupTopicsByPriority,
  sortTopics,
} from "#domain/entities/MentionedTopic.js";

export const TOPIC_BUFFERS = [
  { id: "mentions", name: "1:mentions.txt", title: "Mentions" },
  { id: "all", name: "2:all.txt", title: "All (Grouped)" },
  { id: "unread", name: "3:unread.txt", title: "Unread (No @)" },
];

export class TopicListState {
  constructor({
    initialItems = [],
    initialBufferIdx = 0,
    isReloading = false,
  } = {}) {
    this.allItems = [...initialItems];
    this.activeBufferIdx = initialBufferIdx;
    this.previousBufferIdx = initialBufferIdx;
    this.isReloading = isReloading;
    this.sortBy = "msg";
    this.sortDir = "desc";
    this.searchQuery = "";
  }

  get currentBuffer() {
    return TOPIC_BUFFERS[this.activeBufferIdx];
  }

  get effectiveSortBy() {
    return this.currentBuffer.id === "unread" ? "msg" : this.sortBy;
  }

  switchBuffer(nextIdx) {
    const normalized =
      ((nextIdx % TOPIC_BUFFERS.length) + TOPIC_BUFFERS.length) %
      TOPIC_BUFFERS.length;
    if (normalized === this.activeBufferIdx) {
      return { changed: false, buffer: this.currentBuffer };
    }
    this.previousBufferIdx = this.activeBufferIdx;
    this.activeBufferIdx = normalized;
    return { changed: true, buffer: this.currentBuffer };
  }

  setSearchQuery(query) {
    this.searchQuery = query;
  }

  clearSearchQuery() {
    this.searchQuery = "";
  }

  setSort(sortBy, sortDir) {
    this.sortBy = sortBy;
    this.sortDir = sortDir;
  }

  cycleSort() {
    if (this.sortDir === "desc") {
      this.sortDir = "asc";
    } else {
      this.sortDir = "desc";
      this.sortBy = this.sortBy === "msg" ? "mention" : "msg";
    }
    return { sortBy: this.sortBy, sortDir: this.sortDir };
  }

  applyRefreshedItems(refreshed) {
    this.allItems = [...refreshed];
    const activeMentions = this.allItems.filter(
      (i) => i.hasMention && i.hideMode === null,
    ).length;
    const unreadNoMention = this.allItems.filter(
      (i) => !i.hasMention && i.unreadCount > 0 && i.hideMode === null,
    ).length;

    return { activeMentions, unreadNoMention };
  }

  getVisibleData() {
    const q = this.searchQuery.trim().toLowerCase();
    const bufId = this.currentBuffer.id;

    const filtered = this.allItems.filter((item) => {
      if (bufId === "mentions") {
        if (!item.hasMention || item.hideMode !== null) return false;
      } else if (bufId === "all") {
        if (!item.hasMention) return false;
      } else if (bufId === "unread") {
        if (
          item.hasMention ||
          item.unreadCount <= 0 ||
          item.hideMode !== null
        ) {
          return false;
        }
      }

      if (!q) return true;
      return (
        item.topicName.toLowerCase().includes(q) ||
        item.groupTitle.toLowerCase().includes(q)
      );
    });

    if (bufId !== "all") {
      const sorted = sortTopics(filtered, this.effectiveSortBy, this.sortDir);
      return {
        visible: sorted,
        rows: sorted.map((item, idx) => ({
          type: "item",
          item,
          itemIndex: idx,
        })),
      };
    }

    const groups = groupTopicsByPriority(filtered, this.sortBy, this.sortDir);
    const visible = [];
    const rows = [];

    for (const group of groups) {
      rows.push({
        type: "header",
        label: group.label,
        count: group.items.length,
      });
      for (const item of group.items) {
        rows.push({
          type: "item",
          item,
          itemIndex: visible.length,
        });
        visible.push(item);
      }
    }

    return { visible, rows };
  }
}
