import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import type { AddressInfo } from "net";
import express from "express";
import WebSocket from "ws";

// ---------------------------------------------------------------------------
// Mocks. The route handlers under test reach the database only through the
// `storage` facade, so we replace it wholesale with controllable spies. We also
// stub `./db`, `./email`, `./googleDrive`, and `./lib/library-acl` so
// registerRoutes can boot without a real database, Google credentials, or the
// sync worker. Mirrors the harness in v3SpellCensoring.test.ts.
// ---------------------------------------------------------------------------

// Modules pulled in by routes.ts throw at import time when these are unset,
// which happens before any mock can intervene. Hoisted so it runs first.
// The values are deliberately unreachable: nothing here should ever open a
// connection, and a real-looking value would hide it if something did.
vi.hoisted(() => {
  process.env.DATABASE_URL ||= "postgres://unused:unused@127.0.0.1:1/none";
  process.env.R2_ACCOUNT_ID ||= "test-not-a-real-account";
  process.env.R2_ACCESS_KEY_ID ||= "test-not-a-real-key";
  process.env.R2_SECRET_ACCESS_KEY ||= "test-not-a-real-secret";
});

const h = vi.hoisted(() => {
  const fn = () => vi.fn();
  const query = () => {
    const p: any = Promise.resolve([]);
    const proxy: any = new Proxy(
      {},
      {
        get(_t, prop) {
          if (prop === "then") return p.then.bind(p);
          if (prop === "catch") return p.catch.bind(p);
          if (prop === "finally") return p.finally.bind(p);
          return () => proxy;
        },
      },
    );
    return proxy;
  };
  const storage: Record<string, any> = {
    getUser: fn(),
    getWorld: fn(),
    isWorldCollaborator: fn(),
    getCampaign: fn(),
    getCampaignMembership: fn(),
    isCampaignMember: fn(),
    getEntityLink: fn(),
    createEntityLink: fn(),
    updateEntityLink: fn(),
    deleteEntityLink: fn(),
    getWorldMap: fn(),
    createWorldMap: fn(),
    updateWorldMap: fn(),
    deleteWorldMap: fn(),
    getWorldMapPin: fn(),
    createWorldMapPin: fn(),
    updateWorldMapPin: fn(),
    deleteWorldMapPin: fn(),
    getWorldCalendar: fn(),
    getWorldCalendars: fn(),
    getUserCampaigns: fn(),
    updateCampaign: fn(),
    createWorldCalendar: fn(),
    updateWorldCalendar: fn(),
    deleteWorldCalendar: fn(),
    getWorldTimelineEvent: fn(),
    createWorldTimelineEvent: fn(),
    updateWorldTimelineEvent: fn(),
    deleteWorldTimelineEvent: fn(),
    deleteExpiredSpectatorTokens: fn(),
  };
  const adminUserIds = new Set<string>();
  return {
    storage,
    adminUserIds,
    db: {
      execute: async () => ({ rows: [] }),
      select: () => query(),
      update: () => query(),
      insert: () => query(),
      delete: () => query(),
    },
  };
});

vi.mock("../storage", () => ({ storage: h.storage }));
vi.mock("../db", () => ({ db: h.db, pool: {} }));
vi.mock("../email", () => ({ sendPasswordResetEmail: async () => {} }));
vi.mock("../googleDrive", () => ({
  listFolders: async () => [],
  listImages: async () => [],
  getImageBase64: async () => "",
  searchImages: async () => [],
  getGoogleDriveStatus: async () => ({ connected: false }),
}));
vi.mock("../lib/library-acl", () => ({
  ADMIN_EMAILS: [],
  isAdminUser: async (userId: string | undefined) =>
    !!userId && h.adminUserIds.has(userId),
  getLibraryScope: async () => undefined,
  enforceLibraryWrite: async () => true,
  enforceLibraryRead: async () => true,
  canReadLibraryRow: () => true,
  canWriteLibraryRow: () => true,
  requireLibraryAaV2: async () => true,
  // These two were added to library-acl after this harness was written, and
  // a vi.mock has to name every export the module under test imports — one
  // missing name makes registerRoutes throw at import, which is why this
  // whole file stopped collecting rather than failing a test.
  requireLibraryItemSystem: async () => true,
  requireLibraryCraftingSystem: async () => true,
}));

import { registerRoutes } from "../routes";

let server: import("http").Server;
let baseUrl: string;

// A test-only session middleware. Its function name MUST be `session` so the
// WebSocket-upgrade path in registerRoutes (which locates the session
// middleware by layer name) can resolve a userId from the same header.
function makeSessionMiddleware() {
  return function session(req: any, _res: any, next: any) {
    const uid = req.headers["x-test-user"];
    req.session = uid ? { userId: String(uid) } : {};
    next();
  };
}

