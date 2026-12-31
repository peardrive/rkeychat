# The history of this repository was rewritten on 2026-12-31

Every commit of `peardrive/rkeychat` has a new hash since 2026-12-31, and every tag points at the new commit. If
you hold a clone made before that day, read "If you have an older clone" before you push anything.

## Why

Guy, 2026-12-30: "always do a final check to ensure absolutely no personal, identifying, IP address, or key data ever
makes it into the GitHub." The files were cleaned that day; the history still held what they had held. Asked whether
to rewrite the pushed history of this public repository, he said: "Yes on all counts."

## What was in it, and what stands there now

Eight values, in 192 versions of 29 files (2192 places), the first of them in the very first commit:

| What it was | What stands there now |
|---|---|
| the home folder of the Mac this was written on | `/Users/me` |
| that Mac's name | `new-macbook` |
| its Tailscale name | `<this Mac's Tailscale name>` |
| the name of its Tailscale network | `<the Tailscale network's name>` |
| an iPhone's identifier (in the install script) | `<the iPhone's identifier>` |
| a real device's public key (in the fake daemon) | the made-up key the fake daemon uses today |
| a made-up person's home folder and e-mail address (they read as personal) | the made-up ones the tests use today |

Nothing else changed. Checked on the rewritten copy before it was pushed:

- 566 commits before and after, 22 merges, the same 8 branches and 26 tags; every author, committer and date the
  same; every commit's parents are the new commits of its old parents.
- Every changed file version equals the old one with only those values replaced (1673 lines). No path was added,
  removed or given another mode.
- The files of `projects` and of `mobile` are the same, byte for byte.
- 83 commit messages changed, each only in the hashes it names: a message that named a commit of this repository
  names its new hash.
- The personal scan (`~/Anjou/_publishing/lessons/tools/personal-scan/`) over all 38 refs: 0 findings, where the
  old history gave 416. A search of every object for the eight values in any spelling: 0, where it gave 2192.
- Three commits carried a signature; a rewritten commit cannot keep one.

## If you have an older clone

Your clone still holds the old commits. **Never push from it**: a branch pushed from an old clone brings the old
history, and the values, back.

- The simple way: delete the clone and clone again.
- To keep it: `git fetch origin --prune --tags --force`, then for each branch you have,
  `git reset --hard origin/<branch>`. Work of your own that is not on GitHub: note its commits first, then
  `git cherry-pick` them onto the new branch (the files are the same, so they apply as they are).
- A pull request that was open keeps its number; its branch was rewritten with the rest.

## An old hash, turned into the new one

Hashes written down before 2026-12-31 (in a build's Settings › Updates, a note, a message in a room) are old ones.
The files of this repository were changed to the new hashes in the commit that added this page. The versions that
were shipped:

| Version | Commit before | Commit now |
|---|---|---|
| 0.3.30 (the last one released) | b2d1003 | fc92d68 |
| 0.3.31 | 1afb181 | c86835c |
| 0.3.32 | cb107a7 | d462beb |
| 0.3.33 | 72a4f0f | 8defe81 |

The whole list (566 lines, old and new) and the old history itself are kept on Guy's Mac, outside every repository:
`~/Anjou/_archive/2026-12-31_rkeychat-history-before-the-rewrite/` (`commit-map.txt`, `ref-map.txt`, the mirror). That
folder holds the values; it is read, never pushed, shared or built from.

## What a push cannot do

- GitHub keeps a commit that no branch names for as long as it likes, and shows it to anyone who has its hash. The
  references of pull requests 1 to 3 (`refs/pull/*`) cannot be pushed to and still name old commits. Only GitHub's
  Support removes those (or deleting the repository and making it again, which loses the pull requests). That is
  Guy's to ask for.
- Copies other people made before 2026-12-31 are theirs. The repository had no forks that day.

## How it was done

`git filter-repo` (2.47.0) on a fresh mirror, twice: once with the list of values (`--replace-text`, any spelling,
`--prune-empty never --prune-degenerate never` so no commit is dropped), and once more for the phone branch, whose
messages name commits of `projects` that had not been rewritten yet when the tool reached them. Then every branch
and tag pushed at once, each only if GitHub still held the tip that was cloned (`--force-with-lease=<ref>:<old>`).
The list of values was never in a repository.
