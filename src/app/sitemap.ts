import type { MetadataRoute } from "next";
import { INDUSTRY_CONTENT } from "@/lib/marketing/industries";

const BASE = (process.env.APP_URL ?? "http://localhost:3000").replace(/\/$/, "");

export default function sitemap(): MetadataRoute.Sitemap {
  const now = new Date();
  const pages = ["", "/features", "/how-it-works", "/pricing", "/industries", "/security", "/faq", "/contact", "/terms", "/privacy", ...Object.keys(INDUSTRY_CONTENT).map((s) => `/${s}`)];
  return pages.map((p) => ({ url: `${BASE}${p}`, lastModified: now, changeFrequency: p === "" ? "weekly" : "monthly", priority: p === "" ? 1 : p === "/pricing" ? 0.9 : 0.7 }));
}
