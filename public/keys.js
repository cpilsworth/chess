const algorithm = { name: "ECDSA", namedCurve: "P-256" };
const encode = (buffer) => btoa(String.fromCharCode(...new Uint8Array(buffer)));
async function store(mode, operation) {
  const db = await new Promise((resolve, reject) => {
    const req = indexedDB.open("correspondence-keys", 1);
    req.onupgradeneeded = () => req.result.createObjectStore("seats");
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction("seats", mode);
      const req = operation(tx.objectStore("seats"));
      tx.oncomplete = () => resolve(req.result);
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}
export async function newKey() {
  const pair = await crypto.subtle.generateKey(algorithm, false, [
    "sign",
    "verify",
  ]);
  const key = encode(await crypto.subtle.exportKey("raw", pair.publicKey));
  await store("readwrite", (s) => s.add(pair.privateKey, key));
  return key;
}
export const removeKey = (key) => store("readwrite", (s) => s.delete(key));
export async function proof(id, record, nonce, purpose = "play") {
  const privateKey = await store("readonly", (s) => s.get(record.key));
  if (!privateKey) throw Error("seat");
  const bytes = new TextEncoder().encode(
    JSON.stringify(["chess-v1", id, record.you, purpose, nonce]),
  );
  const signature = encode(
    await crypto.subtle.sign(
      { name: "ECDSA", hash: "SHA-256" },
      privateKey,
      bytes,
    ),
  );
  return {
    type: "auth",
    seat: record.you,
    key: record.key,
    signature,
    purpose,
    legacy: record.token,
  };
}
export async function diagnostics(id) {
  const record = JSON.parse(localStorage.getItem("correspondence:" + id));
  if (!record?.key) throw Error("seat");
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(
      (location.protocol === "https:" ? "wss://" : "ws://") +
        location.host +
        "/api/games/" +
        id +
        "/socket",
    );
    const timer = setTimeout(() => ws.close(), 20000);
    ws.onclose = () => {
      clearTimeout(timer);
      reject(Error("seat"));
    };
    ws.onopen = () => ws.send(JSON.stringify({ v: 1, type: "hello" }));
    ws.onmessage = async ({ data }) => {
      try {
        const m = JSON.parse(data);
        if (m.type === "challenge")
          return ws.send(
            JSON.stringify({
              v: 1,
              ...(await proof(id, record, m.nonce, "diagnostics")),
            }),
          );
        if (m.type === "diagnostics") resolve(m);
      } catch (e) {
        reject(e);
      }
      ws.close();
    };
  });
}
