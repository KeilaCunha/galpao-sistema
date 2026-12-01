import { novoId } from "../auth.js";
import { comTransacao, query } from "../db.js";
import { soDigitos } from "./validacao.js";

function iso(valor) {
  if (!valor) return "";
  if (valor instanceof Date) return valor.toISOString().slice(0, 10);
  return String(valor).slice(0, 10);
}

export function mapEmitente(row) {
  if (!row) {
    return {
      cnpj: "", ie: "", razaoSocial: "", nomeFantasia: "", regime: "1", serie: 1, ultimoNumero: 0,
      logradouro: "", numero: "", bairro: "", municipio: "", codigoMunicipio: "", uf: "RJ", cep: "", fone: "",
    };
  }
  return {
    cnpj: row.cnpj || "",
    ie: row.ie || "",
    razaoSocial: row.razao_social || "",
    nomeFantasia: row.nome_fantasia || "",
    regime: String(row.regime || "1"),
    serie: Number(row.serie) || 1,
    ultimoNumero: Number(row.ultimo_numero) || 0,
    logradouro: row.logradouro || "",
    numero: row.numero || "",
    bairro: row.bairro || "",
    municipio: row.municipio || "",
    codigoMunicipio: row.codigo_municipio || "",
    uf: row.uf || "RJ",
    cep: row.cep || "",
    fone: row.fone || "",
  };
}

export function mapProdutoFiscal(row) {
  return {
    mercadoria: row.mercadoria,
    ncm: row.ncm || "",
    cfop: row.cfop || "5102",
    cest: row.cest || "",
    origem: String(row.origem ?? "0"),
    csosn: String(row.csosn || "102"),
    cstPis: row.cst_pis || "07",
    cstCofins: row.cst_cofins || "07",
    cstIbs: row.cst_ibs || "000",
    cClassTrib: row.c_class_trib || "000001",
    aliqIbsUf: Number(row.aliq_ibs_uf) || 0,
    aliqIbsMun: Number(row.aliq_ibs_mun) || 0,
    aliqCbs: Number(row.aliq_cbs) || 0,
  };
}

export function mapDestinatario(row) {
  if (!row) return null;
  return {
    cliente: row.cliente_nome,
    documento: row.documento || "",
    logradouro: row.logradouro || "",
    numero: row.numero || "",
    bairro: row.bairro || "",
    municipio: row.municipio || "",
    codigoMunicipio: row.codigo_municipio || "",
    uf: row.uf || "RJ",
    cep: row.cep || "",
  };
}

export function mapNota(row, completo = false) {
  const nota = {
    id: row.id,
    chave: row.chave || "",
    numero: Number(row.numero) || 0,
    serie: Number(row.serie) || 1,
    data: iso(row.data),
    clienteNome: row.cliente_nome || "",
    clienteDocumento: row.cliente_documento || "",
    status: row.status,
    cstat: row.cstat || "",
    motivo: row.motivo || "",
    valorTotal: Number(row.valor_total) || 0,
    nProt: row.n_prot || "",
    dhEmi: row.dh_emi || "",
    datas: String(row.datas || row.data || "").split(",").map((dia) => String(dia).slice(0, 10)).filter(Boolean),
    pago: row.pago === true,
    temDanfe: Boolean(row.danfe_base64),
    temXml: Boolean(row.xml_proc),
  };
  if (completo) {
    nota.xmlEnviado = row.xml_enviado || "";
    nota.xmlProc = row.xml_proc || "";
    nota.danfeBase64 = row.danfe_base64 || "";
  }
  return nota;
}

export function mapLancamento(row) {
  return {
    id: row.id,
    data: iso(row.data),
    tipo: row.tipo,
    descricao: row.descricao || "",
    valor: Number(row.valor) || 0,
    cliente: row.cliente || "",
  };
}

export async function lerEmitente() {
  const resultado = await query("SELECT * FROM fiscal_emitente WHERE id = 1");
  return mapEmitente(resultado.rows[0]);
}

