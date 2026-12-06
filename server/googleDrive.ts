// Google Drive integration for browsing image library and Google Docs sync
import { google } from 'googleapis';

// Public Drive client using API key (for browsing the public shared image library folder).
// Uses GOOGLE_API_KEY env var. Read-only access to publicly shared files.
function getPublicDriveClient() {
  const apiKey = process.env.GOOGLE_API_KEY;
  if (!apiKey) {
    throw new Error('GOOGLE_API_KEY environment variable not set');
  }
  return google.drive({ version: 'v3', auth: apiKey });
}

// Service-level Google Drive connection used for the authenticated fallback in
// getImageBase64() (reading images the public API key can't see). Backed by a
// long-lived refresh token for a Google account that has access to the shared
// image library, obtained once via the standard OAuth consent flow and stored
// in GOOGLE_DRIVE_REFRESH_TOKEN. Reuses the same OAuth client app as the
// per-user Google Docs integration (GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET).
let cachedAccessToken: { token: string; expiresAt: number } | null = null;

function getServiceOAuth2Client() {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
  const refreshToken = process.env.GOOGLE_DRIVE_REFRESH_TOKEN;
  if (!clientId || !clientSecret || !refreshToken) {
    throw new Error(
      'Google Drive not connected: missing GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET / GOOGLE_DRIVE_REFRESH_TOKEN'
    );
  }
  const client = new google.auth.OAuth2(clientId, clientSecret);
  client.setCredentials({ refresh_token: refreshToken });
  return client;
}

async function getAccessToken() {
  if (cachedAccessToken && cachedAccessToken.expiresAt > Date.now()) {
    return cachedAccessToken.token;
  }

  const client = getServiceOAuth2Client();
  const { token, res } = await client.getAccessToken();
  if (!token) {
    throw new Error('Failed to obtain Google Drive access token');
  }
  const expiresAt = res?.data?.expiry_date
    ? res.data.expiry_date - 60000
    : Date.now() + 55 * 60 * 1000;
  cachedAccessToken = { token, expiresAt };
  return token;
}

// WARNING: Never cache this client.
// Access tokens expire, so a new client must be created each time.
async function getGoogleDriveClient() {
  const accessToken = await getAccessToken();

  const oauth2Client = new google.auth.OAuth2();
  oauth2Client.setCredentials({
    access_token: accessToken
  });

  return google.drive({ version: 'v3', auth: oauth2Client });
}

// Get Google Drive connection status. The image library uses an API key against
// a publicly shared folder, so "connected" simply means the API key is configured.
export async function getGoogleDriveStatus(): Promise<{ connected: boolean; email?: string; name?: string }> {
  return { connected: !!process.env.GOOGLE_API_KEY };
}

/**
 * Can this server reach the image library at all?
 *
 * Not "is there an API key". There are two ways in and the API key is only
 * the first: everything here falls back to the connected account when the
 * key is missing or cannot see a folder, which is why the image browser
 * works on a deployment with no key at all.
 *
 * Anything that asked the key alone was therefore wrong on exactly those
 * deployments, and wrong in the quietest possible way: the item smith
 * decided there was no library, never looked at a picture, and every sheet
 * it made came out blank while the browser beside it listed eight thousand
 * of them.
 *
 * So it asks the library, once, and remembers. A real answer either way.
 */
let reachable: { at: number; yes: boolean } | null = null;
const REACH_GOOD_FOR = 5 * 60_000;

export async function libraryReachable(): Promise<boolean> {
  const now = Date.now();
  if (reachable && now - reachable.at < REACH_GOOD_FOR) return reachable.yes;
  let yes = false;
  try {
    const [folders, images] = await Promise.all([
      listFolders(IMAGE_LIBRARY_ROOT_FOLDER_ID).catch(() => []),
      listImages(IMAGE_LIBRARY_ROOT_FOLDER_ID).catch(() => []),
    ]);
    yes = folders.length > 0 || images.length > 0;
  } catch (err) {
    console.warn('[GoogleDrive] the image library could not be reached:', (err as Error).message);
  }
  reachable = { at: now, yes };
  return yes;
}

