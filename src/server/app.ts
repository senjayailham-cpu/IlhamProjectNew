import express from "express";
import { GoogleGenAI } from "@google/genai";
import { initializeApp, getApps, cert, type ServiceAccount } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import rateLimit from "express-rate-limit";
import { materialRouter, requireMaterialWriteRole } from "./materialRoutes";
import { adminUserRouter } from "./adminUserRoutes";

const IS_PROD = process.env.NODE_ENV === "production";

function initFirebaseAdmin() {
  if (getApps().length > 0) return;

  const projectId =
    process.env.VITE_FIREBASE_PROJECT_ID ||
    process.env.FIREBASE_PROJECT_ID ||
    process.env.GCLOUD_PROJECT;

  const rawServiceAccount = process.env.FIREBASE_SERVICE_ACCOUNT_KEY?.trim();
  if (rawServiceAccount) {
    try {
      const parsed = JSON.parse(rawServiceAccount) as ServiceAccount & { private_key?: string };
      if (typeof parsed.private_key === "string") {
        parsed.private_key = parsed.private_key.replace(/\\n/g, "\n");
      }
      initializeApp({
        credential: cert(parsed),
        projectId: projectId || parsed.projectId || (parsed as any).project_id || undefined,
      });
      return;
    } catch {
      console.error(
        "[firebase-admin] Failed to parse FIREBASE_SERVICE_ACCOUNT_KEY JSON. Falling back to default credentials."
      );
    }
  }

  try {
    initializeApp({
      projectId: projectId || undefined,
    });
  } catch (err) {
    console.error("[firebase-admin] Default initialization failed:", (err as Error)?.message || err);
  }
}

initFirebaseAdmin();

const EXPLICIT_ALLOWED_ORIGINS = new Set(
  [
    process.env.APP_URL,
    process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : "",
    ...(process.env.ALLOWED_ORIGINS || "").split(","),
  ]
    .map((o) => String(o || "").trim().replace(/\/+$/, "").toLowerCase())
    .filter(Boolean)
);

function isOriginAllowed(origin: string | undefined, req: express.Request): boolean {
  // Same-origin / non-browser requests omit Origin header
  if (!origin) return true;

  let parsedOrigin: URL;
  try {
    parsedOrigin = new URL(origin);
  } catch {
    return false;
  }

  const normalizedOrigin = parsedOrigin.origin.toLowerCase();
  const host = String(req.get("host") || "").trim().toLowerCase();

  // Always allow exact same-host requests (handles reverse proxies, Vercel & preview URLs)
  if (host && parsedOrigin.host.toLowerCase() === host) {
    return true;
  }

  if (EXPLICIT_ALLOWED_ORIGINS.has(normalizedOrigin)) {
    return true;
  }

  // Allow localhost/loopback during local development only
  if (
    !IS_PROD &&
    (parsedOrigin.hostname === "localhost" || parsedOrigin.hostname === "127.0.0.1")
  ) {
    return true;
  }

  return false;
}

async function requireAuth(req: express.Request, res: express.Response, next: express.NextFunction) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    res.status(401).json({ error: "Unauthorized: missing token" });
    return;
  }
  const idToken = authHeader.split("Bearer ")[1]?.trim();
  if (!idToken) {
    res.status(401).json({ error: "Unauthorized: empty token" });
    return;
  }
  try {
    const decoded = await getAuth().verifyIdToken(idToken);
    (req as any).user = decoded;
    next();
  } catch (err: any) {
    console.error("[requireAuth] Token verification failed:", err?.message || err);
    res.status(401).json({
      error: "Unauthorized: invalid or expired session token",
    });
  }
}

const geminiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: { error: "Too many AI requests from your account. Please wait a few minutes and try again." },
  keyGenerator: (req) => {
    const uid = (req as any).user?.uid;
    if (typeof uid === "string" && uid.length > 0) {
      return `uid:${uid}`;
    }
    return req.ip || "anonymous";
  },
  validate: {
    xForwardedForHeader: false,
    keyGeneratorIpFallback: false,
  },
});

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error("GEMINI_API_KEY environment variable is missing.");
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        "User-Agent": "aistudio-build",
      },
    },
  });
}

