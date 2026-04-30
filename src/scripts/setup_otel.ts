#!/usr/bin/env bun
import { readFileSync, writeFileSync, existsSync, mkdirSync } from "fs";
import { homedir } from "os";
import { join } from "path";

const CC_DIR = process.env.CC_DIR ?? join(homedir(), ".claude");
const PORT = process.env.PORT ?? "8765";
const SETTINGS_PATH = join(CC_DIR, "settings.json");
const ENDPOINT = `http://127.0.0.1:${PORT}`;

console.log("\nClaude Code Command Centre — OTEL setup\n");
console.log("This wizard adds OTEL environment variables to ~/.claude/settings.json");
console.log("so Claude Code sends telemetry to the dashboard.\n");

// Load existing settings
let settings: Record<string, unknown> = {};
if (existsSync(SETTINGS_PATH)) {
  try {
    settings = JSON.parse(readFileSync(SETTINGS_PATH, "utf8")) as Record<string, unknown>;
    console.log(`Found existing settings at ${SETTINGS_PATH}`);
  } catch {
    console.error(`Could not parse ${SETTINGS_PATH} — aborting`);
    process.exit(1);
  }
} else {
  console.log(`Creating new settings file at ${SETTINGS_PATH}`);
  mkdirSync(CC_DIR, { recursive: true });
}

// Check for existing OTEL config
const env = (settings["env"] as Record<string, string> | undefined) ?? {};
if (env["OTEL_EXPORTER_OTLP_ENDPOINT"]) {
  console.log(`OTEL already configured: ${env["OTEL_EXPORTER_OTLP_ENDPOINT"]}`);
  const proceed = prompt("Overwrite? (y/N): ");
  if (proceed?.toLowerCase() !== "y") {
    console.log("Aborted.");
    process.exit(0);
  }
}

const confirm = prompt(`Add OTEL config pointing to ${ENDPOINT}? (Y/n): `);
if (confirm?.toLowerCase() === "n") {
  console.log("Aborted.");
  process.exit(0);
}

settings["env"] = {
  ...env,
  OTEL_EXPORTER_OTLP_ENDPOINT: ENDPOINT,
  OTEL_EXPORTER_OTLP_PROTOCOL: "http/json",
  OTEL_SERVICE_NAME: "claude-code",
};

writeFileSync(SETTINGS_PATH, JSON.stringify(settings, null, 2) + "\n");

console.log(`\nWritten to ${SETTINGS_PATH}`);
console.log("\nNext steps:");
console.log("  1. Make sure the dashboard is running: ./cc start");
console.log("  2. Restart Claude Code in any open sessions");
console.log("  3. Check telemetry arrives: ./cc doctor\n");