// Root folder ID for the image library - restricts browsing to this folder only
export const IMAGE_LIBRARY_ROOT_FOLDER_ID = '1MAdVTaRIO4r2ZsQU5AxEyQgb9iH_na6D';

// List folders in a directory
/**
 * Every page of a Drive listing, not just the first hundred.
 *
 * Both of these asked for one page of 100 and stopped. A folder with more
 * than that in it quietly showed a hundred things and no sign there were
 * more, which is the worst kind of missing: it looks like the whole answer.
 */
async function everyPage<T>(
  drive: ReturnType<typeof getPublicDriveClient>,
  q: string,
  fields: string,
  take: (f: any) => T,
  cap = 2000,
): Promise<T[]> {
  const out: T[] = [];
  let pageToken: string | undefined;
  do {
    const res: any = await drive.files.list({
      q, orderBy: 'name', pageSize: 200, pageToken,
      fields: `nextPageToken, files(${fields})`,
    });
    for (const f of res.data.files || []) out.push(take(f));
    pageToken = res.data.nextPageToken || undefined;
  } while (pageToken && out.length < cap);
  return out;
}

/**
 * Ask with the API key, and if that comes back empty ask again as the
 * connected account.
 *
 * The key can only read what is broadly shared, so a folder added to the
 * library and not shared that way is invisible to it — while the download
 * path has always had this fallback, which is why such a folder's images
 * would load fine if only you could find them. Listing had no fallback at
 * all, so the folder simply never appeared and nothing said why.
 *
 * Empty rather than failed is the trigger on purpose: the key does not error
 * on a folder it cannot see, it returns nothing, which is indistinguishable
 * from an empty folder until you look again with better eyes.
 */
/**
 * Two ways of asking, and the difference between "nothing" and "no answer".
 *
 * This used to return an empty array when both ways failed, which reads
 * as a folder with nothing in it. The picture scan walks every folder,
 * so one refusal made the library quietly smaller: the short count
 * became the total, those pictures were never captioned, and the pass
 * could reach the end and call itself finished having never seen them.
 *
 * So: an empty answer from something that answered is an empty folder.
 * An empty answer from something that did not answer is an error, and it
 * says so rather than inventing a fact.
 *
 * Exported so it can be tested on its own. Every caller in the app
 * already handles a throw.
 */
export async function listEither<T>(
  viaKey: () => Promise<T[]>,
  viaAccount: (() => Promise<T[]>) | null,
  what: string,
): Promise<T[]> {
  let answered = false;
  let first: T[] = [];
  let keyErr: Error | null = null;
  try {
    first = await viaKey();
    answered = true;
  } catch (err) {
    keyErr = err as Error;
    console.warn('[GoogleDrive] the API key could not list a folder:', keyErr.message);
  }
  if (answered && first.length) return first;
  if (!viaAccount) {
    if (answered) return first;
    throw new Error(`couldn't list ${what}: ${keyErr?.message ?? 'no way in'}`);
  }
  try {
    return await viaAccount();
  } catch (err) {
    const why = (err as Error).message;
    console.warn('[GoogleDrive] the connected account could not list it either:', why);
    // The key did answer, so "empty" is a fact about the folder and the
    // second attempt failing changes nothing.
    if (answered) return first;
    throw new Error(`couldn't list ${what}: ${why}`);
  }
}

async function listTwice<T>(
  run: (drive: ReturnType<typeof getPublicDriveClient>) => Promise<T[]>,
  parentId: string,
  what = parentId,
): Promise<T[]> {
  return listEither(
    () => run(getPublicDriveClient()),
    async () => {
      const drive = await getGoogleDriveClient();
      // The same guard the download path uses: the connected account can see
      // far more than the library, and only the library is on offer here.
      if (!(await isUnderLibraryRoot(drive as any, parentId))) return [];
      return run(drive as any);
    },
    what,
  );
}

