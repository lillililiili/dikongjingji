// vite.config.ts runs in Node, but the App's tsconfig has no Node types (they would change
// setTimeout and friends for the App code). Only what the build config uses is declared here.
declare module 'node:fs' {
  export function rmSync(path: string, options?: { recursive?: boolean; force?: boolean }): void
}

declare module 'node:path' {
  export function resolve(...paths: string[]): string
  export const sep: '/' | '\\'
}

declare module 'node:child_process' {
  export function spawnSync(
    command: string,
    args?: readonly string[],
    options?: { stdio?: 'inherit' | 'pipe' | 'ignore'; cwd?: string },
  ): { status: number | null; error?: Error }
}
