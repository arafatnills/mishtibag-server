import z from "zod";

const ContentItemSchema = z.object({
	id: z.string().trim().min(1).max(120),
	quantity: z.number().int().min(1).max(1000),
	item_price: z.number().min(0).max(1_000_000).optional(),
});

const CustomDataSchema = z
	.object({
		currency: z.literal("BDT").optional(),
		value: z.number().min(0).max(10_000_000).optional(),
		content_ids: z.array(z.string().trim().min(1).max(120)).max(50).optional(),
		contents: z.array(ContentItemSchema).max(50).optional(),
		content_type: z.literal("product").optional(),
		content_name: z.string().trim().max(200).optional(),
		num_items: z.number().int().min(0).max(10000).optional(),
		search_string: z.string().trim().max(200).optional(),
	})
	.optional();

/**
 * Strict allow-list: Purchase is NEVER accepted from the client.
 */
export const TrackPublicEventZodSchema = z.object({
	eventName: z.enum([
		"ViewContent",
		"AddToCart",
		"InitiateCheckout",
		"AddPaymentInfo",
		"Search",
	]),
	eventId: z.string().trim().min(4).max(120),
	eventSourceUrl: z.string().trim().max(500).optional(),
	fbp: z.string().trim().max(200).optional(),
	fbc: z.string().trim().max(200).optional(),
	consentGiven: z.boolean(),
	customData: CustomDataSchema,
});

export const UpdateMetaTrackingSettingsZodSchema = z.object({
	metaTrackingEnabled: z.boolean(),
});

export const TrackingValidation = {
	TrackPublicEventZodSchema,
	UpdateMetaTrackingSettingsZodSchema,
};
