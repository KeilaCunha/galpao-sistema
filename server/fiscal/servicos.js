import { configFiscal, agoraFiscal, CODIGO_UF } from "./config.js";
import { obterWizard } from "./ambiente.js";
import { gerarDanfe } from "./danfe.js";
import { FalhaFiscal, mensagemRejeicao, mensagemSegura } from "./erros.js";
import { montarNFe } from "./mapper.js";
import { extrairElemento, lerProtocolo, montarProcNFe, procEvento } from "./procnfe.js";
import {
  atualizarNota,
  inserirEvento,
  inserirInutilizacao,
  diasAutorizados,
  diasRecebidos,
  definirPago,
  inserirNota,
  itensDosDias,
  lerEmitente,
  lerNota,
  produtoFiscal,
  proximaSequencia,
  reservarNumero,
  salvarDestinatario,
} from "./repositorio.js";
import {
  dentroDoPrazoCancelamento,
  soDigitos,
  validarDestinatario,
  validarEmitente,
  validarJustificativa,
  XCOND_USO,
} from "./validacao.js";

function senha() {
  return configFiscal().certPassword;
}

function falhaDe(erro) {
  if (erro instanceof FalhaFiscal) return erro;
  return new FalhaFiscal(mensagemSegura(erro, senha()), erro.status || 502);
}

function ehTimeout(erro) {
  const texto = `${erro?.code || ""} ${erro?.message || erro || ""}`.toLowerCase();
  return /timeout|timed out|econnreset|econnaborted|socket hang up|etimedout|aborted/.test(texto);
}

function autorizado(cstat) {
  return cstat === "100" || cstat === "150";
}

async function validarSchema(wizard, xml) {
  const resultado = await wizard.NFE_SchemaValidate(xml, "NFeAutorizacao", "validateSchemaJsBased");
  if (resultado && resultado.success === false) {
    const detalhe = resultado.message || resultado.errors?.[0]?.humanized || "XML fora do schema.";
    throw new FalhaFiscal(`O XML não passou na validação local e não foi enviado à SEFAZ. ${detalhe}`);
  }
}

function protocoloDoRetorno(retorno) {
  const xml = String(retorno?.xml || "");
  const lido = lerProtocolo(xml);
  const aninhado = retorno?.protNFe?.infProt || retorno?.protNFe || {};
  return {
    cStat: String(aninhado.cStat || lido.cStat || retorno?.cStat || ""),
    xMotivo: aninhado.xMotivo || lido.xMotivo || retorno?.xMotivo || "",
    nProt: aninhado.nProt || lido.nProt || retorno?.nProt || "",
    chNFe: aninhado.chNFe || lido.chNFe || retorno?.chNFe || "",
    xml,
  };
}

async function fecharAutorizada(id, xmlAssinado, protocolo) {
  const proc = montarProcNFe(xmlAssinado, extrairElemento(protocolo.xml, "protNFe") || protocolo.xml);
  let danfe = "";
  try {
    danfe = await gerarDanfe(proc, protocolo.chNFe);
  } catch (erro) {
    await atualizarNota(id, {
      status: "autorizada",
      cstat: protocolo.cStat,
      motivo: `${mensagemRejeicao(protocolo.cStat, protocolo.xMotivo)} O DANFE não saiu: ${mensagemSegura(erro, senha())}`,
      xmlProc: proc,
      nProt: protocolo.nProt,
      chave: protocolo.chNFe,
    });
    return { proc, danfe: "" };
  }
  await atualizarNota(id, {
    status: "autorizada",
    cstat: protocolo.cStat,
    motivo: mensagemRejeicao(protocolo.cStat, protocolo.xMotivo),
    xmlProc: proc,
    danfeBase64: danfe,
    nProt: protocolo.nProt,
    chave: protocolo.chNFe,
  });
  return { proc, danfe };
}

export async function statusServico() {
  const emitente = await lerEmitente();
  const wizard = await obterWizard(emitente.cnpj);
  const retorno = await wizard.NFE_ConsultaStatusServico();
  const cstat = String(retorno?.cStat || "");
  return {
    cstat,
    motivo: retorno?.xMotivo || "",
    uf: configFiscal().uf,
    ambiente: configFiscal().ambiente,
    operando: cstat === "107",
  };
}

