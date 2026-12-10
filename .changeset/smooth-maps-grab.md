---
tg-mentions: patch

---

Fix row overflow when rendering wide characters (such as emojis) by measuring and truncating strings using `terminal-kit`'s visual column width rather than character length.
