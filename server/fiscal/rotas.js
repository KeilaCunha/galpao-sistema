import { mensagemSegura } from "./erros.js";
import { resumoCertificado } from "./certificado.js";
import { configFiscal } from "./config.js";
import {
  apagarLancamento,
  inserirLancamento,
  lerEmitente,
  lerNota,
  listarDestinatarios,
  listarLancamentos,
  listarNotas,
  listarPagamentos,
  listarProdutosFiscais,
  listarEnvios,
  listarRecebimentos,
  listarValoresCaixa,
  definirRecebimento,
  enviarParaFinanceiro,
  salvarValorCaixa,
  salvarEmitente,
  salvarProdutoFiscal,
  vendasDoDia,
} from "./repositorio.js";
import { cancelarNota, cartaCorrecao, consultarNota, emitirNota, inutilizarFaixa, statusServico } from "./servicos.js";

function responder(res, erro) {
  const status = Number(erro.status) || 500;
  const texto = mensagemSegura(erro, process.env.NFE_CERT_PASSWORD || "");
  if (status >= 500) console.error("fiscal:", texto);
  res.status(status).json({ erro: texto, cstat: erro.cstat || undefined });
}

function fiscal(fn) {
  return async (req, res) => {
    try {
      await fn(req, res);
    } catch (erro) {
      responder(res, erro);
    }
  };
}

export function rotasFiscais(app, { autenticado, exigirPermissao }) {
  const guard = [...autenticado, exigirPermissao("financeiro")];

  app.get("/api/fiscal/painel", ...guard, fiscal(async (req, res) => {
    const data = String(req.query.data || "").slice(0, 10);
    let certificado = { configurado: false, chaveEmMemoria: false };
    try {
      certificado = resumoCertificado();
    } catch (erro) {
      certificado = { configurado: false, chaveEmMemoria: false, erro: mensagemSegura(erro, process.env.NFE_CERT_PASSWORD || "") };
    }
    res.json({
      ambiente: configFiscal().ambiente,
      uf: configFiscal().uf,
      emitente: await lerEmitente(),
      certificado,
      produtos: await listarProdutosFiscais(),
      destinatarios: await listarDestinatarios(),
      vendas: data ? await vendasDoDia(data) : [],
      notas: await listarNotas(null),
      recebimentos: await listarRecebimentos(),
      envios: await listarEnvios(),
      precos: await listarValoresCaixa(),
      entradas: data ? await listarLancamentos(data) : [],
    });
  }));

  app.put("/api/fiscal/emitente", ...guard, fiscal(async (req, res) => {
    res.json(await salvarEmitente(req.body || {}));
  }));

  app.put("/api/fiscal/produtos", ...guard, fiscal(async (req, res) => {
    res.json(await salvarProdutoFiscal(req.body || {}));
  }));

  app.get("/api/fiscal/pagamentos", ...guard, fiscal(async (_req, res) => {
    res.json(await listarPagamentos());
  }));

  app.put("/api/fiscal/precos", ...guard, fiscal(async (req, res) => {
    res.json(await salvarValorCaixa(req.body?.data, req.body?.mercadoria, req.body?.valor));
  }));

  app.post("/api/fiscal/financeiro", ...guard, fiscal(async (req, res) => {
    const datas = Array.isArray(req.body?.datas) ? req.body.datas : [req.body?.data];
    res.status(201).json(await enviarParaFinanceiro(req.body?.cliente, datas));
  }));

  app.put("/api/fiscal/recebimento", ...guard, fiscal(async (req, res) => {
    const datas = Array.isArray(req.body?.datas) ? req.body.datas : [req.body?.data];
    res.json(await definirRecebimento(req.body?.cliente, datas, Boolean(req.body?.recebido)));
  }));

  app.get("/api/fiscal/status", ...guard, fiscal(async (_req, res) => {
    res.json(await statusServico());
  }));

  app.post("/api/fiscal/notas", ...guard, fiscal(async (req, res) => {
    const nota = await emitirNota({
      data: String(req.body?.data || "").slice(0, 10),
      datas: req.body?.datas,
      cliente: req.body?.cliente,
      destinatario: req.body?.destinatario || {},
    });
    res.status(201).json({
      id: nota.id,
      chave: nota.chave,
      numero: nota.numero,
      status: nota.status,
      cstat: nota.cstat,
      motivo: nota.motivo,
      valorTotal: nota.valorTotal,
      temDanfe: nota.temDanfe,
      temXml: nota.temXml,
    });
  }));

  app.post("/api/fiscal/notas/:id/consultar", ...guard, fiscal(async (req, res) => {
    const nota = await consultarNota(req.params.id);
    res.json({ id: nota.id, status: nota.status, cstat: nota.cstat, motivo: nota.motivo, temDanfe: nota.temDanfe });
  }));

  app.post("/api/fiscal/notas/:id/cancelar", ...guard, fiscal(async (req, res) => {
    const nota = await cancelarNota(req.params.id, req.body?.justificativa);
    res.json({ id: nota.id, status: nota.status, cstat: nota.cstat, motivo: nota.motivo });
  }));

  app.post("/api/fiscal/notas/:id/carta", ...guard, fiscal(async (req, res) => {
    res.json(await cartaCorrecao(req.params.id, req.body?.correcao));
  }));

  app.post("/api/fiscal/inutilizar", ...guard, fiscal(async (req, res) => {
    res.json(await inutilizarFaixa(req.body || {}));
  }));

  app.get("/api/fiscal/notas/:id/danfe", ...guard, fiscal(async (req, res) => {
    const nota = await lerNota(req.params.id);
    if (!nota?.danfeBase64) {
      res.status(404).json({ erro: "DANFE ainda não disponível." });
      return;
    }
    const arquivo = Buffer.from(nota.danfeBase64, "base64");
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `attachment; filename="DANFE-${nota.chave || nota.numero}.pdf"`);
    res.send(arquivo);
  }));

  app.get("/api/fiscal/notas/:id/xml", ...guard, fiscal(async (req, res) => {
    const nota = await lerNota(req.params.id);
    if (!nota?.xmlProc) {
      res.status(404).json({ erro: "XML autorizado ainda não disponível." });
      return;
    }
    res.setHeader("Content-Type", "application/xml; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="procNFe-${nota.chave || nota.numero}.xml"`);
    res.send(nota.xmlProc);
  }));

  app.get("/api/financeiro/lancamentos", ...guard, fiscal(async (req, res) => {
    res.json(await listarLancamentos(String(req.query.data || "").slice(0, 10)));
  }));

  app.post("/api/financeiro/lancamentos", ...guard, fiscal(async (req, res) => {
    const descricao = String(req.body?.descricao || "").trim();
    const valor = Number(req.body?.valor);
    const data = String(req.body?.data || "").slice(0, 10);
    if (!data || !descricao || !(valor > 0)) {
      res.status(422).json({ erro: "Informe a data, a descrição e um valor maior que zero." });
      return;
    }
    res.status(201).json(await inserirLancamento({ data, descricao, valor, cliente: req.body?.cliente }));
  }));

  app.delete("/api/financeiro/lancamentos/:id", ...guard, fiscal(async (req, res) => {
    await apagarLancamento(req.params.id);
    res.status(204).end();
  }));
}
