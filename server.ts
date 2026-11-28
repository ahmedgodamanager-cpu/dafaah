import express, { Request, Response, NextFunction } from "express";
import path from "path";
import fs from "fs";
import crypto from "crypto";
import { createServer as createViteServer } from "vite";
import dotenv from "dotenv";
import { initializeApp, getApps, App as FirebaseAdminApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore, FieldValue, Firestore } from "firebase-admin/firestore";
import { SecretManagerServiceClient } from "@google-cloud/secret-manager";
import { GoogleGenAI } from "@google/genai";
import {
  validateBackupSnapshot,
  buildDryRunRestorePlan,
  NormalizedRestoreDocument,
} from "./src/utils/restoreBackup";
import {
  computeAssignedUserIds,
  areAssignedUserIdsEqual,
} from "./src/utils/assignedUsers";
import { resolveFirestoreDatabaseId } from "./src/utils/stagingConfig";
import bundledFirebaseAppletConfig from "./firebase-applet-config.json";

dotenv.config();

const app = express();
const PORT = 3000;

app.use(express.json({ limit: "25mb" }));
app.use(express.urlencoded({ extended: true, limit: "25mb" }));

// ───────────────────────────── Firebase Admin & Config ─────────────────────────────

interface AppletFirebaseConfig {
  projectId?: string;
  firestoreDatabaseId?: string;
}

function loadFirebaseAppletConfig(): AppletFirebaseConfig {
  const envDbOverride = (
    process.env.FIRESTORE_DATABASE_ID ||
    process.env.VITE_FIRESTORE_DATABASE_ID ||
    ""
  ).trim();

  // Primary source: static import of firebase-applet-config.json so server.ts always
  // targets the exact same projectId & firestoreDatabaseId as src/firebase.ts even if
  // process.cwd() differs in dev or bundled dist/server.cjs.
  const bundledProjectId =
    typeof bundledFirebaseAppletConfig?.projectId === "string"
      ? bundledFirebaseAppletConfig.projectId.trim()
      : "";
  const bundledDatabaseId =
    typeof bundledFirebaseAppletConfig?.firestoreDatabaseId === "string"
      ? bundledFirebaseAppletConfig.firestoreDatabaseId.trim()
      : "";

  if (bundledProjectId) {
    return {
      projectId: bundledProjectId,
      firestoreDatabaseId: resolveFirestoreDatabaseId(envDbOverride, bundledDatabaseId),
    };
  }

  try {
    const cfgPath = path.join(process.cwd(), "firebase-applet-config.json");
    if (fs.existsSync(cfgPath)) {
      const parsed = JSON.parse(fs.readFileSync(cfgPath, "utf8"));
      return {
        projectId: typeof parsed.projectId === "string" ? parsed.projectId.trim() : undefined,
        firestoreDatabaseId: resolveFirestoreDatabaseId(
          envDbOverride,
          parsed.firestoreDatabaseId
        ),
      };
    }
  } catch {
    // Fallback to environment variables
  }
  return {
    projectId: process.env.GOOGLE_CLOUD_PROJECT || process.env.GCLOUD_PROJECT,
    firestoreDatabaseId: resolveFirestoreDatabaseId(envDbOverride),
  };
}

const firebaseConfig = loadFirebaseAppletConfig();
let adminAppInstance: FirebaseAdminApp | null = null;
let adminDbInstance: Firestore | null = null;

function getAdminApp(): FirebaseAdminApp {
  if (adminAppInstance) return adminAppInstance;
  const existing = getApps();
  if (existing.length > 0) {
    adminAppInstance = existing[0];
    return adminAppInstance;
  }
  adminAppInstance = initializeApp(
    firebaseConfig.projectId ? { projectId: firebaseConfig.projectId } : undefined
  );
  return adminAppInstance;
}

function getAdminDb(): Firestore {
  if (adminDbInstance) return adminDbInstance;
  const firebaseApp = getAdminApp();
  const databaseId = firebaseConfig.firestoreDatabaseId;
  adminDbInstance = databaseId && databaseId !== "(default)"
    ? getFirestore(firebaseApp, databaseId)
    : getFirestore(firebaseApp);
  return adminDbInstance;
}

// ───────────────────────────── Encryption (AES-256-GCM + Secret Manager) ─────────────────────────────

const ENCRYPTED_PREFIX = "enc:v1:";
const UNCHANGED_PASSWORD_SENTINEL = "__UNCHANGED_ENCRYPTED_VALUE__";
const IV_BYTES = 12;
const AUTH_TAG_BYTES = 16;

class EncryptionNotConfiguredError extends Error {
  constructor(message = "encryption_not_configured") {
    super(message);
    this.name = "EncryptionNotConfiguredError";
  }
}

let cachedEncryptionKey: Buffer | null = null;
let secretManagerClient: SecretManagerServiceClient | null = null;

function isEncryptedValue(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.startsWith(ENCRYPTED_PREFIX) &&
    value.slice(ENCRYPTED_PREFIX.length).trim().length >= 24
  );
}

function parseKeyMaterial(raw: Uint8Array | Buffer): Buffer {
  const buf = Buffer.isBuffer(raw) ? raw : Buffer.from(raw);
  if (buf.length === 32) return buf;
  const text = buf.toString("utf8").trim();
  if (/^[0-9a-fA-F]{64}$/.test(text)) {
    return Buffer.from(text, "hex");
  }
  const b64 = Buffer.from(text, "base64");
  if (b64.length === 32) return b64;
  throw new EncryptionNotConfiguredError("Invalid AES-256 key length in Secret Manager");
}

function buildSecretResourceName(secretEnvValue: string): string {
  const trimmed = secretEnvValue.trim();
  if (trimmed.startsWith("projects/")) {
    return trimmed.includes("/versions/") ? trimmed : `${trimmed}/versions/latest`;
  }
  const projectId =
    process.env.GOOGLE_CLOUD_PROJECT ||
    process.env.GCLOUD_PROJECT ||
    firebaseConfig.projectId;
  if (!projectId) {
    throw new EncryptionNotConfiguredError("Project ID unavailable for Secret Manager");
  }
  return `projects/${projectId}/secrets/${trimmed}/versions/latest`;
}

/**
 * Fetches the AES-256-GCM key from Google Cloud Secret Manager using ONLY
 * `process.env.CREDENTIALS_KEY_SECRET_NAME`. Fails closed if unset or unreachable.
 */
async function getEncryptionKey(): Promise<Buffer> {
  const secretNameEnv = process.env.CREDENTIALS_KEY_SECRET_NAME?.trim();
  if (!secretNameEnv) {
    throw new EncryptionNotConfiguredError();
  }
  if (cachedEncryptionKey) return cachedEncryptionKey;

  try {
    if (!secretManagerClient) {
      secretManagerClient = new SecretManagerServiceClient();
    }
    const resourceName = buildSecretResourceName(secretNameEnv);
    const [version] = await secretManagerClient.accessSecretVersion({ name: resourceName });
    const payload = version?.payload?.data;
    if (!payload) {
      throw new EncryptionNotConfiguredError("Empty secret payload");
    }
    const rawBytes = typeof payload === "string" ? Buffer.from(payload, "utf8") : payload;
    cachedEncryptionKey = parseKeyMaterial(rawBytes);
    return cachedEncryptionKey;
  } catch (err) {
    if (err instanceof EncryptionNotConfiguredError) throw err;
    throw new EncryptionNotConfiguredError("Secret Manager unreachable");
  }
}

function encryptWithKey(plaintext: string, key: Buffer): string {
  const iv = crypto.randomBytes(IV_BYTES);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const authTag = cipher.getAuthTag();
  // Layout: IV (12 bytes) || ciphertext || authTag (16 bytes)
  const combined = Buffer.concat([iv, encrypted, authTag]);
  return `${ENCRYPTED_PREFIX}${combined.toString("base64")}`;
}

