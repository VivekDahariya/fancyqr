import { fail, ok, type Result } from "../pixelqr/result.ts";
import { checkPictureFile, uploadPicture, type UploadedPicture } from "./client-upload.ts";

// Runs in the browser. Sends the pictures a starting layout is built around, one after another.

export const msgPhotoCount = (n: number) => (n === 1 ? "Choose one photo." : `Choose exactly ${n} photos.`);

type Upload = (file: File) => Promise<Result<UploadedPicture>>;

/**
 * Uploads exactly `expected` pictures and gives back their file ids in the order the files were given.
 * Nothing is sent unless every file passes the quick checks, so one bad file does not leave the others
 * uploaded for nothing. The first failure stops the rest and says which photo it was.
 */
export async function uploadPictures(files: readonly File[], expected: number, upload: Upload = uploadPicture): Promise<Result<string[]>> {
  if (files.length !== expected) return fail(msgPhotoCount(expected));
  const label = (i: number, message: string) => (expected > 1 ? `Photo ${i + 1}: ${message}` : message);

  for (let i = 0; i < files.length; i++) {
    const problem = checkPictureFile(files[i]);
    if (problem) return fail(label(i, problem));
  }

  const ids: string[] = [];
  for (let i = 0; i < files.length; i++) {
    const r = await upload(files[i]);
    if (!r.ok) return fail(label(i, r.error));
    ids.push(r.value.id);
  }
  return ok(ids);
}
