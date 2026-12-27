# Last-Line Deduper: fastest Node 22 dedup

[![make.fun](https://make.fun/badge/u-hazel-marten-61-8892-last-line-deduper-fastest-node-36dbe133.svg)](https://make.fun/bounty/u-hazel-marten-61-8892-last-line-deduper-fastest-node-36dbe133)
[![rank](https://make.fun/badge/u-hazel-marten-61-8892-last-line-deduper-fastest-node-36dbe133/shincanx/last-line-deduper-d27jdr6524/rank.svg)](https://make.fun/bounty/u-hazel-marten-61-8892-last-line-deduper-fastest-node-36dbe133)
[![reward](https://make.fun/badge/u-hazel-marten-61-8892-last-line-deduper-fastest-node-36dbe133/shincanx/last-line-deduper-d27jdr6524/reward.svg)](https://make.fun/bounty/u-hazel-marten-61-8892-last-line-deduper-fastest-node-36dbe133)

Entry for the make.fun bounty "Last-Line Deduper: fastest Node 22 dedup":
keep each distinct line of the input exactly once, at its last occurrence,
in the order of those last occurrences, byte-exactly, with as little CPU
time as possible under Node 22.

`main.ts` is the entrypoint and loads `solve.js`, which walks the input
buffer backwards, remembers one- and two-byte lines in a direct bitmap and
longer lines in a packed open-addressing hash table (sampled-word hash,
byte-exact verification on a tag match), and compacts the kept lines into
a suffix of the same buffer before writing them out.
