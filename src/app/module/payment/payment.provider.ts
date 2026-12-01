import httpStatus from "http-status";
import { PaymentMethod, PaymentStatus } from "../../../generated/prisma/enums";
import { prisma } from "../../lib/prisma";
import { AppError } from "../../utils/AppError";
import { BD_PHONE_REGEX, normalizeBdPhone } from "../../utils/helpers";
import type {
	IPaymentInitContext,
	IPaymentInitResult,
	IPaymentProvider,
} from "./payment.interface";

const BKASH_TRX_REGEX = /^[A-Za-z0-9]{8,12}$/;

class CodPaymentProvider implements IPaymentProvider {
	readonly providerName = "COD";

	async preparePayment(ctx: IPaymentInitContext): Promise<IPaymentInitResult> {
		return {
			method: PaymentMethod.COD,
			provider: this.providerName,
			status: PaymentStatus.UNPAID,
			amount: ctx.amount,
		};
	}
}

class ManualBkashPaymentProvider implements IPaymentProvider {
	readonly providerName = "MANUAL_BKASH";

	async preparePayment(ctx: IPaymentInitContext): Promise<IPaymentInitResult> {
		const rawSender = ctx.senderNumber?.trim() || "";
		const senderNumber = normalizeBdPhone(rawSender);
		const trxId = ctx.trxId?.trim().toUpperCase() || "";

		if (!BD_PHONE_REGEX.test(senderNumber)) {
			throw new AppError(
				httpStatus.BAD_REQUEST,
				"সঠিক ১১ ডিজিটের বিকাশ নম্বর দিন (01XXXXXXXXX)",
			);
		}

		if (!BKASH_TRX_REGEX.test(trxId)) {
			throw new AppError(
				httpStatus.BAD_REQUEST,
				"সঠিক বিকাশ TrxID দিন (৮-১২ অক্ষরের ইংরেজি অক্ষর ও সংখ্যা)",
			);
		}

		const duplicate = await prisma.payment.findUnique({
			where: { trxId },
		});
		if (duplicate) {
			throw new AppError(
				httpStatus.CONFLICT,
				"এই TrxID ইতিমধ্যেই আরেকটি অর্ডারে ব্যবহৃত হয়েছে",
			);
		}

		return {
			method: PaymentMethod.BKASH,
			provider: this.providerName,
			status: PaymentStatus.PENDING_VERIFICATION,
			amount: ctx.amount,
			senderNumber,
			trxId,
		};
	}
}

export const getPaymentProvider = (method: PaymentMethod): IPaymentProvider => {
	switch (method) {
		case PaymentMethod.COD:
			return new CodPaymentProvider();
		case PaymentMethod.BKASH:
			return new ManualBkashPaymentProvider();
		default:
			throw new AppError(
				httpStatus.BAD_REQUEST,
				"Unsupported payment method. Only COD and bKash are supported.",
			);
	}
};