export async function salvarEmitente(body) {
  const atual = await lerEmitente();
  const dados = {
    cnpj: soDigitos(body.cnpj ?? atual.cnpj),
    ie: String(body.ie ?? atual.ie).trim(),
    razaoSocial: String(body.razaoSocial ?? atual.razaoSocial).trim(),
    nomeFantasia: String(body.nomeFantasia ?? atual.nomeFantasia).trim(),
    regime: String(body.regime ?? atual.regime ?? "1"),
    serie: Number(body.serie ?? atual.serie) || 1,
    logradouro: String(body.logradouro ?? atual.logradouro).trim(),
    numero: String(body.numero ?? atual.numero).trim(),
    bairro: String(body.bairro ?? atual.bairro).trim(),
    municipio: String(body.municipio ?? atual.municipio).trim(),
    codigoMunicipio: soDigitos(body.codigoMunicipio ?? atual.codigoMunicipio),
    uf: String(body.uf ?? atual.uf ?? "RJ").trim().toUpperCase(),
    cep: soDigitos(body.cep ?? atual.cep),
    fone: soDigitos(body.fone ?? atual.fone),
  };
  await query(
    `INSERT INTO fiscal_emitente (
      id, cnpj, ie, razao_social, nome_fantasia, regime, serie, logradouro, numero, bairro,
      municipio, codigo_municipio, uf, cep, fone, atualizado_em
    ) VALUES (1, $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14, NOW())
    ON CONFLICT (id) DO UPDATE SET
      cnpj = EXCLUDED.cnpj, ie = EXCLUDED.ie, razao_social = EXCLUDED.razao_social,
      nome_fantasia = EXCLUDED.nome_fantasia, regime = EXCLUDED.regime, serie = EXCLUDED.serie,
      logradouro = EXCLUDED.logradouro, numero = EXCLUDED.numero, bairro = EXCLUDED.bairro,
      municipio = EXCLUDED.municipio, codigo_municipio = EXCLUDED.codigo_municipio,
      uf = EXCLUDED.uf, cep = EXCLUDED.cep, fone = EXCLUDED.fone, atualizado_em = NOW()`,
    [
      dados.cnpj, dados.ie, dados.razaoSocial, dados.nomeFantasia, dados.regime, dados.serie,
      dados.logradouro, dados.numero, dados.bairro, dados.municipio, dados.codigoMunicipio,
      dados.uf, dados.cep, dados.fone,
    ],
  );
  return lerEmitente();
}

export async function reservarNumero() {
  return comTransacao(async (cliente) => {
    const atual = await cliente.query("SELECT * FROM fiscal_emitente WHERE id = 1 FOR UPDATE");
    const row = atual.rows[0];
    if (!row) throw Object.assign(new Error("Cadastre o emitente antes de emitir."), { status: 422 });
    const numero = Number(row.ultimo_numero) + 1;
    await cliente.query("UPDATE fiscal_emitente SET ultimo_numero = $1, atualizado_em = NOW() WHERE id = 1", [numero]);
    return { emitente: mapEmitente({ ...row, ultimo_numero: numero }), numero };
  });
}

export async function listarProdutosFiscais() {
  const resultado = await query("SELECT * FROM fiscal_produto ORDER BY mercadoria");
  return resultado.rows.map(mapProdutoFiscal);
}

export async function produtoFiscal(mercadoria) {
  const resultado = await query("SELECT * FROM fiscal_produto WHERE lower(mercadoria) = lower($1)", [mercadoria]);
  return resultado.rows[0] ? mapProdutoFiscal(resultado.rows[0]) : null;
}

