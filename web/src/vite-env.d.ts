/// <reference types="vite/client" />

// TypeScript 7 rejects side-effect imports it cannot resolve (TS2882), which includes the
// `import './x.css'` form used in src/main.tsx. The Vite client types declare `*.css` (and
// images / fonts / workers) as modules, so those imports type-check the way Vite resolves them.
