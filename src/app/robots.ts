import type { MetadataRoute } from "next";

const BASE = (process.env.APP_URL ?? "http://localhost:3000").replace(/\/$/, "");

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [{ userAgent: "*", allow: "/", disallow: ["/app", "/ops", "/api", "/login", "/signup", "/verify-email", "/reset-password", "/invite"] }],
    sitemap: `${BASE}/sitemap.xml`,
  };
}
