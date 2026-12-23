import "dotenv/config";
import cors from "cors";
import express from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  campoLancado,
  campoMudou,
  criarSessao,
  exigirAuth,
  exigirPermissao,
  exigirResponsavel,
  FalhaAuth,
  gravarAuditoria,
  hashPin,
  lerTravas,
  mapUsuario,
  mesclarPermissoes,
  normalizarNome,
  podeVerColuna,
  novoId,
  novoToken,
  pinValido,
  semearAdministradores,
  sistemaConfigurado,
  TRAVAS_PADRAO,
  verificarPin,
} from "./auth.js";
import { bancoPronto, comTransacao, garantirSchema, query, tocarVersao } from "./db.js";
import { rotasFiscais } from "./fiscal/rotas.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
const porta = Number(process.env.PORT) || 3001;
const ultimaGravacao = new Map();

app.use(cors());
app.use(express.json({ limit: "2mb" }));

function wrap(fn) {
  return (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
}

const filaGravacao = new Map();

function enfileirar(id, fn) {
  const anterior = filaGravacao.get(id) ?? Promise.resolve();
  const atual = anterior.then(fn, fn);
  filaGravacao.set(
    id,
    atual.then(
      () => {},
      () => {},
    ),
  );
  return atual;
}

function numero(valor) {
  if (valor == null || valor === "") return null;
  const n = Number(valor);
  return Number.isFinite(n) ? n : null;
}

let colunasEntradasCache = null;

async function colunasEntradas() {
  if (colunasEntradasCache) return colunasEntradasCache;
  const r = await query(
    `SELECT column_name FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = 'entradas'`,
  );
  colunasEntradasCache = new Set(r.rows.map((row) => row.column_name));
  return colunasEntradasCache;
}

async function gravarLinhaEntrada(cliente, id, nova) {
  const cols = await colunasEntradas();
  const pares = [
    ["id", id],
    ["data", nova.data],
    ["produtor", nova.produtor ?? ""],
    ["mercadoria", nova.mercadoria ?? ""],
    ["qtd", numero(nova.qtd) ?? 0],
    ["preco", numero(nova.preco)],
    ["preco_fraco", numero(nova.precoFraco)],
    ["rendimento_extra", numero(nova.rendimentoExtra)],
    ["observacao", nova.observacao ?? ""],
    ["feita_boa", numero(nova.feitaBoa)],
    ["feita_fraca", numero(nova.feitaFraca)],
    ["tipo_caixa", nova.tipoCaixa ?? ""],
    ["preco_perda", numero(nova.precoPerda)],
    ["preco_aa", numero(nova.precoAa)],
    ["preco_a", numero(nova.precoA)],
    ["feita_aa", numero(nova.feitaAa)],
    ["feita_a", numero(nova.feitaA)],
    ["feita_perda", numero(nova.feitaPerda)],
    ["pago", Boolean(nova.pago)],
  ].filter(([nome]) => cols.has(nome));
  const nomes = pares.map(([nome]) => nome);
  const valores = pares.map(([, valor]) => valor);
  const marcas = valores.map((_, i) => `$${i + 1}`);
  const atualiza = nomes.filter((nome) => nome !== "id").map((nome) => `${nome} = EXCLUDED.${nome}`);
  const temAtualizado = cols.has("atualizado_em");
  await cliente.query(
    `INSERT INTO entradas (${nomes.join(", ")}${temAtualizado ? ", atualizado_em" : ""})
     VALUES (${marcas.join(", ")}${temAtualizado ? ", NOW()" : ""})
     ON CONFLICT (id) DO UPDATE SET
       ${atualiza.join(",\n       ")}${temAtualizado ? ",\n       atualizado_em = NOW()" : ""}`,
    valores,
  );
}

const CAMPOS_FEITA = ["feitaBoa", "feitaAa", "feitaA", "feitaFraca", "feitaPerda"];

function totalFeita(entrada) {
  if (!entrada) return 0;
  return CAMPOS_FEITA.reduce((soma, campo) => {
    const n = numero(entrada[campo]);
    return soma + (n != null && n > 0 ? n : 0);
  }, 0);
}

function feitaIgual(a, b) {
  return CAMPOS_FEITA.every((campo) => (numero(a?.[campo]) ?? null) === (numero(b?.[campo]) ?? null));
}

function destinoPreenchido(destino) {
  if (
    (numero(destino?.boa) ?? 0) > 0 ||
    (numero(destino?.fraca) ?? 0) > 0 ||
    (numero(destino?.perda) ?? 0) > 0 ||
    String(destino?.motivo ?? "").trim()
  ) {
    return true;
  }
  const cliente = String(destino?.cliente ?? "").trim();
  if (!cliente) return false;
  const tipo = String(destino?.tipo ?? "").trim().toLowerCase();
  if (tipo === "estoque" || tipo.startsWith("estoque ") || tipo === "sobra" || cliente.toLowerCase() === "estoque") return false;
  return true;
}

function isoData(valor) {
  if (!valor) return null;
  if (valor instanceof Date) return valor.toISOString().slice(0, 10);
  return String(valor).slice(0, 10);
}

function idsDoCorpo(body, chave) {
  const lista = body?.[chave];
  if (!Array.isArray(lista)) return null;
  return new Set(lista.filter((id) => typeof id === "string" && id));
}

/** Lista recebida atualiza o que veio. O que o banco já tem e esta gravação não citou continua. */
function juntarDestinos(antiga, recebidos, body) {
  const removidos = idsDoCorpo(body, "destinosRemovidos") ?? new Set();
  const vistos = idsDoCorpo(body, "destinosVistos");
  const porId = new Map();
  for (const destino of recebidos) {
    if (!destino?.id || removidos.has(destino.id)) continue;
    porId.set(destino.id, destino);
  }
  for (const destino of antiga?.destinos ?? []) {
    if (!destino?.id || removidos.has(destino.id) || porId.has(destino.id)) continue;
    if (vistos && vistos.has(destino.id)) continue;
    porId.set(destino.id, destino);
  }
  return [...porId.values()];
}

function camposTocadosDe(body) {
  return new Set(
    Array.isArray(body?.camposTocados) ? body.camposTocados.filter((campo) => typeof campo === "string") : [],
  );
}

/** Campo já gravado não volta para vazio se esta gravação não mexeu nele. */
function manterOQueJaEstava(antiga, nova, tocados) {
  if (!antiga) return;
  const texto = (valor) => String(valor ?? "").trim();
  for (const campo of ["produtor", "mercadoria", "observacao", "tipoCaixa"]) {
    if (tocados.has(campo)) continue;
    if (!texto(nova[campo]) && texto(antiga[campo])) nova[campo] = antiga[campo];
  }
  if (!tocados.has("data") && !nova.data && antiga.data) nova.data = antiga.data;
  if (!tocados.has("qtd") && (numero(nova.qtd) ?? 0) === 0 && (numero(antiga.qtd) ?? 0) > 0) {
    nova.qtd = antiga.qtd;
  }
  for (const campo of ["preco", "precoFraco", "precoAa", "precoA", "precoPerda", "rendimentoExtra"]) {
    if (tocados.has(campo)) continue;
    if (numero(nova[campo]) == null && numero(antiga[campo]) != null) nova[campo] = antiga[campo];
  }
  if (!tocados.has("pago") && antiga.pago && !nova.pago) nova.pago = true;
}

function mapFornecedor(row) {
  return {
    id: row.id,
    nome: row.nome,
    documento: row.documento,
    telefone: row.telefone,
    email: row.email,
    cidade: row.cidade,
    endereco: row.endereco,
    observacoes: row.observacoes,
    criadoEm: row.criado_em instanceof Date ? row.criado_em.toISOString() : String(row.criado_em ?? ""),
  };
}

function mapProduto(row) {
  return {
    id: row.id,
    nome: row.nome,
    classificacaoId: row.classificacao_id || undefined,
    unidade: row.unidade,
    estoqueAtual: Number(row.estoque_atual) || 0,
    estoqueMinimo: Number(row.estoque_minimo) || 0,
    descricao: row.descricao,
    situacao: row.situacao,
    tipos: row.tipos ?? [],
  };
}

function mapCliente(row) {
  return {
    id: row.id,
    nome: row.nome,
    documento: row.documento,
    telefone: row.telefone,
    email: row.email,
    cidade: row.cidade,
    endereco: row.endereco,
    observacoes: row.observacoes,
    criadoEm: row.criado_em instanceof Date ? row.criado_em.toISOString() : String(row.criado_em ?? ""),
  };
}

function mapDestino(row) {
  return {
    id: row.id,
    cliente: row.cliente,
    tipo: row.tipo || "",
    data: isoData(row.data) || undefined,
    origem: row.origem === "estoque" ? "estoque" : "folha",
    boa: numero(row.boa),
    fraca: numero(row.fraca),
    perda: numero(row.perda),
    motivo: row.motivo || undefined,
    saidaId: row.saida_id || undefined,
  };
}

function mapEntrada(row, destinos = []) {
  return {
    id: row.id,
    data: isoData(row.data),
    produtor: row.produtor,
    mercadoria: row.mercadoria,
    qtd: Number(row.qtd) || 0,
    preco: numero(row.preco),
    precoFraco: numero(row.preco_fraco),
    precoAa: numero(row.preco_aa),
    precoA: numero(row.preco_a),
    precoPerda: numero(row.preco_perda),
    pago: Boolean(row.pago),
    rendimentoExtra: numero(row.rendimento_extra) || undefined,
    observacao: String(row.observacao ?? "").trim(),
    feitaBoa: numero(row.feita_boa),
    feitaAa: numero(row.feita_aa),
    feitaA: numero(row.feita_a),
    feitaFraca: numero(row.feita_fraca),
    feitaPerda: numero(row.feita_perda),
    tipoCaixa: String(row.tipo_caixa ?? "").trim(),
    destinos,
  };
}

function mapPedido(row) {
  return {
    id: row.id,
    data: isoData(row.data),
    cliente: row.cliente || "",
    mercadoria: row.mercadoria || "",
    tipo: row.tipo || "BOM",
    qtd: Number(row.qtd) || 0,
  };
}

function pedidoPreenchido(pedido) {
  return Boolean(pedido?.cliente?.trim() && pedido?.mercadoria?.trim() && Number(pedido?.qtd) > 0);
}

function mapAnotacao(row) {
  return {
    id: row.id,
    fornecedorId: row.fornecedor_id || "",
    produtoId: row.produto_id || "",
    quantidade: Number(row.quantidade) || 0,
    unidade: row.unidade || "caixa",
    data: isoData(row.data),
    observacao: row.observacao || "",
    criadoEm: row.criado_em instanceof Date ? row.criado_em.toISOString() : String(row.criado_em ?? ""),
  };
}

function mapClassificacao(row) {
  return {
    id: row.id,
    nome: row.nome || "",
    descricao: row.descricao || "",
    situacao: row.situacao === "inativo" ? "inativo" : "ativo",
  };
}

function mapPrevisao(row) {
  const fornecedor = String(row.fornecedor ?? "").trim();
  return {
    id: row.id,
    data: isoData(row.data),
    mercadoria: row.mercadoria || "",
    qtd: Number(row.qtd) || 0,
    ...(fornecedor ? { fornecedor } : {}),
  };
}

function mapCaixa(row) {
  return {
    id: row.id,
    data: isoData(row.data),
    fornecedor: row.fornecedor || "",
    tipo: row.tipo || "",
    veio: Number(row.veio) || 0,
    pegou: Number(row.pegou) || 0,
  };
}

function mapAjusteRelatorio(row) {
  return {
    entradaId: row.entrada_id,
    feitaBoa: numero(row.feita_boa),
    feitaAa: numero(row.feita_aa),
    feitaA: numero(row.feita_a),
    feitaFraca: numero(row.feita_fraca),
    feitaPerda: numero(row.feita_perda),
  };
}

function ajusteRelatorioVazio(item) {
  return (
    item.feitaBoa == null &&
    item.feitaAa == null &&
    item.feitaA == null &&
    item.feitaFraca == null &&
    item.feitaPerda == null
  );
}

function mapTipoCaixa(row) {
  return { id: row.id, nome: row.nome || "" };
}

function anotacaoPreenchida(item) {
  return Boolean(item?.fornecedorId && item?.produtoId && Number(item?.quantidade) > 0 && item?.data);
}

function previsaoPreenchida(item) {
  return Boolean(item?.mercadoria?.trim() && Number(item?.qtd) > 0 && item?.data);
}

function caixaPreenchida(item) {
  return Boolean(item?.fornecedor?.trim() && item?.tipo?.trim() && Number(item?.pegou) > 0 && item?.data);
}

async function carregarExtras() {
  const [anotacoes, classificacoes, previsoes, caixas, tiposCaixa, ajustesRelatorio] = await Promise.all([
    query("SELECT * FROM anotacoes ORDER BY data DESC, criado_em DESC, id"),
    query("SELECT * FROM classificacoes ORDER BY nome"),
    query("SELECT * FROM previsoes ORDER BY data, id"),
    query("SELECT * FROM caixas ORDER BY data, id"),
    query("SELECT * FROM tipos_caixa ORDER BY nome"),
    query("SELECT * FROM ajustes_relatorio ORDER BY entrada_id"),
  ]);
  return {
    anotacoes: anotacoes.rows.map(mapAnotacao),
    classificacoes: classificacoes.rows.map(mapClassificacao),
    previsoes: previsoes.rows.map(mapPrevisao).filter(previsaoPreenchida),
    caixas: caixas.rows.map(mapCaixa).filter(caixaPreenchida),
    tiposCaixa: tiposCaixa.rows.map(mapTipoCaixa).filter((item) => item.nome.trim()),
    ajustesRelatorio: ajustesRelatorio.rows.map(mapAjusteRelatorio),
  };
}

function permissoesDoPedido(papel, body, atuais) {
  const origem = body?.permissoes ?? atuais ?? {};
  return mesclarPermissoes(papel, {
    ...origem,
    colunas: body?.visibilidadeFolha ?? origem.colunas,
  });
}

function entradasParaUsuario(usuario, entradas) {
  if (podeVerColuna(usuario, "preco")) return entradas;
  return entradas.map((entrada) => ({ ...entrada, preco: null, precoFraco: null, precoAa: null, precoA: null, precoPerda: null, pago: false }));
}

async function exigirBanco(_req, res, next) {
  if (!bancoPronto()) {
    res.status(503).json({ erro: "Banco de dados não configurado. Defina DATABASE_URL." });
    return;
  }
  next();
}

const autenticado = [exigirBanco, exigirAuth()];
const soResponsavel = [...autenticado, exigirResponsavel];

async function localizarUsuarioPorNome(nome) {
  const resultado = await query(
    "SELECT * FROM usuarios WHERE lower(nome) = lower($1) LIMIT 1",
    [normalizarNome(nome)],
  );
  return resultado.rows[0] ?? null;
}

async function responderSessao(res, row, token) {
  const travas = await lerTravas();
  res.json({ usuario: mapUsuario(row, { comSessao: true, token }), travas });
}

function partesIdChegada(id) {
  const m = /-([0-9a-z]+)-(\d+)$/i.exec(String(id ?? ""));
  if (!m) return null;
  const tempo = Number.parseInt(m[1], 36);
  const seq = Number(m[2]);
  if (!Number.isFinite(tempo) || !Number.isFinite(seq)) return null;
  return { tempo, seq };
}

function compararChegada(aId, bId) {
  const a = partesIdChegada(aId);
  const b = partesIdChegada(bId);
  if (a && b) {
    if (a.tempo !== b.tempo) return a.tempo - b.tempo;
    if (a.seq !== b.seq) return a.seq - b.seq;
  }
  return String(aId).localeCompare(String(bId));
}

async function carregarEntradas() {
  const entradas = await query("SELECT * FROM entradas ORDER BY data, id");
  const destinos = await query("SELECT * FROM destinos ORDER BY id");
  const porEntrada = new Map();
  for (const destino of destinos.rows) {
    const mapeado = mapDestino(destino);
    if (!destinoPreenchido(mapeado)) continue;
    const lista = porEntrada.get(destino.entrada_id) ?? [];
    lista.push(mapeado);
    porEntrada.set(destino.entrada_id, lista);
  }
  return entradas.rows
    .map((row) => mapEntrada(row, porEntrada.get(row.id) ?? []))
    .sort((a, b) => String(a.data).localeCompare(String(b.data)) || compararChegada(a.id, b.id));
}

async function montarPacote() {
  const [entradas, fornecedores, produtos, clientes, pedidos, extras] = await Promise.all([
    carregarEntradas(),
    query("SELECT * FROM fornecedores ORDER BY nome"),
    query("SELECT * FROM produtos ORDER BY nome"),
    query("SELECT * FROM clientes ORDER BY nome"),
    query("SELECT * FROM pedidos ORDER BY data, criado_em, id"),
    carregarExtras(),
  ]);
  return {
    geradoEm: new Date().toISOString(),
    entradas,
    fornecedores: fornecedores.rows.map(mapFornecedor),
    produtos: produtos.rows.map(mapProduto),
    clientes: clientes.rows.map(mapCliente),
    pedidos: pedidos.rows.filter(pedidoPreenchido).map(mapPedido),
    ...extras,
  };
}

let backupEmAndamento = false;

async function garantirBackupDoDia() {
  if (!bancoPronto() || backupEmAndamento) return;
  backupEmAndamento = true;
  try {
    const hoje = await query(
      "SELECT 1 FROM copias_seguranca WHERE criado_em::date = CURRENT_DATE LIMIT 1",
    );
    if (hoje.rows.length) return;
    const pacote = await montarPacote();
    await query("INSERT INTO copias_seguranca (id, payload) VALUES ($1, $2::jsonb)", [
      `bkp-${Date.now()}`,
      JSON.stringify(pacote),
    ]);
    await query("DELETE FROM copias_seguranca WHERE criado_em < NOW() - INTERVAL '365 days'");
  } catch (erro) {
    console.error("Cópia de segurança do dia:", erro);
  } finally {
    backupEmAndamento = false;
  }
}

app.get("/api/health", wrap(async (_req, res) => {
  if (!bancoPronto()) {
    res.json({ ok: true, db: false });
    return;
  }
  try {
    await query("SELECT 1");
    res.json({ ok: true, db: true });
  } catch (erro) {
    res.status(500).json({ ok: false, db: false, erro: String(erro.message || erro) });
  }
}));

app.get("/api/auth/estado", wrap(async (_req, res) => {
  if (!bancoPronto()) {
    res.json({ db: false, configurado: false });
    return;
  }
  try {
    await query("SELECT 1");
    res.json({ db: true, configurado: await sistemaConfigurado() });
  } catch {
    res.json({ db: false, configurado: false });
  }
}));

app.post("/api/auth/setup", exigirBanco, wrap(async (req, res) => {
  if (await sistemaConfigurado()) {
    throw new FalhaAuth(409, "O sistema já tem um responsável. Entre com o cadastro.");
  }
  const nome = normalizarNome(req.body?.nome);
  const pin = String(req.body?.pin ?? "").trim();
  if (nome.length < 2) throw new FalhaAuth(400, "Informe o nome do responsável.");
  if (!pinValido(pin)) throw new FalhaAuth(400, "A senha precisa ter de 4 a 8 números.");
  const id = novoId("usr");
  await query(
    `INSERT INTO usuarios (id, nome, pin_hash, papel, ativo, permissoes)
     VALUES ($1, $2, $3, 'responsavel', TRUE, '{}'::jsonb)`,
    [id, nome, hashPin(pin)],
  );
  const token = await criarSessao(id);
  const row = await query("SELECT * FROM usuarios WHERE id = $1", [id]);
  await gravarAuditoria({ usuario: mapUsuario(row.rows[0]), acao: "setup", alvo: id, detalhe: { nome } });
  await responderSessao(res, row.rows[0], token);
}));

app.post("/api/auth/login", exigirBanco, wrap(async (req, res) => {
  const row = await localizarUsuarioPorNome(req.body?.nome);
  if (!row || !row.ativo || !verificarPin(req.body?.pin, row.pin_hash)) {
    throw new FalhaAuth(401, "Nome ou senha não conferem.");
  }
  const token = await criarSessao(row.id);
  await gravarAuditoria({ usuario: mapUsuario(row), acao: "login", alvo: row.id });
  await responderSessao(res, row, token);
}));

app.post("/api/auth/logout", exigirBanco, wrap(async (req, res) => {
  const token = String(req.headers.authorization ?? "").replace(/^Bearer\s+/i, "").trim();
  if (token) await query("DELETE FROM sessoes WHERE token = $1", [token]);
  res.json({ ok: true });
}));

app.get("/api/auth/eu", ...autenticado, wrap(async (req, res) => {
  const travas = await lerTravas();
  res.json({ usuario: req.usuario, travas, configurado: true });
}));

app.post("/api/auth/autorizar", ...autenticado, wrap(async (req, res) => {
  if (!req.usuario) throw new FalhaAuth(401, "Entre com seu cadastro para continuar.");
  const row = await localizarUsuarioPorNome(req.body?.nome);
  if (!row || !row.ativo || row.papel !== "responsavel" || !verificarPin(req.body?.pin, row.pin_hash)) {
    throw new FalhaAuth(401, "Senha do responsável não confere.");
  }
  const campos = Array.isArray(req.body?.campos)
    ? req.body.campos.filter((campo) => ["qtd", "produtor", "mercadoria", "preco", "destinos"].includes(campo))
    : ["qtd"];
  const token = novoToken();
  await query(
    `INSERT INTO autorizacoes (token, usuario_id, entrada_id, campos, expira_em)
     VALUES ($1, $2, $3, $4, NOW() + INTERVAL '10 minutes')`,
    [token, row.id, req.body?.entradaId ?? null, campos],
  );
  const autorizadoPor = mapUsuario(row);
  await gravarAuditoria({
    usuario: req.usuario,
    autorizadoPor,
    acao: "autorizar",
    alvo: req.body?.entradaId ?? null,
    detalhe: { campos, por: autorizadoPor.nome },
  });
  res.json({ token, campos, autorizadoPor, expiraEm: new Date(Date.now() + 10 * 60 * 1000).toISOString() });
}));

app.get("/api/usuarios", ...soResponsavel, wrap(async (_req, res) => {
  const resultado = await query("SELECT * FROM usuarios ORDER BY criado_em, nome");
  res.json(resultado.rows.map((row) => mapUsuario(row)));
}));

app.post("/api/usuarios", ...soResponsavel, wrap(async (req, res) => {
  const nome = normalizarNome(req.body?.nome);
  const pin = String(req.body?.pin ?? "").trim();
  const papel = req.body?.papel === "responsavel" ? "responsavel" : "operador";
  if (nome.length < 2) throw new FalhaAuth(400, "Informe o nome da pessoa.");
  if (!pinValido(pin)) throw new FalhaAuth(400, "A senha precisa ter de 4 a 8 números.");
  if (await localizarUsuarioPorNome(nome)) throw new FalhaAuth(409, "Já existe alguém com esse nome.");
  const id = novoId("usr");
  const permissoes = permissoesDoPedido(papel, req.body);
  await query(
    `INSERT INTO usuarios (id, nome, pin_hash, papel, ativo, permissoes)
     VALUES ($1, $2, $3, $4, TRUE, $5::jsonb)`,
    [id, nome, hashPin(pin), papel, JSON.stringify(permissoes)],
  );
  const row = await query("SELECT * FROM usuarios WHERE id = $1", [id]);
  await gravarAuditoria({
    usuario: req.usuario,
    acao: "criar_usuario",
    alvo: id,
    detalhe: { nome, papel },
  });
  res.json(mapUsuario(row.rows[0]));
}));

app.put("/api/usuarios/:id", ...soResponsavel, wrap(async (req, res) => {
  const atual = await query("SELECT * FROM usuarios WHERE id = $1", [req.params.id]);
  const row = atual.rows[0];
  if (!row) throw new FalhaAuth(404, "Pessoa não encontrada.");
  const nome = normalizarNome(req.body?.nome ?? row.nome);
  const papel = req.body?.papel === "responsavel" ? "responsavel" : req.body?.papel === "operador" ? "operador" : row.papel;
  const ativo = req.body?.ativo == null ? row.ativo : Boolean(req.body.ativo);
  if (row.papel === "responsavel" && (papel !== "responsavel" || !ativo)) {
    const outros = await query(
      "SELECT COUNT(*)::int AS n FROM usuarios WHERE papel = 'responsavel' AND ativo = TRUE AND id <> $1",
      [row.id],
    );
    if (Number(outros.rows[0]?.n ?? 0) === 0) {
      throw new FalhaAuth(400, "Precisa ficar pelo menos um responsável ativo.");
    }
  }
  const duplicado = await query(
    "SELECT 1 FROM usuarios WHERE lower(nome) = lower($1) AND id <> $2",
    [nome, row.id],
  );
  if (duplicado.rows.length) throw new FalhaAuth(409, "Já existe alguém com esse nome.");
  const pin = String(req.body?.pin ?? "").trim();
  const pinHash = pin ? (pinValido(pin) ? hashPin(pin) : null) : row.pin_hash;
  if (pin && !pinHash) throw new FalhaAuth(400, "A senha precisa ter de 4 a 8 números.");
  const permissoes = permissoesDoPedido(papel, req.body, row.permissoes);
  await query(
    `UPDATE usuarios SET nome = $2, pin_hash = $3, papel = $4, ativo = $5, permissoes = $6::jsonb WHERE id = $1`,
    [row.id, nome, pinHash, papel, ativo, JSON.stringify(permissoes)],
  );
  if (pin) await query("DELETE FROM sessoes WHERE usuario_id = $1", [row.id]);
  const salvo = await query("SELECT * FROM usuarios WHERE id = $1", [row.id]);
  await gravarAuditoria({
    usuario: req.usuario,
    acao: "alterar_usuario",
    alvo: row.id,
    detalhe: { nome, papel, ativo },
  });
  res.json(mapUsuario(salvo.rows[0]));
}));

app.get("/api/config/travas", ...autenticado, wrap(async (_req, res) => {
  res.json(await lerTravas());
}));

app.put("/api/config/travas", ...soResponsavel, wrap(async (req, res) => {
  const atual = await lerTravas();
  const travas = { ...TRAVAS_PADRAO, ...atual, ...(req.body ?? {}) };
  await query("UPDATE config_sistema SET travas = $1::jsonb WHERE id = 1", [JSON.stringify(travas)]);
  await gravarAuditoria({ usuario: req.usuario, acao: "alterar_travas", detalhe: travas });
  res.json(travas);
}));

app.get("/api/auditoria", ...autenticado, wrap(async (req, res) => {
  const limite = Math.min(300, Math.max(20, Number(req.query.limite) || 200));
  const resultado = await query(
    `SELECT id, criado_em, usuario_nome, autorizado_por_nome, acao, alvo, detalhe
     FROM auditoria ORDER BY criado_em DESC LIMIT $1`,
    [limite],
  );
  res.json(
    resultado.rows.map((row) => ({
      id: row.id,
      criadoEm: row.criado_em instanceof Date ? row.criado_em.toISOString() : String(row.criado_em),
      usuarioNome: row.usuario_nome,
      autorizadoPorNome: row.autorizado_por_nome,
      acao: row.acao,
      alvo: row.alvo,
      detalhe: row.detalhe ?? {},
    })),
  );
}));

app.get("/api/versao", ...autenticado, wrap(async (_req, res) => {
  res.setHeader("Cache-Control", "no-store");
  const meta = await query("SELECT versao FROM sync_meta WHERE id = 1");
  res.json({ versao: Number(meta.rows[0]?.versao ?? 0) });
}));

app.get("/api/sync", ...autenticado, wrap(async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  const [meta, entradas, fornecedores, produtos, clientes, pedidos, extras] = await Promise.all([
    query("SELECT versao FROM sync_meta WHERE id = 1"),
    carregarEntradas(),
    query("SELECT * FROM fornecedores ORDER BY nome"),
    query("SELECT * FROM produtos ORDER BY nome"),
    query("SELECT * FROM clientes ORDER BY nome"),
    query("SELECT * FROM pedidos ORDER BY data, criado_em, id"),
    carregarExtras(),
  ]);
  res.json({
    versao: Number(meta.rows[0]?.versao ?? 0),
    entradas: entradasParaUsuario(req.usuario, entradas),
    fornecedores: fornecedores.rows.map(mapFornecedor),
    produtos: produtos.rows.map(mapProduto),
    clientes: clientes.rows.map(mapCliente),
    pedidos: pedidos.rows.filter(pedidoPreenchido).map(mapPedido),
    ...extras,
  });
  void garantirBackupDoDia();
}));

