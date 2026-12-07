import z from "zod";
import {
	nullableString,
	optionalBoolean,
	optionalInt,
	optionalString,
} from "../../utils/zodHelpers";

export const CreateBannerZodSchema = z.object({
	title: z.string().trim().min(1, "Banner title is required"),
	titleEn: nullableString(),
	subtitle: nullableString(),
	subtitleEn: nullableString(),
	imageUrl: optionalString(),
	link: nullableString(),
	buttonText: nullableString(),
	buttonTextEn: nullableString(),
	sortOrder: optionalInt(),
	isActive: optionalBoolean(),
});

export const UpdateBannerZodSchema = CreateBannerZodSchema.partial();

export const BannerValidation = {
	CreateBannerZodSchema,
	UpdateBannerZodSchema,
};
