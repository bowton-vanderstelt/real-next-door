import { createHash } from "node:crypto";
import { AwsClient } from "aws4fetch";
import nodemailer from "nodemailer";
import sharp from "sharp";

export const notice = "There is new BowTon activity. Sign in to review it.";
const local = (name: string) =>
	["demo", "development"].includes(process.env.APP_ENV ?? "") &&
	process.env[name] === "true";
export async function mailpit(event: string, recipient: string) {
	if (!local("LOCAL_MAILPIT")) return "capture";
	const transport = nodemailer.createTransport({
		host: "127.0.0.1",
		port: 1025,
		secure: false,
		ignoreTLS: true,
		connectionTimeout: 800,
		greetingTimeout: 1000,
		socketTimeout: 1500,
	});
	const id = createHash("sha256").update(`${event}:${recipient}`).digest("hex");
	try {
		await transport.sendMail({
			from: "alerts@bowton.invalid",
			to: "demo@bowton.invalid",
			messageId: `<${id}@bowton.invalid>`,
			subject: "BowTon activity",
			text: notice,
		});
		return "Mailpit";
	} catch {
		return "capture";
	}
}
export async function normalizeImage(mime: string, base64: string) {
	const data = Buffer.from(base64, "base64");
	if (
		!data.length ||
		data.length > 512 * 1024 ||
		data.toString("base64") !== base64
	)
		throw Error("IMAGE_SIZE");
	const image = sharp(data, { limitInputPixels: 4000000, failOn: "warning" });
	const info = await image.metadata();
	if (
		!["jpeg", "png"].includes(info.format) ||
		mime !== `image/${info.format}` ||
		(info.pages ?? 1) !== 1
	)
		throw Error("IMAGE_TYPE");
	// Decode and re-encode only pixels, discarding EXIF, ICC, XMP and trailing data.
	return image
		.rotate()
		.resize(800, 800, { fit: "inside", withoutEnlargement: true })
		.flatten({ background: "#fff" })
		.jpeg({ quality: 82 })
		.toBuffer();
}
export async function mirror(id: string, data: Buffer) {
	if (!local("LOCAL_MINIO")) return "database";
	const client = new AwsClient({
		accessKeyId: "bowton-demo",
		secretAccessKey: "fictional-local-only",
		service: "s3",
		region: "us-east-1",
		retries: 0,
	});
	try {
		const bucket = "http://127.0.0.1:9000/bowton-private";
		const put = (url: string, body: Uint8Array) =>
			client.fetch(url, {
				method: "PUT",
				redirect: "error",
				body: new Uint8Array(body),
				signal: AbortSignal.timeout(1500),
			});
		const result = await put(bucket, new Uint8Array());
		if (!result.ok && result.status !== 409) return "database";
		if ((await put(`${bucket}/quarantine/${id}.jpg`, data)).ok) return "MinIO";
	} catch {
		/* The private database copy remains available. */
	}
	return "database";
}