app.put("/api/ajustes-relatorio/:id", ...autenticado, exigirPermissao("relatorios"), wrap(async (req, res) => {
  const id = String(req.params.id ?? "").trim();
  if (!id) throw new FalhaAuth(400, "Informe a carga.");
  const existe = await query("SELECT 1 FROM entradas WHERE id = $1", [id]);
  if (!existe.rows.length) throw new FalhaAuth(404, "Carga não encontrada.");
  const item = {
    feitaBoa: numero(req.body?.feitaBoa),
    feitaAa: numero(req.body?.feitaAa),
    feitaA: numero(req.body?.feitaA),
    feitaFraca: numero(req.body?.feitaFraca),
    feitaPerda: numero(req.body?.feitaPerda),
  };
  if (ajusteRelatorioVazio(item)) {
    await query("DELETE FROM ajustes_relatorio WHERE entrada_id = $1", [id]);
    await tocarVersao();
    res.json({ ok: true, id, ajuste: null });
    return;
  }
  await query(
    `INSERT INTO ajustes_relatorio (entrada_id, feita_boa, feita_aa, feita_a, feita_fraca, feita_perda, atualizado_em)
     VALUES ($1, $2, $3, $4, $5, $6, NOW())
     ON CONFLICT (entrada_id) DO UPDATE SET
       feita_boa = EXCLUDED.feita_boa,
       feita_aa = EXCLUDED.feita_aa,
       feita_a = EXCLUDED.feita_a,
       feita_fraca = EXCLUDED.feita_fraca,
       feita_perda = EXCLUDED.feita_perda,
       atualizado_em = NOW()`,
    [id, item.feitaBoa, item.feitaAa, item.feitaA, item.feitaFraca, item.feitaPerda],
  );
  await tocarVersao();
  res.json({ ok: true, id, ajuste: { entradaId: id, ...item } });
}));