beforeAll(async () => {
  const app = express();
  app.use(express.json());
  app.use(makeSessionMiddleware());
  server = await registerRoutes(app);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const addr = server.address() as AddressInfo;
  baseUrl = `http://127.0.0.1:${addr.port}`;
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

beforeEach(() => {
  for (const m of Object.values(h.storage)) (m as any).mockReset();
  h.adminUserIds.clear();
  h.storage.getUser.mockImplementation(async (id: string) => ({
    id,
    username: `user-${id}`,
    email: `${id}@example.com`,
    isAdmin: false,
    bannedAt: null,
  }));
  h.storage.deleteExpiredSpectatorTokens.mockResolvedValue(0);
  // No campaign linkage by default; collaboration only via owner/collaborator.
  h.storage.isWorldCollaborator.mockResolvedValue(false);
  h.storage.isCampaignMember.mockResolvedValue(false);
  h.storage.getCampaignMembership.mockResolvedValue(null);
});

function api(pathName: string, opts: { method?: string; user?: string; body?: any } = {}) {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (opts.user) headers["x-test-user"] = opts.user;
  return fetch(`${baseUrl}${pathName}`, {
    method: opts.method || "GET",
    headers,
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
}

// Connect a real WebSocket client and resolve the open socket (without joining
// anything). Useful for asserting that a join is rejected.
function connect(user: string): Promise<WebSocket> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`${baseUrl.replace("http", "ws")}/ws`, {
      headers: { "x-test-user": user },
    });
    const timeout = setTimeout(() => reject(new Error("WS open timed out")), 8000);
    ws.on("open", () => {
      clearTimeout(timeout);
      resolve(ws);
    });
    ws.on("error", (err) => {
      clearTimeout(timeout);
      reject(err);
    });
  });
}

// Connect a real WebSocket client and join a standalone world, resolving once
// the server confirms with `joined_world`, so the client will receive
// world-scoped broadcasts.
function connectAndJoinWorld(user: string, worldId: string): Promise<WebSocket> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`${baseUrl.replace("http", "ws")}/ws`, {
      headers: { "x-test-user": user },
    });
    const timeout = setTimeout(() => reject(new Error("WS join_world timed out")), 8000);
    ws.on("open", () => {
      ws.send(JSON.stringify({ type: "join_world", worldId }));
    });
    ws.on("message", (data) => {
      const msg = JSON.parse(data.toString());
      if (msg.type === "joined_world" && msg.worldId === worldId) {
        clearTimeout(timeout);
        resolve(ws);
      }
      if (msg.type === "error") {
        clearTimeout(timeout);
        reject(new Error(msg.message || "join_world error"));
      }
    });
    ws.on("error", (err) => {
      clearTimeout(timeout);
      reject(err);
    });
  });
}

// Connect a real WebSocket client and join a campaign room, resolving once the
// server confirms with `joined_campaign`, so the client will receive
// campaign-scoped broadcasts (the campaign-embedded wiki path).
function connectAndJoinCampaign(user: string, campaignId: string): Promise<WebSocket> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`${baseUrl.replace("http", "ws")}/ws`, {
      headers: { "x-test-user": user },
    });
    const timeout = setTimeout(() => reject(new Error("WS join_campaign timed out")), 8000);
    ws.on("open", () => {
      ws.send(JSON.stringify({ type: "join_campaign", campaignId }));
    });
    ws.on("message", (data) => {
      const msg = JSON.parse(data.toString());
      if (msg.type === "joined_campaign" && msg.campaignId === campaignId) {
        clearTimeout(timeout);
        resolve(ws);
      }
      if (msg.type === "error") {
        clearTimeout(timeout);
        reject(new Error(msg.message || "join_campaign error"));
      }
    });
    ws.on("error", (err) => {
      clearTimeout(timeout);
      reject(err);
    });
  });
}

// Count how many messages of a given type arrive within a window. Used to prove
// a single client receives a broadcast exactly once (no duplicate delivery).
function countMessages(ws: WebSocket, type: string, ms = 600): Promise<number> {
  return new Promise((resolve) => {
    let count = 0;
    const onMsg = (data: WebSocket.RawData) => {
      const msg = JSON.parse(data.toString());
      if (msg.type === type) count += 1;
    };
    ws.on("message", onMsg);
    setTimeout(() => {
      ws.off("message", onMsg);
      resolve(count);
    }, ms);
  });
}

// Wait for the next message of a given type on an open socket.
function waitForMessage(ws: WebSocket, type: string, ms = 8000): Promise<any> {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(
      () => reject(new Error(`Timed out waiting for ${type}`)),
      ms,
    );
    const onMsg = (data: WebSocket.RawData) => {
      const msg = JSON.parse(data.toString());
      if (msg.type === type) {
        clearTimeout(timeout);
        ws.off("message", onMsg);
        resolve(msg);
      }
    };
    ws.on("message", onMsg);
  });
}

// Send a message and assert it is NOT received within a short window.
function expectNoMessage(ws: WebSocket, type: string, ms = 500): Promise<void> {
  return new Promise((resolve, reject) => {
    const onMsg = (data: WebSocket.RawData) => {
      const msg = JSON.parse(data.toString());
      if (msg.type === type) {
        ws.off("message", onMsg);
        reject(new Error(`Unexpectedly received ${type}`));
      }
    };
    ws.on("message", onMsg);
    setTimeout(() => {
      ws.off("message", onMsg);
      resolve();
    }, ms);
  });
}

function closeAll(...sockets: WebSocket[]) {
  for (const ws of sockets) {
    try {
      ws.removeAllListeners();
      ws.close();
    } catch {}
  }
}

// A standalone world (no linked campaign) owned by `owner`.
function mockStandaloneWorld(worldId: string, owner: string) {
  h.storage.getWorld.mockResolvedValue({
    id: worldId,
    userId: owner,
    campaignId: null,
    system: "arcana-adventure",
  });
}

// A world owned by `owner` that is linked to a campaign run by `gm`.
function mockCampaignLinkedWorld(
  worldId: string,
  owner: string,
  campaignId: string,
  gm: string,
) {
  h.storage.getWorld.mockResolvedValue({
    id: worldId,
    userId: owner,
    campaignId,
    system: "aa-v2",
  });
  h.storage.getCampaign.mockResolvedValue({
    id: campaignId,
    gmUserId: gm,
    system: "aa-v2",
  });
}

