import type { Request, Response } from "express";
import { catchAsync } from "../../utils/catchAsync";
import { OgServices } from "./og.service";

const renderProductOg = catchAsync(async (req: Request, res: Response) => {
	const slugOrId =
		typeof req.params.slugOrId === "string" ? req.params.slugOrId : undefined;
	const querySlug =
		typeof req.query.slug === "string" ? req.query.slug : undefined;

	const result = await OgServices.getProductOgHtml({
		slugOrId,
		querySlug,
	});

	res.status(200);
	res.setHeader("Content-Type", "text/html; charset=utf-8");
	res.setHeader("Cache-Control", result.cacheControl);
	res.setHeader(
		"Content-Security-Policy",
		"default-src 'self'; img-src https: data:; style-src 'unsafe-inline'; script-src 'unsafe-inline'",
	);
	res.send(result.html);
});

export const OgControllers = {
	renderProductOg,
};
