import "server-only";
import { PrismaLibSql } from "@prisma/adapter-libsql";
import { PrismaClient } from "@/generated/prisma/client";
import { dbConfig } from "./db-url";

const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

const { url, authToken } = dbConfig();

export const db = globalForPrisma.prisma ?? new PrismaClient({ adapter: new PrismaLibSql({ url, authToken }) });

globalForPrisma.prisma = db;
