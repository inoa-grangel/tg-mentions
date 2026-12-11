import { TelegramGateway } from "#domain/ports/TelegramGateway.js";
import { sanitizeText } from "#presentation/tui/TextSanitizer.js";

function getMessageTopicId(msg) {
  if (msg.topic_id?._ === "messageTopicForum") {
    return msg.topic_id.forum_topic_id;
  }
  return msg.message_thread_id || 0;
}

function getRawTopicId(topic) {
  return (
    topic.info.forum_topic_id ??
    Math.floor(topic.info.message_thread_id / 1048576)
  );
}

export class TdlibTelegramGateway extends TelegramGateway {
  constructor(client) {
    super();
    this.client = client;
  }

  async _loadAllMainChats() {
    while (true) {
      try {
        await this.client.invoke({
          _: "loadChats",
          chat_list: { _: "chatListMain" },
          limit: 100,
        });
      } catch (err) {
        if (err?.code === 404) break;
        throw err;
      }
    }

    const { chat_ids } = await this.client.invoke({
      _: "getChats",
      chat_list: { _: "chatListMain" },
      limit: 500,
    });
    return chat_ids;
  }

  async listForumSupergroups() {
    const chatIds = await this._loadAllMainChats();
    const forums = [];

    for (const chatId of chatIds) {
      const chat = await this.client.invoke({ _: "getChat", chat_id: chatId });
      if (chat.type?._ !== "chatTypeSupergroup" || chat.type.is_channel)
        continue;

      const supergroup = await this.client.invoke({
        _: "getSupergroup",
        supergroup_id: chat.type.supergroup_id,
      });
      if (!supergroup.is_forum) continue;

      forums.push({
        chatId: chat.id,
        title: sanitizeText(chat.title) || `Group ${chat.id}`,
      });
    }
    return forums;
  }

  async _scanSingleForumChat(chatId) {
    const chat = await this.client.invoke({ _: "getChat", chat_id: chatId });
    if (chat.type?._ !== "chatTypeSupergroup" || chat.type.is_channel) {
      return [];
    }

    const supergroup = await this.client.invoke({
      _: "getSupergroup",
      supergroup_id: chat.type.supergroup_id,
    });
    if (!supergroup.is_forum) return [];

    const safeGroupTitle = sanitizeText(chat.title) || `Group ${chat.id}`;
    const username = supergroup.usernames?.active_usernames?.[0];
    const chatResults = [];
    const processedTopicIds = new Set();

    // 1. Busca menções no supergrupo
    const mentionRes = await this.client.invoke({
      _: "searchChatMessages",
      chat_id: chat.id,
      query: "",
      from_message_id: 0,
      offset: 0,
      limit: 100,
      filter: { _: "searchMessagesFilterMention" },
    });

    const latestMentionByTopic = new Map();
    for (const msg of mentionRes.messages ?? []) {
      const topicId = getMessageTopicId(msg);
      if (topicId && !latestMentionByTopic.has(topicId)) {
        latestMentionByTopic.set(topicId, { id: msg.id, date: msg.date });
      }
    }

    // Hidrata detalhes dos tópicos com menção em paralelo
    const mentionTopics = await Promise.all(
      [...latestMentionByTopic.entries()].map(
        async ([topicId, latestMention]) => {
          try {
            const topic = await this.client.invoke({
              _: "getForumTopic",
              chat_id: chat.id,
              forum_topic_id: topicId,
            });
            if (topic.info.is_closed) return null;

            processedTopicIds.add(topicId);
            const lastMessageDate =
              topic.last_message?.date ??
              latestMention.date ??
              topic.info.creation_date;

            return {
              chatId: chat.id,
              topicId,
              groupTitle: safeGroupTitle,
              topicName: topic.info.name,
              lastMessageDate,
              lastMentionDate: latestMention.date,
              unreadCount: topic.unread_mention_count || topic.unread_count || 0,
              hasMention: true,
              username,
              supergroupId: supergroup.id,
              rawTopicId: getRawTopicId(topic),
              rawMsgId: Math.floor(latestMention.id / 1048576),
            };
          } catch {
            return null;
          }
        },
      ),
    );

    for (const item of mentionTopics) {
      if (item) chatResults.push(item);
    }

    // 2. Busca tópicos abertos com mensagens não lidas sem menção
    try {
      const forumTopicsRes = await this.client.invoke({
        _: "getForumTopics",
        chat_id: chat.id,
        query: "",
        offset_date: 0,
        offset_message_id: 0,
        offset_forum_topic_id: 0,
        limit: 100,
      });

      for (const topic of forumTopicsRes.topics ?? []) {
        const topicId = topic.info?.forum_topic_id;
        if (!topicId || processedTopicIds.has(topicId)) continue;
        if (topic.info.is_closed) continue;
        if ((topic.unread_count ?? 0) <= 0) continue;
        if ((topic.unread_mention_count ?? 0) > 0) continue;

        const lastMsgId = topic.last_message?.id ?? 0;
        const lastMessageDate =
          topic.last_message?.date ?? topic.info.creation_date;

        chatResults.push({
          chatId: chat.id,
          topicId,
          groupTitle: safeGroupTitle,
          topicName: topic.info.name,
          lastMessageDate,
          lastMentionDate: null,
          unreadCount: topic.unread_count,
          hasMention: false,
          username,
          supergroupId: supergroup.id,
          rawTopicId: getRawTopicId(topic),
          rawMsgId: lastMsgId ? Math.floor(lastMsgId / 1048576) : 0,
        });
      }
    } catch {
      // Ignora caso algum supergrupo restrinja getForumTopics
    }

    return chatResults;
  }

  async fetchMentionedTopicsInForums(allowedChatIds, onProgress) {
    const targetIds = [...allowedChatIds];
    let completed = 0;

    onProgress?.(`Scanning ${targetIds.length} forum(s) in parallel...`);

    const perChatResults = await Promise.all(
      targetIds.map(async (chatId) => {
        try {
          const items = await this._scanSingleForumChat(chatId);
          completed++;
          onProgress?.(`Scanned ${completed}/${targetIds.length} forum(s)...`);
          return items;
        } catch {
          completed++;
          return [];
        }
      }),
    );

    return perChatResults.flat();
  }
}