function decryptWithKey(encoded: string, key: Buffer): string {
  if (!isEncryptedValue(encoded)) {
    throw new Error("Value is not encrypted with enc:v1:");
  }
  const combined = Buffer.from(encoded.slice(ENCRYPTED_PREFIX.length), "base64");
  if (combined.length < IV_BYTES + AUTH_TAG_BYTES) {
    throw new Error("Malformed encrypted payload");
  }
  const iv = combined.subarray(0, IV_BYTES);
  const authTag = combined.subarray(combined.length - AUTH_TAG_BYTES);
  const ciphertext = combined.subarray(IV_BYTES, combined.length - AUTH_TAG_BYTES);
  const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(authTag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("utf8");
}

// ───────────────────────────── Roles & Department RBAC ─────────────────────────────

type CanonicalRole = "admin" | "account_manager" | "department_head" | "employee" | "client_portal" | "pending";
type CredentialDepartment = "أكونت مانجمنت" | "سيو" | "ميديا باينج" | "سوشيال ميديا" | "عام";

const ACTIVE_STAFF_ROLES: CanonicalRole[] = ["admin", "account_manager", "department_head", "employee"];

function mapLegacyRole(rawRole: unknown): CanonicalRole {
  const normalized = String(rawRole || "").trim().toLowerCase();
  switch (normalized) {
    case "admin":
      return "admin";
    case "account_manager_head":
    case "manager":
    case "department_head":
      return "department_head";
    case "account_manager":
      return "account_manager";
    case "member":
    case "user":
    case "employee":
      return "employee";
    case "client_portal":
      return "client_portal";
    case "pending":
    default:
      return "pending";
  }
}

function normalizeDepartment(raw?: unknown): CredentialDepartment {
  const s = String(raw || "").trim().toLowerCase();
  if (!s) return "عام";
  if (s.includes("أكونت") || s.includes("اكونت") || s.includes("account")) return "أكونت مانجمنت";
  if (s.includes("سيو") || s.includes("seo")) return "سيو";
  if (s.includes("سوشيال") || s.includes("social")) return "سوشيال ميديا";
  if (s.includes("ميديا") || s.includes("media")) return "ميديا باينج";
  return "عام";
}

function resolveUserDepartments(role: CanonicalRole, rawDepts: unknown): CredentialDepartment[] {
  const explicit = Array.isArray(rawDepts)
    ? rawDepts.filter((d): d is string => typeof d === "string" && d.trim().length > 0).map(normalizeDepartment)
    : [];
  if (role === "account_manager" && !explicit.includes("أكونت مانجمنت")) {
    return [...explicit, "أكونت مانجمنت"];
  }
  return Array.from(new Set(explicit));
}

function canAccessDepartment(
  role: CanonicalRole,
  userDepartments: CredentialDepartment[],
  responsibleDepartment?: unknown
): boolean {
  if (role === "admin") return true;
  if (!ACTIVE_STAFF_ROLES.includes(role)) return false;
  return userDepartments.includes(normalizeDepartment(responsibleDepartment));
}

/**
 * Strict server-side authorization for client Social Media accounts & passwords (`social.*`):
 * - `admin` and `account_manager`: allowed.
 * - `employee` / `department_head`: MUST belong to Social Media (`سوشيال ميديا`) — SEO (`سيو`)
 *   and Media Buying (`ميديا باينج`) employees are ALWAYS denied, even if an entry was mis-tagged
 *   with another department or `عام`.
 * - If `client.departmentAssignments.social_media` explicitly names an employee UID, an `employee`
 *   actor must match that UID.
 */
function canAccessSocialAccountCredential(
  actor: AuthenticatedActor,
  clientData: Record<string, any>
): boolean {
  if (actor.role === "admin" || actor.role === "account_manager") return true;
  if (!ACTIVE_STAFF_ROLES.includes(actor.role)) return false;

  const assignments = clientData?.departmentAssignments;
  const assignedSocialUid =
    assignments && typeof assignments === "object" && typeof assignments.social_media === "string"
      ? assignments.social_media.trim()
      : "";

  if (actor.role === "employee" && assignedSocialUid) {
    return assignedSocialUid === actor.uid;
  }

  return actor.departments.includes("سوشيال ميديا");
}

interface AuthenticatedActor {
  uid: string;
  email: string;
  role: CanonicalRole;
  roleSource: "claim" | "firestore";
  departments: CredentialDepartment[];
}

interface AuthenticatedRequest extends Request {
  actor?: AuthenticatedActor;
}

const SUSPENDED_STRINGS = [
  "pending",
  "suspended",
  "disabled",
  "inactive",
  "stopped",
  "blocked",
  "توقف",
  "إيقاف",
  "معطل",
  "موقوف",
];

function isDocSuspended(userDoc: Record<string, any> | undefined): boolean {
  if (!userDoc) return false;
  const rawRole = String(userDoc.role || "").trim().toLowerCase();
  const status = String(userDoc.status || "").trim().toLowerCase();
  const userStatus = String(userDoc.userStatus || "").trim().toLowerCase();
  const accountStatus = String(userDoc.accountStatus || "").trim().toLowerCase();
  if (
    SUSPENDED_STRINGS.includes(rawRole) ||
    SUSPENDED_STRINGS.includes(status) ||
    SUSPENDED_STRINGS.includes(userStatus) ||
    SUSPENDED_STRINGS.includes(accountStatus)
  ) {
    return true;
  }
  return (
    userDoc.isSuspended === true ||
    userDoc.disabled === true ||
    userDoc.isActive === false ||
    userDoc.active === false
  );
}

/**
 * Verifies the caller's Firebase ID token, checks that encryption is configured
 * (fail-closed 503 if not), and resolves role (Custom Claim first, users/{uid} fallback).
 */
async function authenticateStaffAndRequireKey(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  const authHeader = req.headers.authorization || "";
  if (!authHeader.startsWith("Bearer ")) {
    res.status(401).json({ error: "unauthorized" });
    return;
  }
  const idToken = authHeader.slice("Bearer ".length).trim();
  if (!idToken) {
    res.status(401).json({ error: "unauthorized" });
    return;
  }

  let decoded: any;
  try {
    decoded = await getAuth(getAdminApp()).verifyIdToken(idToken);
  } catch {
    res.status(401).json({ error: "invalid_token" });
    return;
  }

  // Fail closed immediately if encryption key env var is not configured
  if (!process.env.CREDENTIALS_KEY_SECRET_NAME?.trim()) {
    res.status(503).json({ error: "encryption_not_configured" });
    return;
  }

  // Read users/{uid} for fallback role, suspension status, and departments
  let userDocData: Record<string, any> | undefined;
  try {
    const snap = await getAdminDb().collection("users").doc(decoded.uid).get();
    userDocData = snap.exists ? snap.data() : undefined;
  } catch {
    // If Admin Firestore is unreachable while Secret Manager might also be unreachable, fail closed
    res.status(503).json({ error: "encryption_not_configured" });
    return;
  }

  if (isDocSuspended(userDocData)) {
    res.status(403).json({ error: "account_suspended" });
    return;
  }

  const claimRoleRaw = typeof decoded.role === "string" ? decoded.role.trim() : "";
  const role: CanonicalRole = claimRoleRaw
    ? mapLegacyRole(claimRoleRaw)
    : mapLegacyRole(userDocData?.role);
  const roleSource: "claim" | "firestore" = claimRoleRaw ? "claim" : "firestore";

  if (!ACTIVE_STAFF_ROLES.includes(role)) {
    res.status(403).json({ error: "forbidden_role" });
    return;
  }

  req.actor = {
    uid: decoded.uid,
    email: decoded.email || userDocData?.email || "",
    role,
    roleSource,
    departments: resolveUserDepartments(role, userDocData?.departments),
  };

  next();
}

async function writeServerAuditLog(params: {
  actor: AuthenticatedActor;
  action:
    | "credential_view"
    | "credential_copy"
    | "credential_edit"
    | "credential_reveal"
    | "credential_delete"
    | "client_delete"
    | "client_restore"
    | "export"
    | "backfill_assigned_users";
  clientId: string;
  clientName: string;
  field?: string;
  department?: string;
}): Promise<void> {
  await getAdminDb().collection("auditLogs").add({
    actorUid: params.actor.uid,
    actorEmail: params.actor.email,
    actorRole: params.actor.role,
    action: params.action,
    clientId: params.clientId,
    clientName: params.clientName || "",
    field: params.field || "",
    department: params.department || "",
    at: FieldValue.serverTimestamp(),
  });
}

// ───────────────────────────── Field Locator & Merge Helpers ─────────────────────────────

interface LocatedField {
  value: string;
  department: CredentialDepartment;
  isDeleted: boolean;
}

function locateCredentialField(credentials: Record<string, any>, field: string): LocatedField | null {
  if (!credentials || typeof credentials !== "object") return null;

  if (field === "gmail.password") {
    return {
      value: typeof credentials.gmailPassword === "string" ? credentials.gmailPassword : "",
      department: normalizeDepartment(credentials.gmailDepartment || "أكونت مانجمنت"),
      isDeleted: credentials.gmailIsDeleted === true,
    };
  }

  const sallaMainMatch = /^salla\.([^.]+)\.mainPassword$/.exec(field);
  if (sallaMainMatch) {
    const storeId = sallaMainMatch[1];
    const store = (credentials.sallaAccounts || []).find((s: any) => s?.id === storeId);
    if (!store) return null;
    return {
      value: typeof store.mainPassword === "string" ? store.mainPassword : "",
      department: normalizeDepartment(store.department || "أكونت مانجمنت"),
      isDeleted: store.isDeleted === true,
    };
  }

  const sallaApiTokenMatch = /^salla\.([^.]+)\.apiToken$/.exec(field);
  if (sallaApiTokenMatch) {
    const storeId = sallaApiTokenMatch[1];
    const store = (credentials.sallaAccounts || []).find((s: any) => s?.id === storeId);
    if (!store) return null;
    return {
      value: typeof store.apiToken === "string" ? store.apiToken : "",
      department: normalizeDepartment(store.department || "أكونت مانجمنت"),
      isDeleted: store.isDeleted === true,
    };
  }

  const sallaAccessMatch = /^salla\.([^.]+)\.access\.([^.]+)\.password$/.exec(field);
  if (sallaAccessMatch) {
    const [, storeId, accessId] = sallaAccessMatch;
    const store = (credentials.sallaAccounts || []).find((s: any) => s?.id === storeId);
    const acc = (store?.accessEmails || []).find((a: any) => a?.id === accessId);
    if (!acc) return null;
    return {
      value: typeof acc.password === "string" ? acc.password : "",
      department: normalizeDepartment(acc.department || "ميديا باينج"),
      isDeleted: store?.isDeleted === true || acc.isDeleted === true,
    };
  }

  const socialMatch = /^social\.([^.]+)\.password$/.exec(field);
  if (socialMatch) {
    const id = socialMatch[1];
    const acc = (credentials.socialAccounts || []).find((a: any) => a?.id === id);
    if (!acc) return null;
    return {
      value: typeof acc.password === "string" ? acc.password : "",
      department: normalizeDepartment(acc.department || "سوشيال ميديا"),
      isDeleted: acc.isDeleted === true,
    };
  }

  const adsMatch = /^ads\.([^.]+)\.password$/.exec(field);
  if (adsMatch) {
    const id = adsMatch[1];
    const acc = (credentials.adAccessAccounts || []).find((a: any) => a?.id === id);
    if (!acc) return null;
    return {
      value: typeof acc.password === "string" ? acc.password : "",
      department: normalizeDepartment(acc.department || "ميديا باينج"),
      isDeleted: acc.isDeleted === true,
    };
  }

  const wpMatch = /^wordpress\.([^.]+)\.password$/.exec(field);
  if (wpMatch) {
    const id = wpMatch[1];
    const site = (credentials.wordpressSites || []).find((w: any) => w?.id === id);
    if (!site) return null;
    return {
      value: typeof site.password === "string" ? site.password : "",
      department: normalizeDepartment(site.department || "سيو"),
      isDeleted: site.isDeleted === true,
    };
  }

  return null;
}

function processPasswordField(params: {
  incoming: unknown;
  existing: unknown;
  existingLastChangedAt: unknown;
  key: Buffer;
  nowIso: string;
}): { password: string; lastChangedAt: string | null } {
  const existingStr = typeof params.existing === "string" ? params.existing : "";
  const existingChanged =
    typeof params.existingLastChangedAt === "string" && params.existingLastChangedAt.trim()
      ? params.existingLastChangedAt
      : null;

  if (params.incoming === UNCHANGED_PASSWORD_SENTINEL) {
    return { password: existingStr, lastChangedAt: existingChanged };
  }

  const incomingStr = typeof params.incoming === "string" ? params.incoming.trim() : "";
  if (!incomingStr) {
    return { password: "", lastChangedAt: existingChanged };
  }

  // Already encrypted ciphertext (preserve as-is, never double-encrypt)
  if (isEncryptedValue(incomingStr)) {
    return {
      password: incomingStr,
      lastChangedAt: incomingStr === existingStr ? existingChanged : params.nowIso,
    };
  }

  // New or edited plaintext -> encrypt with AES-256-GCM and record lastChangedAt
  return {
    password: encryptWithKey(incomingStr, params.key),
    lastChangedAt: params.nowIso,
  };
}

function cleanOptionalExpiry(val: unknown): string | null {
  if (typeof val !== "string" || !val.trim()) return null;
  return val.trim();
}

// ───────────────────────────── API Routes ─────────────────────────────

function getConfiguredGeminiApiKey(): string | null {
  const raw = (process.env.GEMINI_API_KEY || "").trim();
  if (!raw || raw === "MY_GEMINI_API_KEY" || raw.startsWith("YOUR_")) {
    return null;
  }
  return raw;
}

app.get("/api/health", (_req, res) => {
  const dbId = (firebaseConfig.firestoreDatabaseId || "").trim().toLowerCase();
  const isStaging = dbId === "staging" || dbId.startsWith("staging-");
  res.json({
    status: "ok",
    environment: isStaging ? "staging" : "production",
    geminiConfigured: Boolean(getConfiguredGeminiApiKey()),
  });
});

/**
 * POST /api/credentials/reveal
 * Body: { clientId: string, field: string }
 * Verifies token, role, and responsible department, logs `credential_reveal`,
 * and decrypts ONLY the requested field with AES-256-GCM.
 */
app.post(
  "/api/credentials/reveal",
  authenticateStaffAndRequireKey,
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const actor = req.actor!;
      const clientId = typeof req.body?.clientId === "string" ? req.body.clientId.trim() : "";
      const field = typeof req.body?.field === "string" ? req.body.field.trim() : "";

      if (!clientId || !field) {
        res.status(400).json({ error: "missing_parameters" });
        return;
      }

      // Fetch key BEFORE reading/revealing anything so missing/unreachable Secret Manager fails closed
      const key = await getEncryptionKey();

      const clientSnap = await getAdminDb().collection("clients").doc(clientId).get();
      if (!clientSnap.exists) {
        res.status(404).json({ error: "client_not_found" });
        return;
      }

      const clientData = clientSnap.data() || {};
      if (clientData.isDeleted === true && actor.role !== "admin") {
        res.status(404).json({ error: "client_not_found" });
        return;
      }

      const located = locateCredentialField(clientData.credentials || {}, field);
      if (!located) {
        res.status(404).json({ error: "field_not_found" });
        return;
      }

      if (located.isDeleted && actor.role !== "admin") {
        res.status(404).json({ error: "field_not_found" });
        return;
      }

      if (field.startsWith("social.")) {
        if (!canAccessSocialAccountCredential(actor, clientData)) {
          res.status(403).json({ error: "forbidden_department" });
          return;
        }
      } else if (!canAccessDepartment(actor.role, actor.departments, located.department)) {
        res.status(403).json({ error: "forbidden_department" });
        return;
      }

      if (!located.value) {
        res.json({ value: "" });
        return;
      }

      // Legacy plaintext values are NOT revealed via this endpoint until migrated
      if (!isEncryptedValue(located.value)) {
        res.status(409).json({ error: "unencrypted_migration_pending" });
        return;
      }

      const plaintext = decryptWithKey(located.value, key);

      await writeServerAuditLog({
        actor,
        action: "credential_reveal",
        clientId,
        clientName: String(clientData.clientName || ""),
        field,
        department: located.department,
      });

      // Never log `plaintext`!
      res.json({ value: plaintext });
    } catch (err) {
      if (err instanceof EncryptionNotConfiguredError) {
        res.status(503).json({ error: "encryption_not_configured" });
        return;
      }
      console.error("Error in POST /api/credentials/reveal:", (err as Error)?.message || "unknown");
      res.status(500).json({ error: "reveal_failed" });
    }
  }
);