// ---------------------------------------------------------------------------
// Two collaborators viewing the same standalone world via join_world both
// receive entity_link_* broadcasts when those links are created/updated/deleted
// through the world-scoped routes. This is the core live-collaboration path.
// ---------------------------------------------------------------------------
describe("standalone world live sync — entity-link broadcasts", () => {
  const worldId = "world1";
  const owner = "owner1";
  const collaborator = "collab1";

  it("broadcasts entity_link_created to all clients in the world room", async () => {
    mockStandaloneWorld(worldId, owner);
    // Owner connects; collaborator is a registered world collaborator so they
    // pass checkWorldAccess for join_world (but not isOwner — read access).
    h.storage.isWorldCollaborator.mockImplementation(
      async (_wid: string, uid: string) => uid === collaborator,
    );

    const wsA = await connectAndJoinWorld(owner, worldId);
    const wsB = await connectAndJoinWorld(collaborator, worldId);
    try {
      const link = { id: "link1", worldId, fromEntityId: "e1", toEntityId: "e2", linkType: "ally" };
      h.storage.createEntityLink.mockResolvedValue(link);

      const gotA = waitForMessage(wsA, "entity_link_created");
      const gotB = waitForMessage(wsB, "entity_link_created");

      const res = await api(`/api/worlds/${worldId}/entity-links`, {
        method: "POST",
        user: owner,
        body: { fromEntityId: "e1", toEntityId: "e2", linkType: "ally" },
      });
      expect(res.status).toBe(201);

      const [msgA, msgB] = await Promise.all([gotA, gotB]);
      expect(msgA.link.id).toBe("link1");
      expect(msgB.link.id).toBe("link1");
    } finally {
      closeAll(wsA, wsB);
    }
  });

  it("broadcasts entity_link_updated to all clients in the world room", async () => {
    mockStandaloneWorld(worldId, owner);
    h.storage.isWorldCollaborator.mockImplementation(
      async (_wid: string, uid: string) => uid === collaborator,
    );

    const wsA = await connectAndJoinWorld(owner, worldId);
    const wsB = await connectAndJoinWorld(collaborator, worldId);
    try {
      h.storage.getEntityLink.mockResolvedValue({ id: "link1", worldId });
      const updated = { id: "link1", worldId, linkType: "rival" };
      h.storage.updateEntityLink.mockResolvedValue(updated);

      const gotA = waitForMessage(wsA, "entity_link_updated");
      const gotB = waitForMessage(wsB, "entity_link_updated");

      const res = await api(`/api/worlds/${worldId}/entity-links/link1`, {
        method: "PATCH",
        user: owner,
        body: { linkType: "rival" },
      });
      expect(res.status).toBe(200);

      const [msgA, msgB] = await Promise.all([gotA, gotB]);
      expect(msgA.link.linkType).toBe("rival");
      expect(msgB.link.linkType).toBe("rival");
    } finally {
      closeAll(wsA, wsB);
    }
  });

  it("broadcasts entity_link_deleted to all clients in the world room", async () => {
    mockStandaloneWorld(worldId, owner);
    h.storage.isWorldCollaborator.mockImplementation(
      async (_wid: string, uid: string) => uid === collaborator,
    );

    const wsA = await connectAndJoinWorld(owner, worldId);
    const wsB = await connectAndJoinWorld(collaborator, worldId);
    try {
      h.storage.getEntityLink.mockResolvedValue({ id: "link1", worldId });
      h.storage.deleteEntityLink.mockResolvedValue(undefined);

      const gotA = waitForMessage(wsA, "entity_link_deleted");
      const gotB = waitForMessage(wsB, "entity_link_deleted");

      const res = await api(`/api/worlds/${worldId}/entity-links/link1`, {
        method: "DELETE",
        user: owner,
      });
      expect(res.status).toBe(200);

      const [msgA, msgB] = await Promise.all([gotA, gotB]);
      expect(msgA.linkId).toBe("link1");
      expect(msgB.linkId).toBe("link1");
    } finally {
      closeAll(wsA, wsB);
    }
  });

  it("does NOT deliver broadcasts to a client in a different world room", async () => {
    mockStandaloneWorld(worldId, owner);
    // A second world the eavesdropper owns.
    const otherWorld = "world2";
    h.storage.getWorld.mockImplementation(async (id: string) =>
      id === worldId
        ? { id: worldId, userId: owner, campaignId: null, system: "arcana-adventure" }
        : { id: otherWorld, userId: "eaves", campaignId: null, system: "arcana-adventure" },
    );

    const wsOwner = await connectAndJoinWorld(owner, worldId);
    const wsOther = await connectAndJoinWorld("eaves", otherWorld);
    try {
      h.storage.createEntityLink.mockResolvedValue({
        id: "link1",
        worldId,
        fromEntityId: "e1",
        toEntityId: "e2",
        linkType: "ally",
      });

      const gotOwner = waitForMessage(wsOwner, "entity_link_created");
      const silent = expectNoMessage(wsOther, "entity_link_created");

      const res = await api(`/api/worlds/${worldId}/entity-links`, {
        method: "POST",
        user: owner,
        body: { fromEntityId: "e1", toEntityId: "e2", linkType: "ally" },
      });
      expect(res.status).toBe(201);

      await gotOwner;
      await silent;
    } finally {
      closeAll(wsOwner, wsOther);
    }
  });
});

