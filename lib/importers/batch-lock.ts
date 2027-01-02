import 'server-only'
import type { Prisma } from '@prisma/client'

/**
 * All importer mutations acquire the same per-user row lock before reading
 * batch state. PostgreSQL holds it until commit/rollback. Different users
 * are independent. Never perform network calls inside this lock.
 */
export async function lockImportUser(tx: Prisma.TransactionClient, userId: string) {
  await tx.$queryRaw`SELECT id FROM profiles WHERE id = ${userId}::uuid FOR UPDATE`
}
export const IMPORT_TX_OPTIONS = { maxWait: 5000, timeout: 45000 } as const
