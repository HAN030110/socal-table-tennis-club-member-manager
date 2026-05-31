import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { createReadStream } from "node:fs";
import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, join, normalize, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = fileURLToPath(new URL(".", import.meta.url));
const publicDir = resolve(__dirname, "outputs");
const dataDir = resolve(__dirname, "data");
const dbPath = resolve(dataDir, "members.json");

const port = Number(process.env.PORT || 4173);
const adminUsername = process.env.ADMIN_USERNAME || "admin";
const adminPassword = process.env.ADMIN_PASSWORD || "ChangeMe123!";
const sessionSecret = process.env.SESSION_SECRET || "local-development-secret";
const sessions = new Map();

const mimeTypes = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".svg": "image/svg+xml",
};

await mkdir(dataDir, { recursive: true });

function sendJson(res, statusCode, body) {
  res.writeHead(statusCode, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
  });
  res.end(JSON.stringify(body));
}

function redirectToApp(res) {
  res.writeHead(302, { location: "/" });
  res.end();
}

function readBody(req) {
  return new Promise((resolveBody, reject) => {
    let body = "";
    req.on("data", (chunk) => {
      body += chunk;
      if (body.length > 1_000_000) {
        req.destroy();
        reject(new Error("Request body too large"));
      }
    });
    req.on("end", () => resolveBody(body ? JSON.parse(body) : {}));
    req.on("error", reject);
  });
}

async function readDb() {
  try {
    const raw = await readFile(dbPath, "utf8");
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed.members) ? parsed.members : [];
  } catch {
    return [];
  }
}

async function writeDb(members) {
  await writeFile(dbPath, JSON.stringify({ members, updatedAt: new Date().toISOString() }, null, 2));
}

function signSession(token) {
  return createHash("sha256").update(`${token}.${sessionSecret}`).digest("hex");
}

function parseCookies(req) {
  const header = req.headers.cookie || "";
  return Object.fromEntries(
    header
      .split(";")
      .map((part) => part.trim().split("="))
      .filter(([key, value]) => key && value)
      .map(([key, value]) => [key, decodeURIComponent(value)])
  );
}

function currentSession(req) {
  const cookie = parseCookies(req).socal_ttc_session;
  if (!cookie) return null;
  const [token, signature] = cookie.split(".");
  if (!token || !signature || signSession(token) !== signature) return null;
  const session = sessions.get(token);
  if (!session) return null;
  if (session.expiresAt < Date.now()) {
    sessions.delete(token);
    return null;
  }
  return { token, ...session };
}

function requireAuth(req, res) {
  const session = currentSession(req);
  if (!session) {
    sendJson(res, 401, { error: "Not authenticated" });
    return null;
  }
  return session;
}

function setSessionCookie(res, token) {
  const signed = `${token}.${signSession(token)}`;
  res.setHeader("set-cookie", [
    `socal_ttc_session=${encodeURIComponent(signed)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=28800`,
  ]);
}

function clearSessionCookie(res) {
  res.setHeader("set-cookie", "socal_ttc_session=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0");
}

