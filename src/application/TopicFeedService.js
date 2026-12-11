export class TopicFeedService {
  constructor({ fetchMentionedTopics }) {
    this.fetchMentionedTopics = fetchMentionedTopics;
  }

  /**
   * Loads topics using non-blocking cache-first + background sync when preferCache is true
   * (even on cold start when cache is empty), or performs a foreground fetch when bypassed.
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
      const cachedItems = cached?.items ?? [];

      const syncPromise = this.fetchMentionedTopics.execute({
        allowedChatIds,
        useAppScheme,
        onProgress,
      });

      return {
        items: cachedItems,
        syncPromise,
        fromCache: cachedItems.length > 0,
      };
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
