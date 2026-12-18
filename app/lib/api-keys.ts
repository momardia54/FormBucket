/** read: forms, submissions, consumer status. consume: also pull, ack, reset and delete consumers. */
export type KeyPermission = "read" | "consume"
export const KEY_PERMISSIONS: KeyPermission[] = ["consume", "read"]