export async function salvarProdutoFiscal(body) {
  const mercadoria = String(body.mercadoria || "").trim();
  if (!mercadoria) throw Object.assign(new Error("Informe a mercadoria."), { status: 422 });
  await query(
    `INSERT INTO fiscal_produto (
      mercadoria, ncm, cfop, cest, origem, csosn, cst_pis, cst_cofins, cst_ibs, c_class_trib,
      aliq_ibs_uf, aliq_ibs_mun, aliq_cbs
    ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
    ON CONFLICT (mercadoria) DO UPDATE SET
      ncm = EXCLUDED.ncm, cfop = EXCLUDED.cfop, cest = EXCLUDED.cest, origem = EXCLUDED.origem,
      csosn = EXCLUDED.csosn, cst_pis = EXCLUDED.cst_pis, cst_cofins = EXCLUDED.cst_cofins,
      cst_ibs = EXCLUDED.cst_ibs, c_class_trib = EXCLUDED.c_class_trib,
      aliq_ibs_uf = EXCLUDED.aliq_ibs_uf, aliq_ibs_mun = EXCLUDED.aliq_ibs_mun, aliq_cbs = EXCLUDED.aliq_cbs`,
    [
      mercadoria,
      soDigitos(body.ncm),
      soDigitos(body.cfop) || "5102",
      soDigitos(body.cest),
      String(body.origem ?? "0"),
      String(body.csosn || "102"),
      String(body.cstPis || "07"),
      String(body.cstCofins || "07"),
      String(body.cstIbs || "000"),
      String(body.cClassTrib || "000001"),
      Number(body.aliqIbsUf ?? 0.1) || 0,
      Number(body.aliqIbsMun ?? 0) || 0,
      Number(body.aliqCbs ?? 0.9) || 0,
    ],
  );
  return produtoFiscal(mercadoria);
}

export async function listarDestinatarios() {
  const resultado = await query("SELECT * FROM fiscal_destinatario ORDER BY cliente_nome");
  return resultado.rows.map(mapDestinatario);
}

export async function salvarDestinatario(body) {
  const cliente = String(body.cliente || "").trim();
  await query(
    `INSERT INTO fiscal_destinatario (
      cliente_nome, documento, logradouro, numero, bairro, municipio, codigo_municipio, uf, cep
    ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
    ON CONFLICT (cliente_nome) DO UPDATE SET
      documento = EXCLUDED.documento, logradouro = EXCLUDED.logradouro, numero = EXCLUDED.numero,
      bairro = EXCLUDED.bairro, municipio = EXCLUDED.municipio, codigo_municipio = EXCLUDED.codigo_municipio,
      uf = EXCLUDED.uf, cep = EXCLUDED.cep`,
    [
      cliente, soDigitos(body.documento), String(body.logradouro || "").trim(), String(body.numero || "").trim(),
      String(body.bairro || "").trim(), String(body.municipio || "").trim(), soDigitos(body.codigoMunicipio),
      String(body.uf || "RJ").trim().toUpperCase(), soDigitos(body.cep),
    ],
  );
}

export async function vendasDoDia(data) {
  const resultado = await query(
    `SELECT d.cliente, d.tipo, d.boa, d.fraca, e.mercadoria, e.preco, e.preco_fraco
     FROM destinos d
     JOIN entradas e ON e.id = d.entrada_id
     WHERE COALESCE(d.data, e.data) = $1::date
       AND COALESCE(d.boa, 0) + COALESCE(d.fraca, 0) > 0
       AND trim(d.cliente) <> ''
       AND lower(trim(d.cliente)) <> 'estoque'
       AND lower(trim(COALESCE(d.tipo, ''))) <> 'estoque'`,
    [data],
  );
  const grupos = new Map();
  for (const row of resultado.rows) {
    const cliente = String(row.cliente).trim();
    const chave = cliente.toLocaleLowerCase("pt-BR");
    const grupo = grupos.get(chave) || { cliente, caixas: 0, total: 0, semPreco: false, itens: [] };
    const partes = [
      ["boa", Number(row.boa) || 0, row.preco],
      ["fraca", Number(row.fraca) || 0, row.preco_fraco ?? row.preco],
    ];
    for (const [qualidade, quantidade, precoBruto] of partes) {
      if (quantidade <= 0) continue;
      const preco = precoBruto == null || precoBruto === "" ? null : Number(precoBruto);
      const semPreco = !(preco > 0);
      const valor = semPreco ? 0 : Math.round(quantidade * preco * 100) / 100;
      grupo.itens.push({
        mercadoria: row.mercadoria || "Mercadoria",
        classificacao: row.tipo || "",
        qualidade,
        quantidade,
        preco: semPreco ? null : preco,
        valor,
        semPreco,
      });
      grupo.caixas += quantidade;
      grupo.total = Math.round((grupo.total + valor) * 100) / 100;
      if (semPreco) grupo.semPreco = true;
    }
    grupos.set(chave, grupo);
  }
  return [...grupos.values()].sort((a, b) => a.cliente.localeCompare(b.cliente, "pt-BR"));
}

