import {
  copyTextToClipboard,
  isTelegramDesktopInstalled,
  openUri,
} from "#infrastructure/os/UriLauncher.js";
import { runAllowlistChecklistTui } from "#presentation/tui/allowlist/AllowlistChecklistTui.js";
import { createNpmSpinner } from "#presentation/tui/shared/Spinner.js";
import { promptLine, term } from "#presentation/tui/shared/TerminalHelpers.js";
import { runVimTui } from "#presentation/tui/topics/TopicsVimTui.js";

export async function runCli(cliArgs, container) {
  if (cliArgs.purge) {
    const cleanedDirs = await container.createPurgeUseCase().execute();
    term.green(
      `Purged all local TDLib session data, caches, logs, and credentials in ${cleanedDirs.join(" and ")}\n`,
    );
    return 0;
  }

  if (cliArgs.selectChats && container.policy.enforcedByPolicy) {
    throw new Error(
      `Corporate policy is enforced via ${container.policyLoader.getPolicyPath()}; interactive chat selection is disabled.`,
    );
  }

  container.acquireLock();

  const onSigInt = () => {
    container.cleanupMemoryAndLock();
    process.exit(130);
  };
  const onSigTerm = () => {
    container.cleanupMemoryAndLock();
    process.exit(143);
  };
  const onExit = () => {
    container.cleanupMemoryAndLock();
  };

  process.on("SIGINT", onSigInt);
  process.on("SIGTERM", onSigTerm);
  process.on("exit", onExit);

  let promptedCredentialsBanner = false;
  const ensureCredentialsBanner = () => {
    if (promptedCredentialsBanner) return;
    promptedCredentialsBanner = true;
    term.bold("Telegram API credentials not found in OS credential store.\n");
    term("Get them at https://my.telegram.org -> API development tools\n\n");
  };

  try {
    const useCases = await container.init({
      onPromptApiId: async () => {
        ensureCredentialsBanner();
        return promptLine("Enter your TG_API_ID: ");
      },
      onPromptApiHash: async () => {
        ensureCredentialsBanner();
        return promptLine("Enter your TG_API_HASH: ");
      },
      onPromptTelegramLogin: promptLine,
      onNotify: (msg) => term.green(`${msg}\n`),
    });

    // Configure corporate allowlist if missing or requested
    let allowedChatIds = container.policy.allowedChatIds;
    if (cliArgs.selectChats || !allowedChatIds) {
      if (!allowedChatIds && !cliArgs.selectChats) {
        term.yellow(
          `Corporate policy: TG_ALLOWED_CHAT_IDS is not configured in ${container.paths.envPath}.\nLaunching interactive group selector...\n`,
        );
      }

      const configureAllowlist = useCases.createConfigureAllowlist(
        runAllowlistChecklistTui,
      );
      allowedChatIds = await configureAllowlist.execute(allowedChatIds);

      term.green(
        `Saved ${allowedChatIds.size} corporate chat ID(s) to TG_ALLOWED_CHAT_IDS in ${container.paths.envPath}\n\n`,
      );

      if (cliArgs.selectChats) {
        return 0;
      }
    }

    // Fetch mentioned & unread topics (encrypted SQLite cache + background sync)
    const useAppScheme = isTelegramDesktopInstalled({
      forceWeb: cliArgs.web,
      requireDesktopApp: container.policy.requireDesktopApp,
    });

    const preferCache = !cliArgs.open && Boolean(process.stdin.isTTY);
    const spinner = createNpmSpinner();
    if (!preferCache) {
      spinner.start("Loading Telegram chats...");
    }

    let feed;
    try {
      feed = await useCases.topicFeedService.loadInitialFeed({
        allowedChatIds,
        useAppScheme,
        preferCache,
        onProgress: (msg) => {
          if (!spinner.isSpinning) spinner.start("Loading Telegram chats...");
          spinner.update(msg);
        },
      });
    } finally {
      spinner.stop();
    }

    if (feed.items.length === 0 && !feed.syncPromise) {
      term("No active mentioned or unread topics found.\n");
      return 0;
    }

    if (cliArgs.open) {
      const first =
        feed.items.find((r) => r.hasMention && r.hideMode === null) ??
        feed.items.find((r) => r.hideMode === null) ??
        feed.items[0];
      term(`Opening ${first.topicName}...\n`);
      openUri(first.link, {
        requireDesktopApp: container.policy.requireDesktopApp,
        auditLogger: container.auditLogger,
      });
    } else {
      await runVimTui({
        initialItems: feed.items,
        initialShowAll: cliArgs.all,
        initialSyncPromise: feed.syncPromise,
        onReload: (onProgress) =>
          useCases.topicFeedService.reload({
            allowedChatIds,
            useAppScheme,
            onProgress,
          }),
        onHide: (topic, hideMode, hideUntil, onAuditError) =>
          useCases.hideTopic.execute(topic, { hideMode, hideUntil, onAuditError }),
        onUnhide: (topic, onAuditError) =>
          useCases.unhideTopic.execute(topic, { onAuditError }),
        onOpenUri: (uri, onAuditError) =>
          openUri(uri, {
            requireDesktopApp: container.policy.requireDesktopApp,
            auditLogger: container.auditLogger,
            onAuditError,
          }),
        onCopyLink: (url) => copyTextToClipboard(url),
      });
    }

    return 0;
  } finally {
    process.off("SIGINT", onSigInt);
    process.off("SIGTERM", onSigTerm);
    process.off("exit", onExit);
    await container.dispose();
  }
}
