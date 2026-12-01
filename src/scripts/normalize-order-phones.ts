import { prisma } from "../app/lib/prisma";
import { normalizeBdPhone } from "../app/utils/helpers";

const run = async () => {
	try {
		await prisma.$connect();
		const orders = await prisma.order.findMany({
			select: { id: true, phone: true },
		});

		let updatedCount = 0;
		for (const order of orders) {
			const normalized = normalizeBdPhone(order.phone);
			if (normalized !== order.phone) {
				await prisma.order.update({
					where: { id: order.id },
					data: { phone: normalized },
				});
				updatedCount += 1;
			}
		}

		console.log(
			`Checked ${orders.length} orders. Normalized ${updatedCount} phone numbers.`,
		);
	} catch (error) {
		console.error("Phone normalization failed:", error);
		process.exitCode = 1;
	} finally {
		await prisma.$disconnect();
	}
};

run();
