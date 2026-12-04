// Tiny scripts the app layout runs before first paint, and the phone storage
// keys they read. Plain module on purpose: strings exported from a "use client"
// file reach a server component as client references, not text, and the page
// got a broken stub instead of the script.

// The intro plays at most once a day: introKey holds the last day it played.
export const introKey = "ahp-intro";
export const introGate = `try{if(localStorage.getItem("${introKey}")===new Date().toDateString())document.documentElement.dataset.intro="seen"}catch(e){}`;

// Holiday light: the last day of the holiday week while it is on (holiday-theme.tsx).
export const holidayKey = "ahp-holiday-until";
// YYYY-MM-DD on the phone's clock, compared with the stored last day.
export const holidayGate = `try{var u=localStorage.getItem("${holidayKey}"),d=new Date(),t=d.getFullYear()+"-"+String(d.getMonth()+1).padStart(2,"0")+"-"+String(d.getDate()).padStart(2,"0");if(u&&/^\\d{4}-\\d{2}-\\d{2}$/.test(u)&&u>=t){document.documentElement.dataset.holiday="on"}}catch(e){}`;
