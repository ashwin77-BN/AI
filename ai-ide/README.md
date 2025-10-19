# AI IDE

A lightweight AI-powered in-browser code editor inspired by Cursor, Bolt, and Lovable. Built with Next.js, Tailwind, Monaco, Zustand, and OpenAI.

## Features
- File explorer with safe project-root sandbox
- Monaco editor with tabs, language inference
- Save/open files via secure API
- Chat panel with streaming AI responses (SSE)

## Getting Started

1. Install dependencies:
```bash
pnpm install
```

2. Set environment:
```bash
export OPENAI_API_KEY=your_key_here
```

3. Run dev server:
```bash
pnpm dev
# opens at http://localhost:3010
```

## Notes
- Filesystem access is restricted to the project root and ignores heavy/system dirs.
- Update `inferLanguageFromPath` in `src/utils/language.ts` to extend language support.
