import "dotenv/config";
import dns from "node:dns";
import net from "node:net";
import { PrismaPg } from "@prisma/adapter-pg";
import { Pool } from "pg";
import { PrismaClient } from "../../generated/prisma/client";

// Node 24 Happy Eyeballs (250ms default attempt timeout) can fail with ETIMEDOUT
// on high-RTT links to cloud Postgres poolers (e.g. Neon us-east-1).
net.setDefaultAutoSelectFamily(false);
dns.setDefaultResultOrder("ipv4first");

const connectionString = `${process.env.DATABASE_URL}`;

const pool = new Pool({
	connectionString,
	connectionTimeoutMillis: 20000,
	idleTimeoutMillis: 15000,
	max: Number(process.env.PG_POOL_MAX) || 5,
	keepAlive: true,
});

const adapter = new PrismaPg(pool);
const prisma = new PrismaClient({
	adapter,
	transactionOptions: {
		maxWait: 10000,
		timeout: 25000,
	},
});

export { prisma };