export async function listFolders(parentId?: string): Promise<{ id: string; name: string; }[]> {
  const effectiveParentId = parentId || IMAGE_LIBRARY_ROOT_FOLDER_ID;
  const q = `mimeType='application/vnd.google-apps.folder' and trashed=false and '${effectiveParentId}' in parents`;
  return listTwice(
    (drive) => everyPage(drive, q, 'id, name', (f) => ({ id: f.id!, name: f.name! })),
    effectiveParentId,
  );
}

// List image files in a directory
export async function listImages(folderId?: string): Promise<{ id: string; name: string; thumbnailLink?: string; webContentLink?: string; }[]> {
  const effectiveFolderId = folderId || IMAGE_LIBRARY_ROOT_FOLDER_ID;
  const q = `(mimeType contains 'image/') and trashed=false and '${effectiveFolderId}' in parents`;
  return listTwice(
    (drive) => everyPage(drive, q, 'id, name, thumbnailLink, webContentLink', (f) => ({
      id: f.id!, name: f.name!,
      thumbnailLink: f.thumbnailLink || undefined,
      webContentLink: f.webContentLink || undefined,
    })),
    effectiveFolderId,
  );
}

// Maximum file size for direct image downloads (10MB)
// Images larger than this will use Google Drive's thumbnail resizing
const MAX_DIRECT_IMAGE_SIZE = 10 * 1024 * 1024;

// Maximum allowed size for resized images (50MB original -> ~2-5MB resized)
const MAX_RESIZABLE_IMAGE_SIZE = 100 * 1024 * 1024;

// Target width for large image resizing (maintains aspect ratio)
const LARGE_IMAGE_RESIZE_WIDTH = 2000;

/**
 * A small copy of a library picture, straight off Drive's thumbnail host.
 *
 * For looking AT rather than showing: captioning eight thousand pictures
 * does not need eight thousand full-size downloads. The thumbnail link
 * comes back with the file listing, so this is one plain HTTPS GET with no
 * metadata call, no API quota and a few tens of kilobytes instead of
 * several megabytes. That is the difference between a pass that takes an
 * hour and one that takes a week.
 *
 * Returns null rather than throwing when there is no thumbnail or it will
 * not come: the caller falls back to the real download.
 */
export async function thumbnailBase64(thumbnailLink: string | undefined, size = 512): Promise<string | null> {
  if (!thumbnailLink) return null;
  const url = thumbnailLink.includes('=s') ? thumbnailLink.replace(/=s\d+/, `=s${size}`)
    : thumbnailLink.includes('=w') ? thumbnailLink.replace(/=w\d+(-h\d+)?/, `=w${size}`)
    : `${thumbnailLink}=s${size}`;
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    // A Drive thumbnail that is not there comes back as a tiny placeholder
    // rather than as a 404, so something this small is a miss.
    if (buf.length < 512) return null;
    return `data:image/jpeg;base64,${buf.toString('base64')}`;
  } catch {
    return null;
  }
}

// Get a direct image URL (base64 encoded for use in app)
// For large images, automatically fetches a resized version via Google Drive thumbnails
//
// Tries the public API-key client first (fast, no token), then falls back to the
// authenticated Google Drive connector client. The API-key client can only read
// files that are broadly shared, so newly added or restricted images fail with it
// — the OAuth fallback can still download those.
export async function getImageBase64(fileId: string): Promise<string> {
  try {
    return await fetchImageBase64WithClient(getPublicDriveClient(), fileId);
  } catch (publicErr) {
    // The OAuth connector account can read far more than the public API key,
    // so before falling back we MUST confirm the requested file actually lives
    // inside the shared image-library tree. Otherwise any authenticated user
    // could download arbitrary connector-readable files by guessing an id.
    let drive: Awaited<ReturnType<typeof getGoogleDriveClient>>;
    try {
      drive = await getGoogleDriveClient();
    } catch {
      // Connector unavailable — surface the original public-client error.
      throw publicErr;
    }
    const allowed = await isUnderLibraryRoot(drive, fileId);
    if (!allowed) {
      throw new Error('Image is not part of the shared image library');
    }
    return await fetchImageBase64WithClient(drive, fileId);
  }
}