export async function itensDosDias(datas, clienteNome) {
  const dias = [...new Set(datas.map((dia) => String(dia).slice(0, 10)).filter(Boolean))].sort();
  if (!dias.length) return [];
  const resultado = await query(
    `SELECT d.boa, d.fraca, d.tipo, e.mercadoria, e.preco, e.preco_fraco
     FROM destinos d
     JOIN entradas e ON e.id = d.entrada_id
     WHERE COALESCE(d.data, e.data) = ANY($1::date[])
       AND lower(trim(d.cliente)) = lower($2)
       AND COALESCE(d.boa, 0) + COALESCE(d.fraca, 0) > 0
       AND lower(trim(COALESCE(d.tipo, ''))) NOT IN ('estoque', 'sobra', 'perda')
       AND lower(trim(d.cliente)) NOT IN ('estoque', 'sobra')`,
    [dias, clienteNome],
  );
  const itens = new Map();
  for (const row of resultado.rows) {
    const mercadoria = String(row.mercadoria || "Mercadoria").trim();
    const chave = mercadoria.toLocaleLowerCase("pt-BR");
    const boa = Number(row.boa) || 0;
    const fraca = Number(row.fraca) || 0;
    const atual = itens.get(chave) || {
      mercadoria,
      qualidade: fraca > 0 && boa <= 0 ? "fraca" : "boa",
      quantidade: 0,
      preco: null,
      valor: 0,
      semPreco: true,
    };
    atual.quantidade += boa + fraca;
    const precoBruto = atual.qualidade === "fraca" ? (row.preco_fraco ?? row.preco) : row.preco;
    if (precoBruto != null && precoBruto !== "" && Number(precoBruto) > 0 && atual.preco == null) {
      atual.preco = Number(precoBruto);
    }
    itens.set(chave, atual);
  }
  return [...itens.values()].map((item) => {
    const semPreco = !(item.preco > 0);
    const preco = semPreco ? 0 : item.preco;
    return { ...item, preco, semPreco, valor: Math.round(item.quantidade * preco * 100) / 100 };
  });
}

export async function diasAutorizados(clienteNome) {
  const resultado = await query(
    `SELECT data::text AS data, datas FROM fiscal_notas
     WHERE lower(cliente_nome) = lower($1) AND status = 'autorizada'`,
    [clienteNome],
  );
  const dias = new Set();
  for (const row of resultado.rows) {
    String(row.datas || "").split(",").map((dia) => dia.trim().slice(0, 10)).filter(Boolean).forEach((dia) => dias.add(dia));
    if (row.data) dias.add(String(row.data).slice(0, 10));
  }
  return dias;
}

function lerItensEnvio(texto) {
  if (!texto) return [];
  try {
    const lista = JSON.parse(texto);
    if (!Array.isArray(lista)) return [];
    return lista.map((item) => ({
      mercadoria: String(item.mercadoria || ""),
      quantidade: Number(item.quantidade) || 0,
      valor: Number(item.valor) || 0,
    })).filter((item) => item.mercadoria);
  } catch {
    return [];
  }
}

