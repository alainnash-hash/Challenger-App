import QRCode from "qrcode";

// The member's invite QR (Bring a friend v2, 17 Dec), drawn on the server as plain SVG paths: no script, no outside
// files, and no service ever sees the code. Medium error correction so a scuffed phone screen still scans.
export async function inviteQrSvg(url: string): Promise<string> {
  return QRCode.toString(url, { type: "svg", errorCorrectionLevel: "M", margin: 2, color: { dark: "#000000", light: "#ffffff" } });
}