export async function emitirNota({ data, datas, cliente, destinatario }) {
  const cfg = configFiscal();
  const emitente = await lerEmitente();
  validarEmitente(emitente);
  const dest = {
    nome: String(cliente || "").trim(),
    documento: destinatario?.documento || "",
    logradouro: destinatario?.logradouro || "",
    numero: destinatario?.numero || "",
    bairro: destinatario?.bairro || "",
    municipio: destinatario?.municipio || "",
    codigoMunicipio: destinatario?.codigoMunicipio || "",
    uf: destinatario?.uf || emitente.uf || "RJ",
    cep: destinatario?.cep || "",
  };
  if (!dest.nome) throw new FalhaFiscal("Informe o cliente da nota.");
  validarDestinatario(dest);
  const dias = [...new Set((Array.isArray(datas) && datas.length ? datas : [data]).map((dia) => String(dia || "").slice(0, 10)).filter(Boolean))].sort();
  if (!dias.length) throw new FalhaFiscal("Escolha ao menos um dia para a nota.");
  const ocupados = await diasAutorizados(dest.nome);
  const repetidos = dias.filter((dia) => ocupados.has(dia));
  if (repetidos.length) throw new FalhaFiscal(`Já existe NF-e autorizada em ${repetidos.join(", ")}.`);

  const vendaItens = await itensDosDias(dias, dest.nome);
  if (!vendaItens.length) throw new FalhaFiscal("Não há saída deste cliente nos dias escolhidos.");
  const venda = { itens: vendaItens, total: vendaItens.reduce((soma, item) => soma + item.valor, 0) };

  const itens = [];
  for (const item of venda.itens) {
    const fiscal = await produtoFiscal(item.mercadoria);
    if (!fiscal?.ncm) {
      throw new FalhaFiscal(`Informe o NCM de ${item.mercadoria}. A nota não foi enviada à SEFAZ.`);
    }
    itens.push({ ...item, fiscal });
  }
  await obterWizard(emitente.cnpj);

  const dataNota = dias[dias.length - 1];
  const datasNota = dias.join(",");
  const { numero } = await reservarNumero();
  const dhEmi = agoraFiscal();
  let nota;
  let total;
  try {
    ({ nota, total } = montarNFe({
      emitente: { ...emitente, serie: emitente.serie },
      destinatario: dest,
      itens,
      dias,
      numero,
      ambiente: cfg.ambiente,
      dhEmi,
    }));
  } catch (erro) {
    const id = await inserirNota({
      numero, serie: emitente.serie, data: dataNota, datas: datasNota, clienteNome: dest.nome, clienteDocumento: soDigitos(dest.documento),
      status: "erro_schema", cstat: "", motivo: mensagemSegura(erro, senha()), valorTotal: venda.total, dhEmi,
    });
    throw falhaDe(Object.assign(erro, { message: `${mensagemSegura(erro, senha())} O número ${numero} ficou reservado e pode ser inutilizado.`, notaId: id }));
  }

  let xmlAssinado = "";
  let chave = "";
  let xmlEnvio = "";
  try {
    const wizard = await obterWizard(emitente.cnpj);
    const gerado = await wizard.NFE_GerarXml(nota);
    const lista = Array.isArray(gerado?.nfes) ? gerado.nfes : [gerado?.nfes].filter(Boolean);
    xmlEnvio = gerado?.xmlEnviNFe || "";
    xmlAssinado = lista[0]?.xmlAssinado || xmlEnvio;
    chave = lista[0]?.chNFe || "";
    if (chave.length !== 44) throw new FalhaFiscal("A chave de acesso não saiu com 44 dígitos.");
    await validarSchema(wizard, xmlEnvio || xmlAssinado);
  } catch (erro) {
    const id = await inserirNota({
      chave, numero, serie: emitente.serie, data: dataNota, datas: datasNota, clienteNome: dest.nome, clienteDocumento: soDigitos(dest.documento),
      status: "erro_schema", motivo: mensagemSegura(erro, senha()), xmlEnviado: xmlAssinado, valorTotal: total, dhEmi,
    });
    const falha = falhaDe(erro);
    falha.message = `${falha.message} O número ${numero} não foi enviado e pode ser inutilizado.`;
    falha.notaId = id;
    throw falha;
  }

  const id = await inserirNota({
    chave, numero, serie: emitente.serie, data: dataNota, datas: datasNota, clienteNome: dest.nome, clienteDocumento: soDigitos(dest.documento),
    status: "enviando", xmlEnviado: xmlAssinado, valorTotal: total, dhEmi,
  });
  await salvarDestinatario({ ...dest, cliente: dest.nome });

  let retorno;
  try {
    const wizard = await obterWizard(emitente.cnpj);
    retorno = await wizard.NFE_Autorizacao(xmlEnvio || nota);
  } catch (erro) {
    if (!ehTimeout(erro)) {
      await atualizarNota(id, { status: "rejeitada", motivo: mensagemSegura(erro, senha()) });
      throw falhaDe(erro);
    }
    retorno = await consultarDepoisDoTimeout(emitente.cnpj, chave);
  }

  const protocolo = protocoloDoRetorno(retorno);
  if (!autorizado(protocolo.cStat)) {
    await atualizarNota(id, {
      status: protocolo.cStat === "217" ? "pendente" : "rejeitada",
      cstat: protocolo.cStat,
      motivo: mensagemRejeicao(protocolo.cStat, protocolo.xMotivo),
      chave: protocolo.chNFe || chave,
    });
    throw new FalhaFiscal(mensagemRejeicao(protocolo.cStat, protocolo.xMotivo), 422, {
      cstat: protocolo.cStat,
      motivo: protocolo.xMotivo,
    });
  }
  await fecharAutorizada(id, xmlAssinado, { ...protocolo, chNFe: protocolo.chNFe || chave });
  if (await diasRecebidos(dest.nome, dias)) await definirPago(id, true);
  return lerNota(id);
}

