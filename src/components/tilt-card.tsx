"use client";

import { useEffect, useRef, useState, useSyncExternalStore, type ComponentPropsWithoutRef, type PointerEvent } from "react";

type OrientationEventWithPermission = typeof DeviceOrientationEvent & { requestPermission?: () => Promise<"granted" | "denied"> };

// A card with physical weight: it leans toward the pointer (hover with a mouse,
// press with a finger) and springs back on release. With `device`, it also
// tilts with the phone itself (Nash, 4 Dec, for the Summer Survivor card):
// Android starts at once; iPhones only allow motion after a tap, so the first
// tap on the card asks. The angle you hold the phone at is level. Never
// moves with reduced motion. Styles are in globals.css.
const reducedMotion = () => typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const motionApi = () => (typeof window !== "undefined" && "DeviceOrientationEvent" in window
  ? window.DeviceOrientationEvent as OrientationEventWithPermission : null);
// True on phones (iPhones) that only share motion after a tap.
const mustAsk = () => typeof motionApi()?.requestPermission === "function" && !reducedMotion();
const noSubscription = () => () => {};

// still: a card with nothing to tap stays put, so it never looks like a button
// (Nash, 7 Dec: "always check for dead clicks").
export function TiltCard({ max = 7, device = false, still = false, className, children, ...props }: ComponentPropsWithoutRef<"section"> & { max?: number; device?: boolean; still?: boolean }) {
  const ref = useRef<HTMLElement>(null);
  const frame = useRef(0);
  const askable = useSyncExternalStore(noSubscription, () => device && mustAsk(), () => false);
  const [answered, setAnswered] = useState(false);
  const [following, setFollowing] = useState(false);
  const needsTap = askable && !answered && !following;

  function lean(x: number, y: number) {
    // x and y run 0 to 1 across the card; 0.5 is level.
    const card = ref.current;
    if (!card) return;
    cancelAnimationFrame(frame.current);
    frame.current = requestAnimationFrame(() => {
      card.style.setProperty("--tilt-x", `${((0.5 - y) * 2 * max).toFixed(2)}deg`);
      card.style.setProperty("--tilt-y", `${((x - 0.5) * 2 * max).toFixed(2)}deg`);
      card.style.setProperty("--sheen-x", `${(x * 100).toFixed(1)}%`);
      card.style.setProperty("--sheen-y", `${(y * 100).toFixed(1)}%`);
      card.dataset.tilting = "";
    });
  }

  function track(event: PointerEvent<HTMLElement>) {
    const card = ref.current;
    // A resting finger or pen is scrolling, not pointing; the phone leads when it can.
    if (!card || following || (event.pointerType !== "mouse" && event.buttons === 0)) return;
    if (reducedMotion()) return;
    const box = card.getBoundingClientRect();
    lean(Math.min(Math.max((event.clientX - box.left) / box.width, 0), 1), Math.min(Math.max((event.clientY - box.top) / box.height, 0), 1));
  }

  function release() {
    if (following) return;
    cancelAnimationFrame(frame.current);
    const card = ref.current;
    if (!card) return;
    delete card.dataset.tilting;
    card.style.removeProperty("--tilt-x");
    card.style.removeProperty("--tilt-y");
  }

  // Following the phone: up to 20 degrees of tilt either way moves the card fully.
  useEffect(() => {
    if (!device || !motionApi() || reducedMotion()) return;
    // iPhones: wait for the tap (askForMotion), then follow.
    if (askable && !following) return;
    let level: { beta: number; gamma: number } | null = null;
    const onTilt = (event: DeviceOrientationEvent) => {
      if (event.beta === null || event.gamma === null) return;
      if (!level) { level = { beta: event.beta, gamma: event.gamma }; setFollowing(true); }
      const clamp = (value: number) => Math.min(Math.max(value, -20), 20) / 40 + 0.5;
      lean(clamp(event.gamma - level.gamma), clamp(event.beta - level.beta));
    };
    window.addEventListener("deviceorientation", onTilt);
    return () => window.removeEventListener("deviceorientation", onTilt);
    // lean only reads refs and max; re-subscribing on every render isn't wanted.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [device, askable, following]);

  async function askForMotion() {
    try {
      if ((await motionApi()?.requestPermission?.()) === "granted") setFollowing(true);
    } catch {
      // Refused or unavailable: the card keeps leaning with the finger.
    }
    setAnswered(true);
  }

  if (still) return <section className={className} {...props}>{children}</section>;
  return (
    <section ref={ref} className={className ? `tilt-card ${className}` : "tilt-card"}
      onPointerDown={track} onPointerMove={track} onPointerLeave={release} onPointerCancel={release}
      onPointerUp={(event) => { if (event.pointerType !== "mouse") release(); }}
      // iPhones: the first tap on the card asks to follow the phone, no button (Nash, 4 Dec).
      onClick={needsTap ? () => { void askForMotion(); } : undefined} {...props}>
      {children}
    </section>
  );
}
