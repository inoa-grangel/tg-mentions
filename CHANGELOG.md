# tg-mentions

## 1.1.0

### Minor Changes

- Migrate vault secret storage to `@napi-rs/keyring`.

- Replace `dotenv` with Node.js's built-in `process.loadEnvFile()` for loading environment variables.

### Patch Changes

- Add an "until mention" hide mode (`until_mention`) that keeps noisy topics hidden across unrelated messages until you are mentioned or replied to. Trigger it via the `M` shortcut, hide menu option `4`, or the `:mention` command.

- Add topic sorting by message date or mention date in both ascending and descending order. Cycle sort modes with the `S` shortcut or `:sort` command, with a header sort badge and dynamic date column reflecting the active order.

- Fix row overflow when rendering wide characters (such as emojis) by measuring and truncating strings using `terminal-kit`'s visual column width rather than character length.
