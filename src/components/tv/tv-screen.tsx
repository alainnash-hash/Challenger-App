"use client";

import { useEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import type { TvIcon, TvPerson, TvScene } from "@/lib/tv/view";

// The gym wall TV screen (design https://claude.ai/artifact/WJTP4CyAmHzZW6aYHNJY2N). Reads /api/tv every minute
// with the key from the address's #k=…; a failed read keeps the last data on screen; reloads itself every 6 hours.
// 12 s per scene. Nothing to click.
const SCENE_MS = 12_000;
const REFRESH_MS = 60_000;
const RELOAD_MS = 6 * 60 * 60 * 1000;
const TIME_ZONE = "Australia/Melbourne";
const COLORS = ["#34d27b", "#ffc94d", "#6fb2ff", "#ff8a5c", "#c79bff", "#5be0d0", "#f37fb3", "#a3e05b", "#ffd28a", "#9db7ff"];

const noChanges = () => () => {};
const readKey = () => new URLSearchParams(window.location.hash.slice(1)).get("k");
const everyTenSeconds = (change: () => void) => { const timer = setInterval(change, 10_000); return () => clearInterval(timer); };
const tenSecondTick = () => Math.floor(Date.now() / 10_000);

const ICONS: Record<TvIcon | "mega", ReactNode> = {
  visits: <path d="M4 20V10M10 20V4M16 20v-7M22 20H2" />,
  sun: <><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></>,
  pb: <path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6M18 9h1.5a2.5 2.5 0 0 0 0-5H18M4 22h16M10 14.7V17c0 .6-.5 1-1 1.2C7.9 18.8 7 20.2 7 22M14 14.7V17c0 .6.5 1 1 1.2 1.1.6 2 2 2 3.8M18 2H6v7a6 6 0 0 0 12 0V2z" />,
  cake: <path d="M20 21v-8a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8M4 16s1.5-1 4-1 4 2 6 2 4-1 4-1M2 21h20M7 8v3M12 8v3M17 8v3M7 4h.01M12 4h.01M17 4h.01" />,
  mega: <><path d="m3 11 18-5v12L3 14v-3z" /><path d="M11.6 16.8a3 3 0 1 1-5.8-1.6" /></>,
};
const Icon = ({ name, className = "ic" }: { name: TvIcon | "mega"; className?: string }) => (
  <svg className={className || undefined} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{ICONS[name]}</svg>
);

const initials = (name: string) => name.split(/\s+/).map((word) => word[0] ?? "").join("").slice(0, 2).toUpperCase();
function Face({ name, photo, faces, colour }: { name: string; photo: string | null; faces: Record<string, string>; colour: number }) {
  const src = photo ? faces[photo] : undefined;
  return (
    <span className="av" style={{ background: COLORS[colour % COLORS.length] }}>
      {/* eslint-disable-next-line @next/next/no-img-element -- a blob: URL from the TV's own photo read */}
      {src ? <img src={src} alt="" /> : initials(name)}
    </span>
  );
}

// An empty place on a board: a plain skeleton, no words (Nash, 10 Dec: "maybe just a skeleton for empty spots").
const Bar = ({ short }: { short?: boolean }) => <i className={short ? "sk bar short" : "sk bar"} />;
const LIST_PLACES = 7; // places 4 to 10

function Board({ scene, faces }: { scene: Extract<TvScene, { kind: "board" }>; faces: Record<string, string> }) {
  const [first, second, third] = scene.rows;
  const rest = scene.rows.slice(3);
  const step = (person: TvPerson | undefined, cls: string, place: number) => person ? (
    <div className={`step ${cls}`}>
      <Face name={person.name} photo={person.photo} faces={faces} colour={place - 1} />
      <span className="nm">{person.name}</span>
      <span className="pt">{person.value.toLocaleString("en-AU")} {person.unit}</span>
      <div className="block">{person.place}</div>
    </div>
  ) : (
    <div className={`step ${cls} ghost`} aria-hidden="true">
      <span className="av sk" />
      <span className="nm"><Bar /></span>
      <span className="pt"><Bar short /></span>
      <div className="block">{place}</div>
    </div>
  );
  return (
    <>
      <div><h2>{scene.title}</h2><div className="sub">{scene.sub}</div></div>
      <div className="podium">{step(second, "s2", 2)}{step(first, "s1", 1)}{step(third, "s3", 3)}</div>
      <div className="rest">
        {rest.map((person, i) => (
          <div key={`${person.place}-${person.name}`} className="r">
            <span className="p">{person.place}</span>
            <Face name={person.name} photo={person.photo} faces={faces} colour={i + 3} />
            <span className="n">{person.name}</span>
            <span className="v">{person.value.toLocaleString("en-AU")}<small>{person.extra ? `${person.unit} · ${person.extra}` : person.unit}</small></span>
          </div>
        ))}
        {Array.from({ length: Math.max(0, LIST_PLACES - rest.length) }, (_, i) => (
          <div key={`empty-${i}`} className="r skel" aria-hidden="true">
            <span className="p">{4 + rest.length + i}</span>
            <span className="av sk" />
            <span className="n"><Bar /></span>
            <span className="v"><Bar short /></span>
          </div>
        ))}
      </div>
    </>
  );
}

function QrCard({ src, title }: { src: string; title: string }) {
  return (
    <div className="qr">
      {/* eslint-disable-next-line @next/next/no-img-element -- a fixed-size QR code: sharp pixels, no resizing */}
      <img src={src} alt={`QR code: ${title}`} width={900} height={900} />
      <b>{title}</b>
      <span>Scan with your phone camera</span>
    </div>
  );
}

function Scene({ scene, on, faces }: { scene: TvScene; on: boolean; faces: Record<string, string> }) {
  const cls = (name: string) => `scene ${name}${on ? " on" : ""}`;
  switch (scene.kind) {
    case "goal":
      return (
        <div className={cls("goal")}>
          <div>
            <h2>{scene.title}</h2>
            <div className="big" style={{ marginTop: "calc(2 * var(--u))" }}>{scene.current.toLocaleString("en-AU")}<small> / {scene.target.toLocaleString("en-AU")} visits</small></div>
            <div className="meter"><i style={{ width: `${scene.percent}%` }} /></div>
            <div className="sub">{scene.line}</div>
          </div>
          <div className="stats">
            {scene.stats.map((stat) => <div key={stat.label} className="stat"><b>{stat.value.toLocaleString("en-AU")}</b><span>{stat.label}</span></div>)}
          </div>
        </div>
      );
    case "board":
      return <div className={cls("pod")}><Board scene={scene} faces={faces} /></div>;
    case "cards":
      return (
        <div className={cls(scene.tone === "birthday" ? "cardset bday" : "cardset")}>
          <div><h2>{scene.title}</h2><div className="sub">{scene.sub}</div></div>
          {/* At most six, three to a row; one row sits in the middle at half height. */}
          <div className={scene.cards.length > 3 ? "cards" : "cards one-row"}>
            {scene.cards.map((card, i) => <div key={`${card.name}-${i}`} className="card"><Icon name={card.icon} /><b>{card.name}</b><span>{card.line}</span></div>)}
          </div>
        </div>
      );
    case "announcement":
      return (
        <div className={cls(scene.image ? "ann" : "ann solo")}>
          <div>
            <div className="k"><Icon name="mega" className="" />Announcement</div>
            <h2>{scene.title}</h2>
            {scene.body ? <p>{scene.body}</p> : null}
            {scene.when ? <span className="when">{scene.when}</span> : null}
          </div>
          {scene.image ? <QrCard src={scene.image} title={scene.imageLabel ?? "Scan me"} /> : null}
        </div>
      );
    case "challenge":
      return (
        <div className={cls("chal")}>
          <div>
            <div className="k">{scene.kicker}</div>
            <h2>{scene.title}</h2>
            <p>{scene.line}</p>
            {scene.days ? <span className="days">{scene.days}</span> : null}
          </div>
          <QrCard src="/tv/join-qr.png" title={scene.qrTitle} />
        </div>
      );
  }
}

// Faces come through the TV's own photo read (it needs the key header), once each, kept as blob: URLs.
function useFaces(key: string | null | undefined, scenes: TvScene[]) {
  const [faces, setFaces] = useState<Record<string, string>>({});
  useEffect(() => {
    if (!key) return;
    const ids = new Set<string>();
    for (const scene of scenes) {
      if (scene.kind === "board") scene.rows.forEach((row) => row.photo && ids.add(row.photo));
    }
    let stopped = false;
    for (const id of ids) {
      if (faces[id]) continue;
      fetch(`/api/tv/photo/${id}`, { headers: { "x-tv-key": key } })
        .then((response) => (response.ok ? response.blob() : null))
        .then((blob) => { if (blob && !stopped) setFaces((now) => (now[id] ? now : { ...now, [id]: URL.createObjectURL(blob) })); })
        .catch(() => {});
    }
    return () => { stopped = true; };
  }, [key, scenes, faces]);
  return faces;
}

export function TvScreen() {
  // undefined while the page is still on the server; null when the address has no key.
  const key = useSyncExternalStore(noChanges, readKey, () => undefined);
  const tick = useSyncExternalStore(everyTenSeconds, tenSecondTick, () => 0);
  const [scenes, setScenes] = useState<TvScene[] | "closed" | null>(null);
  const [index, setIndex] = useState(0);
  const faces = useFaces(key, Array.isArray(scenes) ? scenes : []);

  useEffect(() => {
    if (!key) return;
    let stopped = false;
    const load = async () => {
      try {
        const response = await fetch("/api/tv", { headers: { "x-tv-key": key }, cache: "no-store" });
        if (response.status === 404) { if (!stopped) setScenes((now) => (Array.isArray(now) ? now : "closed")); return; }
        if (!response.ok) return;
        const body = await response.json() as { scenes?: TvScene[] };
        if (!stopped && Array.isArray(body.scenes) && body.scenes.length > 0) setScenes(body.scenes);
      } catch { /* keep what is on screen */ }
    };
    void load();
    const refresh = setInterval(load, REFRESH_MS);
    const reload = setTimeout(() => window.location.reload(), RELOAD_MS);
    return () => { stopped = true; clearInterval(refresh); clearTimeout(reload); };
  }, [key]);

  // #s=N holds one scene, for checking a layout (as the design does); otherwise rotate.
  useEffect(() => {
    const hold = /(?:^|&)s=(\d+)/.exec(window.location.hash.slice(1));
    if (hold) return;
    const timer = setInterval(() => setIndex((now) => now + 1), SCENE_MS);
    return () => clearInterval(timer);
  }, []);

  if (key === null || scenes === "closed") return <p className="closed">Not available</p>;
  if (!Array.isArray(scenes)) return null;

  const hold = typeof window === "undefined" ? null : /(?:^|&)s=(\d+)/.exec(window.location.hash.slice(1));
  const current = (hold ? Number(hold[1]) - 1 : index) % scenes.length;
  const time = tick === 0 ? "" : (() => {
    const now = new Date(tick * 10_000);
    const date = now.toLocaleDateString("en-AU", { weekday: "short", day: "numeric", month: "short", timeZone: TIME_ZONE }).replace(",", "");
    const clock = now.toLocaleTimeString("en-AU", { hour: "numeric", minute: "2-digit", timeZone: TIME_ZONE }).replace(/\s/g, "").toLowerCase();
    return `${date} · ${clock}`;
  })();

  return (
    <>
      <div className="aur" aria-hidden="true"><i /><i /><i /><i /><i /><i /></div>
      <div className="tv">
        <div className="top">
          {/* eslint-disable-next-line @next/next/no-img-element -- the gym's logo, as in the design */}
          <div className="brand"><img src="/ahp-logo.png" alt="Asset Health and Performance" /></div>
          <div className="scene-name">{scenes[current]?.name}</div>
          <div className="clock">{time}</div>
        </div>
        <div className="stage">
          {scenes.map((scene, i) => <Scene key={`${i}-${scene.name}`} scene={scene} on={i === current} faces={faces} />)}
        </div>
        <div className="bottom" key={current} style={{ ["--dur" as string]: `${SCENE_MS}ms` }}>
          {scenes.map((scene, i) => <span key={`${i}-${scene.name}`} className={`dot${i < current ? " done" : i === current ? " now" : ""}`}><i /></span>)}
        </div>
      </div>
    </>
  );
}
