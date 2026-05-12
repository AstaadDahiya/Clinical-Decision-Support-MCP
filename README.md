# Clinical Decision Support MCP Server

An MCP (Model Context Protocol) server that provides AI-powered clinical decision support tools for healthcare workflows. Built with Node.js, Express SSE transport, and Google Gemini 2.5 Flash. Designed for hackathon demonstration with **synthetic data only — zero PHI**.

## Features

This server exposes four MCP tools:

### 1. `check_treatment_guidelines`
- **Input**: `icd10_code`, `patient_age`, `comorbidities[]`
- **Output**: Evidence-based first/second/third-line treatment recommendations, special population warnings, and guideline sources.

### 2. `calculate_drug_dosing`
- **Input**: `drug_name`, `weight_kg`, `age`, `renal_function_egfr`
- **Output**: Standard dose, renally-adjusted dose, max dose, frequency, and clinical warnings.

### 3. `flag_contraindications`
- **Input**: `icd10_codes[]`, `medication_list[]`
- **Output**: Contraindications (absolute/relative), drug-drug interaction warnings, and an overall safety score (1–10).

### 4. `get_synthetic_patient_example`
- **Input**: None
- **Output**: A realistic synthetic patient with ICD-10 codes, medication list, weight, age, eGFR, and lab values for testing the other three tools.

## How to Run

### Prerequisites
- Node.js v18+
- A [Google Gemini API Key](https://aistudio.google.com/app/apikey)

### Setup
```bash
# Install dependencies
npm install

# Configure environment
cp .env.example .env
# Edit .env and set GEMINI_API_KEY=your_key_here
```

### Start the Server
```bash
npm start
```

The server runs on **port 3002** by default.

```
Clinical Decision Support MCP Server running with SSE
SSE Endpoint: http://localhost:3002/sse
Message Endpoint: http://localhost:3002/messages
```

## Sample Workflow

### Step 1 — Get a Synthetic Patient
```json
// Call get_synthetic_patient_example
{}
```

### Step 2 — Check Treatment Guidelines
```json
// Call check_treatment_guidelines
{
  "icd10_code": "E11.65",
  "patient_age": 67,
  "comorbidities": ["I10", "N18.3", "I25.10"]
}
```

### Step 3 — Calculate Drug Dosing
```json
// Call calculate_drug_dosing
{
  "drug_name": "Metformin",
  "weight_kg": 72,
  "age": 67,
  "renal_function_egfr": 38
}
```

### Step 4 — Screen for Contraindications
```json
// Call flag_contraindications
{
  "icd10_codes": ["E11.65", "I10", "N18.3", "I25.10", "M81.0"],
  "medication_list": [
    "Metformin 1000 mg BID",
    "Lisinopril 20 mg daily",
    "Atorvastatin 40 mg daily",
    "Aspirin 81 mg daily",
    "Amlodipine 5 mg daily",
    "Empagliflozin 10 mg daily"
  ]
}
```

## Configuring in an MCP Client

### SSE Configuration (Prompt Opinion, etc.)
```json
{
  "mcpServers": {
    "clinical-decision-support": {
      "url": "http://localhost:3002/sse"
    }
  }
}
```

### Local stdio Configuration
```json
{
  "mcpServers": {
    "clinical-decision-support": {
      "command": "node",
      "args": [
        "/Users/aryandahiya/Desktop/Main Projects/Clinical Decision Support Server/index.js"
      ],
      "env": {
        "GEMINI_API_KEY": "YOUR_GEMINI_API_KEY_HERE"
      }
    }
  }
}
```

## Tech Stack

| Component | Technology |
|-----------|------------|
| Runtime | Node.js (ESM) |
| Framework | Express |
| Transport | SSE (Server-Sent Events) |
| AI Model | Gemini 2.5 Flash (raw fetch) |
| Protocol | Model Context Protocol (MCP) |

## Disclaimer

⚠️ This server uses **synthetic data only** and is built for hackathon/educational demonstration. It is **not** intended for real clinical decision-making. All patient data is fabricated. No protected health information (PHI) is stored, transmitted, or processed.
