// A path as it is kept on disk: `@data/rooms/<room>/files/<root>/<name>`, named by the data folder, never by where
// that folder is today (Guy, 2026-12-24: "How do we fundamentally solve the new folder on iPhone problem?";
// 2026-12-27: "fix the iPhones moving folder"). An iPhone gives the app's folder a new place at every install, so a
// whole path written down names a place that is gone while the file sits untouched in the folder that moved.
//
// The rule lives once, in pearcore (which keeps the records of every shared file); rKeyChat's own records (a room's
// files/index.json, the config's `before.aside`) use the same one. A file outside the data folder (a project's own
// folder on a computer) keeps its whole path: it is where the person put it.

import { dataDir } from './config.js'

export { keepPath, findPath, isKeptPath, rebasePath, rebaseCandidates } from 'pearcore/src/utils/keptPath.utils.js'

/** The folders this app names, as they are in this run. One name: everything rKeyChat keeps is under its data folder. */
export const keptRoots = () => ({ data: dataDir() })