// ---------------------------------------------------------------------------
// The broadcastWorldContent contract is shared by many world-scoped routes, not
// just entity-links. These suites lock in that maps, map pins, calendars, and
// timeline events all fan their create/update/delete events out to every client
// joined to the same standalone world — so a future route reverting to a
// campaign-only broadcast would break standalone-world collaboration loudly.
// ---------------------------------------------------------------------------
describe("standalone world live sync — world map broadcasts", () => {
  const worldId = "worldMap";
  const owner = "ownerMap";
  const collaborator = "collabMap";

  function joinBoth() {
    mockStandaloneWorld(worldId, owner);
    h.storage.isWorldCollaborator.mockImplementation(
      async (_wid: string, uid: string) => uid === collaborator,
    );
    return Promise.all([
      connectAndJoinWorld(owner, worldId),
      connectAndJoinWorld(collaborator, worldId),
    ]);
  }

  it("broadcasts world_map_created to all clients in the world room", async () => {
    const [wsA, wsB] = await joinBoth();
    try {
      const map = { id: "map1", worldId, title: "Atlas" };
      h.storage.createWorldMap.mockResolvedValue(map);

      const gotA = waitForMessage(wsA, "world_map_created");
      const gotB = waitForMessage(wsB, "world_map_created");

      const res = await api(`/api/worlds/${worldId}/world-maps`, {
        method: "POST",
        user: owner,
        body: { title: "Atlas" },
      });
      expect(res.status).toBe(201);

      const [msgA, msgB] = await Promise.all([gotA, gotB]);
      expect(msgA.map.id).toBe("map1");
      expect(msgB.map.id).toBe("map1");
    } finally {
      closeAll(wsA, wsB);
    }
  });

  it("broadcasts world_map_updated to all clients in the world room", async () => {
    const [wsA, wsB] = await joinBoth();
    try {
      h.storage.getWorldMap.mockResolvedValue({ id: "map1", worldId });
      h.storage.updateWorldMap.mockResolvedValue({ id: "map1", worldId, title: "Renamed" });

      const gotA = waitForMessage(wsA, "world_map_updated");
      const gotB = waitForMessage(wsB, "world_map_updated");

      const res = await api(`/api/worlds/${worldId}/world-maps/map1`, {
        method: "PATCH",
        user: owner,
        body: { title: "Renamed" },
      });
      expect(res.status).toBe(200);

      const [msgA, msgB] = await Promise.all([gotA, gotB]);
      expect(msgA.map.title).toBe("Renamed");
      expect(msgB.map.title).toBe("Renamed");
    } finally {
      closeAll(wsA, wsB);
    }
  });

  it("broadcasts world_map_deleted to all clients in the world room", async () => {
    const [wsA, wsB] = await joinBoth();
    try {
      h.storage.getWorldMap.mockResolvedValue({ id: "map1", worldId });
      h.storage.deleteWorldMap.mockResolvedValue(undefined);

      const gotA = waitForMessage(wsA, "world_map_deleted");
      const gotB = waitForMessage(wsB, "world_map_deleted");

      const res = await api(`/api/worlds/${worldId}/world-maps/map1`, {
        method: "DELETE",
        user: owner,
      });
      expect(res.status).toBe(200);

      const [msgA, msgB] = await Promise.all([gotA, gotB]);
      expect(msgA.mapId).toBe("map1");
      expect(msgB.mapId).toBe("map1");
    } finally {
      closeAll(wsA, wsB);
    }
  });

  it("broadcasts world_map_pin_created to all clients in the world room", async () => {
    const [wsA, wsB] = await joinBoth();
    try {
      h.storage.getWorldMap.mockResolvedValue({ id: "map1", worldId });
      h.storage.createWorldMapPin.mockResolvedValue({ id: "pin1", mapId: "map1", x: 10, y: 20 });

      const gotA = waitForMessage(wsA, "world_map_pin_created");
      const gotB = waitForMessage(wsB, "world_map_pin_created");

      const res = await api(`/api/worlds/${worldId}/world-maps/map1/pins`, {
        method: "POST",
        user: owner,
        body: { x: 10, y: 20 },
      });
      expect(res.status).toBe(201);

      const [msgA, msgB] = await Promise.all([gotA, gotB]);
      expect(msgA.pin.id).toBe("pin1");
      expect(msgA.mapId).toBe("map1");
      expect(msgB.pin.id).toBe("pin1");
    } finally {
      closeAll(wsA, wsB);
    }
  });

  it("broadcasts world_map_pin_updated to all clients in the world room", async () => {
    const [wsA, wsB] = await joinBoth();
    try {
      h.storage.getWorldMapPin.mockResolvedValue({ id: "pin1", mapId: "map1" });
      h.storage.updateWorldMapPin.mockResolvedValue({ id: "pin1", mapId: "map1", label: "Capital" });

      const gotA = waitForMessage(wsA, "world_map_pin_updated");
      const gotB = waitForMessage(wsB, "world_map_pin_updated");

      const res = await api(`/api/worlds/${worldId}/world-maps/map1/pins/pin1`, {
        method: "PATCH",
        user: owner,
        body: { label: "Capital" },
      });
      expect(res.status).toBe(200);

      const [msgA, msgB] = await Promise.all([gotA, gotB]);
      expect(msgA.pin.label).toBe("Capital");
      expect(msgA.mapId).toBe("map1");
      expect(msgB.pin.label).toBe("Capital");
    } finally {
      closeAll(wsA, wsB);
    }
  });

  it("broadcasts world_map_pin_deleted to all clients in the world room", async () => {
    const [wsA, wsB] = await joinBoth();
    try {
      h.storage.getWorldMapPin.mockResolvedValue({ id: "pin1", mapId: "map1" });
      h.storage.deleteWorldMapPin.mockResolvedValue(undefined);

      const gotA = waitForMessage(wsA, "world_map_pin_deleted");
      const gotB = waitForMessage(wsB, "world_map_pin_deleted");

      const res = await api(`/api/worlds/${worldId}/world-maps/map1/pins/pin1`, {
        method: "DELETE",
        user: owner,
      });
      expect(res.status).toBe(200);

      const [msgA, msgB] = await Promise.all([gotA, gotB]);
      expect(msgA.pinId).toBe("pin1");
      expect(msgA.mapId).toBe("map1");
      expect(msgB.pinId).toBe("pin1");
    } finally {
      closeAll(wsA, wsB);
    }
  });
});

