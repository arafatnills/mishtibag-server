import httpStatus from "http-status";
import z from "zod";
import { AppError } from "./AppError";

export interface ValidationIssue {
	path: string;
	message: string;
}

export const formatZodIssues = (error: z.ZodError): ValidationIssue[] =>
	error.issues.map((issue) => ({
		path: issue.path.join("."),
		message: issue.message,
	}));

export const toValidationError = (error: z.ZodError): AppError => {
	const issues = formatZodIssues(error);
	const first = issues[0];
	const msg = first
		? first.path
			? `${first.path}: ${first.message}`
			: first.message
		: "Validation failed";
	return new AppError(
		httpStatus.BAD_REQUEST,
		msg,
		"",
		"VALIDATION_ERROR",
		issues,
	);
};

/**
 * Optional non-nullable string:
 * trims strings; converts "", null, and undefined to undefined so omitted/empty
 * values do not fail string validation or overwrite existing fields in PATCH.
 */
export const optionalString = (schema: z.ZodString = z.string()) =>
	z.preprocess((val) => {
		if (val === null || val === undefined) return undefined;
		if (typeof val === "string") {
			const trimmed = val.trim();
			return trimmed === "" ? undefined : trimmed;
		}
		return val;
	}, schema.optional());

/**
 * Optional string that allows "" (e.g. non-nullable DB columns with @default("")):
 * converts null -> undefined (leave unchanged in PATCH), trims strings, preserves "".
 */
export const optionalEmptyString = (schema: z.ZodString = z.string()) =>
	z.preprocess((val) => {
		if (val === null || val === undefined) return undefined;
		if (typeof val === "string") return val.trim();
		return val;
	}, schema.optional());

/**
 * Nullable optional string (for Prisma String? columns):
 * undefined stays undefined (leave unchanged in PATCH);
 * null or "" becomes null (stored as NULL / cleared in DB);
 * non-empty strings are trimmed and validated.
 */
export const nullableString = (schema: z.ZodString = z.string()) =>
	z.preprocess((val) => {
		if (val === undefined) return undefined;
		if (val === null) return null;
		if (typeof val === "string") {
			const trimmed = val.trim();
			return trimmed === "" ? null : trimmed;
		}
		return val;
	}, schema.nullable().optional());

/**
 * Optional integer (coerces numeric strings; treats "" and null as undefined).
 */
export const optionalInt = (schema: z.ZodNumber = z.number().int()) =>
	z.preprocess((val) => {
		if (val === undefined || val === null || val === "") return undefined;
		if (typeof val === "string") {
			const n = Number(val.trim());
			return Number.isNaN(n) ? val : n;
		}
		return val;
	}, schema.int().optional());

/**
 * Nullable integer (for Prisma Int? columns):
 * undefined stays undefined; "" or null becomes null; numeric strings are coerced.
 */
export const nullableInt = (schema: z.ZodNumber = z.number().int()) =>
	z.preprocess((val) => {
		if (val === undefined) return undefined;
		if (val === null || val === "") return null;
		if (typeof val === "string") {
			const n = Number(val.trim());
			return Number.isNaN(n) ? val : n;
		}
		return val;
	}, schema.int().nullable().optional());

/**
 * Required integer that coerces numeric strings (e.g. "500" -> 500) while rejecting null/"".
 */
export const coercedInt = (schema: z.ZodNumber = z.number().int()) =>
	z.preprocess((val) => {
		if (typeof val === "string" && val.trim() !== "") {
			const n = Number(val.trim());
			return Number.isNaN(n) ? val : n;
		}
		return val;
	}, schema.int());

/**
 * Optional float/number (coerces numeric strings; "" or null -> undefined).
 */
export const optionalNumber = (schema: z.ZodNumber = z.number()) =>
	z.preprocess((val) => {
		if (val === undefined || val === null || val === "") return undefined;
		if (typeof val === "string") {
			const n = Number(val.trim());
			return Number.isNaN(n) ? val : n;
		}
		return val;
	}, schema.optional());

/**
 * Optional boolean (accepts boolean or "true"/"false" strings; "" or null -> undefined).
 */
export const optionalBoolean = () =>
	z.preprocess((val) => {
		if (val === undefined || val === null || val === "") return undefined;
		if (val === "true") return true;
		if (val === "false") return false;
		return val;
	}, z.boolean().optional());

/**
 * Nullable Date (for Prisma DateTime? columns):
 * undefined stays undefined; "" or null becomes null; ISO strings / Dates are parsed & validated.
 */
export const nullableDate = () =>
	z.preprocess((val) => {
		if (val === undefined) return undefined;
		if (val === null || val === "") return null;
		if (val instanceof Date) return val;
		if (typeof val === "string") {
			const d = new Date(val.trim());
			return Number.isNaN(d.getTime()) ? val : d;
		}
		return val;
	}, z.date().nullable().optional());

/**
 * Optional UUID ("" or null -> undefined).
 */
export const optionalUuid = (message = "Invalid UUID") =>
	optionalString(z.string().uuid(message));

/**
 * Nullable UUID ("" or null -> null; undefined -> undefined).
 */
export const nullableUuid = (message = "Invalid UUID") =>
	nullableString(z.string().uuid(message));

/**
 * Optional array (null becomes []; undefined stays undefined).
 */
export const optionalArray = <T extends z.ZodTypeAny>(itemSchema: T) =>
	z.preprocess(
		(val) => (val === null ? [] : val),
		z.array(itemSchema).optional(),
	);
