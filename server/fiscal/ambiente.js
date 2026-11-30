import fs from "node:fs";
import path from "node:path";
import { carregarChaveA1 } from "./certificado.js";
import { configFiscal, pastaFiscal } from "./config.js";
import { FalhaFiscal, mensagemSegura } from "./erros.js";

let wizard = null;
let marca = "";

export async function obterWizard(cnpj) {
  const cfg = configFiscal();
  carregarChaveA1();
  const documento = String(cnpj || "").replace(/\D/g, "");
  if (documento.length !== 14 && documento.length !== 11) {
    throw new FalhaFiscal("O CNPJ do emitente precisa estar cadastrado para falar com a SVRS.");
  }
  const atual = `${cfg.ambiente}|${cfg.uf}|${cfg.certPath}|${documento}`;
  if (wizard && marca === atual) return wizard;
  let NFeWizard;
  try {
    ({ default: NFeWizard } = await import("nfewizard-io"));
  } catch (erro) {
    throw new FalhaFiscal(
      `A biblioteca de NF-e não carregou neste servidor. ${mensagemSegura(erro)}`,
      503,
    );
  }
  const instancia = new NFeWizard();
  const pasta = pastaFiscal();
  await instancia.NFE_LoadEnvironment({
    config: {
      dfe: {
        baixarXMLDistribuicao: false,
        armazenarXMLAutorizacao: true,
        pathXMLAutorizacao: path.join(pasta, "autorizacao"),
        armazenarXMLRetorno: true,
        pathXMLRetorno: path.join(pasta, "retorno"),
        armazenarXMLConsulta: true,
        pathXMLConsulta: path.join(pasta, "consulta"),
        armazenarXMLConsultaComTagSoap: false,
        armazenarRetornoEmJSON: false,
        pathCertificado: cfg.certPath,
        senhaCertificado: cfg.certPassword,
        UF: cfg.uf,
        CPFCNPJ: documento,
      },
      nfe: {
        ambiente: cfg.ambiente,
        versaoDF: "4.00",
      },
      lib: {
        connection: { timeout: 30000 },
        log: { exibirLogNoConsole: false, armazenarLogs: false },
        useForSchemaValidation: "validateSchemaJsBased",
      },
    },
  });
  for (const nome of ["autorizacao", "retorno", "consulta"]) {
    fs.mkdirSync(path.join(pasta, nome), { recursive: true });
  }
  wizard = instancia;
  marca = atual;
  return wizard;
}

export function esquecerWizard() {
  wizard = null;
  marca = "";
}