describe("standalone world live sync — calendar broadcasts", () => {
  const worldId = "worldCal";
  const owner = "ownerCal";
  const collaborator = "collabCal";

  function joinBoth() {
    mockStandaloneWorld(worldId, owner);
    h.storage.isWorldCollaborator.mockImplementation(
      async (_wid: string, uid: string) => uid === collaborator,
    );
    return Promise.all([
      connectAndJoinWorld(owner, worldId),
      connectAndJoinWorld(collaborator, worldId),
    ]);
  }

  it("broadcasts world_calendar_created to all clients in the world room", async () => {
    const [wsA, wsB] = await joinBoth();
    try {
      h.storage.createWorldCalendar.mockResolvedValue({ id: "cal1", worldId, name: "Harptos" });

      const gotA = waitForMessage(wsA, "world_calendar_created");
      const gotB = waitForMessage(wsB, "world_calendar_created");

      const res = await api(`/api/worlds/${worldId}/calendars`, {
        method: "POST",
        user: owner,
        body: { name: "Harptos" },
      });
      expect(res.status).toBe(201);

      const [msgA, msgB] = await Promise.all([gotA, gotB]);
      expect(msgA.calendar.id).toBe("cal1");
      expect(msgB.calendar.id).toBe("cal1");
    } finally {
      closeAll(wsA, wsB);
    }
  });

  it("broadcasts world_calendar_updated to all clients in the world room", async () => {
    const [wsA, wsB] = await joinBoth();
    try {
      h.storage.getWorldCalendar.mockResolvedValue({ id: "cal1", worldId });
      h.storage.updateWorldCalendar.mockResolvedValue({ id: "cal1", worldId, currentYear: 1492 });

      const gotA = waitForMessage(wsA, "world_calendar_updated");
      const gotB = waitForMessage(wsB, "world_calendar_updated");

      const res = await api(`/api/worlds/${worldId}/calendars/cal1`, {
        method: "PATCH",
        user: owner,
        body: { currentYear: 1492 },
      });
      expect(res.status).toBe(200);

      const [msgA, msgB] = await Promise.all([gotA, gotB]);
      expect(msgA.calendar.currentYear).toBe(1492);
      expect(msgB.calendar.currentYear).toBe(1492);
    } finally {
      closeAll(wsA, wsB);
    }
  });

  it("broadcasts world_calendar_deleted to all clients in the world room", async () => {
    const [wsA, wsB] = await joinBoth();
    try {
      h.storage.getWorldCalendar.mockResolvedValue({ id: "cal1", worldId });
      h.storage.deleteWorldCalendar.mockResolvedValue(undefined);

      const gotA = waitForMessage(wsA, "world_calendar_deleted");
      const gotB = waitForMessage(wsB, "world_calendar_deleted");

      const res = await api(`/api/worlds/${worldId}/calendars/cal1`, {
        method: "DELETE",
        user: owner,
      });
      expect(res.status).toBe(200);

      const [msgA, msgB] = await Promise.all([gotA, gotB]);
      expect(msgA.calendarId).toBe("cal1");
      expect(msgB.calendarId).toBe("cal1");
    } finally {
      closeAll(wsA, wsB);
    }
  });
});

describe("standalone world live sync — timeline event broadcasts", () => {
  const worldId = "worldTl";
  const owner = "ownerTl";
  const collaborator = "collabTl";

  function joinBoth() {
    mockStandaloneWorld(worldId, owner);
    h.storage.isWorldCollaborator.mockImplementation(
      async (_wid: string, uid: string) => uid === collaborator,
    );
    return Promise.all([
      connectAndJoinWorld(owner, worldId),
      connectAndJoinWorld(collaborator, worldId),
    ]);
  }

  it("broadcasts world_timeline_event_created to all clients in the world room", async () => {
    const [wsA, wsB] = await joinBoth();
    try {
      h.storage.createWorldTimelineEvent.mockResolvedValue({ id: "ev1", worldId, title: "Founding" });

      const gotA = waitForMessage(wsA, "world_timeline_event_created");
      const gotB = waitForMessage(wsB, "world_timeline_event_created");

      const res = await api(`/api/worlds/${worldId}/timeline-events`, {
        method: "POST",
        user: owner,
        body: { title: "Founding" },
      });
      expect(res.status).toBe(201);

      const [msgA, msgB] = await Promise.all([gotA, gotB]);
      expect(msgA.event.id).toBe("ev1");
      expect(msgB.event.id).toBe("ev1");
    } finally {
      closeAll(wsA, wsB);
    }
  });

  it("broadcasts world_timeline_event_updated to all clients in the world room", async () => {
    const [wsA, wsB] = await joinBoth();
    try {
      h.storage.getWorldTimelineEvent.mockResolvedValue({ id: "ev1", worldId });
      h.storage.updateWorldTimelineEvent.mockResolvedValue({ id: "ev1", worldId, title: "The Sundering" });

      const gotA = waitForMessage(wsA, "world_timeline_event_updated");
      const gotB = waitForMessage(wsB, "world_timeline_event_updated");

      const res = await api(`/api/worlds/${worldId}/timeline-events/ev1`, {
        method: "PATCH",
        user: owner,
        body: { title: "The Sundering" },
      });
      expect(res.status).toBe(200);

      const [msgA, msgB] = await Promise.all([gotA, gotB]);
      expect(msgA.event.title).toBe("The Sundering");
      expect(msgB.event.title).toBe("The Sundering");
    } finally {
      closeAll(wsA, wsB);
    }
  });

  it("broadcasts world_timeline_event_deleted to all clients in the world room", async () => {
    const [wsA, wsB] = await joinBoth();
    try {
      h.storage.getWorldTimelineEvent.mockResolvedValue({ id: "ev1", worldId });
      h.storage.deleteWorldTimelineEvent.mockResolvedValue(undefined);

      const gotA = waitForMessage(wsA, "world_timeline_event_deleted");
      const gotB = waitForMessage(wsB, "world_timeline_event_deleted");

      const res = await api(`/api/worlds/${worldId}/timeline-events/ev1`, {
        method: "DELETE",
        user: owner,
      });
      expect(res.status).toBe(200);

      const [msgA, msgB] = await Promise.all([gotA, gotB]);
      expect(msgA.eventId).toBe("ev1");
      expect(msgB.eventId).toBe("ev1");
    } finally {
      closeAll(wsA, wsB);
    }
  });
});

