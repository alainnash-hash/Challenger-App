import { guardAdmin, reply } from "@/lib/admin/http";
import { adminWrite } from "@/lib/admin/write";
import { tvAnnouncementDeleteSchema, tvAnnouncementSaveSchema, tvStore, type TvAnnouncement } from "@/lib/tv/server";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// What staff put on the gym wall TV (Nash, 10 Dec), for the dashboard's TV announcements editor. REWARDS_ADMIN_KEY.
//   GET                                   ->  200 {v:1, announcements:[{id, title, body, dateLine, image, imageLabel,
//                                               startsAt, endsAt, sortOrder, updatedAt}]} (ended in the last 30 days or later)
//   POST   {id?, title, body?, dateLine?, image?, imageLabel?, startsAt, endsAt, sortOrder?, actor, requestId}
//                                         ->  200 {ok:true, announcement} | 404 {error:"not_found"} | 400 invalid
//   DELETE {id, actor, requestId}         ->  200 {ok:true} | 404 {error:"not_found"}
// image: a picture the app serves from /tv/ (a QR code, say), e.g. "/tv/christmas-rsvp-qr.png".
const fields = (a: TvAnnouncement): TvAnnouncement => ({ title: a.title, body: a.body, dateLine: a.dateLine, image: a.image,
  imageLabel: a.imageLabel, startsAt: a.startsAt, endsAt: a.endsAt, sortOrder: a.sortOrder });

export async function GET(request: Request) {
  const refused = await guardAdmin(request);
  if (refused) return refused;
  try {
    return reply({ v: 1, announcements: await tvStore().listAnnouncements() }, 200);
  } catch {
    return reply({ error: "unavailable" }, 503);
  }
}

export async function POST(request: Request) {
  return adminWrite(request, {
    schema: tvAnnouncementSaveSchema,
    action: "tv_announcement_save",
    hashOf: (input) => ({ id: input.id ?? null, ...fields(input) }),
    run: async (input) => {
      const id = input.id;
      const saved = await tvStore().saveAnnouncement(id ?? null, fields(input));
      if (!saved) return { status: 404, body: { error: "not_found" } };
      return { status: 200, body: { ok: true, announcement: saved },
        audit: { action: id ? "tv.announcement_update" : "tv.announcement_create", targetId: null, details: { id: saved.id, title: saved.title } } };
    },
  });
}

export async function DELETE(request: Request) {
  return adminWrite(request, {
    schema: tvAnnouncementDeleteSchema,
    action: "tv_announcement_delete",
    hashOf: ({ id }) => ({ id }),
    run: async ({ id }) => {
      if (!(await tvStore().deleteAnnouncement(id))) return { status: 404, body: { error: "not_found" } };
      return { status: 200, body: { ok: true }, audit: { action: "tv.announcement_delete", targetId: null, details: { id } } };
    },
  });
}