// Walk the parent chain of a file/folder up to a small depth to confirm it is
// a descendant of IMAGE_LIBRARY_ROOT_FOLDER_ID. Drive items can have multiple
// parents, so this does a bounded breadth-first walk with a visited guard.
async function isUnderLibraryRoot(
  drive: ReturnType<typeof getPublicDriveClient>,
  fileId: string,
): Promise<boolean> {
  if (fileId === IMAGE_LIBRARY_ROOT_FOLDER_ID) return true;
  const visited = new Set<string>();
  let frontier: string[] = [fileId];
  for (let depth = 0; depth < 25 && frontier.length > 0; depth++) {
    const parentLists = await Promise.all(
      frontier.map(async (id) => {
        try {
          const meta = await drive.files.get({ fileId: id, fields: 'parents' });
          return meta.data.parents || [];
        } catch {
          return [];
        }
      }),
    );
    const next: string[] = [];
    for (const parents of parentLists) {
      for (const parent of parents) {
        if (parent === IMAGE_LIBRARY_ROOT_FOLDER_ID) return true;
        if (!visited.has(parent)) {
          visited.add(parent);
          next.push(parent);
        }
      }
    }
    frontier = next;
  }
  return false;
}

async function fetchImageBase64WithClient(drive: ReturnType<typeof getPublicDriveClient>, fileId: string): Promise<string> {
  // First get file metadata to check mime type and size
  const metadata = await drive.files.get({
    fileId,
    fields: 'mimeType,size,thumbnailLink',
  });
  
  const mimeType = metadata.data.mimeType || 'image/png';
  const fileSize = parseInt(metadata.data.size || '0', 10);
  const thumbnailLink = metadata.data.thumbnailLink;
  
  // For images under the direct limit, download the full file
  if (fileSize <= MAX_DIRECT_IMAGE_SIZE) {
    const response = await drive.files.get({
      fileId,
      alt: 'media',
    }, {
      responseType: 'arraybuffer',
    });
    
    const buffer = Buffer.from(response.data as ArrayBuffer);
    const base64 = buffer.toString('base64');
    
    return `data:${mimeType};base64,${base64}`;
  }
  
  // For large images, check if within resizable limit
  if (fileSize > MAX_RESIZABLE_IMAGE_SIZE) {
    throw new Error(`Image file is too large (${Math.round(fileSize / 1024 / 1024)}MB). Maximum size is ${Math.round(MAX_RESIZABLE_IMAGE_SIZE / 1024 / 1024)}MB.`);
  }
  
  // For large images, use Google Drive's thumbnail resizing
  // The thumbnail URL can be modified to get different sizes by changing the =s parameter
  if (thumbnailLink) {
    // Modify thumbnail URL to get a larger size (default is small)
    // Google Drive thumbnails have various formats:
    // - https://...=s220 (simple size)
    // - https://...=w220-h165-c (width/height with crop)
    // - https://...=s220-k (with additional flags)
    // We need to replace or append the size parameter
    let resizedUrl = thumbnailLink;
    
    if (thumbnailLink.includes('=s')) {
      // Replace existing =s{size} parameter (may have trailing flags)
      resizedUrl = thumbnailLink.replace(/=s\d+/, `=s${LARGE_IMAGE_RESIZE_WIDTH}`);
    } else if (thumbnailLink.includes('=w')) {
      // Replace existing =w{width} parameter
      resizedUrl = thumbnailLink.replace(/=w\d+/, `=w${LARGE_IMAGE_RESIZE_WIDTH}`);
    } else {
      // Append size parameter if none exists
      resizedUrl = thumbnailLink + `=s${LARGE_IMAGE_RESIZE_WIDTH}`;
    }
    
    console.log(`Resizing large image (${Math.round(fileSize / 1024 / 1024)}MB) via thumbnail: ${resizedUrl.substring(0, 100)}...`);
    
    try {
      // Fetch the resized thumbnail
      const response = await fetch(resizedUrl);
      if (!response.ok) {
        throw new Error(`Failed to fetch resized image: ${response.status}`);
      }
      
      const arrayBuffer = await response.arrayBuffer();
      const buffer = Buffer.from(arrayBuffer);
      const base64 = buffer.toString('base64');
      
      console.log(`Successfully resized image to ${Math.round(buffer.length / 1024)}KB`);
      
      // Thumbnails are typically JPEG
      return `data:image/jpeg;base64,${base64}`;
    } catch (error) {
      console.error('Failed to fetch resized thumbnail, falling back to original:', error);
      // Fall through to try direct download as last resort
    }
  } else {
    console.log(`No thumbnail link available for large image (${Math.round(fileSize / 1024 / 1024)}MB), attempting direct download`);
  }
  
  // Last resort: try direct download even for large files (may cause memory pressure)
  console.warn(`Downloading large image directly (${Math.round(fileSize / 1024 / 1024)}MB) - consider using smaller images`);
  
  const response = await drive.files.get({
    fileId,
    alt: 'media',
  }, {
    responseType: 'arraybuffer',
  });
  
  const buffer = Buffer.from(response.data as ArrayBuffer);
  const base64 = buffer.toString('base64');
  
  return `data:${mimeType};base64,${base64}`;
}