/**
 * POST /api/credentials/encrypt
 * Body: { clientId: string, credentials: ClientCredentials }
 * Encrypts password fields with AES-256-GCM using Secret Manager key, enforces
 * department permissions & Admin-only credential soft-delete, persists ciphertext
 * directly to Firestore via Admin SDK, and logs audit entries.
 */
app.post(
  "/api/credentials/encrypt",
  authenticateStaffAndRequireKey,
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const actor = req.actor!;
      const clientId = typeof req.body?.clientId === "string" ? req.body.clientId.trim() : "";
      const incoming = req.body?.credentials;

      if (!clientId || !incoming || typeof incoming !== "object") {
        res.status(400).json({ error: "missing_parameters" });
        return;
      }

      // Fail closed before touching Firestore if key cannot be loaded
      const key = await getEncryptionKey();

      const clientRef = getAdminDb().collection("clients").doc(clientId);
      const clientSnap = await clientRef.get();
      if (!clientSnap.exists) {
        res.status(404).json({ error: "client_not_found" });
        return;
      }

      const clientData = clientSnap.data() || {};
      if (clientData.isDeleted === true && actor.role !== "admin") {
        res.status(404).json({ error: "client_not_found" });
        return;
      }

      const existing: Record<string, any> = clientData.credentials || {};
      const nowIso = new Date().toISOString();
      const deletedFields: Array<{ field: string; department: string }> = [];
      const editedDepartments = new Set<string>();

      const isAdmin = actor.role === "admin";

      // 1. Gmail section
      const existingGmailDept = normalizeDepartment(existing.gmailDepartment || "أكونت مانجمنت");
      const canEditGmail = canAccessDepartment(actor.role, actor.departments, existingGmailDept);
      let nextGmailEmail = existing.gmailEmail || "";
      let nextGmailPassword = existing.gmailPassword || "";
      let nextGmailRecovery = existing.gmailRecovery || "";
      let nextGmailDept: CredentialDepartment = existingGmailDept;
      let nextGmailLastChangedAt: string | null = existing.gmailLastChangedAt ?? null;
      let nextGmailExpiresAt: string | null = existing.gmailExpiresAt ?? null;
      let nextGmailIsDeleted = existing.gmailIsDeleted === true;
      let nextGmailDeletedAt: string | undefined = existing.gmailDeletedAt;
      let nextGmailDeletedBy: string | undefined = existing.gmailDeletedBy;

      if (canEditGmail) {
        if (incoming.gmailIsDeleted === true && !existing.gmailIsDeleted) {
          if (!isAdmin) {
            res.status(403).json({ error: "admin_only_delete" });
            return;
          }
          nextGmailIsDeleted = true;
          nextGmailDeletedAt = nowIso;
          nextGmailDeletedBy = actor.uid;
          deletedFields.push({ field: "gmail", department: existingGmailDept });
        } else if (incoming.gmailIsDeleted === false && existing.gmailIsDeleted && isAdmin) {
          nextGmailIsDeleted = false;
          nextGmailDeletedAt = undefined;
          nextGmailDeletedBy = undefined;
        }

        nextGmailEmail = typeof incoming.gmailEmail === "string" ? incoming.gmailEmail.trim() : "";
        nextGmailRecovery = typeof incoming.gmailRecovery === "string" ? incoming.gmailRecovery.trim() : "";
        nextGmailDept = normalizeDepartment(incoming.gmailDepartment || existingGmailDept);
        nextGmailExpiresAt = cleanOptionalExpiry(incoming.gmailExpiresAt);

        const processed = processPasswordField({
          incoming: incoming.gmailPassword,
          existing: existing.gmailPassword,
          existingLastChangedAt: existing.gmailLastChangedAt,
          key,
          nowIso,
        });
        nextGmailPassword = processed.password;
        nextGmailLastChangedAt = processed.lastChangedAt;
        editedDepartments.add(nextGmailDept);
      }

      // Helper for merging array-based credential collections with department isolation & Admin-only soft-delete
      const mergeEntries = <T extends Record<string, any>>(
        existingList: T[],
        incomingList: any[],
        defaultDept: CredentialDepartment,
        fieldPrefix: string,
        passwordKey: string
      ): T[] => {
        const safeExisting = Array.isArray(existingList) ? existingList : [];
        const safeIncoming = Array.isArray(incomingList) ? incomingList : [];
        const existingById = new Map<string, T>();
        safeExisting.forEach((item) => {
          if (item?.id) existingById.set(item.id, item);
        });

        const incomingIds = new Set<string>();
        const result: T[] = [];

        // Check if any existing item was dropped by the caller
        for (const item of safeExisting) {
          const itemDept = normalizeDepartment(item.department || defaultDept);
          const canAccess = canAccessDepartment(actor.role, actor.departments, itemDept);
          const foundInIncoming = safeIncoming.find((x: any) => x?.id === item.id);

          if (!canAccess) {
            // Preserve entries outside caller's departments untouched
            result.push(item);
            if (item.id) incomingIds.add(item.id);
            continue;
          }

          if (!foundInIncoming) {
            if (!isAdmin) {
              throw new Error("ADMIN_ONLY_DELETE");
            }
            // Admin removal becomes a soft-delete tombstone instead of hard removal
            if (!item.isDeleted) {
              deletedFields.push({ field: `${fieldPrefix}.${item.id}`, department: itemDept });
            }
            result.push({
              ...item,
              isDeleted: true,
              deletedAt: item.deletedAt || nowIso,
              deletedBy: item.deletedBy || actor.uid,
            });
            if (item.id) incomingIds.add(item.id);
          }
        }

        for (const rawItem of safeIncoming) {
          if (!rawItem || typeof rawItem !== "object" || !rawItem.id) continue;
          if (incomingIds.has(rawItem.id)) continue;

          const prev = existingById.get(rawItem.id);
          const targetDept = normalizeDepartment(rawItem.department || prev?.department || defaultDept);

          if (!canAccessDepartment(actor.role, actor.departments, targetDept)) {
            if (prev) {
              result.push(prev);
            }
            continue;
          }

          if (rawItem.isDeleted === true && !prev?.isDeleted) {
            if (!isAdmin) {
              throw new Error("ADMIN_ONLY_DELETE");
            }
            deletedFields.push({ field: `${fieldPrefix}.${rawItem.id}`, department: targetDept });
          }

          const processedPass = processPasswordField({
            incoming: rawItem[passwordKey],
            existing: prev?.[passwordKey],
            existingLastChangedAt: prev?.lastChangedAt,
            key,
            nowIso,
          });

          const merged: Record<string, any> = {
            ...prev,
            ...rawItem,
            department: targetDept,
            [passwordKey]: processedPass.password,
            lastChangedAt: processedPass.lastChangedAt,
            expiresAt: cleanOptionalExpiry(rawItem.expiresAt),
          };

          if (rawItem.isDeleted === true) {
            merged.isDeleted = true;
            merged.deletedAt = prev?.deletedAt || nowIso;
            merged.deletedBy = prev?.deletedBy || actor.uid;
          } else if (rawItem.isDeleted === false && prev?.isDeleted && isAdmin) {
            merged.isDeleted = false;
            delete merged.deletedAt;
            delete merged.deletedBy;
          }

          editedDepartments.add(targetDept);
          result.push(merged as T);
          incomingIds.add(rawItem.id);
        }

        return result;
      };

      // 2. Social, Ads, WordPress
      let nextSocial: any[];
      let nextAds: any[];
      let nextWordpress: any[];
      let nextSalla: any[];

      try {
        nextSocial = canAccessSocialAccountCredential(actor, clientData)
          ? mergeEntries(
              existing.socialAccounts || [],
              incoming.socialAccounts || [],
              "سوشيال ميديا",
              "social",
              "password"
            )
          : (Array.isArray(existing.socialAccounts) ? existing.socialAccounts : []);
        nextAds = mergeEntries(
          existing.adAccessAccounts || [],
          incoming.adAccessAccounts || [],
          "ميديا باينج",
          "ads",
          "password"
        );
        nextWordpress = mergeEntries(
          existing.wordpressSites || [],
          incoming.wordpressSites || [],
          "سيو",
          "wordpress",
          "password"
        );

        // 3. Salla stores + nested accessEmails
        const existingStores: any[] = Array.isArray(existing.sallaAccounts) ? existing.sallaAccounts : [];
        const incomingStores: any[] = Array.isArray(incoming.sallaAccounts) ? incoming.sallaAccounts : [];
        const existingStoreMap = new Map<string, any>(existingStores.filter((s) => s?.id).map((s) => [s.id, s]));
        const processedStoreIds = new Set<string>();
        nextSalla = [];

        for (const prevStore of existingStores) {
          const storeDept = normalizeDepartment(prevStore.department || "أكونت مانجمنت");
          const canAccessStore = canAccessDepartment(actor.role, actor.departments, storeDept);
          const found = incomingStores.find((s: any) => s?.id === prevStore.id);
          if (!found) {
            if (!canAccessStore) {
              nextSalla.push(prevStore);
              processedStoreIds.add(prevStore.id);
              continue;
            }
            if (!isAdmin) {
              throw new Error("ADMIN_ONLY_DELETE");
            }
            if (!prevStore.isDeleted) {
              deletedFields.push({ field: `salla.${prevStore.id}`, department: storeDept });
            }
            nextSalla.push({
              ...prevStore,
              isDeleted: true,
              deletedAt: prevStore.deletedAt || nowIso,
              deletedBy: prevStore.deletedBy || actor.uid,
            });
            processedStoreIds.add(prevStore.id);
          }
        }

        for (const rawStore of incomingStores) {
          if (!rawStore || typeof rawStore !== "object" || !rawStore.id) continue;
          if (processedStoreIds.has(rawStore.id)) continue;

          const prevStore = existingStoreMap.get(rawStore.id);
          const storeDept = normalizeDepartment(rawStore.department || prevStore?.department || "أكونت مانجمنت");
          const canEditMain = canAccessDepartment(actor.role, actor.departments, storeDept);

          const mergedAccessEmails = mergeEntries(
            prevStore?.accessEmails || [],
            rawStore.accessEmails || [],
            "ميديا باينج",
            `salla.${rawStore.id}.access`,
            "password"
          );

          if (!canEditMain && prevStore) {
            nextSalla.push({
              ...prevStore,
              accessEmails: mergedAccessEmails,
            });
            processedStoreIds.add(rawStore.id);
            continue;
          }

          if (!canEditMain && !prevStore) {
            continue;
          }

          if (rawStore.isDeleted === true && !prevStore?.isDeleted) {
            if (!isAdmin) {
              throw new Error("ADMIN_ONLY_DELETE");
            }
            deletedFields.push({ field: `salla.${rawStore.id}`, department: storeDept });
          }

          const processedMainPass = processPasswordField({
            incoming: rawStore.mainPassword,
            existing: prevStore?.mainPassword,
            existingLastChangedAt: prevStore?.lastChangedAt,
            key,
            nowIso,
          });

          const processedApiToken = processPasswordField({
            incoming: rawStore.apiToken,
            existing: prevStore?.apiToken,
            existingLastChangedAt: prevStore?.apiTokenLastChangedAt,
            key,
            nowIso,
          });

          const authMethod =
            rawStore.authMethod === "api_token"
              ? "api_token"
              : rawStore.authMethod === "password"
                ? "password"
                : prevStore?.authMethod === "api_token"
                  ? "api_token"
                  : "password";

          const mergedStore: Record<string, any> = {
            ...prevStore,
            ...rawStore,
            authMethod,
            department: storeDept,
            mainPassword: processedMainPass.password,
            lastChangedAt: processedMainPass.lastChangedAt,
            expiresAt: cleanOptionalExpiry(rawStore.expiresAt),
            apiToken: processedApiToken.password,
            apiTokenLastChangedAt: processedApiToken.lastChangedAt,
            apiTokenExpiresAt: cleanOptionalExpiry(rawStore.apiTokenExpiresAt),
            accessEmails: mergedAccessEmails,
          };

          if (rawStore.isDeleted === true) {
            mergedStore.isDeleted = true;
            mergedStore.deletedAt = prevStore?.deletedAt || nowIso;
            mergedStore.deletedBy = prevStore?.deletedBy || actor.uid;
          } else if (rawStore.isDeleted === false && prevStore?.isDeleted && isAdmin) {
            mergedStore.isDeleted = false;
            delete mergedStore.deletedAt;
            delete mergedStore.deletedBy;
          }

          editedDepartments.add(storeDept);
          nextSalla.push(mergedStore);
          processedStoreIds.add(rawStore.id);
        }
      } catch (mergeErr: any) {
        if (mergeErr?.message === "ADMIN_ONLY_DELETE") {
          res.status(403).json({ error: "admin_only_delete" });
          return;
        }
        throw mergeErr;
      }

      const finalCredentials: Record<string, any> = {
        gmailEmail: nextGmailEmail,
        gmailPassword: nextGmailPassword,
        gmailRecovery: nextGmailRecovery,
        gmailDepartment: nextGmailDept,
        gmailLastChangedAt: nextGmailLastChangedAt,
        gmailExpiresAt: nextGmailExpiresAt,
        ...(existing.gmailMigratedAt ? { gmailMigratedAt: existing.gmailMigratedAt } : {}),
        ...(nextGmailIsDeleted
          ? {
              gmailIsDeleted: true,
              gmailDeletedAt: nextGmailDeletedAt || nowIso,
              gmailDeletedBy: nextGmailDeletedBy || actor.uid,
            }
          : { gmailIsDeleted: false }),
        socialAccounts: nextSocial,
        adAccessAccounts: nextAds,
        wordpressSites: nextWordpress,
        sallaAccounts: nextSalla,
        notes: typeof incoming.notes === "string" ? incoming.notes.trim() : existing.notes || "",
      };

      await clientRef.update({
        credentials: finalCredentials,
        gmailEmail: nextGmailEmail,
        lastUpdated: nowIso,
      });

      const clientName = String(clientData.clientName || "");
      // Note: client logs `credential_edit` after a successful save per Phase 1 audit spec.
      // Server records `credential_delete` whenever an Admin soft-deletes a credential entry.
      for (const del of deletedFields) {
        await writeServerAuditLog({
          actor,
          action: "credential_delete",
          clientId,
          clientName,
          field: del.field,
          department: del.department,
        });
      }

      res.json({ credentials: finalCredentials });
    } catch (err) {
      if (err instanceof EncryptionNotConfiguredError) {
        res.status(503).json({ error: "encryption_not_configured" });
        return;
      }
      console.error("Error in POST /api/credentials/encrypt:", (err as Error)?.message || "unknown");
      res.status(500).json({ error: "encrypt_failed" });
    }
  }
);