// ---------------------------------------------------------------------------
// Access control + room lifecycle for join_world.
// ---------------------------------------------------------------------------
describe("standalone world live sync — join_world authorization", () => {
  const worldId = "worldZ";
  const owner = "ownerZ";

  it("rejects join_world for a user without world access", async () => {
    h.storage.getWorld.mockResolvedValue({
      id: worldId,
      userId: owner,
      campaignId: null,
      system: "arcana-adventure",
    });
    // Stranger is neither owner nor collaborator; no campaign linkage.
    h.storage.isWorldCollaborator.mockResolvedValue(false);

    const ws = await connect("stranger");
    try {
      const gotError = waitForMessage(ws, "error");
      ws.send(JSON.stringify({ type: "join_world", worldId }));
      const err = await gotError;
      expect(err.message).toMatch(/not authorized/i);

      // And no broadcast reaches the rejected client.
      h.storage.createEntityLink.mockResolvedValue({
        id: "link1",
        worldId,
        fromEntityId: "e1",
        toEntityId: "e2",
        linkType: "ally",
      });
      const silent = expectNoMessage(ws, "entity_link_created");
      await api(`/api/worlds/${worldId}/entity-links`, {
        method: "POST",
        user: owner,
        body: { fromEntityId: "e1", toEntityId: "e2", linkType: "ally" },
      });
      await silent;
    } finally {
      closeAll(ws);
    }
  });

  it("cleans up the world room on socket close (no leak)", async () => {
    mockStandaloneWorld(worldId, owner);

    // Join, then disconnect. After the close is processed, a broadcast must
    // find an empty/absent room — observable by a freshly joined second client
    // receiving its own broadcast while nothing errors from the stale socket.
    const ws1 = await connectAndJoinWorld(owner, worldId);
    await new Promise<void>((resolve) => {
      ws1.on("close", () => resolve());
      ws1.close();
    });
    // Give the server's close handler a tick to run room cleanup.
    await new Promise((r) => setTimeout(r, 200));

    // A new client joins the same world; if the room had leaked the old socket,
    // the server would attempt to send to a CLOSED socket (readyState !== 1) —
    // which is guarded — but more importantly the new client must still work.
    const ws2 = await connectAndJoinWorld(owner, worldId);
    try {
      h.storage.createEntityLink.mockResolvedValue({
        id: "link1",
        worldId,
        fromEntityId: "e1",
        toEntityId: "e2",
        linkType: "ally",
      });
      const got = waitForMessage(ws2, "entity_link_created");
      const res = await api(`/api/worlds/${worldId}/entity-links`, {
        method: "POST",
        user: owner,
        body: { fromEntityId: "e1", toEntityId: "e2", linkType: "ally" },
      });
      expect(res.status).toBe(201);
      const msg = await got;
      expect(msg.link.id).toBe("link1");
    } finally {
      closeAll(ws2);
    }
  });

  it("removes the socket from the room on leave_world", async () => {
    mockStandaloneWorld(worldId, owner);

    const ws = await connectAndJoinWorld(owner, worldId);
    try {
      // Leave the world; subsequent broadcasts must not reach this socket.
      ws.send(JSON.stringify({ type: "leave_world", worldId }));
      await new Promise((r) => setTimeout(r, 200));

      h.storage.createEntityLink.mockResolvedValue({
        id: "link1",
        worldId,
        fromEntityId: "e1",
        toEntityId: "e2",
        linkType: "ally",
      });
      const silent = expectNoMessage(ws, "entity_link_created");
      const res = await api(`/api/worlds/${worldId}/entity-links`, {
        method: "POST",
        user: owner,
        body: { fromEntityId: "e1", toEntityId: "e2", linkType: "ally" },
      });
      expect(res.status).toBe(201);
      await silent;
    } finally {
      closeAll(ws);
    }
  });
});

