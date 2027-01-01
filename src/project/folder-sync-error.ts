/**
 * A file written whole is in place, but the library could not sync its folder to the disk after,
 * so a power cut could still lose its new name.
 */
export class FolderSyncError extends Error {}
