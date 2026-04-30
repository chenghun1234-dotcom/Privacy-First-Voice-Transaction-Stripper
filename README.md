# Privacy-First Voice Transaction Stripper

A privacy-centric, deterministic PII scrubbing engine designed for 2026 data security requirements.

## Features
- **Deterministic Scrubbing**: Regex + Trie matching (No AI models used).
- **Edge Deployment**: Optimized for Cloudflare Workers.
- **Dynamic Keywords**: Custom PII keywords stored in Cloudflare KV.
- **Anonymized Analytics**: Transaction trends logged safely in Cloudflare D1.
- **Global Support**: Optimized for English PII and global transaction patterns.

## Tech Stack
- Cloudflare Workers
- TypeScript
- Cloudflare KV
- Cloudflare D1

## Setup
1. `npm install`
2. `npx wrangler deploy`