const SYSTEM_INSTRUCTION = `You are the AI Project Intelligence Assistant for Austin Batam (Industrial Equipment & Steel Fabrication Contractor).
Your role is to analyze project schedules, budget hours compliance, worker productivity (welders, fitters, machinists), materials inventory, field issues (Focus 24 problem reports), and QC inspection requests.
Provide concise, professional, actionable, and structured operational advice.
Format your responses using clean Markdown with bold bullet points, risk ratings (CRITICAL, WARNING, SAFE), and concrete recommendations.`;

export const app = express();
app.disable("x-powered-by");
app.set("trust proxy", 1);

// Baseline security headers (preserves QR camera access, Firebase popups, and preview iframe)
app.use((req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  res.setHeader("X-DNS-Prefetch-Control", "off");
  res.setHeader(
    "Permissions-Policy",
    "camera=(self), microphone=(), geolocation=(), payment=(), usb=()"
  );
  res.setHeader("Cross-Origin-Opener-Policy", "same-origin-allow-popups");

  const isHttps = req.secure || req.headers["x-forwarded-proto"] === "https";
  if (IS_PROD && isHttps) {
    res.setHeader("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
  }

  if (IS_PROD) {
    res.setHeader(
      "Content-Security-Policy",
      [
        "default-src 'self'",
        "script-src 'self' 'unsafe-inline' https://apis.google.com https://*.firebaseio.com https://*.gstatic.com",
        "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
        "font-src 'self' data: https://fonts.gstatic.com",
        "img-src 'self' data: blob: https:",
        "connect-src 'self' https://*.googleapis.com https://*.firebaseio.com wss://*.firebaseio.com https://*.firebasestorage.app https://identitytoolkit.googleapis.com https://securetoken.googleapis.com https://*.run.app https://*.vercel.app",
        "frame-src 'self' https://accounts.google.com https://*.firebaseapp.com",
        "frame-ancestors 'self' https://aistudio.google.com https://*.google.com https://*.googleusercontent.com",
        "object-src 'none'",
        "base-uri 'self'",
      ].join("; ")
    );
  }

  next();
});

// Strict CORS & no-store headers on all /api routes
app.use("/api", (req, res, next) => {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Vary", "Origin");

  const origin = req.headers.origin;
  if (origin) {
    if (!isOriginAllowed(origin, req)) {
      res.status(403).json({ error: "Origin not allowed by CORS policy." });
      return;
    }
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Access-Control-Allow-Methods", "GET,POST,PUT,PATCH,DELETE,OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Authorization, Content-Type");
    res.setHeader("Access-Control-Max-Age", "600");
  }

  if (req.method === "OPTIONS") {
    res.status(204).end();
    return;
  }

  next();
});

app.use(express.json({ limit: "2mb" }));

// ---------------------------------------------------------------------------
// API ROUTES
// ---------------------------------------------------------------------------

app.get("/api/health", (_req, res) => {
  res.json({
    status: "ok",
    timestamp: new Date().toISOString(),
    geminiConfigured: !!process.env.GEMINI_API_KEY,
    firebaseAdminConfigured: getApps().length > 0,
    firebaseServiceAccountConfigured: !!process.env.FIREBASE_SERVICE_ACCOUNT_KEY?.trim(),
  });
});

// Endpoint: Admin User Account Management (Firebase Auth + Firestore sync)
app.use("/api/admin", requireAuth, adminUserRouter);

// Endpoint: Shop-Floor Material Processing & Offcut Management (Authentication + Role Required for Mutations)
app.post("/api/materials/process-log", requireAuth, requireMaterialWriteRole);
app.post("/api/materials/reserve", requireAuth, requireMaterialWriteRole);
app.use("/api/materials", requireAuth, materialRouter);

// Endpoint: AI Center Chat Q&A
app.post("/api/gemini/chat", requireAuth, geminiLimiter, async (req, res) => {
  try {
    const { prompt, context } = req.body || {};

    if (typeof prompt !== "string" || !prompt.trim()) {
      res.status(400).json({ error: "Prompt is required." });
      return;
    }
    if (prompt.length > 8000) {
      res.status(400).json({ error: "Prompt exceeds maximum allowed length (8000 characters)." });
      return;
    }
    if (context !== undefined && (typeof context !== "object" || context === null || Array.isArray(context))) {
      res.status(400).json({ error: "Context must be a JSON object." });
      return;
    }

    const ai = getGeminiClient();

    const fullPrompt = `Context Data from Austin Batam System:
${JSON.stringify(context || {}, null, 2)}

User Question:
${prompt}

Instructions: Analyze the system context above and give a direct, highly accurate, site-operational answer addressing the user's question. Reference specific project names, client names, employee names, material stock numbers, or work orders where appropriate.`;

    const response = await ai.models.generateContent({
      model: "gemini-2.5-flash",
      contents: fullPrompt,
      config: {
        systemInstruction: SYSTEM_INSTRUCTION,
        temperature: 0.2,
      },
    });

    const replyText = response.text || "Unable to generate AI analysis at this time.";

    res.json({ text: replyText });
  } catch (err: any) {
    console.error("Gemini Chat API Error:", err);
    res.status(500).json({
      error: "Failed to process AI chat request. Please try again later.",
    });
  }
});

// Endpoint: AI Project Risk & Timeline Analysis
app.post("/api/gemini/analyze-project", requireAuth, geminiLimiter, async (req, res) => {
  try {
    const { project, timesheets, problemReports, materials } = req.body || {};

    if (!project || typeof project !== "object" || Array.isArray(project)) {
      res.status(400).json({ error: "Valid project data object is required." });
      return;
    }

    const ai = getGeminiClient();

    const prompt = `Analyze this project for Austin Batam operational risks:
Project Details: ${JSON.stringify(project)}
Related Timesheet Logs: ${JSON.stringify(Array.isArray(timesheets) ? timesheets : [])}
Open Problem Reports: ${JSON.stringify(Array.isArray(problemReports) ? problemReports : [])}
Materials Inventory Status: ${JSON.stringify(Array.isArray(materials) ? materials : [])}

Perform an AI Audit covering:
1. Schedule & Completion Risk Assessment
2. Budgeted Hours vs Logged Hours Compliance
3. On-Site Bottlenecks & Critical Field Concerns
4. 3 Actionable Recommendations for Site Managers`;

    const response = await ai.models.generateContent({
      model: "gemini-2.5-flash",
      contents: prompt,
      config: {
        systemInstruction: SYSTEM_INSTRUCTION,
        temperature: 0.3,
      },
    });

    res.json({ analysis: response.text || "No analysis generated." });
  } catch (err: any) {
    console.error("Gemini Project Audit Error:", err);
    res.status(500).json({
      error: "Failed to analyze project. Please try again later.",
    });
  }
});

// Endpoint: Executive Site Daily Report AI Generator
app.post("/api/gemini/generate-report", requireAuth, geminiLimiter, async (req, res) => {
  try {
    const { date, summaryData } = req.body || {};
    if (date !== undefined && (typeof date !== "string" || date.length > 40)) {
      res.status(400).json({ error: "Invalid date format." });
      return;
    }
    if (summaryData !== undefined && (typeof summaryData !== "object" || summaryData === null || Array.isArray(summaryData))) {
      res.status(400).json({ error: "Invalid summaryData payload." });
      return;
    }

    const ai = getGeminiClient();

    const prompt = `Generate an Executive Site Daily Operations Summary for date ${date || "Today"}.
Summary Metrics: ${JSON.stringify(summaryData || {})}

Include:
- Executive Summary
- Key Accomplishments & Assemblies Progress
- Workforce Efficiency & Manpower Allocation
- Critical Risks & Outstanding Field Issues
- Key Objectives for Next Shift`;

    const response = await ai.models.generateContent({
      model: "gemini-2.5-flash",
      contents: prompt,
      config: {
        systemInstruction: SYSTEM_INSTRUCTION,
        temperature: 0.3,
      },
    });

    res.json({ report: response.text || "Report generation failed." });
  } catch (err: any) {
    console.error("Gemini Report Generation Error:", err);
    res.status(500).json({
      error: "Failed to generate report. Please try again later.",
    });
  }
});

export default app;
