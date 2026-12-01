import { FalhaFiscal } from "./erros.js";

export function extrairElemento(xml, tag) {
  const re = new RegExp(`<(?:\\w+:)?${tag}\\b[\\s\\S]*?</(?:\\w+:)?${tag}>`, "i");
  const achado = String(xml || "").match(re);
  return achado ? achado[0] : "";
}

export function lerCampo(xml, tag) {
  const re = new RegExp(`<(?:\\w+:)?${tag}>([^<]*)</(?:\\w+:)?${tag}>`, "i");
  const achado = String(xml || "").match(re);
  return achado ? achado[1].trim() : "";
}

export function lerProtocolo(xml) {
  const bloco = extrairElemento(xml, "infProt") || String(xml || "");
  return {
    cStat: lerCampo(bloco, "cStat"),
    xMotivo: lerCampo(bloco, "xMotivo"),
    nProt: lerCampo(bloco, "nProt"),
    chNFe: lerCampo(bloco, "chNFe"),
  };
}

export function montarProcNFe(xmlAssinado, protXml) {
  const origem = String(xmlAssinado || "");
  if (origem.includes("<nfeProc")) return origem;
  const nfe = extrairElemento(origem, "NFe") || origem;
  let prot = String(protXml || "");
  if (prot && !prot.includes("<protNFe")) {
    const interno = extrairElemento(prot, "protNFe");
    prot = interno || (prot.includes("<infProt") ? `<protNFe versao="4.00">${extrairElemento(prot, "infProt")}</protNFe>` : "");
  } else if (prot.includes("<protNFe")) {
    prot = extrairElemento(prot, "protNFe");
  }
  if (!nfe.includes("<Signature")) {
    throw new FalhaFiscal("O XML assinado não contém a assinatura digital.");
  }
  if (!prot.includes("<protNFe")) {
    throw new FalhaFiscal("A SEFAZ não devolveu o protocolo de autorização.");
  }
  return `<?xml version="1.0" encoding="UTF-8"?><nfeProc versao="4.00" xmlns="http://www.portalfiscal.inf.br/nfe">${nfe}${prot}</nfeProc>`;
}

export function procEvento(xmlRetorno) {
  const origem = String(xmlRetorno || "");
  if (origem.includes("<procEventoNFe")) return extrairElemento(origem, "procEventoNFe") || origem;
  const evento = extrairElemento(origem, "evento");
  const ret = extrairElemento(origem, "retEvento");
  if (!evento || !ret) return origem;
  return `<procEventoNFe versao="1.00" xmlns="http://www.portalfiscal.inf.br/nfe">${evento}${ret}</procEventoNFe>`;
}
