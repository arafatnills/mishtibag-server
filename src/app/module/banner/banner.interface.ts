import type z from "zod";
import type {
	CreateBannerZodSchema,
	UpdateBannerZodSchema,
} from "./banner.validation";

export type ICreateBannerPayload = z.infer<typeof CreateBannerZodSchema>;
export type IUpdateBannerPayload = z.infer<typeof UpdateBannerZodSchema>;
