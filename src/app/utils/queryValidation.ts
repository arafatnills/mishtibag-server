import z from "zod";

export const BaseListQueryZodSchema = z.object({
	page: z.coerce.number().int().min(1).default(1),
	limit: z.coerce.number().int().min(1).max(100).default(15),
	search: z.string().trim().optional(),
	searchTerm: z.string().trim().optional(),
	sortOrder: z.enum(["asc", "desc"]).default("desc"),
});

/**
 * Cleans query parameters:
 * - Treats "", "null", "undefined", null, undefined as not provided.
 * - If any individual query param fails validation (e.g. ?page=abc or ?status=BAD),
 *   strips the invalid key(s) and re-parses so they fall back to defaults instead of crashing.
 */
export const parseQuery = <T extends z.ZodTypeAny>(
	schema: T,
	rawQuery: unknown,
): z.infer<T> => {
	const cleaned: Record<string, unknown> = {};
	if (rawQuery && typeof rawQuery === "object") {
		for (const [key, value] of Object.entries(rawQuery)) {
			if (
				value === "" ||
				value === undefined ||
				value === null ||
				value === "null" ||
				value === "undefined"
			) {
				continue;
			}
			cleaned[key] = value;
		}
	}

	const firstPass = schema.safeParse(cleaned);
	if (firstPass.success) {
		return firstPass.data;
	}

	// Strip invalid keys so they fall back to schema defaults
	const sanitized = { ...cleaned };
	for (const issue of firstPass.error.issues) {
		const topKey = issue.path[0];
		if (typeof topKey === "string") {
			delete sanitized[topKey];
		}
	}

	const secondPass = schema.safeParse(sanitized);
	if (secondPass.success) {
		return secondPass.data;
	}

	return schema.parse({});
};