async function consultarDepoisDoTimeout(cnpj, chave) {
  const wizard = await obterWizard(cnpj);
  try {
    return await wizard.NFE_ConsultaProtocolo(chave);
  } catch (erro) {
    throw new FalhaFiscal(
      `A SEFAZ não respondeu a tempo. Consulte a chave ${chave} antes de emitir outra nota. ${mensagemSegura(erro, senha())}`,
      504,
    );
  }
}

export async function consultarNota(id) {
  const nota = await lerNota(id);
  if (!nota) throw new FalhaFiscal("Nota não encontrada.", 404);
  if (!nota.chave) throw new FalhaFiscal("Essa nota ainda não tem chave de acesso.");
  const emitente = await lerEmitente();
  const wizard = await obterWizard(emitente.cnpj);
  const retorno = await wizard.NFE_ConsultaProtocolo(nota.chave);
  const protocolo = protocoloDoRetorno(retorno);
  if (autorizado(protocolo.cStat) && nota.xmlEnviado) {
    await fecharAutorizada(id, nota.xmlEnviado, protocolo);
  } else {
    await atualizarNota(id, { cstat: protocolo.cStat, motivo: mensagemRejeicao(protocolo.cStat, protocolo.xMotivo) });
  }
  return lerNota(id);
}

export async function cancelarNota(id, justificativa) {
  const texto = validarJustificativa(justificativa, "A justificativa do cancelamento");
  const nota = await lerNota(id);
  if (!nota) throw new FalhaFiscal("Nota não encontrada.", 404);
  if (nota.status !== "autorizada") throw new FalhaFiscal("Só dá para cancelar nota autorizada.");
  if (!dentroDoPrazoCancelamento(nota.dhEmi)) {
    throw new FalhaFiscal("No Rio de Janeiro o cancelamento vale nas 24 horas seguintes à autorização.");
  }
  const emitente = await lerEmitente();
  const wizard = await obterWizard(emitente.cnpj);
  const retorno = await wizard.NFE_Cancelamento({
    idLote: Number(String(Date.now()).slice(-12)),
    modelo: "55",
    evento: [{
      tpAmb: configFiscal().ambiente,
      cOrgao: CODIGO_UF[emitente.uf] || CODIGO_UF.RJ,
      CNPJ: soDigitos(emitente.cnpj),
      chNFe: nota.chave,
      dhEvento: agoraFiscal(),
      tpEvento: "110111",
      nSeqEvento: 1,
      verEvento: "1.00",
      detEvento: {
        descEvento: "Cancelamento",
        nProt: nota.nProt,
        xJust: texto.slice(0, 255),
      },
    }],
  });
  const protocolo = protocoloDoRetorno(retorno);
  const xml = procEvento(protocolo.xml);
  await inserirEvento({ notaId: id, tipo: "110111", sequencia: 1, justificativa: texto, cstat: protocolo.cStat, motivo: protocolo.xMotivo, xmlProc: xml });
  if (protocolo.cStat !== "135" && protocolo.cStat !== "155") {
    throw new FalhaFiscal(mensagemRejeicao(protocolo.cStat, protocolo.xMotivo), 422, { cstat: protocolo.cStat });
  }
  await atualizarNota(id, { status: "cancelada", cstat: protocolo.cStat, motivo: mensagemRejeicao(protocolo.cStat, protocolo.xMotivo) });
  return lerNota(id);
}

