import {
  MentionedTopic,
  evaluateHideState,
} from "#domain/entities/MentionedTopic.js";
import { DeepLink } from "#domain/value-objects/DeepLink.js";
import { TopicKey } from "#domain/value-objects/TopicKey.js";
import { formatTimestamp } from "#presentation/formatters/TimestampFormatter.js";
import { sanitizeText } from "#domain/policies/TextSanitizer.js";

const DEFAULT_CACHE_MAX_AGE_MS = 15 * 60 * 1000; // 15 minutos

export class FetchMentionedTopics {
  constructor({
    telegramGateway,
    topicRepository,
    cryptoService,
    auditLogger,
  }) {
    this.telegramGateway = telegramGateway;
    this.topicRepository = topicRepository;
    this.cryptoService = cryptoService;
    this.auditLogger = auditLogger;
  }

  _computeAllowlistHash(allowedChatIds) {
    const sortedIds = [...allowedChatIds]
      .map(Number)
      .sort((a, b) => a - b)
      .join(",");
    return this.cryptoService.computeBlindIndex(`allowlist:${sortedIds}`);
  }

  async _hydrateRawItems(rawItems, useAppScheme) {
    const results = [];
    for (const item of rawItems) {
      const topicKey = TopicKey.fromCoordinates(
        item.chatId,
        item.topicId,
        (input) => this.cryptoService.computeBlindIndex(input),
      );
      const keyStr = topicKey.toString();

      const hiddenRecord = this.topicRepository.get(keyStr);
      const activeHide = evaluateHideState(
        hiddenRecord,
        item.lastMessageDate,
        Date.now(),
        item.lastMentionDate,
      );

      if (hiddenRecord && !activeHide) {
        this.topicRepository.unhide(keyStr);
        await this.auditLogger.log("UNHIDE_TOPIC", { topicKey: keyStr });
      }

      const appLink = DeepLink.build({
        useAppScheme,
        username: item.username,
        supergroupId: item.supergroupId,
        rawTopicId: item.rawTopicId,
        rawMsgId: item.rawMsgId,
      });

      const webLink = DeepLink.build({
        useAppScheme: false,
        username: item.username,
        supergroupId: item.supergroupId,
        rawTopicId: item.rawTopicId,
        rawMsgId: item.rawMsgId,
      });

      results.push(
        new MentionedTopic({
          key: keyStr,
          chatId: item.chatId,
          topicId: item.topicId,
          groupTitle: sanitizeText(item.groupTitle) || `Group ${item.chatId}`,
          topicName: sanitizeText(item.topicName) || `Topic ${item.topicId}`,
          lastMessageDate: item.lastMessageDate,
          lastMentionDate: item.lastMentionDate,
          lastMsgFormatted: formatTimestamp(item.lastMessageDate),
          unreadCount: item.unreadCount,
          hasMention: item.hasMention ?? true,
          hideMode: activeHide?.mode ?? null,
          hideUntil: activeHide?.hideUntil ?? null,
          link: appLink.toString(),
          webLink: webLink.toString(),
        }),
      );
    }

    results.sort((a, b) => b.lastMessageDate - a.lastMessageDate);
    return results;
  }

  async executeFromCache({
    allowedChatIds,
    useAppScheme,
    maxAgeMs = DEFAULT_CACHE_MAX_AGE_MS,
  }) {
    this.topicRepository.purgeExpired();
    const allowlistHash = this._computeAllowlistHash(allowedChatIds);
    const cached = this.topicRepository.getCachedTopics(allowlistHash);

    if (!cached) return null;
    if (Date.now() - cached.updatedAt > maxAgeMs) return null;

    const items = await this._hydrateRawItems(cached.items, useAppScheme);
    return {
      items,
      updatedAt: cached.updatedAt,
    };
  }

  async execute({ allowedChatIds, useAppScheme, onProgress }) {
    this.topicRepository.purgeExpired();
    onProgress?.("Loading Telegram chats...");

    const rawMentions = await this.telegramGateway.fetchMentionedTopicsInForums(
      allowedChatIds,
      onProgress,
    );

    const allowlistHash = this._computeAllowlistHash(allowedChatIds);
    this.topicRepository.setCachedTopics(allowlistHash, rawMentions);

    return this._hydrateRawItems(rawMentions, useAppScheme);
  }
}
