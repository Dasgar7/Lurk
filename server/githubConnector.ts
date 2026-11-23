import express, { type Request, type Response } from "express";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

type PendingOAuth = {
  uid: string;
  idToken: string;
  expiresAt: number;
};

type StoredGitHubConnection = {
  encryptedToken: string;
  username: string;
  avatarUrl: string;
  scopes: string[];
  updatedAt: string;
};

const pendingOAuth = new Map<string, PendingOAuth>();
const FIRESTORE_COLLECTION = "connectors";
const GITHUB_API = "https://api.github.com";

function getFirebaseConfig(): { apiKey: string; projectId: string; databaseId: string } {
  let fileConfig: Record<string, unknown> = {};
  try {
    const configPath = path.resolve(process.cwd(), "firebase-applet-config.json");
    if (fs.existsSync(configPath)) fileConfig = JSON.parse(fs.readFileSync(configPath, "utf8"));
  } catch {
    // Environment variables can supply the values when the config file is absent.
  }
  return {
    apiKey: (process.env.FIREBASE_API_KEY || String(fileConfig.apiKey || "")).trim(),
    projectId: (process.env.FIREBASE_PROJECT_ID || String(fileConfig.projectId || "")).trim(),
    databaseId: (process.env.FIRESTORE_DATABASE_ID || String(fileConfig.firestoreDatabaseId || "(default)")).trim(),
  };
}

function encryptionKey(): Buffer {
  const raw = (process.env.CONNECTOR_TOKEN_ENCRYPTION_KEY || "").trim();
  if (!raw) throw new Error("Connector token encryption is not configured.");
  const key = Buffer.from(raw, "base64");
  if (key.length !== 32) throw new Error("Connector token encryption key must be 32 bytes (base64).");
  return key;
}

