// The update channel every copy of rKeyChat starts on: WHO may sign a release, and WHERE the releases are.
// Public values only. This repository is public; the private halves are never in it.
//
// WHO   The release key: a key of its own, made for signing rKeyChat's releases and nothing else (Guy, 2026-12-12:
//       "a new global key of its own for rkeychat releases kept away from all of the internal app accounts and
//       keys"). It is not a device's key, not an account's key, and nothing inside the app holds it: the private
//       half is a file in the company keys folder (~/Anjou/_keys/rkeychat-release.pem), read by scripts/release.mjs
//       by its path at the moment of a release. A second key, the backup, is accepted by every copy from the same
//       day ("i think its fair to make a backup key as well"); its private half is kept off the Mac that releases,
//       so losing that Mac, or the first key, does not end the channel a second time.
//       A release record counts when one of these two signed it. Any other key's record is dropped.
// WHERE The Space that mirrors ~/Anjou/_deliveries/rkeychat-desktop/. It only carries the files: a copy trusts a
//       record for its signature, not for where it came from.
//
// These three lines are written by `node scripts/release-key.mjs` (make, make --backup, channel), which prints
// and stores only the public half. Null until Guy has run it: a copy with no key baked in accepts no release.
export const RELEASE_KEY = 'ed25519:15e5c0e6ebc0bf9e0421cd226a4e42b83885a983a5d4c61621a5d793b2380c45'
export const RELEASE_BACKUP_KEY = 'ed25519:193031122b4db43e4e9c04a5216a6b2a9f51def036a11b55e7b532402e79315a'
export const CHANNEL_LINK = 'pearcore://noBno69c9eCEBSjQjUCG4R1DHaFNkt6A4qZNg3mQwdDaaujuPWFLhYv6JwGPLrMkFVquBde3EAtbNxCDN68gXKzX9PPcSxaq8rJ63NuUDQVFbikTQ7dJwKd94QT1YajfocuFtPgJmv91LKy7bye'

export const RELEASE_KEYS = Object.freeze([RELEASE_KEY, RELEASE_BACKUP_KEY].filter(Boolean))

// Channels that ended. A copy that still has one of these in its settings goes back to the default above, and a
// record signed by one of these keys is never accepted again.
//
// 2026-11-25 to 2026-12-11: the publisher was the MacBook's own device key and the Space was owned by that key.
// Both were in the MacBook's config, which a test overwrote on 2026-12-11; the key existed nowhere else. No copy
// out could be offered an update again (lesson the-key-that-signs-releases-lived-in-one-config).
export const RETIRED = Object.freeze([
  Object.freeze({ link: 'pearcore://GPBeywxrVHxmpDAsgdjui5Tt8KoU44jccnTAkvNoA8sWj7RTaGauspenCvtVR1QGsM9YekTGwWJ9ZVjfknr9AaRZkjgzsXK4rMAnNnYNhrcCg6tbDVadNMCEV1tMgUGgB2t3YHpz9jo1pXCPXKWaEA', publisher: 'ed25519:8b3d42af0e97e9d7f054af4ab04e1f5981f10d9c7fa7d632f499b957b6c1cd7e', ended: '2026-12-11' })
])