function chaveCliente(nome) {
  return String(nome || "").trim().toLocaleLowerCase("pt-BR");
}

export async function listarValoresCaixa() {
  const resultado = await query(
    "SELECT data::text AS data, mercadoria, valor FROM fiscal_valor_caixa ORDER BY data, mercadoria",
  );
  return resultado.rows.map((row) => ({
    data: String(row.data).slice(0, 10),
    mercadoria: row.mercadoria,
    valor: Number(row.valor),
  }));
}

export async function salvarValorCaixa(data, mercadoria, valor) {
  const dia = String(data || "").slice(0, 10);
  const nome = String(mercadoria || "").trim();
  const chaveMercadoria = nome.toLocaleLowerCase("pt-BR");
  if (!dia || !nome) throw Object.assign(new Error("Informe o dia e o produto."), { status: 422 });
  const numero = valor == null || valor === "" ? null : Number(valor);
  if (numero == null || Number.isNaN(numero)) {
    await query(
      "DELETE FROM fiscal_valor_caixa WHERE data = $1::date AND mercadoria_chave = $2",
      [dia, chaveMercadoria],
    );
    return null;
  }
  const gravado = Math.round(numero * 100) / 100;
  await query(
    `INSERT INTO fiscal_valor_caixa (data, mercadoria_chave, mercadoria, valor)
     VALUES ($1::date, $2, $3, $4)
     ON CONFLICT (data, mercadoria_chave)
     DO UPDATE SET valor = EXCLUDED.valor, mercadoria = EXCLUDED.mercadoria`,
    [dia, chaveMercadoria, nome, gravado],
  );
  return { data: dia, mercadoria: nome, valor: gravado };
}

function precoDaMercadoria(precos, mercadoria, datas) {
  const chave = String(mercadoria || "").trim().toLocaleLowerCase("pt-BR");
  const limite = [...datas].sort().at(-1) || "";
  const achados = precos
    .filter((item) => item.mercadoria.toLocaleLowerCase("pt-BR") === chave && (!limite || item.data <= limite))
    .sort((a, b) => b.data.localeCompare(a.data));
  return achados[0]?.valor ?? null;
}

export async function listarPrecosCaixa() {
  const resultado = await query(
    "SELECT cliente_nome, data::text AS data, mercadoria, valor FROM fiscal_precos_caixa",
  );
  return resultado.rows.map((row) => ({
    cliente: row.cliente_nome,
    data: String(row.data).slice(0, 10),
    mercadoria: row.mercadoria,
    valor: Number(row.valor),
  }));
}

export async function salvarPrecoCaixa(clienteNome, data, mercadoria, valor) {
  const cliente = String(clienteNome || "").trim();
  const dia = String(data || "").slice(0, 10);
  const nome = String(mercadoria || "").trim();
  const chaveMercadoria = nome.toLocaleLowerCase("pt-BR");
  if (!cliente || !dia || !nome) throw Object.assign(new Error("Informe cliente, dia e produto."), { status: 422 });
  const numero = valor == null || valor === "" ? null : Number(valor);
  if (numero == null || Number.isNaN(numero)) {
    await query(
      "DELETE FROM fiscal_precos_caixa WHERE cliente_chave = $1 AND data = $2::date AND mercadoria_chave = $3",
      [chaveCliente(cliente), dia, chaveMercadoria],
    );
    return null;
  }
  const gravado = Math.round(numero * 100) / 100;
  await query(
    `INSERT INTO fiscal_precos_caixa (cliente_chave, cliente_nome, data, mercadoria_chave, mercadoria, valor)
     VALUES ($1, $2, $3::date, $4, $5, $6)
     ON CONFLICT (cliente_chave, data, mercadoria_chave)
     DO UPDATE SET valor = EXCLUDED.valor, mercadoria = EXCLUDED.mercadoria, cliente_nome = EXCLUDED.cliente_nome`,
    [chaveCliente(cliente), cliente, dia, chaveMercadoria, nome, gravado],
  );
  return { cliente, data: dia, mercadoria: nome, valor: gravado };
}