app.delete("/api/ajustes-relatorio/:id", ...autenticado, exigirPermissao("relatorios"), wrap(async (req, res) => {
  const id = String(req.params.id ?? "").trim();
  if (!id) throw new FalhaAuth(400, "Informe a carga.");
  await query("DELETE FROM ajustes_relatorio WHERE entrada_id = $1", [id]);
  await tocarVersao();
  res.json({ ok: true });
}));

app.get("/api/backup", ...autenticado, exigirPermissao("relatorios"), wrap(async (_req, res) => {
  await garantirBackupDoDia();
  const ultimo = await query(
    "SELECT payload, criado_em FROM copias_seguranca ORDER BY criado_em DESC LIMIT 1",
  );
  const pacote = ultimo.rows[0]?.payload ?? (await montarPacote());
  const dia = isoData(ultimo.rows[0]?.criado_em) || isoData(new Date());
  res.setHeader("Content-Disposition", `attachment; filename="galpao-backup-${dia}.json"`);
  res.json(pacote);
}));

app.get("/api/planilha", ...autenticado, wrap(async (req, res) => {
  res.json({ entradas: entradasParaUsuario(req.usuario, await carregarEntradas()) });
}));

app.put("/api/entradas/:id", ...autenticado, wrap(async (req, res) => {
  const { id } = req.params;
  await enfileirar(id, async () => {
  const body = req.body ?? {};
  const seq = Number(body.seq);
  const origem = typeof body.origemSalvar === "string" ? body.origemSalvar.slice(0, 80) : "";
  if (origem && Number.isFinite(seq) && seq > 0) {
    const chave = `${id}:${origem}`;
    const ultima = ultimaGravacao.get(chave) ?? 0;
    if (seq < ultima) {
      res.json({ ok: true, id, ignorado: true });
      return;
    }
    ultimaGravacao.set(chave, seq);
  }
  const antigas = await carregarEntradas();
  const antiga = antigas.find((entrada) => entrada.id === id);
  const enviarDestinos = Object.prototype.hasOwnProperty.call(body, "destinos");
  let destinos = enviarDestinos
    ? (Array.isArray(body.destinos) ? body.destinos.filter(destinoPreenchido) : [])
    : (Array.isArray(antiga?.destinos) ? antiga.destinos : []);
  if (enviarDestinos && antiga) destinos = juntarDestinos(antiga, destinos, body);
  const nova = {
    id,
    data: isoData(body.data),
    produtor: body.produtor ?? "",
    mercadoria: body.mercadoria ?? "",
    qtd: numero(body.qtd) ?? 0,
    preco: numero(body.preco),
    precoFraco: numero(body.precoFraco),
    precoAa: numero(body.precoAa),
    precoA: numero(body.precoA),
    precoPerda: numero(body.precoPerda),
    pago: body.pago === true,
    rendimentoExtra: numero(body.rendimentoExtra),
    observacao: String(body.observacao ?? "").trim(),
    feitaBoa: numero(body.feitaBoa),
    feitaAa: numero(body.feitaAa),
    feitaA: numero(body.feitaA),
    feitaFraca: numero(body.feitaFraca),
    feitaPerda: numero(body.feitaPerda),
    tipoCaixa: String(body.tipoCaixa ?? "").trim(),
    destinos,
  };
  if (antiga && body.feitaInformada !== true) {
    nova.feitaBoa = antiga.feitaBoa ?? null;
    nova.feitaAa = antiga.feitaAa ?? null;
    nova.feitaA = antiga.feitaA ?? null;
    nova.feitaFraca = antiga.feitaFraca ?? null;
    nova.feitaPerda = antiga.feitaPerda ?? null;
  }
  let feitaMantida = false;
  if (antiga && body.feitaInformada === true) {
    const base = body.feitaBase;
    const temBase = Boolean(base) && typeof base === "object" && !Array.isArray(base);
    const bancoPositivo = totalFeita(antiga) > 0;
    const querTrocar = !feitaIgual(body, antiga);
    // Página antiga, sem a base, não troca um número que já está no banco.
    // Quem mandou a base gravou o que digitou, mesmo se a base estiver desatualizada.
    if (bancoPositivo && querTrocar && !temBase) {
      for (const campo of CAMPOS_FEITA) nova[campo] = antiga[campo] ?? null;
      feitaMantida = true;
    } else {
      for (const campo of CAMPOS_FEITA) {
        if (numero(body[campo]) == null) nova[campo] = antiga[campo] ?? null;
      }
      // Zero em tudo apaga a quantidade e o outro notebook mostra "—".
      // Não substitui um número já gravado, e não grava zero no lugar de vazio.
      if (totalFeita(nova) === 0) {
        for (const campo of CAMPOS_FEITA) {
          nova[campo] = totalFeita(antiga) > 0 ? (antiga[campo] ?? null) : null;
        }
      }
    }
  }
  if (antiga && !Object.prototype.hasOwnProperty.call(body, "precoPerda")) {
    nova.precoPerda = antiga.precoPerda ?? null;
  }
  if (antiga && !Object.prototype.hasOwnProperty.call(body, "precoAa")) {
    nova.precoAa = antiga.precoAa ?? null;
  }
  if (antiga && !Object.prototype.hasOwnProperty.call(body, "precoA")) {
    nova.precoA = antiga.precoA ?? null;
  }
  if (!req.usuario || req.usuario.papel !== "responsavel" || typeof body.pago !== "boolean") {
    nova.pago = Boolean(antiga?.pago);
  }
  manterOQueJaEstava(antiga, nova, camposTocadosDe(body));
  if (req.usuario && req.usuario.papel !== "responsavel" && antiga) {
    if (!podeVerColuna(req.usuario, "produtor")) nova.produtor = antiga.produtor;
    if (!podeVerColuna(req.usuario, "mercadoria")) nova.mercadoria = antiga.mercadoria;
    if (!podeVerColuna(req.usuario, "qtd")) nova.qtd = antiga.qtd;
    if (!podeVerColuna(req.usuario, "preco")) {
      nova.preco = antiga.preco;
      nova.precoFraco = antiga.precoFraco;
      nova.precoAa = antiga.precoAa ?? null;
      nova.precoA = antiga.precoA ?? null;
      nova.precoPerda = antiga.precoPerda ?? null;
    }
  }
  const travas = await lerTravas();
  const operador = req.usuario && req.usuario.papel !== "responsavel";
  let autorizadoPor = null;
  if (operador) {
    const tokenAut = String(body.autorizacaoToken ?? "").trim();
    const liberados = new Set();
    if (tokenAut) {
      const aut = await query(
        `SELECT a.*, u.id AS uid, u.nome, u.papel, u.ativo, u.permissoes, u.criado_em
         FROM autorizacoes a JOIN usuarios u ON u.id = a.usuario_id
         WHERE a.token = $1 AND a.usado = FALSE AND a.expira_em > NOW()`,
        [tokenAut],
      );
      const row = aut.rows[0];
      if (row && (!row.entrada_id || row.entrada_id === id) && row.papel === "responsavel") {
        for (const campo of row.campos ?? []) liberados.add(campo);
        autorizadoPor = mapUsuario({
          id: row.uid,
          nome: row.nome,
          papel: row.papel,
          ativo: row.ativo,
          permissoes: row.permissoes,
          criado_em: row.criado_em,
        });
        await query("UPDATE autorizacoes SET usado = TRUE WHERE token = $1", [tokenAut]);
      }
    }
    const campos = ["qtd", "produtor", "mercadoria", "preco", "destinos"];
    const bloqueados = campos.filter(
      (campo) =>
        travas[campo] &&
        campoLancado(antiga, campo) &&
        campoMudou(antiga ?? {}, nova, campo) &&
        !liberados.has(campo),
    );
    // A qtd feita não fica presa num campo travado (nome, qtd, preço, destino).
    // O que está travado volta do banco; a quantidade feita grava e segue para os outros.
    if (bloqueados.length && body.feitaInformada === true && antiga) {
      for (const campo of bloqueados) {
        if (campo === "qtd") nova.qtd = antiga.qtd ?? 0;
        else if (campo === "produtor") nova.produtor = antiga.produtor ?? "";
        else if (campo === "mercadoria") nova.mercadoria = antiga.mercadoria ?? "";
        else if (campo === "preco") {
          nova.preco = antiga.preco ?? null;
          nova.precoFraco = antiga.precoFraco ?? null;
          nova.precoAa = antiga.precoAa ?? null;
          nova.precoA = antiga.precoA ?? null;
          nova.precoPerda = antiga.precoPerda ?? null;
        } else if (campo === "destinos") {
          destinos = Array.isArray(antiga.destinos) ? antiga.destinos : [];
          nova.destinos = destinos;
        }
      }
    } else if (bloqueados.length) {
      throw new FalhaAuth(403, "Esse lançamento já foi gravado. Peça a senha do responsável para alterar.");
    }
  }
  const mudancas = ["qtd", "produtor", "mercadoria", "preco", "destinos"]
    .filter((campo) => campoMudou(antiga ?? {}, nova, campo))
    .map((campo) => ({
      campo,
      de: antiga ? (campo === "destinos" ? antiga.destinos : antiga[campo === "preco" ? "preco" : campo]) : null,
      para: campo === "destinos" ? nova.destinos : campo === "preco" ? { preco: nova.preco, precoFraco: nova.precoFraco, precoAa: nova.precoAa, precoA: nova.precoA, precoPerda: nova.precoPerda } : nova[campo],
    }));
  await comTransacao(async (cliente) => {
    await gravarLinhaEntrada(cliente, id, nova);
    if (enviarDestinos) {
      await cliente.query("DELETE FROM destinos WHERE entrada_id = $1", [id]);
      for (const destino of destinos) {
        if (!destino?.id || !destinoPreenchido(destino)) continue;
        await cliente.query(
          `INSERT INTO destinos (id, entrada_id, cliente, tipo, data, origem, boa, fraca, perda, motivo, saida_id)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
          [
            destino.id,
            id,
            destino.cliente ?? "",
            destino.tipo ?? "",
            isoData(destino.data),
            destino.origem === "estoque" ? "estoque" : "folha",
            numero(destino.boa),
            numero(destino.fraca),
            numero(destino.perda),
            destino.motivo ?? null,
            destino.saidaId ?? null,
          ],
        );
      }
    }
  });
  await tocarVersao();
  if (mudancas.length && req.usuario) {
    await gravarAuditoria({
      usuario: req.usuario,
      autorizadoPor,
      acao: antiga ? "alterar_entrada" : "lancar_entrada",
      alvo: id,
      detalhe: { mudancas, produtor: nova.produtor, mercadoria: nova.mercadoria },
    });
  }
  res.json(feitaMantida ? { ok: true, id, feitaMantida: true } : { ok: true, id });
  });
}));

app.delete("/api/entradas/:id", ...autenticado, wrap(async (req, res) => {
  const antigas = await carregarEntradas();
  const antiga = antigas.find((entrada) => entrada.id === req.params.id);
  const operador = req.usuario && req.usuario.papel !== "responsavel";
  if (operador && antiga && (Number(antiga.qtd) > 0 || antiga.produtor || antiga.mercadoria)) {
    throw new FalhaAuth(403, "Peça ao responsável para apagar um lançamento já gravado.");
  }
  await query("DELETE FROM entradas WHERE id = $1", [req.params.id]);
  await tocarVersao();
  if (req.usuario) {
    await gravarAuditoria({
      usuario: req.usuario,
      acao: "apagar_entrada",
      alvo: req.params.id,
      detalhe: { produtor: antiga?.produtor, mercadoria: antiga?.mercadoria, qtd: antiga?.qtd },
    });
  }
  res.json({ ok: true });
}));

app.put("/api/pedidos/:id", ...autenticado, exigirPermissao("pedidos"), wrap(async (req, res) => {
  const { id } = req.params;
  const body = req.body ?? {};
  const pedido = {
    id,
    data: isoData(body.data),
    cliente: String(body.cliente ?? "").trim(),
    mercadoria: String(body.mercadoria ?? "").trim(),
    tipo: String(body.tipo ?? "BOM").trim() || "BOM",
    qtd: Number(body.qtd) || 0,
  };
  if (!pedidoPreenchido(pedido) || !pedido.data) {
    throw new FalhaAuth(400, "Pedido incompleto. Não apaguei o que já estava gravado.");
  }
  await query(
    `INSERT INTO pedidos (id, data, cliente, mercadoria, tipo, qtd)
     VALUES ($1, $2, $3, $4, $5, $6)
     ON CONFLICT (id) DO UPDATE SET
       data = EXCLUDED.data,
       cliente = EXCLUDED.cliente,
       mercadoria = EXCLUDED.mercadoria,
       tipo = EXCLUDED.tipo,
       qtd = EXCLUDED.qtd`,
    [pedido.id, pedido.data, pedido.cliente, pedido.mercadoria, pedido.tipo, pedido.qtd],
  );
  await tocarVersao();
  if (req.usuario) {
    await gravarAuditoria({
      usuario: req.usuario,
      acao: "salvar_pedido",
      alvo: id,
      detalhe: { cliente: pedido.cliente, mercadoria: pedido.mercadoria, tipo: pedido.tipo, qtd: pedido.qtd },
    });
  }
  res.json({ ok: true, id });
}));

app.delete("/api/pedidos/:id", ...autenticado, exigirPermissao("pedidos"), wrap(async (req, res) => {
  const { id } = req.params;
  await query("DELETE FROM pedidos WHERE id = $1", [id]);
  await tocarVersao();
  if (req.usuario) {
    await gravarAuditoria({
      usuario: req.usuario,
      acao: "apagar_pedido",
      alvo: id,
    });
  }
  res.json({ ok: true });
}));

function rotasLista(caminho, tabela, mapRow, gravar) {
  app.get(`/api/${caminho}`, ...autenticado, wrap(async (_req, res) => {
    const resultado = await query(`SELECT * FROM ${tabela}`);
    res.json(resultado.rows.map(mapRow));
  }));
  app.put(`/api/${caminho}/:id`, ...autenticado, wrap(async (req, res) => {
    const id = req.params.id;
    await gravar(id, req.body ?? {});
    await tocarVersao();
    res.json({ ok: true, id });
  }));
  app.delete(`/api/${caminho}/:id`, ...autenticado, wrap(async (req, res) => {
    await query(`DELETE FROM ${tabela} WHERE id = $1`, [req.params.id]);
    await tocarVersao();
    res.json({ ok: true });
  }));
}

rotasLista("anotacoes", "anotacoes", mapAnotacao, async (id, body) => {
  const item = {
    id,
    fornecedorId: String(body.fornecedorId ?? "").trim(),
    produtoId: String(body.produtoId ?? "").trim(),
    quantidade: Number(body.quantidade) || 0,
    unidade: String(body.unidade ?? "caixa").trim() || "caixa",
    data: String(body.data ?? "").slice(0, 10),
    observacao: String(body.observacao ?? ""),
    criadoEm: body.criadoEm || new Date().toISOString(),
  };
  if (!anotacaoPreenchida(item)) throw new FalhaAuth(400, "Anotação incompleta. Não apaguei o que já estava gravado.");
  await query(
    `INSERT INTO anotacoes (id, fornecedor_id, produto_id, quantidade, unidade, data, observacao, criado_em)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
     ON CONFLICT (id) DO UPDATE SET
       fornecedor_id = EXCLUDED.fornecedor_id,
       produto_id = EXCLUDED.produto_id,
       quantidade = EXCLUDED.quantidade,
       unidade = EXCLUDED.unidade,
       data = EXCLUDED.data,
       observacao = EXCLUDED.observacao`,
    [item.id, item.fornecedorId, item.produtoId, item.quantidade, item.unidade, item.data, item.observacao, item.criadoEm],
  );
});

rotasLista("classificacoes", "classificacoes", mapClassificacao, async (id, body) => {
  const nome = String(body.nome ?? "").trim();
  if (!nome) throw new FalhaAuth(400, "Informe o nome da classificação.");
  await query(
    `INSERT INTO classificacoes (id, nome, descricao, situacao)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (id) DO UPDATE SET
       nome = EXCLUDED.nome,
       descricao = EXCLUDED.descricao,
       situacao = EXCLUDED.situacao`,
    [id, nome, String(body.descricao ?? ""), body.situacao === "inativo" ? "inativo" : "ativo"],
  );
});

rotasLista("previsoes", "previsoes", mapPrevisao, async (id, body) => {
  const item = {
    id,
    data: String(body.data ?? "").slice(0, 10),
    mercadoria: String(body.mercadoria ?? "").trim(),
    qtd: Number(body.qtd) || 0,
    fornecedor: String(body.fornecedor ?? "").trim(),
  };
  if (!previsaoPreenchida(item)) throw new FalhaAuth(400, "Previsão incompleta. Não apaguei o que já estava gravado.");
  await query(
    `INSERT INTO previsoes (id, data, mercadoria, qtd, fornecedor)
     VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (id) DO UPDATE SET
       data = EXCLUDED.data,
       mercadoria = EXCLUDED.mercadoria,
       qtd = EXCLUDED.qtd,
       fornecedor = EXCLUDED.fornecedor`,
    [item.id, item.data, item.mercadoria, item.qtd, item.fornecedor],
  );
});

rotasLista("caixas", "caixas", mapCaixa, async (id, body) => {
  const item = {
    id,
    data: String(body.data ?? "").slice(0, 10),
    fornecedor: String(body.fornecedor ?? "").trim(),
    tipo: String(body.tipo ?? "").trim(),
    veio: Number(body.veio) || 0,
    pegou: Number(body.pegou) || 0,
  };
  if (!caixaPreenchida(item)) throw new FalhaAuth(400, "Caixa incompleta. Não apaguei o que já estava gravado.");
  await query(
    `INSERT INTO caixas (id, data, fornecedor, tipo, veio, pegou)
     VALUES ($1, $2, $3, $4, $5, $6)
     ON CONFLICT (id) DO UPDATE SET
       data = EXCLUDED.data,
       fornecedor = EXCLUDED.fornecedor,
       tipo = EXCLUDED.tipo,
       veio = EXCLUDED.veio,
       pegou = EXCLUDED.pegou`,
    [item.id, item.data, item.fornecedor, item.tipo, item.veio, item.pegou],
  );
});

rotasLista("tipos-caixa", "tipos_caixa", mapTipoCaixa, async (id, body) => {
  const nome = String(body.nome ?? "").trim();
  if (!nome) throw new FalhaAuth(400, "Informe o tipo da caixa.");
  await query(
    `INSERT INTO tipos_caixa (id, nome) VALUES ($1, $2)
     ON CONFLICT (id) DO UPDATE SET nome = EXCLUDED.nome`,
    [id, nome],
  );
});

function rotasCadastro(caminho, tabela, mapRow, paraLinha) {
  app.get(`/api/${caminho}`, ...autenticado, wrap(async (_req, res) => {
    const resultado = await query(`SELECT * FROM ${tabela} ORDER BY nome`);
    res.json(resultado.rows.map(mapRow));
  }));

  app.put(`/api/${caminho}/:id`, ...autenticado, exigirPermissao("cadastros"), wrap(async (req, res) => {
    const id = req.params.id;
    const existente = await query(`SELECT nome FROM ${tabela} WHERE id = $1`, [id]);
    const eraNovo = existente.rows.length === 0;
    const { texto, valores } = paraLinha(id, req.body ?? {});
    await query(texto, valores);
    await tocarVersao();
    if (req.usuario) {
      await gravarAuditoria({
        usuario: req.usuario,
        acao: eraNovo ? "cadastrar" : "alterar_cadastro",
        alvo: `${caminho}:${id}`,
        detalhe: {
          tipo: caminho,
          nome: req.body?.nome ?? existente.rows[0]?.nome ?? "",
          nomeAnterior: eraNovo ? undefined : existente.rows[0]?.nome,
        },
      });
    }
    res.json({ ok: true, id });
  }));

  app.delete(`/api/${caminho}/:id`, ...autenticado, exigirPermissao("cadastros"), wrap(async (req, res) => {
    const id = req.params.id;
    const existente = await query(`SELECT nome FROM ${tabela} WHERE id = $1`, [id]);
    await query(`DELETE FROM ${tabela} WHERE id = $1`, [id]);
    await tocarVersao();
    if (req.usuario) {
      await gravarAuditoria({
        usuario: req.usuario,
        acao: "apagar_cadastro",
        alvo: `${caminho}:${id}`,
        detalhe: { tipo: caminho, nome: existente.rows[0]?.nome ?? "" },
      });
    }
    res.json({ ok: true });
  }));
}

rotasCadastro("fornecedores", "fornecedores", mapFornecedor, (id, body) => ({
  texto: `INSERT INTO fornecedores (id, nome, documento, telefone, email, cidade, endereco, observacoes, criado_em)
          VALUES ($1, $2, $3, $4, $5, $6, $7, $8, COALESCE($9::timestamptz, NOW()))
          ON CONFLICT (id) DO UPDATE SET
            nome = EXCLUDED.nome, documento = EXCLUDED.documento, telefone = EXCLUDED.telefone,
            email = EXCLUDED.email, cidade = EXCLUDED.cidade, endereco = EXCLUDED.endereco,
            observacoes = EXCLUDED.observacoes`,
  valores: [
    id,
    body.nome ?? "",
    body.documento ?? "",
    body.telefone ?? "",
    body.email ?? "",
    body.cidade ?? "",
    body.endereco ?? "",
    body.observacoes ?? "",
    body.criadoEm ?? null,
  ],
}));

rotasCadastro("produtos", "produtos", mapProduto, (id, body) => ({
  texto: `INSERT INTO produtos (id, nome, classificacao_id, unidade, estoque_atual, estoque_minimo, descricao, situacao, tipos)
          VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
          ON CONFLICT (id) DO UPDATE SET
            nome = EXCLUDED.nome, classificacao_id = EXCLUDED.classificacao_id, unidade = EXCLUDED.unidade,
            estoque_atual = EXCLUDED.estoque_atual, estoque_minimo = EXCLUDED.estoque_minimo,
            descricao = EXCLUDED.descricao, situacao = EXCLUDED.situacao, tipos = EXCLUDED.tipos`,
  valores: [
    id,
    body.nome ?? "",
    body.classificacaoId ?? null,
    body.unidade ?? "caixa",
    numero(body.estoqueAtual) ?? 0,
    numero(body.estoqueMinimo) ?? 0,
    body.descricao ?? "",
    body.situacao ?? "ativo",
    Array.isArray(body.tipos) ? body.tipos : [],
  ],
}));

rotasCadastro("clientes", "clientes", mapCliente, (id, body) => ({
  texto: `INSERT INTO clientes (id, nome, documento, telefone, email, cidade, endereco, observacoes, criado_em)
          VALUES ($1, $2, $3, $4, $5, $6, $7, $8, COALESCE($9::timestamptz, NOW()))
          ON CONFLICT (id) DO UPDATE SET
            nome = EXCLUDED.nome, documento = EXCLUDED.documento, telefone = EXCLUDED.telefone,
            email = EXCLUDED.email, cidade = EXCLUDED.cidade, endereco = EXCLUDED.endereco,
            observacoes = EXCLUDED.observacoes`,
  valores: [
    id,
    body.nome ?? "",
    body.documento ?? "",
    body.telefone ?? "",
    body.email ?? "",
    body.cidade ?? "",
    body.endereco ?? "",
    body.observacoes ?? "",
    body.criadoEm ?? null,
  ],
}));

rotasFiscais(app, { autenticado, exigirPermissao });

const dist = path.join(__dirname, "..", "dist");
app.use(express.static(dist));
app.get(/^(?!\/api).*/, (req, res, next) => {
  if (req.method !== "GET") return next();
  res.sendFile(path.join(dist, "index.html"), (erro) => {
    if (erro) next();
  });
});

app.use((erro, _req, res, _next) => {
  const status = Number(erro.status) || 500;
  if (status >= 500) console.error(erro);
  res.status(status).json({ erro: String(erro.message || erro) });
});

const servidor = app.listen(porta, async () => {
  try {
    await garantirSchema();
    if (bancoPronto()) await semearAdministradores();
    void garantirBackupDoDia();
    console.log(`API pronta em http://localhost:${porta} · banco ${bancoPronto() ? "ok" : "ausente"}`);
  } catch (erro) {
    console.error("Não foi possível preparar o banco:", erro);
  }
});

process.on("SIGTERM", () => servidor.close());