async function getAllFolderIds(parentId: string): Promise<string[]> {
  const drive = getPublicDriveClient();
  const allFolderIds: string[] = [parentId];
  let currentLevel: string[] = [parentId];
  
  while (currentLevel.length > 0) {
    const responses = await Promise.all(
      currentLevel.map(folderId =>
        drive.files.list({
          q: `mimeType='application/vnd.google-apps.folder' and trashed=false and '${folderId}' in parents`,
          fields: 'files(id)',
          pageSize: 100,
        })
      )
    );
    
    const nextLevel: string[] = [];
    for (const response of responses) {
      for (const folder of response.data.files || []) {
        if (folder.id) {
          allFolderIds.push(folder.id);
          nextLevel.push(folder.id);
        }
      }
    }
    currentLevel = nextLevel;
  }
  
  return allFolderIds;
}

// Cache for folder IDs to avoid repeated API calls
let cachedFolderIds: string[] | null = null;
let folderCacheTime = 0;
const FOLDER_CACHE_TTL = 5 * 60 * 1000; // 5 minutes

async function getAllowedFolderIds(): Promise<string[]> {
  const now = Date.now();
  if (cachedFolderIds && (now - folderCacheTime) < FOLDER_CACHE_TTL) {
    return cachedFolderIds;
  }
  
  cachedFolderIds = await getAllFolderIds(IMAGE_LIBRARY_ROOT_FOLDER_ID);
  folderCacheTime = now;
  console.log(`[GoogleDrive] Cached ${cachedFolderIds.length} allowed folder IDs`);
  return cachedFolderIds;
}

