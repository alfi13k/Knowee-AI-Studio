import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "./generated/client";
export function createDatabase(connectionString: string) {
  const adapter = new PrismaPg({
    connectionString,
    connectionTimeoutMillis: 1500,
    statement_timeout: 2000,
  });
  return new PrismaClient({ adapter });
}
export type { Prisma } from "./generated/client";
