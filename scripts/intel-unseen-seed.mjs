#!/usr/bin/env node
/**
 * Seals the unseen evaluation set (docs/intelligence/PHASE_B4_REVIEW.md → Independent evaluation): writes a random
 * seed to evals/intel/unseen/SEED once, and prints only its SHA-256 (recorded in the freeze manifest). The seed is not
 * printed, and the households it generates are not looked at, until the evaluation has run.
 */
import { createHash, randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';

const FILE = 'evals/intel/unseen/SEED';
mkdirSync('evals/intel/unseen', { recursive: true });
if (!existsSync(FILE)) writeFileSync(FILE, randomBytes(16).toString('hex'));
console.log(`sealed seed sha256 ${createHash('sha256').update(readFileSync(FILE, 'utf8')).digest('hex')}`);
