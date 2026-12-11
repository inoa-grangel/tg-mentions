---
tg-mentions: patch

---

Accelerate startup and prevent concurrent TDLib database locks by adding an encrypted SQLite topic cache with background revalidation, parallelizing allowlisted forum scans, and enforcing a single-instance PID lockfile.
