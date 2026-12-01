import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const raiz = path.dirname(fileURLToPath(import.meta.url));

export const CODIGO_UF = {
  AC: 12, AL: 27, AM: 13, AP: 16, BA: 29, CE: 23, DF: 53, ES: 32, GO: 52,
  MA: 21, MG: 31, MS: 50, MT: 51, PA: 15, PB: 25, PE: 26, PI: 22, PR: 41,
  RJ: 33, RN: 24, RO: 11, RR: 14, RS: 43, SC: 42, SE: 28, SP: 35, TO: 17,
};

export function configFiscal() {
  const ambiente = Number(process.env.NFE_AMBIENTE || 2);
  const uf = String(process.env.NFE_UF || "RJ").trim().toUpperCase();
  return {
    ambiente: ambiente === 1 ? 1 : 2,
    uf: CODIGO_UF[uf] ? uf : "RJ",
    certPath: String(process.env.NFE_CERT_PATH || "").trim(),
    certPassword: String(process.env.NFE_CERT_PASSWORD || ""),
  };
}

export function pastaFiscal() {
  const dir = path.join(raiz, "arquivos");
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

export function agoraFiscal() {
  const partes = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date());
  const p = Object.fromEntries(partes.filter((item) => item.type !== "literal").map((item) => [item.type, item.value]));
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:${p.second}-03:00`;
}
