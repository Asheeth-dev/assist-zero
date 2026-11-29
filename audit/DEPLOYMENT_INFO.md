# Deployment Information
- **Primary Deployment Mode:** Local Production Build (FastAPI + Pre-built Vite Static Assets)
- **Public Tunnel Option (if remote URL needed):** Cloudflare Quick Tunnel (cloudflared tunnel --url http://localhost:8000)
- **Repository:** https://github.com/kanikarawat27/assist-zero (branch: main)
- **Required Environment Variables (Names Only):**
  - INVIGILATOR_PASSCODE_HASH
  - ANTHROPIC_API_KEY (optional — falls back cleanly to offline deterministic command rules)
  - WISPR_API_KEY (optional — falls back cleanly to mock/browser dictation)
