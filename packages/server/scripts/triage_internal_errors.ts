#!/usr/bin/env bun
import { getDb } from '../db'
import {
  formatTriageReportMarkdown,
  triageInternalErrors,
} from '../lib/internal-error-triage'

const DEFAULT_DAYS_WINDOW = 30
const DEFAULT_TOP_STEMS = 5

function parseFlag(name: string, fallback: number): number {
  const index = process.argv.indexOf(`--${name}`)
  if (index === -1) return fallback
  const raw = process.argv[index + 1]
  if (raw === undefined) return fallback
  const parsed = Number(raw)
  if (!Number.isFinite(parsed) || parsed < 0) return fallback
  return Math.floor(parsed)
}

const daysWindow = parseFlag('days', DEFAULT_DAYS_WINDOW)
const topStems = parseFlag('top', DEFAULT_TOP_STEMS)

const db = getDb()
const report = triageInternalErrors({ db, daysWindow, topStems })
console.log(formatTriageReportMarkdown(report))