export async function listarRecebimentos() {
  const resultado = await query(
    "SELECT cliente_nome, data::text AS data, recebido FROM fiscal_recebimentos WHERE recebido = TRUE",
  );
  return resultado.rows.map((row) => ({
    cliente: row.cliente_nome,
    data: String(row.data).slice(0, 10),
    recebido: true,
  }));
}

export async function diasRecebidos(clienteNome, datas) {
  const dias = datas.map((dia) => String(dia).slice(0, 10));
  if (!dias.length) return false;
  const resultado = await query(
    `SELECT data::text AS data FROM fiscal_recebimentos
     WHERE cliente_chave = $1 AND recebido = TRUE AND data = ANY($2::date[])`,
    [chaveCliente(clienteNome), dias],
  );
  const achados = new Set(resultado.rows.map((row) => String(row.data).slice(0, 10)));
  return dias.every((dia) => achados.has(dia));
}

export async function definirPago(id, pago) {
  await query(
    `UPDATE fiscal_notas
     SET pago = $2, pago_em = CASE WHEN $2 THEN COALESCE(pago_em, NOW()) ELSE NULL END, atualizado_em = NOW()
     WHERE id = $1`,
    [id, Boolean(pago)],
  );
}

export async function definirRecebimento(clienteNome, datas, recebido) {
  const cliente = String(clienteNome || "").trim();
  const chave = chaveCliente(cliente);
  const dias = [...new Set(datas.map((dia) => String(dia).slice(0, 10)).filter(Boolean))];
  if (!cliente || !dias.length) throw Object.assign(new Error("Informe o cliente e o dia."), { status: 422 });
  for (const data of dias) {
    await query(
      `INSERT INTO fiscal_recebimentos (cliente_chave, cliente_nome, data, recebido)
       VALUES ($1, $2, $3::date, $4)
       ON CONFLICT (cliente_chave, data) DO UPDATE SET recebido = EXCLUDED.recebido, cliente_nome = EXCLUDED.cliente_nome`,
      [chave, cliente, data, Boolean(recebido)],
    );
  }
  const notas = await query(
    `SELECT id, data::text AS data, datas FROM fiscal_notas
     WHERE lower(cliente_nome) = lower($1) AND status = 'autorizada'`,
    [cliente],
  );
  for (const nota of notas.rows) {
    const diasNota = String(nota.datas || nota.data || "").split(",").map((dia) => dia.trim().slice(0, 10)).filter(Boolean);
    if (!diasNota.some((dia) => dias.includes(dia))) continue;
    await definirPago(nota.id, Boolean(recebido));
  }
  await query(
    `UPDATE fiscal_envios
     SET recebido = $3, recebido_em = CASE WHEN $3 THEN COALESCE(recebido_em, NOW()) ELSE NULL END
     WHERE cliente_chave = $1 AND data = ANY($2::date[])`,
    [chave, dias, Boolean(recebido)],
  );
  return listarRecebimentos();
}

export async function listarEnvios() {
  const resultado = await query(
    "SELECT cliente_nome, data::text AS data, valor, recebido, itens FROM fiscal_envios ORDER BY data DESC, cliente_nome",
  );
  return resultado.rows.map((row) => ({
    cliente: row.cliente_nome,
    data: String(row.data).slice(0, 10),
    valor: Number(row.valor),
    recebido: row.recebido === true,
    itens: lerItensEnvio(row.itens),
  }));
}

