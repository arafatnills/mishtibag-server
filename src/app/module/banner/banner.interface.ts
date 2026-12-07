import type z from "zod";
import type {
	AdminBannerListQueryZodSchema,
	CreateBannerZodSchema,
	ReorderBannersZodSchema,
	UpdateBannerAutoplayZodSchema,
	UpdateBannerZodSchema,
} from "./banner.validation";

export type ICreateBannerPayload = z.infer<typeof CreateBannerZodSchema>;
export type IUpdateBannerPayload = z.infer<typeof UpdateBannerZodSchema>;
export type IReorderBannersPayload = z.infer<typeof ReorderBannersZodSchema>;
export type IUpdateBannerAutoplayPayload = z.infer<
	typeof UpdateBannerAutoplayZodSchema
>;
export type IAdminBannerListQuery = z.infer<
	typeof AdminBannerListQueryZodSchema
>;

export interface IBannerUploadFiles {
	image?: Express.Multer.File;
	mobileImage?: Express.Multer.File;
}