// ---------------------------------------------------------------------------
// Dual fan-out: a world linked to a campaign (world.campaignId set) must
// broadcast entity-link updates to BOTH the per-world room (standalone
// /worldbuilder viewers, joined via join_world) AND the campaign room
// (campaign-embedded wiki viewers, joined via join_campaign). Task #146 only
// covered the standalone (campaignId=null) leg; this guards the campaign leg of
// broadcastWorldContent so the AA V2 unified-wiki live sync can't silently
// regress.
// ---------------------------------------------------------------------------
describe("campaign-linked world live sync — dual fan-out", () => {
  const worldId = "worldC";
  const owner = "ownerC";
  const campaignId = "campC";
  // The campaign GM is also the world owner here, so they can post entity-link
  // changes (world isOwner) and join the campaign room (campaign GM).
  const gm = owner;
  const player = "playerC";

  it("delivers entity_link_created to BOTH a join_world and a join_campaign viewer", async () => {
    mockCampaignLinkedWorld(worldId, owner, campaignId, gm);
    // Standalone viewer reaches the world via collaborator access.
    h.storage.isWorldCollaborator.mockImplementation(
      async (_wid: string, uid: string) => uid === "wcollab",
    );
    // Campaign-embedded viewer is a campaign member (and, via world.campaignId,
    // a member with read access to the world too).
    h.storage.getCampaignMembership.mockImplementation(
      async (uid: string) => (uid === player ? { role: "player" } : null),
    );
    h.storage.isCampaignMember.mockImplementation(
      async (_cid: string, uid: string) => uid === player,
    );

    const wsWorld = await connectAndJoinWorld("wcollab", worldId);
    const wsCampaign = await connectAndJoinCampaign(player, campaignId);
    try {
      const link = { id: "linkC", worldId, fromEntityId: "e1", toEntityId: "e2", linkType: "ally" };
      h.storage.createEntityLink.mockResolvedValue(link);

      const gotWorld = waitForMessage(wsWorld, "entity_link_created");
      const gotCampaign = waitForMessage(wsCampaign, "entity_link_created");

      const res = await api(`/api/worlds/${worldId}/entity-links`, {
        method: "POST",
        user: owner,
        body: { fromEntityId: "e1", toEntityId: "e2", linkType: "ally" },
      });
      expect(res.status).toBe(201);

      const [msgWorld, msgCampaign] = await Promise.all([gotWorld, gotCampaign]);
      expect(msgWorld.link.id).toBe("linkC");
      expect(msgCampaign.link.id).toBe("linkC");
    } finally {
      closeAll(wsWorld, wsCampaign);
    }
  });

  it("delivers entity_link_created EXACTLY ONCE to a campaign-only viewer (no duplicate)", async () => {
    mockCampaignLinkedWorld(worldId, owner, campaignId, gm);
    h.storage.getCampaignMembership.mockImplementation(
      async (uid: string) => (uid === player ? { role: "player" } : null),
    );

    // Only one client, joined to the campaign room alone. Since each client
    // joins exactly one room, the dual fan-out must not double-deliver.
    const wsCampaign = await connectAndJoinCampaign(player, campaignId);
    try {
      h.storage.createEntityLink.mockResolvedValue({
        id: "linkC",
        worldId,
        fromEntityId: "e1",
        toEntityId: "e2",
        linkType: "ally",
      });

      const counted = countMessages(wsCampaign, "entity_link_created");
      const res = await api(`/api/worlds/${worldId}/entity-links`, {
        method: "POST",
        user: owner,
        body: { fromEntityId: "e1", toEntityId: "e2", linkType: "ally" },
      });
      expect(res.status).toBe(201);
      expect(await counted).toBe(1);
    } finally {
      closeAll(wsCampaign);
    }
  });
});

/**
 * Copying a calendar out of one campaign and into another.
 *
 * The whole point of the check here is that being the GM of the campaign you
 * are importing INTO is permission to add a calendar, and nothing else. It
 * is not permission to read the months, the festivals and the year count out
 * of somebody else's campaign, and the request names that campaign's
 * calendar by an id the caller supplies. So both ends get checked, separately.
 */
describe("importing a calendar from another campaign", () => {
  const here = "campHere";
  const there = "campThere";
  const gm = "gmUser";
  const stranger = "someoneElse";

  const calendarThere = {
    id: "calThere",
    campaignId: there,
    name: "Harptos",
    monthNames: ["Hammer", "Alturiak"],
    daysPerMonth: [30, 30],
    weekDayNames: ["First", "Second"],
    currentYear: 1492, currentMonth: 1, currentDay: 5, currentHour: 9,
    hoursPerDay: 24, dayParts: [], firstWeekday: 0, yearSuffix: "DR",
  };

  /** `gm` runs `here`; whoever is named runs `there`. */
  function campaigns(gmOfThere: string) {
    h.storage.getCampaign.mockImplementation(async (id: string) => {
      if (id === here) return { id: here, name: "This One", gmUserId: gm };
      if (id === there) return { id: there, name: "That One", gmUserId: gmOfThere };
      return undefined;
    });
    h.storage.getWorldCalendar.mockResolvedValue(calendarThere);
    h.storage.createWorldCalendar.mockImplementation(async (row: any) => ({ ...row, id: "newCal" }));
  }

  it("copies it when the same person runs both campaigns", async () => {
    campaigns(gm);
    const res = await api(`/api/campaigns/${here}/calendars/import`, {
      method: "POST", user: gm, body: { calendarId: "calThere" },
    });
    expect(res.status).toBe(201);
    const written = h.storage.createWorldCalendar.mock.calls.at(-1)![0];
    expect(written.campaignId).toBe(here);
    expect(written.monthNames).toEqual(["Hammer", "Alturiak"]);
    expect(written.hoursPerDay).toBe(24);
    expect(written.yearSuffix).toBe("DR");
  });

  it("refuses a calendar from a campaign the caller doesn't run", async () => {
    campaigns(stranger);
    const res = await api(`/api/campaigns/${here}/calendars/import`, {
      method: "POST", user: gm, body: { calendarId: "calThere" },
    });
    expect(res.status).toBe(403);
    expect(h.storage.createWorldCalendar).not.toHaveBeenCalled();
  });

  it("refuses a player of this campaign outright", async () => {
    campaigns(gm);
    const res = await api(`/api/campaigns/${here}/calendars/import`, {
      method: "POST", user: stranger, body: { calendarId: "calThere" },
    });
    expect(res.status).toBe(403);
    expect(h.storage.createWorldCalendar).not.toHaveBeenCalled();
  });

  it("lists only the campaigns this person runs", async () => {
    // "importable" is a literal path sitting under the same prefix as
    // "/calendars/:calendarId". Express matches in registration order, so if
    // it ever moves below that route it silently becomes a lookup for a
    // calendar with the id "importable" and 404s instead.
    campaigns(gm);
    h.storage.getUserCampaigns.mockResolvedValue({
      created: [{ id: here, name: "This One" }, { id: there, name: "That One" }],
      joined: [{ id: "campJoined", name: "Someone Else's" }],
    });
    h.storage.getWorldCalendars.mockImplementation(async (id: string) =>
      id === there ? [calendarThere] : []);

    const res = await api(`/api/campaigns/${here}/calendars/importable`, { user: gm });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.map((c: any) => c.campaignId)).toEqual([there]);
    expect(body[0].calendars).toEqual([{ id: "calThere", name: "Harptos" }]);
  });
});