export async function enviarParaFinanceiro(clienteNome, datas) {
  const cliente = String(clienteNome || "").trim();
  const dias = [...new Set((datas || []).map((dia) => String(dia).slice(0, 10)).filter(Boolean))].sort();
  if (!cliente || !dias.length) throw Object.assign(new Error("Informe o cliente e os dias."), { status: 422 });
  const precos = await listarValoresCaixa();
  for (const data of dias) {
    const itens = await itensDosDias([data], cliente);
    if (!itens.length) throw Object.assign(new Error(`Não há caixas de ${cliente} em ${data}.`), { status: 422 });
    const linhas = [];
    let total = 0;
    for (const item of itens) {
      const preco = precoDaMercadoria(precos, item.mercadoria, [data]);
      if (preco == null) {
        throw Object.assign(new Error(`Falta o valor da caixa de ${item.mercadoria}.`), { status: 422 });
      }
      const valor = Math.round(item.quantidade * preco * 100) / 100;
      linhas.push({ mercadoria: item.mercadoria, quantidade: item.quantidade, valor });
      total += valor;
    }
    total = Math.round(total * 100) / 100;
    const ja = await query(
      "SELECT recebido FROM fiscal_envios WHERE cliente_chave = $1 AND data = $2::date",
      [chaveCliente(cliente), data],
    );
    if (ja.rows[0]?.recebido === true) {
      throw Object.assign(new Error("Esse dia já foi recebido no financeiro."), { status: 422 });
    }
    await query(
      `INSERT INTO fiscal_envios (cliente_chave, cliente_nome, data, valor, recebido, itens)
       VALUES ($1, $2, $3::date, $4, FALSE, $5)
       ON CONFLICT (cliente_chave, data)
       DO UPDATE SET valor = EXCLUDED.valor, cliente_nome = EXCLUDED.cliente_nome, itens = EXCLUDED.itens`,
      [chaveCliente(cliente), cliente, data, total, JSON.stringify(linhas)],
    );
  }
  return listarEnvios();
}

export async function listarPagamentos() {
  const resultado = await query(
    `SELECT id, chave, numero, serie, data, cliente_nome, cliente_documento, status, cstat, motivo,
            valor_total, n_prot, dh_emi, datas, pago, pago_em
     FROM fiscal_notas
     WHERE pago = TRUE AND status = 'autorizada'
     ORDER BY COALESCE(pago_em, criado_em) DESC
     LIMIT 400`,
  );
  const notas = [];
  const precos = await listarValoresCaixa();
  for (const row of resultado.rows) {
    const nota = mapNota(row);
    const itens = await itensDosDias(nota.datas, nota.clienteNome);
    notas.push({
      ...nota,
      pagoEm: row.pago_em instanceof Date ? row.pago_em.toISOString() : String(row.pago_em || ""),
      itens: itens.map((item) => {
        const valorCaixa = precoDaMercadoria(precos, item.mercadoria, nota.datas);
        return {
          mercadoria: item.mercadoria,
          quantidade: item.quantidade,
          valorCaixa,
          total: valorCaixa == null ? null : Math.round(item.quantidade * valorCaixa * 100) / 100,
        };
      }),
    });
  }
  return notas;
}

export async function notaAutorizadaNoDia(data, cliente) {
  const resultado = await query(
    `SELECT id, chave FROM fiscal_notas
     WHERE data = $1::date AND lower(cliente_nome) = lower($2) AND status = 'autorizada'
     LIMIT 1`,
    [data, cliente],
  );
  return resultado.rows[0] || null;
}

export async function inserirNota(dados) {
  const id = dados.id || novoId("nfe");
  await query(
    `INSERT INTO fiscal_notas (
      id, chave, numero, serie, data, cliente_nome, cliente_documento, status, cstat, motivo,
      xml_enviado, xml_proc, valor_total, n_prot, dh_emi, datas, pago, pago_em
    ) VALUES ($1,$2,$3,$4,$5::date,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17, CASE WHEN $17 THEN NOW() ELSE NULL END)`,
    [
      id, dados.chave || "", dados.numero, dados.serie, dados.data, dados.clienteNome, dados.clienteDocumento || "",
      dados.status, dados.cstat || "", dados.motivo || "", dados.xmlEnviado || "", dados.xmlProc || "",
      dados.valorTotal || 0, dados.nProt || "", dados.dhEmi || "", dados.datas || dados.data || "", Boolean(dados.pago),
    ],
  );
  return id;
}