/**
 * POST /api/admin/migrate-credentials
 * Body: { dryRun?: boolean } (defaults to true)
 * Admin-only helper to audit and encrypt legacy plaintext passwords in place without
 * rotating values or leaking plaintext. Never called automatically.
 */
app.post(
  "/api/admin/migrate-credentials",
  authenticateStaffAndRequireKey,
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const actor = req.actor!;
      if (actor.role !== "admin") {
        res.status(403).json({ error: "admin_only" });
        return;
      }

      const dryRun = req.body?.dryRun !== false;

      // Fail closed if encryption key is not configured or unreachable
      const key = await getEncryptionKey();

      const snap = await getAdminDb().collection("clients").get();
      const nowIso = new Date().toISOString();

      let totalPasswords = 0;
      let plaintextCount = 0;
      let encryptedCount = 0;
      let clientsUpdated = 0;

      const items: Array<{
        clientId: string;
        clientName: string;
        field: string;
        status: "plaintext" | "encrypted";
        migrated: boolean;
      }> = [];

      for (const clientDoc of snap.docs) {
        const data = clientDoc.data() || {};
        const creds = data.credentials;
        if (!creds || typeof creds !== "object") continue;

        const clientId = clientDoc.id;
        const clientName = String(data.clientName || "");
        const updatedCreds = JSON.parse(JSON.stringify(creds));
        let docDirty = false;

        const inspectAndMaybeEncrypt = (
          fieldLabel: string,
          currentVal: unknown,
          applyEncrypted: (ciphertext: string) => void
        ) => {
          if (typeof currentVal !== "string" || !currentVal.trim()) return;
          totalPasswords++;
          if (isEncryptedValue(currentVal)) {
            encryptedCount++;
            items.push({ clientId, clientName, field: fieldLabel, status: "encrypted", migrated: false });
          } else {
            plaintextCount++;
            let migrated = false;
            if (!dryRun) {
              const ciphertext = encryptWithKey(currentVal, key);
              applyEncrypted(ciphertext);
              docDirty = true;
              migrated = true;
            }
            items.push({ clientId, clientName, field: fieldLabel, status: "plaintext", migrated });
          }
        };

        // 1. Gmail password
        inspectAndMaybeEncrypt("gmail.password", updatedCreds.gmailPassword, (ct) => {
          updatedCreds.gmailPassword = ct;
          if (!updatedCreds.gmailLastChangedAt) updatedCreds.gmailLastChangedAt = nowIso;
          updatedCreds.gmailMigratedAt = nowIso;
        });

        // 2. Salla accounts & nested access emails
        if (Array.isArray(updatedCreds.sallaAccounts)) {
          updatedCreds.sallaAccounts.forEach((store: any, sIdx: number) => {
            const sid = store?.id || String(sIdx);
            inspectAndMaybeEncrypt(`salla.${sid}.mainPassword`, store?.mainPassword, (ct) => {
              store.mainPassword = ct;
              if (!store.lastChangedAt) store.lastChangedAt = nowIso;
              store.migratedAt = nowIso;
            });
            inspectAndMaybeEncrypt(`salla.${sid}.apiToken`, store?.apiToken, (ct) => {
              store.apiToken = ct;
              if (!store.apiTokenLastChangedAt) store.apiTokenLastChangedAt = nowIso;
              store.apiTokenMigratedAt = nowIso;
            });
            if (Array.isArray(store?.accessEmails)) {
              store.accessEmails.forEach((acc: any, aIdx: number) => {
                const aid = acc?.id || String(aIdx);
                inspectAndMaybeEncrypt(`salla.${sid}.access.${aid}.password`, acc?.password, (ct) => {
                  acc.password = ct;
                  if (!acc.lastChangedAt) acc.lastChangedAt = nowIso;
                  acc.migratedAt = nowIso;
                });
              });
            }
          });
        }

        // 3. Social accounts
        if (Array.isArray(updatedCreds.socialAccounts)) {
          updatedCreds.socialAccounts.forEach((acc: any, idx: number) => {
            const id = acc?.id || String(idx);
            inspectAndMaybeEncrypt(`social.${id}.password`, acc?.password, (ct) => {
              acc.password = ct;
              if (!acc.lastChangedAt) acc.lastChangedAt = nowIso;
              acc.migratedAt = nowIso;
            });
          });
        }

        // 4. Ad access accounts
        if (Array.isArray(updatedCreds.adAccessAccounts)) {
          updatedCreds.adAccessAccounts.forEach((ad: any, idx: number) => {
            const id = ad?.id || String(idx);
            inspectAndMaybeEncrypt(`ads.${id}.password`, ad?.password, (ct) => {
              ad.password = ct;
              if (!ad.lastChangedAt) ad.lastChangedAt = nowIso;
              ad.migratedAt = nowIso;
            });
          });
        }

        // 5. WordPress sites
        if (Array.isArray(updatedCreds.wordpressSites)) {
          updatedCreds.wordpressSites.forEach((site: any, idx: number) => {
            const id = site?.id || String(idx);
            inspectAndMaybeEncrypt(`wordpress.${id}.password`, site?.password, (ct) => {
              site.password = ct;
              if (!site.lastChangedAt) site.lastChangedAt = nowIso;
              site.migratedAt = nowIso;
            });
          });
        }

        if (!dryRun && docDirty) {
          await clientDoc.ref.update({
            credentials: updatedCreds,
            lastUpdated: nowIso,
          });
          clientsUpdated++;
          await writeServerAuditLog({
            actor,
            action: "credential_edit",
            clientId,
            clientName,
            field: "migration:encrypt_legacy_plaintext",
            department: "admin",
          });
        }
      }

      res.json({
        dryRun,
        totalClientsScanned: snap.size,
        clientsUpdated,
        totalPasswords,
        plaintextCount,
        encryptedCount,
        items,
      });
    } catch (err) {
      if (err instanceof EncryptionNotConfiguredError) {
        res.status(503).json({ error: "encryption_not_configured" });
        return;
      }
      console.error("Error in POST /api/admin/migrate-credentials:", (err as Error)?.message || "unknown");
      res.status(500).json({ error: "migration_failed" });
    }
  }
);

