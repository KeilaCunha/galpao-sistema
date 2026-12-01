import fs from "node:fs";
import path from "node:path";
import { pastaFiscal } from "./config.js";
import { FalhaFiscal, mensagemSegura } from "./erros.js";

export async function gerarDanfe(procXml, chave) {
  let NFE_GerarDanfe;
  try {
    ({ NFE_GerarDanfe } = await import("@nfewizard/danfe"));
  } catch (erro) {
    throw new FalhaFiscal(`Não foi possível carregar o gerador de DANFE. ${mensagemSegura(erro)}`, 503);
  }
  const destino = path.join(pastaFiscal(), `DANFE-${chave}.pdf`);
  const resultado = await NFE_GerarDanfe({
    data: procXml,
    chave,
    outputPath: destino,
  });
  if (resultado && resultado.success === false) {
    throw new Error(resultado.message || "Não foi possível gerar o DANFE.");
  }
  if (!fs.existsSync(destino)) {
    throw new Error("O DANFE não foi gravado.");
  }
  return fs.readFileSync(destino).toString("base64");
}
