// The policy every sealed page runs under: an artifact (artifacts/seal.ts) and a script (codemode/run.ts). Inline code,
// data: and blob: only, so nothing it loads or sends can reach the network, and no eval. A worker made from a blob
// inherits it, so the script inside one is held to it too.
export const SEALED_CSP = "default-src 'unsafe-inline' data: blob:";