function encryptToken(token: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", encryptionKey(), iv);
  const ciphertext = Buffer.concat([cipher.update(token, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [iv, tag, ciphertext].map((part) => part.toString("base64url")).join(".");
}

function decryptToken(payload: string): string {
  const [ivPart, tagPart, ciphertextPart] = payload.split(".");
  if (!ivPart || !tagPart || !ciphertextPart) throw new Error("Stored GitHub credential is invalid.");
  const decipher = crypto.createDecipheriv("aes-256-gcm", encryptionKey(), Buffer.from(ivPart, "base64url"));
  decipher.setAuthTag(Buffer.from(tagPart, "base64url"));
  return Buffer.concat([
    decipher.update(Buffer.from(ciphertextPart, "base64url")),
    decipher.final(),
  ]).toString("utf8");
}

async function verifyFirebaseIdToken(idToken: string): Promise<{ uid: string }> {
  const { apiKey } = getFirebaseConfig();
  if (!apiKey) throw new Error("Firebase API key is not configured.");
  const response = await fetch(
    `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(apiKey)}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ idToken }),
    }
  );
  if (!response.ok) throw new Error("Your Lurk sign-in has expired. Sign in again and retry.");
  const data = await response.json() as { users?: Array<{ localId?: string }> };
  const uid = data.users?.[0]?.localId;
  if (!uid) throw new Error("Unable to verify your Lurk account.");
  return { uid };
}

function firestoreDocumentUrl(uid: string): string {
  const { projectId, databaseId, apiKey } = getFirebaseConfig();
  if (!projectId || !apiKey) throw new Error("Firestore connector storage is not configured.");
  return `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/${encodeURIComponent(databaseId)}/documents/users/${encodeURIComponent(uid)}/${FIRESTORE_COLLECTION}/github?key=${encodeURIComponent(apiKey)}`;
}

async function readConnection(uid: string, idToken: string): Promise<StoredGitHubConnection | null> {
  const response = await fetch(firestoreDocumentUrl(uid), {
    headers: { Authorization: `Bearer ${idToken}` },
  });
  if (response.status === 404) return null;
  if (!response.ok) {
    const detail = await response.text();
    console.error("[GitHub Connector] Firestore read failed:", response.status, detail.slice(0, 500));
    throw new Error("Unable to read the saved GitHub connection. Check the Firestore connector security rules.");
  }
  const doc = await response.json() as { fields?: Record<string, { stringValue?: string; arrayValue?: { values?: Array<{ stringValue?: string }> } }> };
  const fields = doc.fields || {};
  return {
    encryptedToken: fields.encryptedToken?.stringValue || "",
    username: fields.username?.stringValue || "",
    avatarUrl: fields.avatarUrl?.stringValue || "",
    scopes: fields.scopes?.arrayValue?.values?.map((v) => v.stringValue || "") || [],
    updatedAt: fields.updatedAt?.stringValue || "",
  };
}

async function writeConnection(uid: string, idToken: string, connection: StoredGitHubConnection): Promise<void> {
  const fields = {
    encryptedToken: { stringValue: connection.encryptedToken },
    username: { stringValue: connection.username },
    avatarUrl: { stringValue: connection.avatarUrl },
    scopes: { arrayValue: { values: connection.scopes.map((scope) => ({ stringValue: scope })) } },
    updatedAt: { stringValue: connection.updatedAt },
  };
  const response = await fetch(firestoreDocumentUrl(uid), {
    method: "PATCH",
    headers: { Authorization: `Bearer ${idToken}`, "Content-Type": "application/json" },
    body: JSON.stringify({ fields }),
  });
  if (!response.ok) {
    const detail = await response.text();
    console.error("[GitHub Connector] Firestore write failed:", response.status, detail.slice(0, 500));
    throw new Error("Could not save the encrypted GitHub connection. Firestore rules may need the connector access rule.");
  }
}

async function deleteConnection(uid: string, idToken: string): Promise<void> {
  const response = await fetch(firestoreDocumentUrl(uid), {
    method: "DELETE",
    headers: { Authorization: `Bearer ${idToken}` },
  });
  if (!response.ok && response.status !== 404) {
    throw new Error("Could not remove the saved GitHub connection.");
  }
}

async function githubRequest(token: string, endpoint: string, init: RequestInit = {}): Promise<any> {
  const response = await fetch(`${GITHUB_API}${endpoint}`, {
    ...init,
    headers: {
      Accept: "application/vnd.github+json",
      Authorization: `Bearer ${token}`,
      "X-GitHub-Api-Version": "2022-11-28",
      ...(init.headers || {}),
    },
  });
  if (!response.ok) {
    const data = await response.json().catch(() => ({})) as { message?: string };
    const status = response.status === 401 ? 401 : response.status === 403 ? 403 : response.status === 404 ? 404 : 502;
    const error = new Error(data.message || `GitHub API request failed (${response.status}).`) as Error & { status?: number };
    error.status = status;
    throw error;
  }
  if (response.status === 204) return null;
  return response.json();
}

function getIdToken(req: Request): string {
  const value = typeof req.body?.idToken === "string" ? req.body.idToken : "";
  if (!value || value.length > 8192) throw new Error("A valid Lurk sign-in token is required.");
  return value;
}

function safeError(res: Response, error: unknown): void {
  const err = error as Error & { status?: number };
  res.status(err.status || 400).json({ error: err.message || "GitHub connector request failed." });
}

export function createGitHubConnectorRouter(frontendUrl: string) {
  const router = express.Router();
  const callbackUrl = (process.env.GITHUB_REDIRECT_URI || "").trim();
  const clientId = (process.env.GITHUB_CLIENT_ID || "").trim();
  const clientSecret = (process.env.GITHUB_CLIENT_SECRET || "").trim();

  router.post("/github/start", async (req, res) => {
    try {
      if (!clientId || !clientSecret || !callbackUrl) {
        res.status(503).json({ error: "GitHub OAuth is not fully configured on the server." });
        return;
      }
      // Fail closed before sending users to GitHub if durable encrypted storage is unavailable.
      encryptionKey();
      const idToken = getIdToken(req);
      const { uid } = await verifyFirebaseIdToken(idToken);
      const state = crypto.randomBytes(32).toString("base64url");
      for (const [key, value] of pendingOAuth) {
        if (value.expiresAt < Date.now()) pendingOAuth.delete(key);
      }
      pendingOAuth.set(state, { uid, idToken, expiresAt: Date.now() + 10 * 60 * 1000 });
      const params = new URLSearchParams({
        client_id: clientId,
        redirect_uri: callbackUrl,
        scope: "repo read:user user:email",
        state,
        allow_signup: "true",
      });
      res.json({ authorizationUrl: `https://github.com/login/oauth/authorize?${params.toString()}` });
    } catch (error) {
      safeError(res, error);
    }
  });

  router.get("/github/callback", async (req, res) => {
    const state = typeof req.query.state === "string" ? req.query.state : "";
    const code = typeof req.query.code === "string" ? req.query.code : "";
    const pending = pendingOAuth.get(state);
    pendingOAuth.delete(state);
    if (!pending || pending.expiresAt < Date.now() || !code) {
      res.redirect(`${frontendUrl}/?connector=github&status=failed&reason=expired`);
      return;
    }
    try {
      const exchange = await fetch("https://github.com/login/oauth/access_token", {
        method: "POST",
        headers: { Accept: "application/json", "Content-Type": "application/json" },
        body: JSON.stringify({ client_id: clientId, client_secret: clientSecret, code, redirect_uri: callbackUrl, state }),
      });
      const tokenData = await exchange.json() as { access_token?: string; error?: string; error_description?: string; scope?: string };
      if (!exchange.ok || !tokenData.access_token) throw new Error(tokenData.error_description || tokenData.error || "GitHub authorization could not be completed.");
      const profile = await githubRequest(tokenData.access_token, "/user") as { login?: string; avatar_url?: string };
      if (!profile.login) throw new Error("GitHub did not return an account profile.");
      const connection: StoredGitHubConnection = {
        encryptedToken: encryptToken(tokenData.access_token),
        username: profile.login,
        avatarUrl: profile.avatar_url || "",
        scopes: (tokenData.scope || "").split(",").filter(Boolean),
        updatedAt: new Date().toISOString(),
      };
      await writeConnection(pending.uid, pending.idToken, connection);
      res.redirect(`${frontendUrl}/?connector=github&status=connected`);
    } catch (error) {
      console.error("[GitHub Connector] OAuth callback failed:", error);
      res.redirect(`${frontendUrl}/?connector=github&status=failed&reason=save`);
    }
  });

  router.post("/github/status", async (req, res) => {
    try {
      const idToken = getIdToken(req);
      const { uid } = await verifyFirebaseIdToken(idToken);
      const connection = await readConnection(uid, idToken);
      res.json({ connected: Boolean(connection?.encryptedToken), account: connection?.username || null, avatarUrl: connection?.avatarUrl || null, scopes: connection?.scopes || [] });
    } catch (error) { safeError(res, error); }
  });

  router.post("/github/disconnect", async (req, res) => {
    try {
      const idToken = getIdToken(req);
      const { uid } = await verifyFirebaseIdToken(idToken);
      await deleteConnection(uid, idToken);
      res.json({ disconnected: true });
    } catch (error) { safeError(res, error); }
  });

  router.post("/github/repos", async (req, res) => {
    try {
      const idToken = getIdToken(req);
      const { uid } = await verifyFirebaseIdToken(idToken);
      const connection = await readConnection(uid, idToken);
      if (!connection?.encryptedToken) { res.status(409).json({ error: "Connect GitHub before listing repositories." }); return; }
      const token = decryptToken(connection.encryptedToken);
      const repos = await githubRequest(token, "/user/repos?per_page=100&sort=updated&affiliation=owner,collaborator,organization_member");
      res.json({ repositories: repos.map((repo: any) => ({ id: repo.id, name: repo.name, fullName: repo.full_name, private: repo.private, defaultBranch: repo.default_branch, description: repo.description, htmlUrl: repo.html_url, updatedAt: repo.updated_at })) });
    } catch (error) { safeError(res, error); }
  });

  router.post("/github/repos/create", async (req, res) => {
    try {
      const idToken = getIdToken(req);
      const { uid } = await verifyFirebaseIdToken(idToken);
      const name = typeof req.body?.name === "string" ? req.body.name.trim() : "";
      const description = typeof req.body?.description === "string" ? req.body.description.trim().slice(0, 350) : "";
      const isPrivate = req.body?.private !== false;
      if (!/^[a-zA-Z0-9._-]{1,100}$/.test(name) || name === "." || name === "..") {
        res.status(400).json({ error: "Use a valid repository name (letters, numbers, dots, hyphens, or underscores)." });
        return;
      }
      const connection = await readConnection(uid, idToken);
      if (!connection?.encryptedToken) { res.status(409).json({ error: "Connect GitHub first." }); return; }
      const created = await githubRequest(decryptToken(connection.encryptedToken), "/user/repos", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, description, private: isPrivate, auto_init: true }),
      });
      res.status(201).json({ repository: { id: created.id, name: created.name, fullName: created.full_name, private: created.private, defaultBranch: created.default_branch, description: created.description, htmlUrl: created.html_url, updatedAt: created.updated_at } });
    } catch (error) { safeError(res, error); }
  });

  router.post("/github/file/read", async (req, res) => {
    try {
      const idToken = getIdToken(req);
      const { uid } = await verifyFirebaseIdToken(idToken);
      const owner = typeof req.body?.owner === "string" ? req.body.owner : "";
      const repo = typeof req.body?.repo === "string" ? req.body.repo : "";
      const filePath = typeof req.body?.path === "string" ? req.body.path : "";
      if (!/^[a-zA-Z0-9_.-]{1,100}$/.test(owner) || !/^[a-zA-Z0-9_.-]{1,100}$/.test(repo) || !filePath || filePath.length > 500 || filePath.split("/").some((part: string) => !part || part === "." || part === "..")) {
        res.status(400).json({ error: "Invalid repository or file path." }); return;
      }
      const connection = await readConnection(uid, idToken);
      if (!connection?.encryptedToken) { res.status(409).json({ error: "Connect GitHub first." }); return; }
      const file = await githubRequest(decryptToken(connection.encryptedToken), `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents/${filePath.split("/").map(encodeURIComponent).join("/")}`);
      if (file.type !== "file" || !file.content) { res.status(404).json({ error: "The requested path is not a file." }); return; }
      res.json({ path: file.path, sha: file.sha, encoding: file.encoding, content: Buffer.from(file.content.replace(/\n/g, ""), "base64").toString("utf8") });
    } catch (error) { safeError(res, error); }
  });

  router.post("/github/file/write", async (req, res) => {
    try {
      const idToken = getIdToken(req);
      const { uid } = await verifyFirebaseIdToken(idToken);
      const owner = typeof req.body?.owner === "string" ? req.body.owner : "";
      const repo = typeof req.body?.repo === "string" ? req.body.repo : "";
      const filePath = typeof req.body?.path === "string" ? req.body.path : "";
      const content = typeof req.body?.content === "string" ? req.body.content : "";
      const message = typeof req.body?.message === "string" ? req.body.message.trim().slice(0, 200) : "Update from Lurk";
      const sha = typeof req.body?.sha === "string" ? req.body.sha : "";
      if (!/^[a-zA-Z0-9_.-]{1,100}$/.test(owner) || !/^[a-zA-Z0-9_.-]{1,100}$/.test(repo) || !filePath || filePath.length > 500 || filePath.split("/").some((part: string) => !part || part === "." || part === "..") || Buffer.byteLength(content, "utf8") > 900000) {
        res.status(400).json({ error: "Invalid repository, file path, or file size." }); return;
      }
      const connection = await readConnection(uid, idToken);
      if (!connection?.encryptedToken) { res.status(409).json({ error: "Connect GitHub first." }); return; }
      const body: Record<string, string> = { message, content: Buffer.from(content, "utf8").toString("base64") };
      if (sha) body.sha = sha;
      const result = await githubRequest(decryptToken(connection.encryptedToken), `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents/${filePath.split("/").map(encodeURIComponent).join("/")}`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      res.json({ path: result.content?.path || filePath, sha: result.content?.sha || null, commit: result.commit?.html_url || null });
    } catch (error) { safeError(res, error); }
  });

  return router;
}
