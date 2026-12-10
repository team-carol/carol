/**
 * 디스코드 이벤트 웹후크(`POST /discord/events`). 앱을 내 계정에 추가한 것(APPLICATION_AUTHORIZED, integration_type 1)은
 * 게이트웨이로 오지 않아 이걸로 받는다 → 봇이 그 사람에게 시작 안내 DM(src/bot/welcome.ts welcomeUser).
 * - 개발자 포털 → Webhooks → Endpoint URL 에 `{baseUrl}/discord/events` 를 넣고, Events 를 켜서 APPLICATION_AUTHORIZED 를 고른다.
 * - 요청은 앱의 Public Key(verify_key)로 서명을 확인한다(Ed25519, 서명 대상 = X-Signature-Timestamp + 원문 본문).
 *   틀리면 401(디스코드가 일부러 틀린 서명을 보내 확인하고, 통과시키면 주소를 지운다). PING(type 0)과 이벤트는 본문 없이 204, 3초 안에.
 * - 공개 키와 처리 함수는 봇이 넣는다(setDiscordEventHandler). 웹만 띄우면(npm run dev:web) 503.
 */
import * as crypto from "crypto";
import type * as http from "http";

/** Ed25519 공개 키(32바이트)를 Node 가 읽는 SPKI DER 로 감싸는 앞부분. */
const ED25519_SPKI_PREFIX = Buffer.from("302a300506032b6570032100", "hex");
const MAX_EVENT_BYTES = 64 * 1024;

let publicKey: crypto.KeyObject | null = null;
let onAuthorized: ((data: unknown) => void) | null = null;

/** 공개 키(앱의 verify_key, hex 64자)를 KeyObject 로. 모양이 틀리면 null. */
export function ed25519PublicKey(hex: string): crypto.KeyObject | null {
  if (!/^[0-9a-f]{64}$/i.test(hex)) return null;
  try {
    return crypto.createPublicKey({ key: Buffer.concat([ED25519_SPKI_PREFIX, Buffer.from(hex, "hex")]), format: "der", type: "spki" });
  } catch {
    return null;
  }
}

/** 디스코드 요청 서명 확인: Ed25519(timestamp + 원문 본문). */
export function verifyDiscordSignature(key: crypto.KeyObject, signatureHex: string, timestamp: string, body: Buffer): boolean {
  if (!/^[0-9a-f]{128}$/i.test(signatureHex) || !timestamp) return false;
  try {
    return crypto.verify(null, Buffer.concat([Buffer.from(timestamp, "utf8"), body]), key, Buffer.from(signatureHex, "hex"));
  } catch {
    return false;
  }
}

/** 봇이 시작할 때(명령 등록 때 앱 정보를 읽으며) 공개 키와 APPLICATION_AUTHORIZED 처리 함수를 넣는다. */
export function setDiscordEventHandler(verifyKeyHex: string, handler: (data: unknown) => void): void {
  publicKey = ed25519PublicKey(verifyKeyHex);
  onAuthorized = handler;
  if (!publicKey) console.warn("[discord-events] 앱 공개 키를 읽지 못해 이벤트 웹후크를 받지 않는다");
}

function readRaw(req: http.IncomingMessage): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []; let size = 0;
    req.on("data", (c: Buffer) => { size += c.length; if (size > MAX_EVENT_BYTES) { reject(new Error("body_too_large")); req.destroy(); return; } chunks.push(c); });
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

/** 이벤트 웹후크 요청 하나. 응답을 먼저 보내고(204) 처리는 뒤에서 한다. */
export async function handleDiscordEventRequest(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
  if (!publicKey || !onAuthorized) { res.writeHead(503); res.end(); return; }
  let raw: Buffer;
  try { raw = await readRaw(req); } catch { res.writeHead(413); res.end(); return; }
  const signature = String(req.headers["x-signature-ed25519"] ?? "");
  const timestamp = String(req.headers["x-signature-timestamp"] ?? "");
  if (!verifyDiscordSignature(publicKey, signature, timestamp, raw)) { res.writeHead(401); res.end("invalid request signature"); return; }
  let body: { type?: number; event?: { type?: string; data?: unknown } };
  try { body = JSON.parse(raw.toString("utf8")); } catch { res.writeHead(400); res.end(); return; }
  res.writeHead(204);
  res.end();
  if (body.type === 1 && body.event?.type === "APPLICATION_AUTHORIZED") {
    try { onAuthorized(body.event.data); } catch (e) { console.error("[discord-events]", e); }
  }
}
