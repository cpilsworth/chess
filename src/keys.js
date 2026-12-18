const decode = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
async function importKey(key) {
  if (typeof key !== "string" || key.length !== 88) throw Error("invalid key");
  const raw = decode(key);
  if (
    raw.length !== 65 ||
    raw[0] !== 4 ||
    btoa(String.fromCharCode(...raw)) !== key
  )
    throw Error("invalid key");
  return crypto.subtle.importKey(
    "raw",
    raw,
    { name: "ECDSA", namedCurve: "P-256" },
    false,
    ["verify"],
  );
}
export async function validKey(key) {
  try {
    await importKey(key);
    return true;
  } catch {
    return false;
  }
}
export async function verify(id, m, nonce) {
  if (
    !nonce ||
    !["white", "black"].includes(m.seat) ||
    !["play", "diagnostics"].includes(m.purpose) ||
    typeof m.signature !== "string" ||
    m.signature.length !== 88
  )
    return false;
  try {
    const bytes = new TextEncoder().encode(
      JSON.stringify(["chess-v1", id, m.seat, m.purpose, nonce]),
    );
    return await crypto.subtle.verify(
      { name: "ECDSA", hash: "SHA-256" },
      await importKey(m.key),
      decode(m.signature),
      bytes,
    );
  } catch {
    return false;
  }
}