// Search for files by name - RESTRICTED to allowed folder tree
export async function searchImages(searchTerm: string, folderId?: string): Promise<{ id: string; name: string; thumbnailLink?: string; }[]> {
  const drive = getPublicDriveClient();
  
  // Get allowed folder IDs for validation and search
  const allowedFolderIds = await getAllowedFolderIds();
  
  // If a specific folder is provided, validate it's in the allowed tree
  if (folderId) {
    if (!allowedFolderIds.includes(folderId)) {
      console.warn(`[GoogleDrive] Search rejected: folderId ${folderId} not in allowed folder tree`);
      return []; // Reject search in unauthorized folders
    }
    
    const query = `(mimeType contains 'image/') and trashed=false and name contains '${searchTerm.replace(/'/g, "\\'")}' and '${folderId}' in parents`;
    
    const response = await drive.files.list({
      q: query,
      fields: 'files(id, name, thumbnailLink)',
      orderBy: 'name',
      pageSize: 50,
    });

    return (response.data.files || []).map(file => ({
      id: file.id!,
      name: file.name!,
      thumbnailLink: file.thumbnailLink || undefined,
    }));
  }
  
  const MAX_FOLDERS_PER_QUERY = 20;
  const batches: string[][] = [];
  for (let i = 0; i < allowedFolderIds.length; i += MAX_FOLDERS_PER_QUERY) {
    batches.push(allowedFolderIds.slice(i, i + MAX_FOLDERS_PER_QUERY));
  }

  const escapedTerm = searchTerm.replace(/'/g, "\\'");
  const batchPromises = batches.map(async (folderBatch) => {
    const parentsClauses = folderBatch.map(id => `'${id}' in parents`).join(' or ');
    const query = `(mimeType contains 'image/') and trashed=false and name contains '${escapedTerm}' and (${parentsClauses})`;
    const response = await drive.files.list({
      q: query,
      fields: 'files(id, name, thumbnailLink)',
      orderBy: 'name',
      pageSize: 50,
    });
    return (response.data.files || []).map(file => ({
      id: file.id!,
      name: file.name!,
      thumbnailLink: file.thumbnailLink || undefined,
    }));
  });

  const batchResults = await Promise.all(batchPromises);
  const allResults = batchResults.flat();
  const uniqueResults = Array.from(new Map(allResults.map(r => [r.id, r])).values());
  return uniqueResults.slice(0, 50);
}


/**
 * Why a folder is or isn't showing up in the library.
 *
 * Written because "I added a folder and the images aren't appearing" has
 * four quite different causes that look identical from the outside, and
 * working out which one needs a Drive key nobody has to hand. It answers the
 * four questions in order, and stops at the first that settles it.
 */
export interface FolderCheck {
  ok: boolean;
  /** What to do about it, in words, or what is already fine. */
  verdict: string;
  id: string;
  name: string | null;
  insideLibrary: boolean | null;
  seenByKey: boolean;
  seenByAccount: boolean;
  images: number | null;
  folders: number | null;
  /** The name of the one Drive folder the library reads, once we've had to say so. */
  libraryName: string | null;
  /** A folder of the same name that IS in the library — i.e. you have two. */
  twin: { id: string; name: string } | null;
}

/** A folder id out of whatever was pasted: a bare id, or any Drive URL. */
export function folderIdFrom(raw: string): string {
  const s = String(raw ?? "").trim();
  const inUrl = /\/folders\/([A-Za-z0-9_-]{10,})/.exec(s) ?? /[?&]id=([A-Za-z0-9_-]{10,})/.exec(s);
  return (inUrl ? inUrl[1] : s).trim();
}

/**
 * The name of the one folder the library reads.
 *
 * Worth saying out loud, because the app shows that folder's contents with
 * no clue whose contents they are. Somebody with two folders of the same
 * name in Drive has no way to tell which one they're looking at.
 */
let rootName: { name: string | null; at: number } | null = null;

export async function libraryRoot(): Promise<{ id: string; name: string | null }> {
  const id = IMAGE_LIBRARY_ROOT_FOLDER_ID;
  if (rootName && Date.now() - rootName.at < 60 * 60 * 1000) return { id, name: rootName.name };
  let name: string | null = null;
  try {
    name = (await getPublicDriveClient().files.get({ fileId: id, fields: "name" })).data.name ?? null;
  } catch {
    try {
      const drive = await getGoogleDriveClient();
      name = (await (drive as any).files.get({ fileId: id, fields: "name" })).data.name ?? null;
    } catch { /* leave it unnamed rather than guess */ }
  }
  rootName = { name, at: Date.now() };
  return { id, name };
}

/**
 * A folder of the same name that IS inside the library.
 *
 * The trap this exists for: you keep a copy of a pack both inside the
 * library and outside it, open the wrong one, add a folder to it, and every
 * single thing you can see says you did it right. The names match, the
 * contents match, and nothing anywhere mentions that there are two. So when
 * a folder turns out to be outside the library, go and look for its twin,
 * because that is almost certainly where the new folder was meant to go.
 */
async function twinInLibrary(name: string): Promise<{ id: string; name: string } | null> {
  const safe = name.replace(/\\/g, "\\\\").replace(/'/g, "\\'");
  let ids: string[] = [];
  try { ids = await getAllowedFolderIds(); } catch { return null; }
  const PER_QUERY = 20;
  for (let i = 0; i < ids.length; i += PER_QUERY) {
    const parents = ids.slice(i, i + PER_QUERY).map((id) => `'${id}' in parents`).join(" or ");
    try {
      const res = await getPublicDriveClient().files.list({
        q: `mimeType='application/vnd.google-apps.folder' and trashed=false and name='${safe}' and (${parents})`,
        fields: "files(id, name)", pageSize: 5,
      });
      const hit = (res.data.files || [])[0];
      if (hit?.id) return { id: hit.id, name: hit.name || name };
    } catch { /* try the next batch */ }
  }
  return null;
}

/** Why a folder outside the library is outside it, in words that help. */
export function outsideVerdict(
  name: string | null,
  libraryName: string | null,
  twin: { id: string; name: string } | null,
): string {
  const lib = libraryName ? `"${libraryName}"` : "the image library folder";
  const it = name ? `"${name}"` : "That folder";
  if (twin) {
    return `${it} isn't inside ${lib}, so the app never looks in it. There's another folder called "${twin.name}" that IS inside ${lib}, you have two with the same name, and this is the other one. Move what you added into that one instead.`;
  }
  return `${it} isn't inside ${lib}, so the app never looks in it. Drag it into ${lib} in Drive and it'll show up.`;
}

export async function checkLibraryFolder(raw: string): Promise<FolderCheck> {
  const id = folderIdFrom(raw);
  const out: FolderCheck = {
    ok: false, verdict: "", id, name: null, insideLibrary: null,
    seenByKey: false, seenByAccount: false, images: null, folders: null,
    libraryName: null, twin: null,
  };
  if (!id) { out.verdict = "That doesn't look like a folder link or id."; return out; }

  // 1. Can the API key see it at all? This is what the library browses with.
  try {
    const meta = await getPublicDriveClient().files.get({ fileId: id, fields: "id, name, mimeType" });
    out.seenByKey = true;
    out.name = meta.data.name ?? null;
  } catch { /* not shared broadly, or not there */ }

  // 2. Can the connected account? If it can and the key cannot, the folder
  //    exists and the sharing is the problem.
  let account: Awaited<ReturnType<typeof getGoogleDriveClient>> | null = null;
  try {
    account = await getGoogleDriveClient();
    const meta = await (account as any).files.get({ fileId: id, fields: "id, name, mimeType" });
    out.seenByAccount = true;
    out.name = out.name ?? meta.data.name ?? null;
  } catch { /* the connector isn't set up, or it can't see it either */ }

  if (!out.seenByKey && !out.seenByAccount) {
    out.verdict = "Nothing on this server can see that folder. Check the link, and that it is shared with the account the library uses.";
    return out;
  }

  // 3. Is it in the library at all? Everything else is moot if it isn't.
  try {
    const drive = (out.seenByKey ? getPublicDriveClient() : account) as any;
    out.insideLibrary = await isUnderLibraryRoot(drive, id);
  } catch { out.insideLibrary = null; }
  if (out.insideLibrary === false) {
    out.libraryName = (await libraryRoot()).name;
    out.twin = out.name ? await twinInLibrary(out.name) : null;
    out.verdict = outsideVerdict(out.name, out.libraryName, out.twin);
    return out;
  }

  // 4. It is there and visible. So: is there anything in it?
  try {
    out.images = (await listImages(id)).length;
    out.folders = (await listFolders(id)).length;
  } catch { /* leave them null */ }

  if (!out.images && !out.folders) {
    out.verdict = "The app can see that folder and it looks empty to it. If it has pictures in Drive, they may be files the library's account can't read: share them the same way as the folder.";
    return out;
  }
  out.ok = true;
  out.verdict = out.seenByKey
    ? `Looks right: ${out.images} picture${out.images === 1 ? "" : "s"} and ${out.folders} folder${out.folders === 1 ? "" : "s"} in it.`
    : `Found it through the connected account rather than the public key: ${out.images} picture${out.images === 1 ? "" : "s"} in it. It works, but sharing the folder the same way as the rest of the library would make it faster.`;
  return out;
}
