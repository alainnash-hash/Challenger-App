"use client";

import { useState } from "react";
import { ActionForm } from "./action-form";

// "Share to your story" (rules v1: +10, at most once a week, honour system).
// The progress image is drawn here, on the phone, and handed to the phone's
// share sheet (Instagram is one of its choices); nothing is uploaded. Where a
// browser can't share files, the image downloads instead. The points come
// from the Done button, which posts to the server.
export function SurvivorShare({ sessions, target, week, weeks, name, points, claimed }: {
  sessions: number; target: number; week: number; weeks: number; name: string; points: number; claimed: boolean;
}) {
  const [stage, setStage] = useState<"start" | "shared" | "saved" | "failed">("start");

  async function share() {
    try {
      const blob = await drawStory({ sessions, target, week, weeks, name });
      const file = new File([blob], "ahp-summer-survivor.png", { type: "image/png" });
      if (navigator.canShare?.({ files: [file] })) {
        await navigator.share({ files: [file], title: name });
      } else {
        const link = document.createElement("a");
        link.href = URL.createObjectURL(blob);
        link.download = file.name;
        link.click();
        setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
        setStage("saved");
        return;
      }
      setStage("shared");
    } catch (error) {
      // Closing the share sheet isn't an error worth showing.
      setStage(error instanceof DOMException && error.name === "AbortError" ? "start" : "failed");
    }
  }

  if (claimed) return <p className="missions-muted">Shared this week. Thanks! Share again next week for +{points}.</p>;
  return (
    <div className="survivor-share">
      <button type="button" className="survivor-button" onClick={share}>Share to your story</button>
      {stage === "saved" && <p className="missions-muted" role="status">Image saved. Open Instagram and add it to your story, then come back and tap Done.</p>}
      {(stage === "shared" || stage === "saved") && (
        <ActionForm action="/api/survivor/share">
          <button type="submit" className="survivor-button" data-tone="quiet">Done, I shared it</button>
        </ActionForm>
      )}
      {stage === "failed" && <p className="missions-muted" role="alert">Your phone couldn’t make the image. Please try again.</p>}
    </div>
  );
}

// A 1080×1920 story: the season, the member's count and the gym's logo.
async function drawStory({ sessions, target, week, weeks, name }: { sessions: number; target: number; week: number; weeks: number; name: string }): Promise<Blob> {
  const canvas = document.createElement("canvas");
  canvas.width = 1080;
  canvas.height = 1920;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("No canvas");

  const water = ctx.createLinearGradient(0, 0, 1080, 1920);
  water.addColorStop(0, "#0B2A4A");
  water.addColorStop(0.55, "#124E9C");
  water.addColorStop(1, "#2FB3E0");
  ctx.fillStyle = water;
  ctx.fillRect(0, 0, 1080, 1920);

  const logo = new Image();
  logo.src = "/ahp-logo.png";
  await logo.decode().catch(() => undefined);
  if (logo.naturalWidth > 0) {
    const width = 360;
    ctx.drawImage(logo, (1080 - width) / 2, 180, width, (logo.naturalHeight / logo.naturalWidth) * width);
  }

  ctx.textAlign = "center";
  ctx.fillStyle = "#FFE9A8";
  ctx.font = "700 44px sans-serif";
  ctx.fillText(`SUMMER SEASON · WEEK ${week} OF ${weeks}`, 540, 760);
  ctx.fillStyle = "#FFFFFF";
  ctx.font = "700 120px sans-serif";
  ctx.fillText(name, 540, 900);
  ctx.font = "800 300px sans-serif";
  ctx.fillText(`${sessions}/${target}`, 540, 1260);
  ctx.font = "600 64px sans-serif";
  ctx.fillText("sessions", 540, 1360);

  const barX = 190, barY = 1460, barW = 700, barH = 28;
  ctx.fillStyle = "rgba(255,255,255,0.3)";
  ctx.fillRect(barX, barY, barW, barH);
  ctx.fillStyle = "#F4EADB";
  ctx.fillRect(barX, barY, barW * Math.min(sessions / Math.max(target, 1), 1), barH);

  ctx.fillStyle = "rgba(255,255,255,0.88)";
  ctx.font = "500 44px sans-serif";
  ctx.fillText("Asset Health & Performance", 540, 1720);

  return new Promise((resolve, reject) => canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("No image"))), "image/png"));
}
