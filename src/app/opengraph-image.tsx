import { ImageResponse } from "next/og";

export const runtime = "nodejs";
export const alt = "RevenueRecover AI — Turn missed calls into booked customers";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function OgImage() {
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", justifyContent: "space-between", padding: 72, background: "linear-gradient(135deg, #070a12 0%, #0d1220 60%, #0f2a24 100%)", color: "#f3f5f9", fontFamily: "sans-serif" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 16, fontSize: 28, fontWeight: 600 }}>
          <div style={{ width: 44, height: 44, borderRadius: 12, background: "linear-gradient(135deg,#34d399,#22d3ee)" }} />
          RevenueRecover AI
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
          <div style={{ fontSize: 72, fontWeight: 700, letterSpacing: -2, lineHeight: 1.05 }}>Turn missed calls into booked customers.</div>
          <div style={{ fontSize: 30, color: "#a3adbf" }}>Text-back in seconds · guard-railed assistant · automatic estimate follow-up</div>
        </div>
        <div style={{ fontSize: 22, color: "#34d399" }}>For HVAC, plumbing, roofing, electrical and home-service companies</div>
      </div>
    ),
    size,
  );
}
