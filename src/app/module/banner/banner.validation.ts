import z from "zod";
import { BaseListQueryZodSchema } from "../../utils/queryValidation";
import {
	nullableDate,
	nullableString,
	optionalBoolean,
	optionalInt,
	optionalString,
} from "../../utils/zodHelpers";

const isValidImageUrl = (val: string) => {
	if (val.startsWith("/images/")) return true;
	try {
		const url = new URL(val);
		return url.protocol === "https:" || url.protocol === "http:";
	} catch {
		return false;
	}
};

const isValidBannerLink = (val: string) => {
	if (val.startsWith("/") && !val.startsWith("//")) return true;
	try {
		const url = new URL(val);
		return url.protocol === "https:";
	} catch {
		return false;
	}
};

const imageUrlString = z
	.string()
	.trim()
	.max(500, "Image URL is too long")
	.refine(isValidImageUrl, "Must be a valid http/https image URL");

const bannerLinkString = z
	.string()
	.trim()
	.max(300, "Banner link is too long")
	.refine(isValidBannerLink, "Banner link must start with / or https://");

const BannerFieldsShape = {
	title: z.string().trim().min(1, "Banner title is required").max(150),
	titleEn: nullableString(z.string().max(150)),
	subtitle: nullableString(z.string().max(400)),
	subtitleEn: nullableString(z.string().max(400)),
	imageUrl: optionalString(imageUrlString),
	mobileImageUrl: nullableString(imageUrlString),
	altText: nullableString(z.string().max(200)),
	altTextEn: nullableString(z.string().max(200)),
	link: nullableString(bannerLinkString),
	buttonText: nullableString(z.string().max(80)),
	buttonTextEn: nullableString(z.string().max(80)),
	sortOrder: optionalInt(z.number().min(0).max(1000)),
	isActive: optionalBoolean(),
	startsAt: nullableDate(),
	endsAt: nullableDate(),
};

const validateScheduleRange = (
	data: { startsAt?: Date | null; endsAt?: Date | null },
	ctx: z.RefinementCtx,
) => {
	if (data.startsAt && data.endsAt && data.endsAt < data.startsAt) {
		ctx.addIssue({
			code: "custom",
			path: ["endsAt"],
			message: "End date must be on or after start date",
		});
	}
};

export const CreateBannerZodSchema = z
	.object(BannerFieldsShape)
	.superRefine(validateScheduleRange);

export const UpdateBannerZodSchema = z
	.object(BannerFieldsShape)
	.partial()
	.superRefine(validateScheduleRange);

export const ReorderBannersZodSchema = z.union([
	z.object({
		orderedIds: z.array(z.string().uuid()).min(1).max(20),
	}),
	z.object({
		items: z
			.array(
				z.object({
					id: z.string().uuid(),
					sortOrder: z.number().int().min(0).max(1000),
				}),
			)
			.min(1)
			.max(20),
	}),
]);

export const UpdateBannerAutoplayZodSchema = z.object({
	bannerAutoplayEnabled: optionalBoolean(),
	bannerAutoplaySeconds: optionalInt(z.number().min(2).max(10)),
});

export const AdminBannerListQueryZodSchema = BaseListQueryZodSchema.extend({
	limit: z.coerce.number().int().min(1).max(50).default(10),
	sortOrder: z.enum(["asc", "desc"]).default("asc"),
	status: z
		.enum(["all", "active", "inactive", "scheduled", "expired"])
		.optional(),
});

export const BannerValidation = {
	CreateBannerZodSchema,
	UpdateBannerZodSchema,
	ReorderBannersZodSchema,
	UpdateBannerAutoplayZodSchema,
	AdminBannerListQueryZodSchema,
};