/**
 * Authenticates an Admin caller for backup validation / restore endpoints.
 * - Verifies Firebase Auth ID token via `verifyIdToken()` (works without IAM).
 * - Resolves role from Custom Claim `role` first; falls back to `users/{uid}` if Admin Firestore is accessible.
 * - Does NOT require `CREDENTIALS_KEY_SECRET_NAME`, so dry-run backup validation works
 *   even while encryption key setup is deferred.
 */
async function authenticateAdminForRestore(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  const authHeader = req.headers.authorization || "";
  if (!authHeader.startsWith("Bearer ")) {
    res.status(401).json({ error: "unauthorized" });
    return;
  }
  const idToken = authHeader.slice("Bearer ".length).trim();
  if (!idToken) {
    res.status(401).json({ error: "unauthorized" });
    return;
  }

  let decoded: any;
  try {
    decoded = await getAuth(getAdminApp()).verifyIdToken(idToken);
  } catch {
    res.status(401).json({ error: "invalid_token" });
    return;
  }

  const claimRoleRaw = typeof decoded.role === "string" ? decoded.role.trim() : "";
  let role: CanonicalRole = claimRoleRaw ? mapLegacyRole(claimRoleRaw) : "pending";
  let roleSource: "claim" | "firestore" = claimRoleRaw ? "claim" : "firestore";
  let userDocData: Record<string, any> | undefined;

  // Read users/{uid} when claim is absent (or to verify suspension status if Admin Firestore is available)
  try {
    const snap = await getAdminDb().collection("users").doc(decoded.uid).get();
    userDocData = snap.exists ? snap.data() : undefined;
    if (!claimRoleRaw && userDocData) {
      role = mapLegacyRole(userDocData.role);
    }
  } catch {
    // On Starter Tier projects without server-side Firestore IAM, rely on verified Admin custom claim
    if (!claimRoleRaw) {
      res.status(503).json({
        error: "admin_firestore_unavailable",
        message:
          "Server-side Firestore role lookup requires IAM permissions not available on Starter Tier. Use an Admin custom claim or run dry-run validation locally.",
      });
      return;
    }
  }

  if (isDocSuspended(userDocData)) {
    res.status(403).json({ error: "account_suspended" });
    return;
  }

  if (role !== "admin") {
    res.status(403).json({ error: "admin_only" });
    return;
  }

  req.actor = {
    uid: decoded.uid,
    email: String(decoded.email || userDocData?.email || ""),
    role,
    roleSource,
    departments: resolveUserDepartments(role, userDocData?.departments),
  };
  next();
}

