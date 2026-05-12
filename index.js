import { randomUUID } from "node:crypto";
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";
import dotenv from "dotenv";
import express from "express";
import cors from "cors";

dotenv.config();

const GEMINI_API_KEY = process.env.GEMINI_API_KEY;

if (!GEMINI_API_KEY) {
  console.error("Error: GEMINI_API_KEY environment variable is missing.");
  process.exit(1);
}

// ──────────────────────────────────────────────
// Gemini helpers
// ──────────────────────────────────────────────

/**
 * Call Gemini 2.5 Flash via raw fetch
 */
async function callGemini(prompt) {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${GEMINI_API_KEY}`;

  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      contents: [{ parts: [{ text: prompt }] }],
      generationConfig: { temperature: 0.3 },
    }),
  });

  if (!response.ok) {
    const errorBody = await response.text();
    throw new Error(
      `Gemini API error: ${response.status} ${response.statusText}\n${errorBody}`
    );
  }

  const data = await response.json();
  const rawText = data.candidates?.[0]?.content?.parts?.[0]?.text;

  if (!rawText) {
    throw new Error("Failed to extract text from Gemini response");
  }

  return rawText;
}

/**
 * Safely parse Gemini JSON with markdown-strip fallback
 */
function parseGeminiJson(rawText) {
  const clean = rawText.replace(/```json|```/g, "").trim();
  try {
    return JSON.parse(clean);
  } catch (error) {
    throw new Error(
      `Failed to parse JSON from Gemini response. Raw response:\n${rawText}`
    );
  }
}

/**
 * Returns today's date formatted for prompt injection
 */
function todayFormatted() {
  return new Date().toLocaleDateString("en-US", {
    year: "numeric",
    month: "long",
    day: "numeric",
  });
}

// ──────────────────────────────────────────────
// Synthetic patient data (Tool 4)
// ──────────────────────────────────────────────

function getSyntheticPatient() {
  return {
    patient_id: "SYNTH-CDS-78432",
    name: "Jane Doe (Synthetic)",
    age: 67,
    sex: "Female",
    weight_kg: 72,
    height_cm: 162,
    renal_function_egfr: 38,
    icd10_codes: [
      "E11.65",   // Type 2 diabetes with hyperglycemia
      "I10",      // Essential hypertension
      "N18.3",    // Chronic kidney disease, stage 3
      "I25.10",   // Atherosclerotic heart disease
      "M81.0"     // Age-related osteoporosis without fracture
    ],
    medication_list: [
      "Metformin 1000 mg BID",
      "Lisinopril 20 mg daily",
      "Atorvastatin 40 mg daily",
      "Aspirin 81 mg daily",
      "Amlodipine 5 mg daily",
      "Empagliflozin 10 mg daily"
    ],
    allergies: ["Sulfonamides", "Codeine"],
    lab_values: {
      HbA1c: "8.4%",
      serum_creatinine: "1.6 mg/dL",
      potassium: "4.8 mEq/L",
      LDL: "102 mg/dL"
    },
    generated_date: todayFormatted(),
    disclaimer: "SYNTHETIC DATA ONLY — not a real patient. Zero PHI."
  };
}

// ──────────────────────────────────────────────
// MCP Server factory — one instance per session
// ──────────────────────────────────────────────

function createServer() {
  const server = new Server(
    {
      name: "clinical-decision-support",
      version: "1.0.0",
    },
    {
      capabilities: {
        tools: {},
      },
    }
  );

  // ── Tool listing ──

  server.setRequestHandler(ListToolsRequestSchema, async () => {
    return {
      tools: [
        {
          name: "check_treatment_guidelines",
          description:
            "Returns evidence-based treatment guidelines (first, second, and third-line therapies) for a given ICD-10 diagnosis code, adjusted for patient age and comorbidities. Uses synthetic/educational data only.",
          inputSchema: {
            type: "object",
            properties: {
              icd10_code: {
                type: "string",
                description: "ICD-10-CM diagnosis code (e.g., 'E11.65')",
              },
              patient_age: {
                type: "number",
                description: "Patient age in years",
              },
              comorbidities: {
                type: "array",
                items: { type: "string" },
                description:
                  "List of comorbid conditions or ICD-10 codes (e.g., ['I10', 'N18.3'])",
              },
            },
            required: ["icd10_code", "patient_age", "comorbidities"],
          },
        },
        {
          name: "calculate_drug_dosing",
          description:
            "Calculates standard and renally-adjusted drug dosing based on patient weight, age, and eGFR. Returns warnings for special populations. Uses synthetic/educational data only.",
          inputSchema: {
            type: "object",
            properties: {
              drug_name: {
                type: "string",
                description: "Generic drug name (e.g., 'Metformin')",
              },
              weight_kg: {
                type: "number",
                description: "Patient weight in kilograms",
              },
              age: {
                type: "number",
                description: "Patient age in years",
              },
              renal_function_egfr: {
                type: "number",
                description:
                  "Estimated glomerular filtration rate (eGFR) in mL/min/1.73m²",
              },
            },
            required: ["drug_name", "weight_kg", "age", "renal_function_egfr"],
          },
        },
        {
          name: "flag_contraindications",
          description:
            "Screens a patient's ICD-10 diagnosis codes against their medication list to flag absolute/relative contraindications and drug-drug interactions. Uses synthetic/educational data only.",
          inputSchema: {
            type: "object",
            properties: {
              icd10_codes: {
                type: "array",
                items: { type: "string" },
                description: "List of ICD-10-CM codes for the patient",
              },
              medication_list: {
                type: "array",
                items: { type: "string" },
                description:
                  "List of medications the patient is currently taking",
              },
            },
            required: ["icd10_codes", "medication_list"],
          },
        },
        {
          name: "get_synthetic_patient_example",
          description:
            "Returns a synthetic patient record with ICD-10 codes, medication list, weight, age, and eGFR for testing the other tools. Zero PHI — entirely fabricated data.",
          inputSchema: {
            type: "object",
            properties: {},
          },
        },
      ],
    };
  });

  // ── Tool handlers ──

  server.setRequestHandler(CallToolRequestSchema, async (request) => {
    const { name, arguments: args } = request.params;

    try {
      // ── Tool 4: Synthetic patient (no Gemini call) ──
      if (name === "get_synthetic_patient_example") {
        const patient = getSyntheticPatient();
        return {
          content: [{ type: "text", text: JSON.stringify(patient, null, 2) }],
        };
      }

      // ── Tool 1: Treatment guidelines ──
      else if (name === "check_treatment_guidelines") {
        const { icd10_code, patient_age, comorbidities } = args;
        if (!icd10_code || patient_age == null || !comorbidities) {
          throw new Error(
            "Missing required arguments: icd10_code, patient_age, and comorbidities are all required."
          );
        }

        const prompt = `
You are a board-certified clinical pharmacologist and internal medicine specialist.
Given the following patient parameters, provide evidence-based treatment guidelines.

ICD-10 Code: ${icd10_code}
Patient Age: ${patient_age} years
Comorbidities: ${JSON.stringify(comorbidities)}
Today's Date: ${todayFormatted()}

IMPORTANT: This is for SYNTHETIC/EDUCATIONAL data only. Not for real clinical use.

Output strictly in the following JSON format:
{
  "diagnosis": "string — full name of diagnosis for the ICD-10 code",
  "first_line_treatment": {
    "drug": "string — generic drug name",
    "evidence_level": "string — e.g. 'Level A — Strong recommendation'",
    "notes": "string — dosing notes, special considerations for this patient's age and comorbidities"
  },
  "second_line_treatment": {
    "drug": "string",
    "evidence_level": "string",
    "notes": "string"
  },
  "third_line_treatment": {
    "drug": "string",
    "evidence_level": "string",
    "notes": "string"
  },
  "special_populations": ["string — age-specific or comorbidity-specific warnings"],
  "guideline_source": "string — name of the clinical guideline referenced (e.g. ADA 2024, ACC/AHA 2023)"
}

Return ONLY valid JSON. No markdown, no backticks, no explanation. Your entire response must be parseable by JSON.parse().
`;

        const rawText = await callGemini(prompt);
        const parsed = parseGeminiJson(rawText);

        return {
          content: [{ type: "text", text: JSON.stringify(parsed, null, 2) }],
        };
      }

      // ── Tool 2: Drug dosing ──
      else if (name === "calculate_drug_dosing") {
        const { drug_name, weight_kg, age, renal_function_egfr } = args;
        if (!drug_name || weight_kg == null || age == null || renal_function_egfr == null) {
          throw new Error(
            "Missing required arguments: drug_name, weight_kg, age, and renal_function_egfr are all required."
          );
        }

        const prompt = `
You are a clinical pharmacist specializing in dose optimization.
Calculate the appropriate dosing for the following scenario.

Drug: ${drug_name}
Patient Weight: ${weight_kg} kg
Patient Age: ${age} years
eGFR: ${renal_function_egfr} mL/min/1.73m²
Today's Date: ${todayFormatted()}

IMPORTANT: This is for SYNTHETIC/EDUCATIONAL data only. Not for real clinical use.

Output strictly in the following JSON format:
{
  "drug": "string — the drug name",
  "standard_dose": "string — standard adult dose",
  "adjusted_dose": "string — dose adjusted for this patient's renal function and age",
  "adjustment_reason": "string — why the dose was adjusted (or 'No adjustment needed')",
  "max_dose": "string — maximum recommended dose",
  "frequency": "string — dosing frequency (e.g. 'Once daily', 'BID')",
  "warnings": ["string — relevant warnings for this patient profile"]
}

Return ONLY valid JSON. No markdown, no backticks, no explanation. Your entire response must be parseable by JSON.parse().
`;

        const rawText = await callGemini(prompt);
        const parsed = parseGeminiJson(rawText);

        return {
          content: [{ type: "text", text: JSON.stringify(parsed, null, 2) }],
        };
      }

      // ── Tool 3: Contraindication screening ──
      else if (name === "flag_contraindications") {
        const { icd10_codes, medication_list } = args;
        if (!icd10_codes || !medication_list) {
          throw new Error(
            "Missing required arguments: icd10_codes and medication_list are both required."
          );
        }

        const prompt = `
You are a drug safety and pharmacovigilance expert.
Screen the following patient profile for contraindications and drug-drug interactions.

ICD-10 Codes: ${JSON.stringify(icd10_codes)}
Current Medications: ${JSON.stringify(medication_list)}
Today's Date: ${todayFormatted()}

IMPORTANT: This is for SYNTHETIC/EDUCATIONAL data only. Not for real clinical use.

Output strictly in the following JSON format:
{
  "contraindications": [
    {
      "drug": "string — the medication",
      "condition": "string — the diagnosis it conflicts with",
      "severity": "absolute" or "relative",
      "explanation": "string — why this is contraindicated",
      "alternative": "string — safer alternative medication"
    }
  ],
  "interaction_warnings": [
    {
      "drug_a": "string",
      "drug_b": "string",
      "severity": "major" or "moderate" or "minor",
      "effect": "string — clinical effect of the interaction"
    }
  ],
  "overall_safety_score": number // 1-10 where 10 = no concerns, 1 = critical issues
}

Include ALL relevant contraindications and interactions you can identify. Be thorough.
Return ONLY valid JSON. No markdown, no backticks, no explanation. Your entire response must be parseable by JSON.parse().
`;

        const rawText = await callGemini(prompt);
        const parsed = parseGeminiJson(rawText);

        return {
          content: [{ type: "text", text: JSON.stringify(parsed, null, 2) }],
        };
      }

      // ── Unknown tool ──
      else {
        throw new Error(`Unknown tool: ${name}`);
      }
    } catch (error) {
      return {
        content: [{ type: "text", text: `Error: ${error.message}` }],
        isError: true,
      };
    }
  });

  return server;
}

// ──────────────────────────────────────────────
// Express + Streamable HTTP transport
// ──────────────────────────────────────────────

async function main() {
  const app = express();
  app.use(cors());

  // Map to store transports by session ID
  const transports = {};

  // Handle POST requests to /mcp (JSON-RPC over HTTP)
  app.post("/mcp", express.json(), async (req, res) => {
    const sessionId = req.headers["mcp-session-id"];

    try {
      let transport;

      if (sessionId && transports[sessionId]) {
        // Reuse existing transport for this session
        transport = transports[sessionId];
      } else if (!sessionId) {
        // New session — create transport + server instance
        transport = new StreamableHTTPServerTransport({
          sessionIdGenerator: () => randomUUID(),
          onsessioninitialized: (newSessionId) => {
            console.log(`Session initialized: ${newSessionId}`);
            transports[newSessionId] = transport;
          },
        });

        transport.onclose = () => {
          const sid = transport.sessionId;
          if (sid && transports[sid]) {
            console.log(`Transport closed for session ${sid}`);
            delete transports[sid];
          }
        };

        const server = createServer();
        await server.connect(transport);
        await transport.handleRequest(req, res, req.body);
        return;
      } else {
        // Session ID provided but not found
        res.status(400).json({
          jsonrpc: "2.0",
          error: {
            code: -32000,
            message: "Bad Request: Invalid session ID",
          },
          id: null,
        });
        return;
      }

      await transport.handleRequest(req, res, req.body);
    } catch (error) {
      console.error("Error handling MCP request:", error);
      if (!res.headersSent) {
        res.status(500).json({
          jsonrpc: "2.0",
          error: { code: -32603, message: "Internal server error" },
          id: null,
        });
      }
    }
  });

  // Handle GET requests to /mcp (SSE stream for server-initiated messages)
  app.get("/mcp", async (req, res) => {
    const sessionId = req.headers["mcp-session-id"];
    if (!sessionId || !transports[sessionId]) {
      res.status(400).send("Invalid or missing session ID");
      return;
    }
    const transport = transports[sessionId];
    await transport.handleRequest(req, res);
  });

  // Handle DELETE requests to /mcp (session termination)
  app.delete("/mcp", async (req, res) => {
    const sessionId = req.headers["mcp-session-id"];
    if (!sessionId || !transports[sessionId]) {
      res.status(400).send("Invalid or missing session ID");
      return;
    }
    const transport = transports[sessionId];
    await transport.handleRequest(req, res);
  });

  const PORT = process.env.PORT || 3002;
  app.listen(PORT, () => {
    console.log(`Clinical Decision Support MCP Server (Streamable HTTP)`);
    console.log(`Endpoint: http://localhost:${PORT}/mcp`);
  });
}

main().catch((error) => {
  console.error("Fatal error:", error);
  process.exit(1);
});
