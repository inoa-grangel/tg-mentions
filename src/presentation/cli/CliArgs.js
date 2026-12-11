import { Command, Option } from "commander";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const pkg = require("../../../package.json");

export function parseCliArgs(argv = process.argv) {
  const program = new Command();

  program
    .name("tg-mentions")
    .description("View and manage unread Telegram forum topic mentions")
    .version(pkg.version || "1.0.0", "-v, --version", "Output the current version")
    .option("-a, --all", "Show all mentioned topics including hidden ones", false)
    .option("-o, --open", "Automatically open the first active mentioned topic", false)
    .option("-w, --web", "Force opening links in Telegram Web instead of Desktop", false)
    .option(
      "--allowlist",
      "Launch interactive selector to configure allowed chat IDs",
      false,
    )
    .addOption(new Option("-s, --select-chats").hideHelp())
    .addOption(new Option("--configure-chats").hideHelp())
    .addOption(new Option("--list-chats").hideHelp())
    .option("--purge", "Purge all local TDLib session data, caches, logs, and credentials", false);

  program.parse(argv);
  const opts = program.opts();

  return {
    all: Boolean(opts.all),
    open: Boolean(opts.open),
    web: Boolean(opts.web),
    allowlist: Boolean(opts.allowlist || opts.allowlist || opts.configureChats || opts.listChats),
    purge: Boolean(opts.purge),
  };
}
