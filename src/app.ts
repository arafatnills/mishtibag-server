import cookieParser from "cookie-parser";
import cors from "cors";
import express, {
	type Application,
	type Request,
	type Response,
} from "express";
import helmet from "helmet";
import httpStatus from "http-status";
import config from "./app/config";
import { globalErrorHandler } from "./app/middleware/globalErrorHandler";
import { notFound } from "./app/middleware/notFound";
import {
	AbandonedCartAdminRoutes,
	AbandonedCartPublicRoutes,
} from "./app/module/abandoned-cart/abandonedCart.route";
import { AnalyticsRoutes } from "./app/module/analytics/analytics.route";
import { AuthRoutes } from "./app/module/auth/auth.route";
import { BannerRoutes } from "./app/module/banner/banner.route";
import { CategoryRoutes } from "./app/module/category/category.route";
import { ContactRoutes } from "./app/module/contact/contact.route";
import { CouponRoutes } from "./app/module/coupon/coupon.route";
import {
	CourierCustomerRoutes,
	CourierOrderRoutes,
	CourierRoutes,
	CourierWebhookRoutes,
} from "./app/module/courier/courier.route";
import {
	CustomerAdminLookupRoutes,
	CustomerRoutes,
} from "./app/module/customer/customer.route";
import { DeliveryRoutes } from "./app/module/delivery/delivery.route";
import { LocationRoutes } from "./app/module/location/location.route";
import { NotificationRoutes } from "./app/module/notification/notification.route";
import { OfferRoutes } from "./app/module/offer/offer.route";
import { OrderAdminRoutes, OrderRoutes } from "./app/module/order/order.route";
import { PaymentRoutes } from "./app/module/payment/payment.route";
import { ProductRoutes } from "./app/module/product/product.route";
import { SettingRoutes } from "./app/module/setting/setting.route";
import { TestimonialRoutes } from "./app/module/testimonial/testimonial.route";
import {
	TrackingAdminRoutes,
	TrackingPublicRoutes,
} from "./app/module/tracking/tracking.route";

const app: Application = express();
app.set("trust proxy", 1);

const allowedOrigins = config.frontend_url;

const corsOptions: cors.CorsOptions = {
	origin: (origin, callback) => {
		if (!origin) {
			return callback(null, true);
		}
		const normalizedOrigin = origin.trim().replace(/\/+$/, "");
		if (allowedOrigins.includes(normalizedOrigin)) {
			return callback(null, normalizedOrigin);
		}
		return callback(null, false);
	},
	credentials: true,
	methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
	allowedHeaders: ["Content-Type", "Authorization"],
	maxAge: 86400,
};

app.use(
	helmet({
		// API only serves JSON; allow images/resources to be embedded cross-origin
		crossOriginResourcePolicy: { policy: "cross-origin" },
	}),
);

// Public courier webhooks (no CORS required, tight body limit, token authenticated)
app.use(
	"/api/v1/webhooks",
	express.json({ limit: "128kb" }),
	CourierWebhookRoutes,
);

// Register CORS first so preflight and all responses (including errors/404) get CORS headers
app.use(cors(corsOptions));
app.options("/{*splat}", cors(corsOptions));

// Enable URL-encoded form data parsing
app.use(express.urlencoded({ extended: true, limit: "1mb" }));

// Middleware to parse JSON bodies
app.use(express.json({ limit: "1mb" }));
app.use(cookieParser());

app.use("/api/v1/auth", AuthRoutes);
app.use("/api/v1/categories", CategoryRoutes);
app.use("/api/v1/products", ProductRoutes);
app.use("/api/v1/offers", OfferRoutes);
app.use("/api/v1/coupons", CouponRoutes);
app.use("/api/v1/orders", OrderRoutes);
app.use("/api/v1/payments", PaymentRoutes);
app.use("/api/v1/locations", LocationRoutes);
app.use("/api/v1/delivery", DeliveryRoutes);
app.use("/api/v1/settings", SettingRoutes);
app.use("/api/v1/banners", BannerRoutes);
app.use("/api/v1/testimonials", TestimonialRoutes);
app.use("/api/v1/contacts", ContactRoutes);
app.use("/api/v1/customers", CustomerRoutes);
app.use("/api/v1/analytics", AnalyticsRoutes);
app.use("/api/v1/admin/notifications", NotificationRoutes);
app.use("/api/v1/track", TrackingPublicRoutes);
app.use("/api/v1/admin/tracking", TrackingAdminRoutes);
app.use("/api/v1/abandoned-carts", AbandonedCartPublicRoutes);
app.use("/api/v1/admin/abandoned-carts", AbandonedCartAdminRoutes);
app.use("/api/v1/admin/courier", CourierRoutes);
app.use("/api/v1/admin/orders", OrderAdminRoutes);
app.use("/api/v1/admin/orders", CourierOrderRoutes);
app.use("/api/v1/admin/customers", CustomerAdminLookupRoutes);
app.use("/api/v1/admin/customers", CourierCustomerRoutes);

// Health check routes
app.get("/health", (_req: Request, res: Response) => {
	res.status(httpStatus.OK).json({ status: "ok" });
});
app.get("/api/v1/health", (_req: Request, res: Response) => {
	res.status(httpStatus.OK).json({ status: "ok" });
});

// Basic route
app.get("/", async (req: Request, res: Response) => {
	res.status(httpStatus.OK).json({
		success: true,
		message: "Welcome to Mishtibag Backend — Pure Goodness, Naturally Yours",
	});
});

app.use(globalErrorHandler);
app.use(notFound);

export default app;
