// Limits for photo posts (design: ahp-sync outputs/rewards-connect/DESIGN-community-photos.md).
export const PHOTO_BUCKET = "community-photos";

// The most the server accepts. The app host limits a request body to 4.5 MB, so the browser shrinks
// the photo first (long edge 1600 px, about 0.82 quality: roughly 300 to 600 KB); this is the ceiling.
export const MAX_UPLOAD_BYTES = 4 * 1024 * 1024;
// A multipart request carries the photo plus a few small fields.
export const MAX_REQUEST_BYTES = MAX_UPLOAD_BYTES + 64 * 1024;
// A tiny PNG can decode to a huge image; refuse anything over 40 megapixels.
export const MAX_INPUT_PIXELS = 40_000_000;

// What is stored: the display copy and a thumbnail, always JPEG, always under the bucket's 1 MB limit.
export const FULL_EDGE = 1080;
export const THUMB_EDGE = 480;
export const MAX_STORED_BYTES = 1_048_576;

// The viewing route's browser cache. Short on purpose: a copy already loaded stays on a phone for this long
// after staff hide a post.
export const PHOTO_CACHE_SECONDS = 3600;

// A profile photo (Nash, 7 Dec): one square JPEG per member, in the same private bucket. The path holds only the
// photo id (the database builds the same path; no member number or name in it).
export const PROFILE_EDGE = 512;
export const profilePhotoPath = (photoId: string) => `profiles/${photoId}.jpg`;

export const photoPaths = (memberId: string, photoId: string) => ({
  full: `${memberId}/${photoId}.jpg`,
  thumb: `${memberId}/${photoId}-t.jpg`,
});
