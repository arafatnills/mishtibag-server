import dotenv from "dotenv";
import path from "path";
import z from "zod";

dotenv.config({ path: path.join(process.cwd(), ".env") });

// Validate env at startup so a missing variable fails fast instead of at first use
const EnvZodSchema = z.object({
	NODE_ENV: z
		.enum(["development", "production", "test"])
		.default("development"),
	PORT: z.string().default("5000"),
	DATABASE_URL: z.string().min(1, "DATABASE_URL is required"),
	BACKEND_URL: z.string().default("http://localhost:5000"),
	FRONTEND_URL: z.string().min(1, "FRONTEND_URL is required"),
	BCRYPT_SALT_ROUNDS: z.string().default("10"),
	JWT_ACCESS_SECRET: z.string().min(16, "JWT_ACCESS_SECRET is too short"),
	JWT_REFRESH_SECRET: z.string().min(16, "JWT_REFRESH_SECRET is too short"),
	JWT_ACCESS_EXPIRES_IN: z.string().default("1d"),
	JWT_REFRESH_EXPIRES_IN: z.string().default("7d"),
	ADMIN_NAME: z.string().min(1, "ADMIN_NAME is required"),
	ADMIN_EMAIL: z.email("ADMIN_EMAIL must be a valid email"),
	ADMIN_PASSWORD: z
		.string()
		.min(8, "ADMIN_PASSWORD must be at least 8 characters"),
	CLOUDINARY_CLOUD_NAME: z.string().default(""),
	CLOUDINARY_API_KEY: z.string().default(""),
	CLOUDINARY_API_SECRET: z.string().default(""),
	CLOUDINARY_FOLDER: z.string().default("mishtibag"),
	VERCEL_DEPLOY_HOOK_URL: z.string().default(""),
});

const parsedEnv = EnvZodSchema.safeParse(process.env);

if (!parsedEnv.success) {
	console.error("Invalid environment variables:");
	for (const issue of parsedEnv.error.issues) {
		console.error(` - ${issue.path.join(".")}: ${issue.message}`);
	}
	throw new Error("Invalid environment variables. Check your .env file.");
}

const env = parsedEnv.data;

export default {
	node_env: env.NODE_ENV,
	port: env.PORT,
	database_url: env.DATABASE_URL,
	backend_url: env.BACKEND_URL,
	// Comma separated list of allowed origins
	frontend_url: env.FRONTEND_URL.split(",")
		.map((origin) => origin.trim())
		.filter(Boolean),
	bcrypt_salt_rounds: env.BCRYPT_SALT_ROUNDS,
	jwt_access_secret: env.JWT_ACCESS_SECRET,
	jwt_refresh_secret: env.JWT_REFRESH_SECRET,
	jwt_access_expires_in: env.JWT_ACCESS_EXPIRES_IN,
	jwt_refresh_expires_in: env.JWT_REFRESH_EXPIRES_IN,
	admin_name: env.ADMIN_NAME,
	admin_email: env.ADMIN_EMAIL,
	admin_password: env.ADMIN_PASSWORD,

	cloudinary_cloud_name: env.CLOUDINARY_CLOUD_NAME,
	cloudinary_api_key: env.CLOUDINARY_API_KEY,
	cloudinary_api_secret: env.CLOUDINARY_API_SECRET,
	cloudinary_folder: env.CLOUDINARY_FOLDER,

	vercel_deploy_hook_url: env.VERCEL_DEPLOY_HOOK_URL,
};
