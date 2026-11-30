import fs from "node:fs";
import forge from "node-forge";
import { configFiscal } from "./config.js";
import { FalhaFiscal } from "./erros.js";

let memoria = null;

function abrirPfx(caminho, senha) {
  const binario = fs.readFileSync(caminho);
  const der = forge.util.createBuffer(binario.toString("binary"));
  const asn1 = forge.asn1.fromDer(der);
  try {
    return forge.pkcs12.pkcs12FromAsn1(asn1, false, senha);
  } catch {
    throw new FalhaFiscal("Não foi possível abrir o certificado A1. Confira o arquivo e a senha.", 400);
  }
}

function primeiroBag(p12, oid) {
  const bags = p12.getBags({ bagType: oid })[oid] || [];
  return bags[0] || null;
}

export function carregarChaveA1() {
  const cfg = configFiscal();
  if (!cfg.certPath || !cfg.certPassword) {
    throw new FalhaFiscal("Configure o certificado A1 no servidor antes de falar com a SEFAZ.", 503);
  }
  if (!fs.existsSync(cfg.certPath)) {
    throw new FalhaFiscal("O arquivo do certificado A1 não foi encontrado no servidor.", 503);
  }
  const stat = fs.statSync(cfg.certPath);
  if (memoria && memoria.caminho === cfg.certPath && memoria.tamanho === stat.size && memoria.alterado === stat.mtimeMs) {
    return resumo(memoria);
  }
  const p12 = abrirPfx(cfg.certPath, cfg.certPassword);
  const certBag = primeiroBag(p12, forge.pki.oids.certBag);
  const chaveBag = primeiroBag(p12, forge.pki.oids.pkcs8ShroudedKeyBag) || primeiroBag(p12, forge.pki.oids.keyBag);
  if (!certBag?.cert || !chaveBag?.key) {
    throw new FalhaFiscal("O arquivo não tem certificado e chave privada A1.", 400);
  }
  memoria = {
    caminho: cfg.certPath,
    tamanho: stat.size,
    alterado: stat.mtimeMs,
    certificado: certBag.cert,
    chave: chaveBag.key,
    titular: certBag.cert.subject.getField("CN")?.value || "",
    validoDe: certBag.cert.validity.notBefore,
    validoAte: certBag.cert.validity.notAfter,
  };
  return resumo(memoria);
}

function resumo(info) {
  const ate = info.validoAte instanceof Date ? info.validoAte : new Date(info.validoAte);
  const dias = Math.floor((ate.getTime() - Date.now()) / 86400000);
  return {
    configurado: true,
    titular: info.titular,
    validoDe: info.validoDe instanceof Date ? info.validoDe.toISOString() : "",
    validoAte: ate.toISOString(),
    dias,
    vencido: dias < 0,
    chaveEmMemoria: Boolean(info.chave),
  };
}

export function resumoCertificado() {
  const cfg = configFiscal();
  if (!cfg.certPath || !cfg.certPassword) {
    return { configurado: false, chaveEmMemoria: false, vencido: false, dias: null, titular: "", validoAte: "" };
  }
  return carregarChaveA1();
}
