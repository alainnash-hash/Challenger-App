// Posts from the gym itself, pinned at the top of Community until `until` (an instant; Sydney midnight after the
// event). Kept in code, like the recipes: a new one is a new entry here and a graphic in public/announcements.
export type Announcement = {
  id: string;
  title: string;
  text: string;
  image: { src: string; alt: string; width: number; height: number };
  links: { label: string; href: string; primary?: boolean }[];
  until: string;
};

export const announcements: Announcement[] = [
  // Nash, 8 Dec: "make a system post on the community" with a graphic, the Instagram post and the RSVP link.
  {
    id: "christmas-party-2026",
    title: "Asset Christmas Party",
    text: "Our Christmas party is on Saturday 12 December at Swing & Serve. RSVP so we know you’re coming.",
    image: { src: "/announcements/christmas-party-2026.png", alt: "Asset Christmas Party. Sat Dec 12th, Swing & Serve.", width: 1080, height: 864 },
    links: [
      { label: "RSVP", href: "https://assethp.notion.site/7f999925f0194759a7a3dcda8db14e77?pvs=105", primary: true },
      { label: "See it on Instagram", href: "https://www.instagram.com/p/DfmENkPSuU3/" },
    ],
    until: "2026-12-12T13:00:00Z", // midnight Saturday 12 December in Sydney (AEDT)
  },
];

export const liveAnnouncements = (now: number) => announcements.filter((item) => now < Date.parse(item.until));