function constantTimeEqual(a, b) {
  const left = Buffer.from(String(a));
  const right = Buffer.from(String(b));
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

function normalizeMember(member) {
  return {
    id: member.id || randomBytes(12).toString("hex"),
    name: String(member.name || "").trim(),
    gender: String(member.gender || ""),
    phone: String(member.phone || "").trim(),
    email: String(member.email || "").trim(),
    plan: String(member.plan || "Monthly"),
    startDate: String(member.startDate || ""),
    expiryDate: String(member.expiryDate || ""),
    notes: String(member.notes || "").trim(),
    updatedAt: new Date().toISOString(),
  };
}

async function handleApi(req, res, pathname) {
  if (pathname === "/api/session" && req.method === "GET") {
    const session = currentSession(req);
    sendJson(res, 200, { authenticated: Boolean(session), username: session?.username || null });
    return;
  }

  if (pathname === "/api/login" && req.method === "POST") {
    const body = await readBody(req);
    const usernameOk = constantTimeEqual(body.username || "", adminUsername);
    const passwordOk = constantTimeEqual(body.password || "", adminPassword);
    if (!usernameOk || !passwordOk) {
      sendJson(res, 401, { error: "Invalid username or password" });
      return;
    }
    const token = randomBytes(32).toString("hex");
    sessions.set(token, {
      username: adminUsername,
      createdAt: Date.now(),
      expiresAt: Date.now() + 8 * 60 * 60 * 1000,
    });
    setSessionCookie(res, token);
    sendJson(res, 200, { authenticated: true, username: adminUsername });
    return;
  }

  if (pathname === "/api/logout" && req.method === "POST") {
    const session = currentSession(req);
    if (session) sessions.delete(session.token);
    clearSessionCookie(res);
    sendJson(res, 200, { ok: true });
    return;
  }

  if (!requireAuth(req, res)) return;

  if (pathname === "/api/members" && req.method === "GET") {
    sendJson(res, 200, { members: await readDb() });
    return;
  }

  if (pathname === "/api/members" && req.method === "POST") {
    const members = await readDb();
    const member = normalizeMember(await readBody(req));
    if (!member.name) {
      sendJson(res, 400, { error: "Name is required" });
      return;
    }
    members.push(member);
    await writeDb(members);
    sendJson(res, 201, { member });
    return;
  }

  const memberMatch = pathname.match(/^\/api\/members\/([^/]+)$/);
  if (memberMatch && req.method === "PUT") {
    const id = decodeURIComponent(memberMatch[1]);
    const members = await readDb();
    const index = members.findIndex((member) => member.id === id);
    if (index === -1) {
      sendJson(res, 404, { error: "Member not found" });
      return;
    }
    const updated = normalizeMember({ ...(await readBody(req)), id });
    if (!updated.name) {
      sendJson(res, 400, { error: "Name is required" });
      return;
    }
    members[index] = updated;
    await writeDb(members);
    sendJson(res, 200, { member: updated });
    return;
  }

  if (memberMatch && req.method === "DELETE") {
    const id = decodeURIComponent(memberMatch[1]);
    const members = await readDb();
    const nextMembers = members.filter((member) => member.id !== id);
    await writeDb(nextMembers);
    sendJson(res, 200, { ok: true });
    return;
  }

  if (pathname === "/api/backup" && req.method === "GET") {
    sendJson(res, 200, {
      app: "SoCal Table Tennis Club Member Manager",
      exportedAt: new Date().toISOString(),
      members: await readDb(),
    });
    return;
  }

  sendJson(res, 404, { error: "Not found" });
}

async function serveStatic(req, res, pathname) {
  const requestedPath = pathname === "/" ? "/index.html" : pathname;
  const safePath = normalize(decodeURIComponent(requestedPath))
    .replace(/^[/\\]+/, "")
    .replace(/^(\.\.[/\\])+/, "");
  const filePath = resolve(publicDir, safePath);
  if (!filePath.startsWith(publicDir)) {
    res.writeHead(403);
    res.end("Forbidden");
    return;
  }

  try {
    const fileStat = await stat(filePath);
    if (!fileStat.isFile()) {
      redirectToApp(res);
      return;
    }
    res.writeHead(200, {
      "content-type": mimeTypes[extname(filePath)] || "application/octet-stream",
      "cache-control": "no-cache",
    });
    createReadStream(filePath).pipe(res);
  } catch {
    redirectToApp(res);
  }
}

createServer(async (req, res) => {
  try {
    const url = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);
    if (url.pathname.startsWith("/api/")) {
      await handleApi(req, res, url.pathname);
      return;
    }
    await serveStatic(req, res, url.pathname);
  } catch (error) {
    console.error(error);
    sendJson(res, 500, { error: "Server error" });
  }
}).listen(port, () => {
  console.log(`SoCal TTC Member Manager running at http://localhost:${port}`);
  console.log(`Default admin login: ${adminUsername} / ${adminPassword}`);
});
