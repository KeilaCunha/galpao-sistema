export class FalhaFiscal extends Error {
  constructor(message, status = 422, extra = {}) {
    super(message);
    this.status = status;
    this.cstat = extra.cstat ? String(extra.cstat) : "";
    this.motivo = extra.motivo || message;
  }
}

export function mensagemSegura(erro, senha = "") {
  const bruto = erro instanceof Error ? erro.message : String(erro ?? "");
  let texto = bruto;
  if (senha) texto = texto.split(senha).join("");
  texto = texto.replace(/senhaCertificado[^,\n]*/gi, "senha do certificado omitida");
  texto = texto.replace(/\s+/g, " ").trim().slice(0, 600);
  return texto || "Não foi possível concluir a operação fiscal.";
}

const AMIGAVEL = {
  100: "Autorizado o uso da NF-e.",
  107: "Serviço da SVRS em operação.",
  135: "Evento registrado e vinculado à NF-e.",
  155: "Cancelamento homologado fora de prazo.",
  204: "Essa numeração já foi autorizada. Consulte a chave antes de emitir de novo.",
  217: "A SEFAZ ainda não encontrou essa chave.",
  225: "A SEFAZ recusou o arquivo. Confira os dados com o contador.",
  228: "A data de emissão está fora do prazo aceito pela SEFAZ.",
  301: "Uso denegado por irregularidade do emitente.",
  302: "Uso denegado por irregularidade do destinatário.",
  383: "CFOP incompatível com esta operação.",
  539: "Duplicidade de NF-e com diferença na chave. Não emita de novo antes de consultar.",
  778: "NCM inexistente. Corrija o código com o contador.",
};

export function mensagemRejeicao(cstat, motivo) {
  const codigo = String(cstat || "");
  const amigavel = AMIGAVEL[codigo];
  const detalhe = String(motivo || "").trim();
  if (amigavel && detalhe && !amigavel.includes(detalhe)) return `${amigavel} (${codigo}: ${detalhe})`;
  if (amigavel) return amigavel;
  if (codigo && detalhe) return `A nota foi rejeitada (${codigo}): ${detalhe}`;
  return detalhe || "A SEFAZ recusou a nota.";
}