export async function cartaCorrecao(id, correcao) {
  const texto = validarJustificativa(correcao, "A correção");
  const nota = await lerNota(id);
  if (!nota) throw new FalhaFiscal("Nota não encontrada.", 404);
  if (nota.status !== "autorizada") throw new FalhaFiscal("A carta de correção só vale para nota autorizada.");
  const emitente = await lerEmitente();
  const sequencia = await proximaSequencia(id, "110110");
  const wizard = await obterWizard(emitente.cnpj);
  const retorno = await wizard.NFE_CartaDeCorrecao({
    idLote: Number(String(Date.now()).slice(-12)),
    evento: [{
      cOrgao: CODIGO_UF[emitente.uf] || CODIGO_UF.RJ,
      tpAmb: configFiscal().ambiente,
      CNPJ: soDigitos(emitente.cnpj),
      chNFe: nota.chave,
      dhEvento: agoraFiscal(),
      tpEvento: "110110",
      nSeqEvento: sequencia,
      verEvento: "1.00",
      detEvento: {
        descEvento: "Carta de Correcao",
        xCorrecao: texto,
        xCondUso: XCOND_USO,
      },
    }],
  });
  const protocolo = protocoloDoRetorno(retorno);
  await inserirEvento({
    notaId: id, tipo: "110110", sequencia, justificativa: texto, cstat: protocolo.cStat,
    motivo: protocolo.xMotivo, xmlProc: procEvento(protocolo.xml),
  });
  if (protocolo.cStat !== "135") {
    throw new FalhaFiscal(mensagemRejeicao(protocolo.cStat, protocolo.xMotivo), 422, { cstat: protocolo.cStat });
  }
  return { cstat: protocolo.cStat, motivo: mensagemRejeicao(protocolo.cStat, protocolo.xMotivo), sequencia };
}

export async function inutilizarFaixa({ serie, numeroIni, numeroFim, justificativa }) {
  const texto = validarJustificativa(justificativa, "A justificativa da inutilização");
  const inicio = Number(numeroIni);
  const fim = Number(numeroFim);
  if (!Number.isInteger(inicio) || !Number.isInteger(fim) || inicio <= 0 || fim < inicio) {
    throw new FalhaFiscal("Informe uma faixa de numeração válida.");
  }
  const emitente = await lerEmitente();
  validarEmitente(emitente);
  const wizard = await obterWizard(emitente.cnpj);
  const ano = agoraFiscal().slice(2, 4);
  const retorno = await wizard.NFE_Inutilizacao({
    cUF: CODIGO_UF[emitente.uf] || CODIGO_UF.RJ,
    CNPJ: soDigitos(emitente.cnpj),
    ano,
    mod: "55",
    serie: String(serie || emitente.serie || 1),
    nNFIni: String(inicio),
    nNFFin: String(fim),
    xJust: texto.slice(0, 255),
  });
  const protocolo = protocoloDoRetorno(retorno);
  await inserirInutilizacao({
    serie: Number(serie || emitente.serie || 1),
    numeroIni: inicio,
    numeroFim: fim,
    ano,
    justificativa: texto,
    cstat: protocolo.cStat,
    motivo: protocolo.xMotivo,
    xmlProc: String(retorno?.xml || ""),
  });
  if (protocolo.cStat !== "102") {
    throw new FalhaFiscal(mensagemRejeicao(protocolo.cStat, protocolo.xMotivo), 422, { cstat: protocolo.cStat });
  }
  return { cstat: protocolo.cStat, motivo: protocolo.xMotivo || "Inutilização homologada." };
}
