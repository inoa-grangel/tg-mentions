export class TopicFeedService {
  constructor({ fetchMentionedTopics }) {
    this.fetchMentionedTopics = fetchMentionedTopics;
  }

  /**
   * Loads topics using cache-first + background sync when enabled,
   * or performs a direct foreground fetch when cache is bypassed or empty.
   *
   * @returns {Promise<{
   *   items: Array<object>,
   *   syncPromise: Promise<Array<object>> | null,
   *   fromCache: boolean
   * }>}
   */
  async loadInitialFeed({
    allowedChatIds,
    useAppScheme,
    preferCache = true,
    onProgress,
  }) {
    if (preferCache) {
      const cached = await this.fetchMentionedTopics.executeFromCache({
        allowedChatIds,
        useAppScheme,
      });

      if (cached && cached.items.length > 0) {
        const syncPromise = this.fetchMentionedTopics.execute({
          allowedChatIds,
          useAppScheme,
        });

        return {
          items: cached.items,
          syncPromise,
          fromCache: true,
        };
      }
    }

    const items = await this.fetchMentionedTopics.execute({
      allowedChatIds,
      useAppScheme,
      onProgress,
    });

    return {
      items,
      syncPromise: null,
      fromCache: false,
    };
  }

  /**
   * Performs a fresh foreground sync against Telegram.
   */
  async reload({ allowedChatIds, useAppScheme, onProgress }) {
    return this.fetchMentionedTopics.execute({
      allowedChatIds,
      useAppScheme,
      onProgress,
    });
  }
}