export async function atualizarNota(id, dados) {
  const campos = [];
  const valores = [];
  const mapa = {
    chave: "chave", status: "status", cstat: "cstat", motivo: "motivo", xmlEnviado: "xml_enviado",
    xmlProc: "xml_proc", danfeBase64: "danfe_base64", nProt: "n_prot", valorTotal: "valor_total",
  };
  for (const [chave, coluna] of Object.entries(mapa)) {
    if (dados[chave] !== undefined) {
      valores.push(dados[chave]);
      campos.push(`${coluna} = $${valores.length}`);
    }
  }
  if (!campos.length) return;
  valores.push(id);
  await query(`UPDATE fiscal_notas SET ${campos.join(", ")}, atualizado_em = NOW() WHERE id = $${valores.length}`, valores);
}

export async function listarNotas(data) {
  const resultado = await query(
    `SELECT id, chave, numero, serie, data, cliente_nome, cliente_documento, status, cstat, motivo,
            valor_total, n_prot, dh_emi, datas, pago,
            (danfe_base64 IS NOT NULL AND danfe_base64 <> '') AS danfe_base64,
            (xml_proc IS NOT NULL AND xml_proc <> '') AS xml_proc
     FROM fiscal_notas
     WHERE ($1::date IS NULL OR data = $1::date)
     ORDER BY criado_em DESC
     LIMIT 400`,
    [data || null],
  );
  return resultado.rows.map((row) => mapNota(row));
}

export async function lerNota(id) {
  const resultado = await query("SELECT * FROM fiscal_notas WHERE id = $1", [id]);
  return resultado.rows[0] ? mapNota(resultado.rows[0], true) : null;
}

export async function inserirEvento(dados) {
  await query(
    `INSERT INTO fiscal_eventos (id, nota_id, tipo, sequencia, justificativa, cstat, motivo, xml_proc)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
    [novoId("evt"), dados.notaId, dados.tipo, dados.sequencia || 1, dados.justificativa || "", dados.cstat || "", dados.motivo || "", dados.xmlProc || ""],
  );
}

export async function proximaSequencia(notaId, tipo) {
  const resultado = await query(
    "SELECT COALESCE(MAX(sequencia), 0) + 1 AS proxima FROM fiscal_eventos WHERE nota_id = $1 AND tipo = $2",
    [notaId, tipo],
  );
  return Number(resultado.rows[0]?.proxima) || 1;
}

export async function inserirInutilizacao(dados) {
  await query(
    `INSERT INTO fiscal_inutilizacoes (id, serie, numero_ini, numero_fim, ano, justificativa, cstat, motivo, xml_proc)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
    [novoId("inu"), dados.serie, dados.numeroIni, dados.numeroFim, dados.ano, dados.justificativa, dados.cstat || "", dados.motivo || "", dados.xmlProc || ""],
  );
}

export async function listarLancamentos(data) {
  const resultado = await query(
    "SELECT * FROM financeiro_lancamentos WHERE data = $1::date AND tipo = 'entrada' ORDER BY criado_em DESC",
    [data],
  );
  return resultado.rows.map(mapLancamento);
}

export async function inserirLancamento(body) {
  const id = novoId("fin");
  const valor = Number(body.valor);
  await query(
    `INSERT INTO financeiro_lancamentos (id, data, tipo, descricao, valor, cliente)
     VALUES ($1,$2::date,'entrada',$3,$4,$5)`,
    [id, body.data, String(body.descricao || "").trim(), valor, String(body.cliente || "").trim()],
  );
  const resultado = await query("SELECT * FROM financeiro_lancamentos WHERE id = $1", [id]);
  return mapLancamento(resultado.rows[0]);
}

export async function apagarLancamento(id) {
  await query("DELETE FROM financeiro_lancamentos WHERE id = $1 AND tipo = 'entrada'", [id]);
}
