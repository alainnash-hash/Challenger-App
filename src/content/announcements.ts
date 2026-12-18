// Posts from the gym itself, pinned at the top of Community until `until` (an instant; Sydney midnight after the
// event). Kept in code, like the recipes: a new one is a new entry here and, if it has one, a graphic in
// public/announcements. A post with no graphic shows its title as a heading. `internal` links stay in the app.
// `needsBringAFriend`: shown only while the Bring a friend card is on; "{points}" in the text becomes its points.
export type Announcement = {
  id: string;
  title: string;
  text: string;
  image?: { src: string; alt: string; width: number; height: number };
  links: { label: string; href: string; primary?: boolean; internal?: boolean }[];
  until: string;
  needsBringAFriend?: boolean;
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
  // Nash, 18 Dec: "can you do a system announcement for this in the community" (17 Dec: "like new mission earn big
  // points"). The gym's own reward stays unnamed ("dont say what they win just ask evan").
  {
    id: "bring-a-friend",
    title: "New mission: Bring a friend",
    text: "Earn +{points} points for each friend who’s new to Asset and starts a paid trial or membership. Your link and QR code are on Rewards.",
    links: [{ label: "Bring a friend", href: "/rewards#bring-a-friend", primary: true, internal: true }],
    until: "2027-01-17T13:00:00Z", // midnight after Sunday 17 January in Sydney (AEDT), the end of the season
    needsBringAFriend: true,
  },
];

// bringAFriendPoints: what a friend's join earns while the card is on, otherwise null.
export const liveAnnouncements = (now: number, bringAFriendPoints: number | null = null): Announcement[] => announcements
  .filter((item) => now < Date.parse(item.until) && (!item.needsBringAFriend || bringAFriendPoints !== null))
  .map((item) => item.needsBringAFriend ? { ...item, text: item.text.replace("{points}", String(bringAFriendPoints)) } : item);