function isFirestorePermissionError(err: unknown): boolean {
  const code = (err as any)?.code;
  const msg = String((err as Error)?.message || "");
  return (
    code === 7 ||
    code === "PERMISSION_DENIED" ||
    msg.includes("PERMISSION_DENIED") ||
    msg.includes("7 PERMISSION_DENIED") ||
    msg.includes("Could not load the default credentials")
  );
}

/**
 * POST /api/admin/restore-backup
 * Admin-only backup validation & restore endpoint (Phase 4).
 *
 * Body:
 *   {
 *     snapshot: <Phase 0 8-file REST bundle | in-app snapshot object | JSON string>,
 *     dryRun?: boolean (DEFAULTS TO TRUE — fail-safe),
 *     confirmOverwrite?: boolean (REQUIRED when dryRun === false)
 *   }
 */
app.post(
  "/api/admin/restore-backup",
  authenticateAdminForRestore,
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const actor = req.actor!;
      const dryRun = req.body?.dryRun !== false;
      const confirmOverwrite = req.body?.confirmOverwrite === true;
      const rawSnapshot = req.body?.snapshot ?? req.body?.files;

      if (rawSnapshot === undefined || rawSnapshot === null) {
        res.status(400).json({
          error: "missing_snapshot",
          message: "يرجى إرسال بيانات اللقطة الاحتياطية في الحقل snapshot.",
        });
        return;
      }

      const validation = validateBackupSnapshot(rawSnapshot);
      if (!validation.valid) {
        res.status(400).json({
          error: "invalid_backup_snapshot",
          errors: validation.errors,
          warnings: validation.warnings,
          format: validation.format,
        });
        return;
      }

      // Collect all document paths in snapshot
      const allDocs: NormalizedRestoreDocument[] = Object.values(
        validation.documentsByCollection
      ).flat();

      // Try checking existing doc paths for an accurate create/update/skip diff
      let existingDocPaths: Set<string> | null = null;
      let existingLookupSkippedReason: string | null = null;
      try {
        const db = getAdminDb();
        existingDocPaths = new Set<string>();
        const CHUNK = 200;
        for (let i = 0; i < allDocs.length; i += CHUNK) {
          const slice = allDocs.slice(i, i + CHUNK);
          const refs = slice.map((d) => db.doc(d.docPath));
          if (refs.length > 0) {
            const snaps = await db.getAll(...refs);
            for (const snap of snaps) {
              if (snap.exists) {
                existingDocPaths.add(snap.ref.path);
              }
            }
          }
        }
      } catch (err) {
        existingDocPaths = null;
        existingLookupSkippedReason = isFirestorePermissionError(err)
          ? "Starter Tier project: server-side Firestore read IAM is unavailable, so dry-run plan was computed offline without reading live documents."
          : "Skipped live diff lookup because Firestore was unreachable.";
      }

      const plan = buildDryRunRestorePlan(validation, existingDocPaths);
      if (existingLookupSkippedReason) {
        plan.warnings.push(existingLookupSkippedReason);
      }

      if (dryRun) {
        res.json({
          ok: true,
          dryRun: true,
          validation: {
            valid: validation.valid,
            format: validation.format,
            sanitizedBrowserSnapshot: validation.sanitizedBrowserSnapshot,
            totalDocuments: validation.totalDocuments,
            collections: validation.collections,
            missingCollections: validation.missingCollections,
            extraCollections: validation.extraCollections,
            warnings: validation.warnings,
          },
          plan,
        });
        return;
      }

      // Live restore mode requires explicit confirmation guard
      if (!confirmOverwrite) {
        res.status(400).json({
          error: "confirm_overwrite_required",
          message:
            "الاستعادة الفعلية تتطلب تأكيداً صريحاً (confirmOverwrite: true) بعد أخذ نسخة احتياطية جديدة كاملة أولاً.",
        });
        return;
      }

      // Execute live restore in batched writes (<= 400 ops per batch)
      const db = getAdminDb();
      let written = 0;
      let skipped = 0;
      const BATCH_LIMIT = 400;
      let batch = db.batch();
      let opsInBatch = 0;

      const commitIfNeeded = async (force = false) => {
        if (opsInBatch >= BATCH_LIMIT || (force && opsInBatch > 0)) {
          await batch.commit();
          batch = db.batch();
          opsInBatch = 0;
        }
      };

      for (const docItem of allDocs) {
        const exists = existingDocPaths ? existingDocPaths.has(docItem.docPath) : false;
        if (docItem.collection === "auditLogs" && exists) {
          skipped++;
          continue;
        }

        const ref = db.doc(docItem.docPath);
        const payloadToWrite = { ...docItem.data };

        // Never overwrite real stored credentials with browser-backup password markers
        if (docItem.hasPasswordMarkers && "credentials" in payloadToWrite) {
          delete payloadToWrite.credentials;
          batch.set(ref, payloadToWrite, { merge: true });
        } else {
          batch.set(ref, payloadToWrite, { merge: false });
        }

        opsInBatch++;
        written++;
        await commitIfNeeded(false);
      }
      await commitIfNeeded(true);

      await writeServerAuditLog({
        actor,
        action: "export",
        clientId: "system",
        clientName: "استعادة نسخة احتياطية (Live Restore)",
        field: `restore:live;written:${written};skipped:${skipped};format:${validation.format}`,
        department: "admin",
      });

      res.json({
        ok: true,
        dryRun: false,
        written,
        skipped,
        totalDocuments: validation.totalDocuments,
      });
    } catch (err) {
      if (isFirestorePermissionError(err)) {
        res.status(503).json({
          error: "admin_firestore_unavailable",
          message:
            "الكتابة المباشرة عبر الخادم غير متاحة على باقة Starter Tier بدون صلاحيات IAM. اختبر الاستعادة الفعلية على بيئة Staging في المرحلة 5 أو بعد الترقية.",
        });
        return;
      }
      console.error("Error in POST /api/admin/restore-backup:", (err as Error)?.message || "unknown");
      res.status(500).json({ error: "restore_failed" });
    }
  }
);

