// Tiny scripts the app layout runs before first paint, and the phone storage
// keys they read. Plain module on purpose: strings exported from a "use client"
// file reach a server component as client references, not text, and the page
// got a broken stub instead of the script.

import { AUTO_KEY, SEEN_KEY } from "@/lib/domain/walkthrough";

// The intro plays at most once a day: introKey holds the last day it played.
// The very first open on a phone (no intro day, and the walkthrough never opened or put away) skips the water and
// counts today as played, so the walkthrough opens straight away (Nash, 7 Dec: "Ship, skip water first time").
// The water plays from the next day on.
export const introKey = "ahp-intro";
export const introGate = `try{var s=localStorage,d=new Date().toDateString(),k=s.getItem("${introKey}");if(k===d)document.documentElement.dataset.intro="seen";else if(k===null&&s.getItem("${SEEN_KEY}")===null&&s.getItem("${AUTO_KEY}")===null){s.setItem("${introKey}",d);document.documentElement.dataset.intro="seen"}}catch(e){}`;

// Holiday light: the last day of the holiday week while it is on (holiday-theme.tsx).
export const holidayKey = "ahp-holiday-until";
// YYYY-MM-DD on the phone's clock, compared with the stored last day.
export const holidayGate = `try{var u=localStorage.getItem("${holidayKey}"),d=new Date(),t=d.getFullYear()+"-"+String(d.getMonth()+1).padStart(2,"0")+"-"+String(d.getDate()).padStart(2,"0");if(u&&/^\\d{4}-\\d{2}-\\d{2}$/.test(u)&&u>=t){document.documentElement.dataset.holiday="on"}}catch(e){}`;
