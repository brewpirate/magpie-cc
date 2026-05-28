/**
 * Ambient declaration so TypeScript treats `import './app.css'` as a valid
 * side-effect module rather than an unresolved import. Vite handles the CSS
 * at build time; this just stops `tsc` from erroring on the bare import.
 */
declare module '*.css' {}
