import {
  copyTextToClipboard,
  isTelegramDesktopInstalled,
  openUri,
} from "#infrastructure/os/UriLauncher.js";
import {
  AllowlistLoadingScreen,
  createShellAllowlistSelector,
} from "#presentation/tui/allowlist/AllowlistChecklistTui.js";
import { OnboardingScreen } from "#presentation/tui/onboarding/OnboardingScreen.js";
import { createNpmSpinner } from "#presentation/tui/shared/Spinner.js";
import { promptLine, term } from "#presentation/tui/shared/TerminalHelpers.js";
import { TuiShell } from "#presentation/tui/shell/TuiShell.js";
import { TopicsScreen } from "#presentation/tui/topics/TopicsVimTui.js";

export async function runCli(cliArgs, container) {
  if (cliArgs.purge) {
    const cleanedDirs = await container.createPurgeUseCase().execute();
    term.green(
      `Purged all local TDLib session data, caches, logs, and credentials in ${cleanedDirs.join(" and ")}\n`,
    );
    return 0;
  }

  if (cliArgs.allowlist && container.policy.enforcedByPolicy) {
    throw new Error(
      `Corporate policy is enforced via ${container.policyLoader.getPolicyPath()}; interactive chat selection is disabled.`,
    );
  }

  container.acquireLock();

  let shell = null;

  const onSigInt = () => {
    shell?.dispose();
    container.cleanupMemoryAndLock();
    process.exit(130);
  };
  const onSigTerm = () => {
    shell?.dispose();
    container.cleanupMemoryAndLock();
    process.exit(143);
  };
  const onExit = () => {
    container.cleanupMemoryAndLock();
  };

  process.on("SIGINT", onSigInt);
  process.on("SIGTERM", onSigTerm);
  process.on("exit", onExit);

  const isInteractive = !cliArgs.open && Boolean(process.stdin.isTTY);

  try {
    if (!isInteractive) {
      return await runNonInteractive(cliArgs, container);
    }

    shell = new TuiShell();
    const onboardingScreen = new OnboardingScreen();
    shell.setScreen(onboardingScreen);
    shell.start();

    let useCases;
    try {
      useCases = await container.init({
        onPromptApiId: () => onboardingScreen.promptApiId(),
        onPromptApiHash: () => onboardingScreen.promptApiHash(),
        onPromptTelegramLogin: (label, opts) =>
          onboardingScreen.promptTelegramLogin(label, opts),
        onNotify: (msg) => onboardingScreen.notify(msg),
      });
    } catch (err) {
      if (shell.isDisposed) {
        return 0;
      }
      throw err;
    }

    if (shell.isDisposed) {
      return 0;
    }

    // Configure corporate allowlist if missing or explicitly requested
    let allowedChatIds = container.policy.allowedChatIds;
    if (cliArgs.allowlist || !allowedChatIds) {
      shell.setScreen(new AllowlistLoadingScreen());

      const configureAllowlist = useCases.createConfigureAllowlist(
        createShellAllowlistSelector(shell, { mode: "replace" }),
      );

      try {
        allowedChatIds = await configureAllowlist.execute(allowedChatIds);
      } catch (err) {
        if (
          shell.isDisposed ||
          /cancelled or empty/i.test(err?.message || "")
        ) {
          shell.dispose();
          return 0;
        }
        throw err;
      }

      if (shell.isDisposed) {
        return 0;
      }
    }

    const useAppScheme = isTelegramDesktopInstalled({
      forceWeb: cliArgs.web,
      requireDesktopApp: container.policy.requireDesktopApp,
    });

    let topicsScreen = null;
    const feed = await useCases.topicFeedService.loadInitialFeed({
      allowedChatIds,
      useAppScheme,
      preferCache: true,
      onProgress: (msg) => topicsScreen?.setSyncProgress(msg),
    });

    topicsScreen = new TopicsScreen({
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
        useCases.hideTopic.execute(topic, {
          hideMode,
          hideUntil,
          onAuditError,
        }),
      onUnhide: (topic, onAuditError) =>
        useCases.unhideTopic.execute(topic, { onAuditError }),
      onOpenUri: (uri, onAuditError) =>
        openUri(uri, {
          requireDesktopApp: container.policy.requireDesktopApp,
          auditLogger: container.auditLogger,
          onAuditError,
        }),
      onCopyLink: (url) => copyTextToClipboard(url),
      onOpenAllowlist: container.policy.enforcedByPolicy
        ? null
        : async () => {
            const configureAllowlist = useCases.createConfigureAllowlist(
              createShellAllowlistSelector(shell, { mode: "modal" }),
            );
            const updated = await configureAllowlist.execute(allowedChatIds);
            allowedChatIds = updated;
            return updated;
          },
    });

    shell.setScreen(topicsScreen);
    await shell.waitForClose();

    return 0;
  } finally {
    shell?.dispose();
    process.off("SIGINT", onSigInt);
    process.off("SIGTERM", onSigTerm);
    process.off("exit", onExit);
    await container.dispose();
  }
}

async function runNonInteractive(cliArgs, container) {
  let promptedCredentialsBanner = false;
  const ensureCredentialsBanner = () => {
    if (promptedCredentialsBanner) return;
    promptedCredentialsBanner = true;
    term.bold("Telegram API credentials not found in OS credential store.\n");
    term("Get them at https://my.telegram.org -> API development tools\n\n");
  };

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

  const allowedChatIds = container.policy.allowedChatIds;
  if (!allowedChatIds) {
    throw new Error(
      `TG_ALLOWED_CHAT_IDS is not configured in ${container.paths.envPath}. Run tg-mentions interactively to select groups.`,
    );
  }

  const useAppScheme = isTelegramDesktopInstalled({
    forceWeb: cliArgs.web,
    requireDesktopApp: container.policy.requireDesktopApp,
  });

  const spinner = createNpmSpinner();
  spinner.start("Loading Telegram chats...");

  let feed;
  try {
    feed = await useCases.topicFeedService.loadInitialFeed({
      allowedChatIds,
      useAppScheme,
      preferCache: false,
      onProgress: (msg) => spinner.update(msg),
    });
  } finally {
    spinner.stop();
  }

  if (feed.items.length === 0) {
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
  }

  return 0;
}
