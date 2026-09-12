import QRCode from "qrcode";

/** Render a QR code as an inline SVG string (used for TOTP enrolment). */
export function renderQrSvg(value: string, size: number): string {
  // Synchronous variant is available via toString with a callback-less call in qrcode >=1.5 (returns Promise);
  // we generate on the client only, so a small trick: create() + manual SVG for determinism.
  const qr = QRCode.create(value, { errorCorrectionLevel: "L" });
  const n = qr.modules.size;
  const cell = size / n;
  let rects = "";
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (qr.modules.get(r, c)) rects += `<rect x="${(c * cell).toFixed(2)}" y="${(r * cell).toFixed(2)}" width="${cell.toFixed(2)}" height="${cell.toFixed(2)}"/>`;
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" shape-rendering="crispEdges" role="img" aria-label="QR code"><rect width="100%" height="100%" fill="#fff"/><g fill="#000">${rects}</g></svg>`;
}