/**
 * POST /api/admin/backfill-assigned-users
 * Admin-only, idempotent backfill of denormalized `assignedUserIds` across ALL `clients` docs.
 * Recomputes unique UIDs from `departmentAssignments` (all departments) + `createdBy`,
 * updates ONLY `assignedUserIds` on docs that differ (zero other fields touched),
 * writes ONE `auditLogs` entry, and returns `{ ok, scanned, updated, unchanged }`.
 */
app.post(
  "/api/admin/backfill-assigned-users",
  authenticateAdminForRestore,
  async (req: AuthenticatedRequest, res: Response) => {
    const projectId = firebaseConfig.projectId?.trim() || "";
    const databaseId = firebaseConfig.firestoreDatabaseId?.trim() || "";

    if (!projectId || !databaseId) {
      res.status(500).json({
        error: "firebase_config_missing",
        message: "إعدادات مشروع أو قاعدة بيانات Firebase غير مكتملة على الخادم.",
      });
      return;
    }

    const expectedClientCount =
      typeof req.body?.expectedClientCount === "number" &&
      Number.isFinite(req.body.expectedClientCount)
        ? Math.max(0, Math.floor(req.body.expectedClientCount))
        : 0;

    try {
      const actor = req.actor!;
      const db = getAdminDb();
      const snapshot = await db.collection("clients").get();

      if (snapshot.empty && expectedClientCount > 0) {
        res.status(503).json({
          error: "admin_firestore_empty_mismatch",
          message:
            "لم يتمكن الخادم من قراءة العملاء من قاعدة البيانات المستهدفة رغم وجود عملاء في جلسة الأدمن.",
          projectId,
          databaseId,
          scanned: 0,
          expectedClientCount,
        });
        return;
      }

      let scanned = 0;
      let updated = 0;
      let unchanged = 0;

      const BATCH_LIMIT = 400;
      let batch = db.batch();
      let opsInBatch = 0;

      const commitIfNeeded = async (force = false) => {
        if (opsInBatch >= BATCH_LIMIT || (force && opsInBatch > 0)) {
          await batch.commit();
          batch = db.batch();
          opsInBatch = 0;
        }
      };

      for (const docSnap of snapshot.docs) {
        scanned++;
        const data = docSnap.data() || {};
        const nextAssignedUserIds = computeAssignedUserIds({
          createdBy: data.createdBy,
          departmentAssignments: data.departmentAssignments,
        });

        if (areAssignedUserIdsEqual(data.assignedUserIds, nextAssignedUserIds)) {
          unchanged++;
          continue;
        }

        // Update ONLY `assignedUserIds` — never touch any other field.
        batch.update(docSnap.ref, { assignedUserIds: nextAssignedUserIds });
        opsInBatch++;
        updated++;
        await commitIfNeeded(false);
      }

      await commitIfNeeded(true);

      await writeServerAuditLog({
        actor,
        action: "backfill_assigned_users",
        clientId: "system",
        clientName: "تحديث فهرس صلاحيات العملاء (assignedUserIds)",
        field: `scanned:${scanned};updated:${updated};unchanged:${unchanged}`,
        department: "إدارة النظام",
      });

      res.json({
        ok: true,
        scanned,
        updated,
        unchanged,
        projectId,
        databaseId,
      });
    } catch (err) {
      const code = (err as any)?.code;
      const msg = String((err as Error)?.message || "");
      const isUnavailable =
        isFirestorePermissionError(err) ||
        code === 5 ||
        code === 14 ||
        code === 16 ||
        msg.includes("NOT_FOUND") ||
        msg.includes("UNAUTHENTICATED") ||
        msg.includes("UNAVAILABLE");

      if (isUnavailable) {
        res.status(503).json({
          error: "admin_firestore_unavailable",
          message:
            "تعذّر الاتصال المباشر بـ Firestore عبر Firebase Admin SDK في هذه البيئة.",
          projectId,
          databaseId,
        });
        return;
      }
      console.error(
        "Error in POST /api/admin/backfill-assigned-users:",
        msg || "unknown"
      );
      res.status(500).json({
        error: "backfill_failed",
        message: "حدث خطأ غير متوقع أثناء تحديث حقل assignedUserIds للعملاء.",
        projectId,
        databaseId,
      });
    }
  }
);

