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
import { AnalyticsRoutes } from "./app/module/analytics/analytics.route";
import { AuthRoutes } from "./app/module/auth/auth.route";
import { BannerRoutes } from "./app/module/banner/banner.route";
import { CategoryRoutes } from "./app/module/category/category.route";
import { ContactRoutes } from "./app/module/contact/contact.route";
import { CouponRoutes } from "./app/module/coupon/coupon.route";
import { CustomerRoutes } from "./app/module/customer/customer.route";
import { DeliveryRoutes } from "./app/module/delivery/delivery.route";
import { LocationRoutes } from "./app/module/location/location.route";
import { OfferRoutes } from "./app/module/offer/offer.route";
import { OrderRoutes } from "./app/module/order/order.route";
import { PaymentRoutes } from "./app/module/payment/payment.route";
import { ProductRoutes } from "./app/module/product/product.route";
import { SettingRoutes } from "./app/module/setting/setting.route";
import { TestimonialRoutes } from "./app/module/testimonial/testimonial.route";

const app: Application = express();
app.set("trust proxy", 1);

app.use(
	helmet({
		// API only serves JSON; allow images/resources to be embedded cross-origin
		crossOriginResourcePolicy: { policy: "cross-origin" },
	}),
);

app.use(
	cors({
		origin: config.frontend_url,
		credentials: true,
	}),
);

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