/**
 * The date has to land on every screen in the campaign the moment the GM
 * moves it. Nobody refreshes a browser mid-session to find out what time it
 * is, so this checks the real route over a real socket to a real joined
 * client, rather than trusting that the broadcast is in the handler.
 */
describe("the calendar clock reaching everyone", () => {
  const campaignId = "campClock";
  const gm = "gmClock";
  const player = "playerClock";

  function table() {
    h.storage.getCampaign.mockImplementation(async (id: string) =>
      id === campaignId ? { id: campaignId, name: "Table", gmUserId: gm, calendarInstant: 20000 } : undefined);
    h.storage.getCampaignMembership.mockImplementation(
      async (uid: string) => (uid === player ? { role: "player" } : null));
    h.storage.isCampaignMember.mockImplementation(
      async (_cid: string, uid: string) => uid === player);
    h.storage.updateCampaign.mockResolvedValue({ id: campaignId });
  }

  it("tells a player when the GM moves the clock", async () => {
    table();
    const ws = await connectAndJoinCampaign(player, campaignId);
    try {
      const got = waitForMessage(ws, "calendar_clock_changed");
      const res = await api(`/api/campaigns/${campaignId}/calendar-clock`, {
        method: "PUT", user: gm, body: { instant: 20123.5 },
      });
      expect(res.status).toBe(200);
      const msg = await got;
      expect(msg.instant).toBe(20123.5);
      expect(msg.campaignId).toBe(campaignId);
    } finally {
      closeAll(ws);
    }
  });

  it("tells a player when the GM switches calendar", async () => {
    table();
    h.storage.getWorldCalendar.mockResolvedValue({ id: "cal9", campaignId });
    const ws = await connectAndJoinCampaign(player, campaignId);
    try {
      const got = waitForMessage(ws, "calendar_active_changed");
      const res = await api(`/api/campaigns/${campaignId}/active-calendar`, {
        method: "PUT", user: gm, body: { calendarId: "cal9" },
      });
      expect(res.status).toBe(200);
      expect((await got).calendarId).toBe("cal9");
    } finally {
      closeAll(ws);
    }
  });

  it("tells a player when the GM edits the calendar itself", async () => {
    table();
    h.storage.getWorldCalendar.mockResolvedValue({ id: "cal9", campaignId });
    h.storage.updateWorldCalendar.mockResolvedValue({ id: "cal9", campaignId, currentDay: 9 });
    const ws = await connectAndJoinCampaign(player, campaignId);
    try {
      const got = waitForMessage(ws, "world_calendar_updated");
      const res = await api(`/api/campaigns/${campaignId}/calendars/cal9`, {
        method: "PATCH", user: gm, body: { currentDay: 9 },
      });
      expect(res.status).toBe(200);
      expect((await got).calendar.currentDay).toBe(9);
    } finally {
      closeAll(ws);
    }
  });

  it("moves the clock when a combat turn is taken, and tells everyone", async () => {
    table();
    const ws = await connectAndJoinCampaign(player, campaignId);
    try {
      const got = waitForMessage(ws, "calendar_clock_changed");
      const res = await api(`/api/campaigns/${campaignId}/combat`, {
        method: "POST", user: gm, body: { inCombat: true, currentTurnCharacterId: "c1", turns: 1 },
      });
      expect(res.status).toBe(200);
      // Six seconds, as a fraction of a day.
      expect((await got).instant).toBeCloseTo(20000 + 6 / 86400, 10);
    } finally {
      closeAll(ws);
    }
  });

  it("refuses to let a player move the clock", async () => {
    table();
    const res = await api(`/api/campaigns/${campaignId}/calendar-clock`, {
      method: "PUT", user: player, body: { instant: 99999 },
    });
    expect(res.status).toBe(403);
    expect(h.storage.updateCampaign).not.toHaveBeenCalled();
  });

  it("refuses a moment that isn't a number", async () => {
    table();
    for (const bad of [null, "soon", NaN, 1e12]) {
      const res = await api(`/api/campaigns/${campaignId}/calendar-clock`, {
        method: "PUT", user: gm, body: { instant: bad },
      });
      expect(res.status, String(bad)).toBe(400);
    }
  });
});