// ───────────────────────────── Phase 7: Gemini Client-Update Drafting ─────────────────────────────

const DRAFT_FORBIDDEN_KEY_REGEX =
  /(credentials|password|passwd|pwd|api[_-]?token|secret|sallaAccounts|socialAccounts|adAccessAccounts|wordpressSites|gmailEmail|gmailPassword|gmailRecovery|portalToken|clientNumber|mainPassword|accessEmails)/i;

function payloadContainsForbiddenCredentials(node: unknown): boolean {
  if (node === null || node === undefined) return false;
  if (typeof node === "string") {
    return node.includes(ENCRYPTED_PREFIX);
  }
  if (Array.isArray(node)) {
    return node.some((item) => payloadContainsForbiddenCredentials(item));
  }
  if (typeof node === "object") {
    for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
      if (DRAFT_FORBIDDEN_KEY_REGEX.test(k)) return true;
      if (payloadContainsForbiddenCredentials(v)) return true;
    }
  }
  return false;
}

async function authenticateAdminOrAccountManager(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  const authHeader = req.headers.authorization || "";
  if (!authHeader.startsWith("Bearer ")) {
    res.status(401).json({ error: "unauthorized" });
    return;
  }
  const idToken = authHeader.slice("Bearer ".length).trim();
  if (!idToken) {
    res.status(401).json({ error: "unauthorized" });
    return;
  }

  let decoded: any;
  try {
    decoded = await getAuth(getAdminApp()).verifyIdToken(idToken);
  } catch {
    res.status(401).json({ error: "invalid_token" });
    return;
  }

  const claimRoleRaw = typeof decoded.role === "string" ? decoded.role.trim() : "";
  let role: CanonicalRole = claimRoleRaw ? mapLegacyRole(claimRoleRaw) : "pending";
  const roleSource: "claim" | "firestore" = claimRoleRaw ? "claim" : "firestore";
  let userDocData: Record<string, any> | undefined;

  try {
    const snap = await getAdminDb().collection("users").doc(decoded.uid).get();
    userDocData = snap.exists ? snap.data() : undefined;
    if (!claimRoleRaw && userDocData) {
      role = mapLegacyRole(userDocData.role);
    }
  } catch {
    if (!claimRoleRaw) {
      res.status(503).json({
        error: "role_lookup_unavailable",
        messageAr:
          "تعذر التحقق من صلاحية المستخدم عبر الخادم حالياً؛ تم تجهيز مسودة القالب الجاهز للمراجعة والتعديل.",
      });
      return;
    }
  }

  if (isDocSuspended(userDocData)) {
    res.status(403).json({ error: "account_suspended" });
    return;
  }

  if (role !== "admin" && role !== "account_manager") {
    res.status(403).json({
      error: "forbidden_role",
      messageAr: "صياغة تحديث العميل متاحة لمدير النظام ومدير الحساب فقط.",
    });
    return;
  }

  req.actor = {
    uid: decoded.uid,
    email: String(decoded.email || userDocData?.email || ""),
    role,
    roleSource,
    departments: resolveUserDepartments(role, userDocData?.departments),
  };
  next();
}

/**
 * POST /api/ai/client-update-draft
 * Body: { draftInput: ClientUpdateDraftInput }
 * Strictly Admin & Account Manager only. Rejects any credential data.
 * Uses server-side Gemini (`gemini-4-hydrogen`) when `GEMINI_API_KEY` is configured,
 * and returns HTTP 503 when unset so the UI transparently uses the Arabic template fallback.
 */
app.post(
  "/api/ai/client-update-draft",
  authenticateAdminOrAccountManager,
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const draftInput = req.body?.draftInput;
      if (!draftInput || typeof draftInput !== "object" || Array.isArray(draftInput)) {
        res.status(400).json({
          error: "invalid_draft_input",
          messageAr: "بيانات المهام المطلوبة لصياغة التحديث غير مكتملة.",
        });
        return;
      }

      if (payloadContainsForbiddenCredentials(draftInput)) {
        res.status(400).json({
          error: "credentials_forbidden_in_draft",
          messageAr: "تم رفض الطلب لاحتوائه على حقول بيانات دخول غير مسموح بتمريرها.",
        });
        return;
      }

      const apiKey = getConfiguredGeminiApiKey();
      if (!apiKey) {
        res.status(503).json({
          error: "gemini_not_configured",
          messageAr:
            "خدمة Gemini غير مفعّلة في هذه البيئة حالياً؛ تم تجهيز مسودة القالب الجاهز للمراجعة والتعديل.",
        });
        return;
      }

      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: {
          headers: {
            "User-Agent": "aistudio-build",
          },
        },
      });

      const systemInstruction = [
        "أنت مساعد احترافي لإدارة الحسابات في وكالة تسويق رقمي.",
        "اكتب مسودة رسالة تحديث حالة قصيرة وواضحة ومهذبة باللغة العربية الفصحى السلسة موجهة للعميل بناءً على بيانات المهام المرفقة فقط.",
        "القواعد الصارمة:",
        "1) لا تخترع أي مهام أو أرقام أو تواريخ غير موجودة في البيانات المرفقة.",
        "2) قسّم الرسالة بعناوين واضحة موجزة: المهام المنجزة، المهام الجارية، المهام المتأخرة (مع ذكر سبب التأخير إن وُجد دون لوم)، حالة التعليق (Hold) مع السبب إن وُجد، والخطوات القادمة.",
        "3) لا تذكر أي بيانات دخول أو كلمات مرور أو روابط داخلية أو أرقام داخلية للفريق.",
        "4) اختم بتحية مهنية ودعوة لأي ملاحظات أو استفسارات.",
      ].join("\n");

      const safeJsonSummary = JSON.stringify(draftInput, null, 2).slice(0, 12000);
      const response = await ai.models.generateContent({
        model: "gemini-4-hydrogen",
        contents: `بيانات المهام وحالة العميل:\n${safeJsonSummary}\n\nصُغ مسودة رسالة التحديث للعميل باللغة العربية للمراجعة قبل الإرسال.`,
        config: {
          systemInstruction,
        },
      });

      const draftText = (response.text || "").trim();
      if (!draftText) {
        res.status(502).json({
          error: "empty_gemini_response",
          messageAr:
            "لم يرجع النموذج نصاً صالحاً؛ تم تجهيز مسودة القالب الجاهز للمراجعة والتعديل.",
        });
        return;
      }

      res.json({
        ok: true,
        source: "gemini",
        model: "gemini-4-hydrogen",
        draftText,
      });
    } catch (err) {
      console.error(
        "Error in POST /api/ai/client-update-draft:",
        (err as Error)?.message || "unknown"
      );
      res.status(502).json({
        error: "gemini_generation_failed",
        messageAr:
          "تعذر توليد المسودة عبر Gemini حالياً؛ تم تجهيز مسودة القالب الجاهز للمراجعة والتعديل.",
      });
    }
  }
);

export const DRIVE_PRESETS = {
  MAIN_FOLDER: "https://drive.google.com/drive/folders/1SSvYU_96whB2JDDocMYL0jVWR_QUrw5V?usp=drive_link",
  FOLDER_2025: "https://drive.google.com/drive/folders/1SSvYU_96whB2JDDocMYL0jVWR_QUrw5V?usp=drive_link",
  FOLDER_2026: "https://drive.google.com/drive/folders/1SSvYU_96whB2JDDocMYL0jVWR_QUrw5V?usp=drive_link",
};

async function startServer() {
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), "dist");
    app.use(express.static(distPath));
    app.get("*", (_req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
