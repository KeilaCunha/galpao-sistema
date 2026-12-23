import { createContext, startTransition, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { api, apiRemota, checarBanco, consumirLiberacao, ErroApi, putAoSair, tokenLiberacao } from "../api/http";
import {
  idsPendentes,
  invalidarSyncEmCurso,
  limparPendente,
  marcarPendente,
  ouvirSync,
  registrarVersao,
  sincronizarAgora,
  type PacoteSync,
} from "../api/sync";
import { useAuth } from "./AuthContext";
import { useToast } from "./ToastContext";
import type {
  AjusteRelatorio,
  DestinoEntrada,
  EntradaLancamento,
  LinhaPlanilha,
  MovimentoCaixa,
  PedidoCliente,
  PrevisaoFornecedor,
  SaidaLancamento,
  TipoCaixa,
} from "../types";
import {
  destinosDaFolhaNoDia,
  destinosDoEstoqueNoDia,
  migrarSaidasParaDestinos,
  montarLinhas,
  ordenarEntradasPorChegada,
  resumoDoDia,
  saidasDerivadas,
  sobrasPorDia,
  tipoPadraoDestino,
} from "../utils/alocacao";
import {
  caixaPersistivel,
  mesmaPessoa,
  mesmoTipoCaixa,
  tipoCaixaDaEntrada,
  tipoCaixaPersistivel,
} from "../utils/caixas";
import { destinoPersistivel } from "../utils/destino";
import { previsaoExistente, previsaoPersistivel } from "../utils/analise";
import { mesmaChave, pedidoExistente, pedidoPersistivel } from "../utils/pedido";
import { toISODate } from "../utils/format";
import { generateId } from "../utils/id";
import { loadFromStorage, removeFromStorage, saveToStorage } from "../utils/storage";

const ORIGEM_SALVAR = generateId();

export type StatusBanco = "conectando" | "vivo" | "local";

interface PlanilhaContextValue {
  entradas: EntradaLancamento[];
  pedidos: PedidoCliente[];
  previsoes: PrevisaoFornecedor[];
  caixas: MovimentoCaixa[];
  tiposCaixa: TipoCaixa[];
  ajustesRelatorio: Record<string, AjusteRelatorio>;
  dataInicial: string;
  usandoBanco: boolean;
  statusBanco: StatusBanco;
  entradaGravada: (id: string) => EntradaLancamento | undefined;
  getLinhas: (data: string) => LinhaPlanilha[];
  getSaidasDoDia: (data: string) => SaidaLancamento[];
  addEntrada: (dados: Omit<EntradaLancamento, "id">) => string;
  updateEntrada: (id: string, patch: Partial<Omit<EntradaLancamento, "id">>) => void;
  removeEntrada: (id: string) => void;
  addPedido: (dados: Omit<PedidoCliente, "id">) => string;
  definirPedido: (
    dados: Omit<PedidoCliente, "id" | "tipo" | "qtd"> & { tipo?: string; qtd: number | null },
  ) => void;
  removePedido: (id: string) => void;
  definirPrevisao: (data: string, mercadoria: string, qtd: number, fornecedor?: string) => void;
  atualizarPrevisao: (id: string, patch: Partial<Omit<PrevisaoFornecedor, "id">>) => void;
  removePrevisao: (id: string) => void;
  definirCaixa: (data: string, fornecedor: string, tipo: string, pegou: number) => void;
  addTipoCaixa: (nome: string) => boolean;
  removeTipoCaixa: (id: string) => void;
  salvarAjusteRelatorio: (id: string, patch: Omit<AjusteRelatorio, "entradaId">) => Promise<void>;
  limparAjusteRelatorio: (id: string) => Promise<void>;
  addDestino: (entradaId: string, destino: Omit<DestinoEntrada, "id">) => void;
  updateDestino: (entradaId: string, destinoId: string, patch: Partial<Omit<DestinoEntrada, "id">>) => void;
  removeDestino: (entradaId: string, destinoId: string) => void;
  garantirLinhasDoDia: (data: string, minimo?: number) => void;
  garantirDestinosDoDia: (
    entradaId: string,
    data: string,
    origem: "folha" | "estoque",
    minimo?: number,
  ) => void;
  resumo: (data: string) => ReturnType<typeof resumoDoDia>;
  sobras: (data?: string) => ReturnType<typeof sobrasPorDia>;
  atualizarAgora: () => Promise<{
    entradas: EntradaLancamento[];
    pedidos: PedidoCliente[];
    ajustesRelatorio: Record<string, AjusteRelatorio>;
  }>;
}

const LINHAS_PADRAO = 12;
const LINHAS_DESTINO_PADRAO = 6;
const CHAVE_VISTA = "folha-vista-v1";
const CHAVE_SUJA = "folha-suja-v1";
const CHAVE_PEDIDO_SUJO = "pedido-sujo-v1";
const CHAVE_APAGADAS = "folha-apagadas-v1";
const CHAVE_CRIADAS = "folha-criadas-v1";
const CHAVE_DESTINOS = "folha-destinos-alterados-v1";
const CHAVE_FEITA_ABA = "folha-feita-nesta-aba-v1";
const CHAVE_AJUSTES_RELATORIO = "ajustes-relatorio-v1";

function mapaAjustesRelatorio(lista: AjusteRelatorio[] | undefined): Record<string, AjusteRelatorio> {
  const mapa: Record<string, AjusteRelatorio> = {};
  if (!Array.isArray(lista)) return mapa;
  for (const item of lista) {
    const id = item?.entradaId?.trim();
    if (!id) continue;
    mapa[id] = {
      entradaId: id,
      feitaBoa: item.feitaBoa ?? null,
      feitaAa: item.feitaAa ?? null,
      feitaA: item.feitaA ?? null,
      feitaFraca: item.feitaFraca ?? null,
      feitaPerda: item.feitaPerda ?? null,
    };
  }
  return mapa;
}

function ajusteRelatorioVazio(item: Omit<AjusteRelatorio, "entradaId">) {
  return (
    item.feitaBoa == null &&
    item.feitaAa == null &&
    item.feitaA == null &&
    item.feitaFraca == null &&
    item.feitaPerda == null
  );
}

type FolhaVista = { entradas?: EntradaLancamento[]; pedidos?: PedidoCliente[] };

function lerVista(): { entradas: EntradaLancamento[]; pedidos: PedidoCliente[] } | null {
  const vista = loadFromStorage<FolhaVista | null>(CHAVE_VISTA, null);
  if (!vista || !Array.isArray(vista.entradas) || vista.entradas.length === 0) return null;
  return {
    entradas: vista.entradas.map((entrada) => ({ ...entrada, destinos: entrada.destinos ?? [] })),
    pedidos: Array.isArray(vista.pedidos) ? vista.pedidos : [],
  };
}

const sujasNaMemoria = new Set<string>();

function lerSujas(): string[] {
  if (apiRemota) return [...sujasNaMemoria];
  const lista = loadFromStorage<string[]>(CHAVE_SUJA, []);
  return Array.isArray(lista) ? lista : [];
}

function marcarSuja(id: string) {
  if (!apiRemota) return;
  sujasNaMemoria.add(id);
}

function limparSuja(id: string) {
  sujasNaMemoria.delete(id);
}

function lerListaSessao(chave: string): string[] {
  try {
    const bruto = sessionStorage.getItem(chave);
    const lista = bruto ? JSON.parse(bruto) : [];
    return Array.isArray(lista) ? lista.filter((item) => typeof item === "string") : [];
  } catch {
    return [];
  }
}

function guardarListaSessao(chave: string, ids: Set<string>) {
  try {
    sessionStorage.setItem(chave, JSON.stringify([...ids]));
  } catch {
    /* a aba segue com a cópia em memória */
  }
}

const CAMPOS_DA_CARGA = [
  "data",
  "produtor",
  "mercadoria",
  "qtd",
  "preco",
  "precoFraco",
  "precoAa",
  "precoA",
  "precoPerda",
  "observacao",
  "tipoCaixa",
  "rendimentoExtra",
  "pago",
] as const;

const criadasNestaAba = new Set<string>(lerListaSessao(CHAVE_CRIADAS));
const destinosAlterados = new Set<string>();
const destinosRemovidosNestaAba = new Map<string, Set<string>>();
const camposTocadosNestaAba = new Map<string, Set<string>>();
const feitaNestaAba = new Set<string>(lerListaSessao(CHAVE_FEITA_ABA));
try {
  sessionStorage.removeItem(CHAVE_DESTINOS);
} catch {
  /* a lista antiga da aba não pode voltar a apagar destino */
}

function marcarCriada(id: string) {
  criadasNestaAba.add(id);
  guardarListaSessao(CHAVE_CRIADAS, criadasNestaAba);
}

function esquecerCriada(id: string) {
  if (!criadasNestaAba.delete(id)) return;
  guardarListaSessao(CHAVE_CRIADAS, criadasNestaAba);
}

function marcarFeitaNestaAba(id: string) {
  feitaNestaAba.add(id);
  guardarListaSessao(CHAVE_FEITA_ABA, feitaNestaAba);
}

function limparFeitaNestaAba(id: string) {
  if (!feitaNestaAba.delete(id)) return;
  guardarListaSessao(CHAVE_FEITA_ABA, feitaNestaAba);
}

function lerApagadas(): Set<string> {
  const lista = loadFromStorage<string[]>(CHAVE_APAGADAS, []);
  return new Set(Array.isArray(lista) ? lista.filter((item) => typeof item === "string") : []);
}

function marcarApagada(id: string) {
  const lista = [...lerApagadas(), id];
  saveToStorage(CHAVE_APAGADAS, lista.slice(-400));
}

function esquecerApagada(id: string) {
  saveToStorage(CHAVE_APAGADAS, [...lerApagadas()].filter((item) => item !== id));
}

function marcarDestinosAlterados(id: string) {
  destinosAlterados.add(id);
  guardarListaSessao(CHAVE_DESTINOS, destinosAlterados);
}

function limparDestinosAlterados(id: string) {
  if (!destinosAlterados.delete(id)) return;
  guardarListaSessao(CHAVE_DESTINOS, destinosAlterados);
}

/** Destino editado nesta aba e ainda não gravado. O resto não reenvia a lista. */
function limparDestinosJaGravados() {
  const sujas = new Set(lerSujas());
  let mudou = false;
  for (const id of destinosAlterados) {
    if (sujas.has(id)) continue;
    destinosAlterados.delete(id);
    mudou = true;
  }
  if (mudou) guardarListaSessao(CHAVE_DESTINOS, destinosAlterados);
}

limparDestinosJaGravados();

/** Linha que esta tela está digitando agora. O resto acompanha o banco, mesmo se ficou suja de outra vez. */
function idsQueATelaSegura(): Set<string> {
  const sujas = new Set(lerSujas());
  const segura = new Set<string>(idsPendentes());
  for (const id of editadosNestaSessao) {
    if (sujas.has(id)) segura.add(id);
  }
  return segura;
}

const pedidosSujosNaMemoria = new Set<string>();

function lerPedidosSujos(): string[] {
  if (apiRemota) return [...pedidosSujosNaMemoria];
  const lista = loadFromStorage<string[]>(CHAVE_PEDIDO_SUJO, []);
  return Array.isArray(lista) ? lista : [];
}

function marcarPedidoSujo(id: string) {
  if (!apiRemota) return;
  pedidosSujosNaMemoria.add(id);
}

function limparPedidoSujo(id: string) {
  pedidosSujosNaMemoria.delete(id);
}

function idsComPrioridadePedido(): Set<string> {
  return new Set([...idsPendentes(), ...lerPedidosSujos()]);
}

function guardarVista(entradas: EntradaLancamento[], pedidos: PedidoCliente[]) {
  if (apiRemota) return;
  saveToStorage(CHAVE_VISTA, {
    entradas,
    pedidos: pedidos.filter(pedidoPersistivel),
  });
}

function limparCopiaDaFolhaNoNavegador() {
  if (!apiRemota) return;
  removeFromStorage(
    CHAVE_VISTA,
    CHAVE_SUJA,
    CHAVE_PEDIDO_SUJO,
    "entrada-obs-v1",
    "entrada-tipo-caixa-v1",
    "entrada-feita-v1",
    "lancamentos-entradas-v5",
    "lancamentos-entradas-v4",
    "lancamentos-saidas-v4",
    "pedidos-v1",
  );
}

limparCopiaDaFolhaNoNavegador();

function entradasParaVista(atuais: EntradaLancamento[]): EntradaLancamento[] {
  return atuais;
}

function criarDestinosVazios(
  quantidade: number,
  data: string,
  origem: "folha" | "estoque",
  tipo: string,
): DestinoEntrada[] {
  return Array.from({ length: quantidade }, () => ({
    id: generateId("dest"),
    cliente: "",
    data,
    origem,
    tipo,
    boa: null,
    fraca: null,
    perda: null,
  }));
}

function criarEntradasVazias(data: string, quantidade: number): EntradaLancamento[] {
  return Array.from({ length: quantidade }, () => ({
    id: generateId("ent"),
    data,
    produtor: "",
    mercadoria: "",
    qtd: 0,
    preco: null,
    precoFraco: null,
    precoAa: null,
    precoA: null,
    precoPerda: null,
    destinos: [],
  }));
}

function estadoInicialEntradas(): EntradaLancamento[] {
  if (apiRemota) return criarEntradasVazias(toISODate(), LINHAS_PADRAO);
  const vista = lerVista();
  if (vista) return vista.entradas;
  const v5 = loadFromStorage<EntradaLancamento[] | null>("lancamentos-entradas-v5", null);
  if (v5 && Array.isArray(v5) && v5.length > 0) {
    return v5.map((entrada) => ({ ...entrada, destinos: entrada.destinos ?? [] }));
  }
  const v4e = loadFromStorage<EntradaLancamento[]>("lancamentos-entradas-v4", []);
  const v4s = loadFromStorage<SaidaLancamento[]>("lancamentos-saidas-v4", []);
  if (v4e.length > 0 || v4s.length > 0) {
    return migrarSaidasParaDestinos(v4e, v4s);
  }
  return criarEntradasVazias(toISODate(), LINHAS_PADRAO);
}

function entradaPersistivel(entrada: EntradaLancamento): boolean {
  return Boolean(
    entrada.produtor.trim() ||
      entrada.mercadoria.trim() ||
      entrada.qtd > 0 ||
      (entrada.preco != null && entrada.preco > 0) ||
      (entrada.precoFraco != null && entrada.precoFraco > 0) ||
      (entrada.precoAa != null && entrada.precoAa > 0) ||
      (entrada.precoA != null && entrada.precoA > 0) ||
      (entrada.precoPerda != null && entrada.precoPerda > 0) ||
      entrada.pago ||
      entrada.observacao?.trim() ||
      entrada.feitaBoa != null ||
      entrada.feitaAa != null ||
      entrada.feitaA != null ||
      entrada.feitaFraca != null ||
      entrada.feitaPerda != null ||
      (entrada.destinos ?? []).some(destinoEnviavel),
  );
}

/** O que o banco guarda: quantidade, motivo ou cliente de verdade. Rascunho vazio fica de fora. */
function destinoEnviavel(destino: DestinoEntrada): boolean {
  if (destinoPersistivel(destino)) return true;
  const cliente = destino.cliente?.trim() ?? "";
  if (!cliente) return false;
  const tipo = (destino.tipo ?? "").trim().toLowerCase();
  if (tipo === "estoque" || tipo.startsWith("estoque ") || tipo === "sobra" || cliente.toLowerCase() === "estoque") return false;
  return true;
}

function paraApi(entrada: EntradaLancamento): EntradaLancamento {
  return { ...entrada, destinos: (entrada.destinos ?? []).filter(destinoEnviavel) };
}

function marcarCamposTocados(id: string, patch: object) {
  const tocados = camposTocadosNestaAba.get(id) ?? new Set<string>();
  for (const campo of CAMPOS_DA_CARGA) {
    if (campo in patch) tocados.add(campo);
  }
  if (tocados.size > 0) camposTocadosNestaAba.set(id, tocados);
}

function extrasDaGravacao(id: string): { destinosRemovidos?: string[]; camposTocados?: string[] } {
  const removidos = destinosRemovidosNestaAba.get(id);
  const tocados = camposTocadosNestaAba.get(id);
  return {
    ...(removidos && removidos.size > 0 ? { destinosRemovidos: [...removidos] } : {}),
    ...(tocados && tocados.size > 0 ? { camposTocados: [...tocados] } : {}),
  };
}

function limparToques(id: string) {
  camposTocadosNestaAba.delete(id);
  destinosRemovidosNestaAba.delete(id);
}

const destinosConfirmados = new Map<string, DestinoEntrada[]>();

function lembrarDestinosDoBanco(lista: EntradaLancamento[]) {
  for (const entrada of lista) {
    destinosConfirmados.set(entrada.id, (entrada.destinos ?? []).filter(destinoEnviavel));
  }
}

/** A API no ar ainda apaga destino se a chave vier omitida. Manda a lista da tela, ou a última confirmada no banco. */
function corpoParaGravar(entrada: EntradaLancamento): EntradaLancamento & { destinosVistos?: string[] } {
  const enviada = paraApi(entrada);
  const daTela = enviada.destinos ?? [];
  const vistos = (entrada.destinos ?? []).map((destino) => destino.id).filter(Boolean);
  if (destinosAlterados.has(entrada.id)) {
    return { ...enviada, destinos: daTela, destinosVistos: vistos };
  }
  const confirmados = destinosConfirmados.get(entrada.id) ?? [];
  const destinos = daTela.length > 0 ? daTela : confirmados;
  return { ...enviada, destinos };
}

function completarLinhasVazias(
  lista: EntradaLancamento[],
  data: string,
  minimo = LINHAS_PADRAO,
): EntradaLancamento[] {
  const doDia = lista.filter((entrada) => entrada.data === data).length;
  if (doDia >= minimo) return lista;
  return [...lista, ...criarEntradasVazias(data, minimo - doDia)];
}

function mesclarDestinos(local: DestinoEntrada[], remoto: DestinoEntrada[]): DestinoEntrada[] {
  const idsRemotos = new Set(remoto.map((destino) => destino.id));
  const rascunhos = local.filter((destino) => !idsRemotos.has(destino.id) && !destinoPersistivel(destino));
  return [...remoto, ...rascunhos];
}

function destinosDaTela(local: DestinoEntrada[], remoto: DestinoEntrada[], entradaId: string): DestinoEntrada[] {
  if (!destinosAlterados.has(entradaId)) return mesclarDestinos(local, remoto);
  const removidos = destinosRemovidosNestaAba.get(entradaId) ?? new Set<string>();
  const idsLocais = new Set(local.map((destino) => destino.id));
  const mantidos = remoto.filter((destino) => !removidos.has(destino.id) && !idsLocais.has(destino.id));
  return [...local.filter((destino) => !removidos.has(destino.id)), ...mantidos];
}

function mesmaEntrada(a: EntradaLancamento, b: EntradaLancamento): boolean {
  return (
    a.id === b.id &&
    a.data === b.data &&
    a.produtor === b.produtor &&
    a.mercadoria === b.mercadoria &&
    a.qtd === b.qtd &&
    a.preco === b.preco &&
    a.precoFraco === b.precoFraco &&
    (a.precoAa ?? null) === (b.precoAa ?? null) &&
    (a.precoA ?? null) === (b.precoA ?? null) &&
    (a.precoPerda ?? null) === (b.precoPerda ?? null) &&
    Boolean(a.pago) === Boolean(b.pago) &&
    a.rendimentoExtra === b.rendimentoExtra &&
    (a.feitaBoa ?? null) === (b.feitaBoa ?? null) &&
    (a.feitaAa ?? null) === (b.feitaAa ?? null) &&
    (a.feitaA ?? null) === (b.feitaA ?? null) &&
    (a.feitaFraca ?? null) === (b.feitaFraca ?? null) &&
    (a.feitaPerda ?? null) === (b.feitaPerda ?? null) &&
    (a.observacao ?? "") === (b.observacao ?? "") &&
    tipoCaixaDaEntrada(a) === tipoCaixaDaEntrada(b) &&
    JSON.stringify(a.destinos ?? []) === JSON.stringify(b.destinos ?? [])
  );
}

function mesmasEntradas(a: EntradaLancamento[], b: EntradaLancamento[]): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  return a.every((entrada, i) => mesmaEntrada(entrada, b[i]));
}

function mesmosPedidos(a: PedidoCliente[], b: PedidoCliente[]): boolean {
  if (a === b) return true;
  return JSON.stringify(a) === JSON.stringify(b);
}

function obsDaEntrada(
  local: EntradaLancamento,
  remota?: EntradaLancamento,
  _guardadas?: Record<string, string>,
  _sujas?: Set<string>,
): string | undefined {
  const daTela = local.observacao?.trim() ?? "";
  const temRemota = Boolean(remota && "observacao" in remota);
  const bancoTexto = temRemota ? (remota?.observacao?.trim() ?? "") : "";
  if (idsQueATelaSegura().has(local.id) && camposTocadosNestaAba.get(local.id)?.has("observacao")) {
    return daTela || undefined;
  }
  if (temRemota) return bancoTexto || undefined;
  return daTela || undefined;
}

function lembrarObservacao(_id: string, _texto: string | undefined) {
  /* observação vai no PUT da entrada; o navegador não guarda cópia */
}

function lembrarTipoCaixa(_id: string, _tipo: string | undefined) {
  /* tipo de caixa vai no PUT da entrada; o navegador não guarda cópia */
}

function tipoCaixaGuardado(
  local: EntradaLancamento,
  remota?: EntradaLancamento,
  _guardadas?: Record<string, string>,
  _sujas?: Set<string>,
): string | undefined {
  const daTela = local.tipoCaixa?.trim() ?? "";
  const temRemota = Boolean(remota && "tipoCaixa" in remota);
  const bancoTipo = temRemota ? (remota?.tipoCaixa?.trim() ?? "") : "";
  if (idsQueATelaSegura().has(local.id) && camposTocadosNestaAba.get(local.id)?.has("tipoCaixa")) {
    return daTela || undefined;
  }
  if (temRemota) return bancoTipo || undefined;
  return daTela || undefined;
}

type FeitaGuardada = { boa: number | null; fraca: number | null; aa?: number | null; a?: number | null; perda?: number | null };

const feitasInformadas = new Set<string>();
const editadosNestaSessao = new Set<string>();
const reenvioFeita = new Set<string>();
const reenvioBaseFeita = new Set<string>();

const feitasNaMemoria = new Map<string, FeitaGuardada>();

function lembrarFeita(
  id: string,
  boa: number | null | undefined,
  fraca: number | null | undefined,
  aa: number | null | undefined,
  a: number | null | undefined,
  perda: number | null | undefined,
) {
  if (boa == null && fraca == null && aa == null && a == null && perda == null) feitasNaMemoria.delete(id);
  else feitasNaMemoria.set(id, { boa: boa ?? null, fraca: fraca ?? null, aa: aa ?? null, a: a ?? null, perda: perda ?? null });
}

function pagoDaEntrada(local: EntradaLancamento, remota?: EntradaLancamento): boolean {
  if (remota && "pago" in remota) return Boolean(remota.pago);
  return Boolean(local.pago);
}

function pacoteFeita(
  boa: number | null | undefined,
  fraca: number | null | undefined,
  aa: number | null | undefined,
  a: number | null | undefined,
  perda: number | null | undefined,
) {
  return {
    feitaBoa: boa ?? null,
    feitaFraca: fraca ?? null,
    feitaAa: aa ?? null,
    feitaA: a ?? null,
    feitaPerda: perda ?? null,
  };
}

function feitaVazia(entrada?: {
  feitaBoa?: number | null;
  feitaFraca?: number | null;
  feitaAa?: number | null;
  feitaA?: number | null;
  feitaPerda?: number | null;
} | null): boolean {
  if (!entrada) return true;
  return (
    (entrada.feitaBoa ?? null) == null &&
    (entrada.feitaFraca ?? null) == null &&
    (entrada.feitaAa ?? null) == null &&
    (entrada.feitaA ?? null) == null &&
    (entrada.feitaPerda ?? null) == null
  );
}

function feitaPositiva(entrada?: {
  feitaBoa?: number | null;
  feitaFraca?: number | null;
  feitaAa?: number | null;
  feitaA?: number | null;
  feitaPerda?: number | null;
} | null): boolean {
  if (!entrada) return false;
  return [entrada.feitaBoa, entrada.feitaFraca, entrada.feitaAa, entrada.feitaA, entrada.feitaPerda].some(
    (valor) => (valor ?? 0) > 0,
  );
}

function feitaDiferente(
  a: { feitaBoa?: number | null; feitaFraca?: number | null; feitaAa?: number | null; feitaA?: number | null; feitaPerda?: number | null },
  b: { feitaBoa?: number | null; feitaFraca?: number | null; feitaAa?: number | null; feitaA?: number | null; feitaPerda?: number | null },
): boolean {
  return (
    (a.feitaBoa ?? null) !== (b.feitaBoa ?? null) ||
    (a.feitaFraca ?? null) !== (b.feitaFraca ?? null) ||
    (a.feitaAa ?? null) !== (b.feitaAa ?? null) ||
    (a.feitaA ?? null) !== (b.feitaA ?? null) ||
    (a.feitaPerda ?? null) !== (b.feitaPerda ?? null)
  );
}

function feitaDaEntrada(
  local: EntradaLancamento,
  remota?: EntradaLancamento,
  guardadas?: Record<string, FeitaGuardada>,
  _sujas?: Set<string>,
): { feitaBoa?: number | null; feitaFraca?: number | null; feitaAa?: number | null; feitaA?: number | null; feitaPerda?: number | null } {
  const lembrada = guardadas?.[local.id];
  const daMemoria = lembrada
    ? pacoteFeita(lembrada.boa, lembrada.fraca, lembrada.aa, lembrada.a, lembrada.perda)
    : null;
  const daTela = pacoteFeita(local.feitaBoa, local.feitaFraca, local.feitaAa, local.feitaA, local.feitaPerda);
  const candidata = daMemoria && !feitaVazia(daMemoria) ? daMemoria : !feitaVazia(daTela) ? daTela : null;
  const bancoVazio = !remota || !feitaPositiva(remota);
  const emEdicao = feitasInformadas.has(local.id);
  // Edição aberta neste notebook continua valendo até gravar.
  if (emEdicao && candidata && (bancoVazio || feitaDiferente(candidata, remota ?? {}))) {
    editadosNestaSessao.add(local.id);
    marcarSuja(local.id);
    return candidata;
  }
  // O banco já tem a quantidade. O número velho deste notebook não pode cobrir o que o outro gravou.
  if (remota && feitaPositiva(remota)) {
    if (!emEdicao && daMemoria && feitaDiferente(daMemoria, remota)) {
      lembrarFeita(local.id, null, null, null, null, null);
      limparFeitaNestaAba(local.id);
    }
    return pacoteFeita(remota.feitaBoa, remota.feitaFraca, remota.feitaAa, remota.feitaA, remota.feitaPerda);
  }
  // Banco vazio: só a aba que digitou agora pode devolver o número. A memória dos outros fica de fora.
  if (candidata && feitaPositiva(candidata) && feitaNestaAba.has(local.id)) {
    feitasInformadas.add(local.id);
    editadosNestaSessao.add(local.id);
    marcarSuja(local.id);
    return candidata;
  }
  if (!remota) return {};
  return pacoteFeita(remota.feitaBoa, remota.feitaFraca, remota.feitaAa, remota.feitaA, remota.feitaPerda);
}

function soltarFeitaRecusada(id: string) {
  feitasInformadas.delete(id);
  editadosNestaSessao.delete(id);
  reenvioBaseFeita.delete(id);
  limparFeitaNestaAba(id);
  limparSuja(id);
  limparPendente(id);
  lembrarFeita(id, null, null, null, null, null);
}

function protegerAusentes(local: EntradaLancamento[], idsBanco: Set<string>, prioridade: Set<string>) {
  for (const entrada of local) {
    if (idsBanco.has(entrada.id) || !entradaPersistivel(entrada)) continue;
    if (lerApagadas().has(entrada.id) || !criadasNestaAba.has(entrada.id)) {
      limparSuja(entrada.id);
      continue;
    }
    prioridade.add(entrada.id);
    marcarSuja(entrada.id);
  }
}

const CAMPOS_PRECO = ["preco", "precoFraco", "precoAa", "precoA", "precoPerda"] as const;

function precoDaTela(
  local: EntradaLancamento,
  remota: EntradaLancamento | undefined,
  sujas: Set<string>,
): Pick<EntradaLancamento, (typeof CAMPOS_PRECO)[number]> {
  const segura = sujas.has(local.id) || editadosNestaSessao.has(local.id) || idsPendentes().has(local.id);
  const campo = (chave: (typeof CAMPOS_PRECO)[number]) => {
    const daTela = local[chave] ?? null;
    const doBanco = remota?.[chave] ?? null;
    if (segura) return daTela;
    return doBanco;
  };
  return {
    preco: campo("preco"),
    precoFraco: campo("precoFraco"),
    precoAa: campo("precoAa"),
    precoA: campo("precoA"),
    precoPerda: campo("precoPerda"),
  };
}

function mesmoPreco(a: number | null | undefined, b: number | null | undefined): boolean {
  if (a == null && b == null) return true;
  if (a == null || b == null) return false;
  return Number(a) === Number(b);
}

function precosGravados(enviada: EntradaLancamento, remota: EntradaLancamento | undefined): boolean {
  if (!remota) return false;
  return CAMPOS_PRECO.every((campo) => {
    const enviado = enviada[campo] ?? null;
    if (enviado == null) return true;
    return mesmoPreco(enviado, remota[campo] ?? null);
  });
}

function mesclarEntradas(
  local: EntradaLancamento[],
  remoto: EntradaLancamento[],
  pendentes: Set<string>,
): EntradaLancamento[] {
  const remotoPorId = new Map(remoto.map((entrada) => [entrada.id, entrada]));
  const vistos = new Set<string>();
  const resultado: EntradaLancamento[] = [];
  const obsGuardadas = {};
  const feitaGuardadas = Object.fromEntries(feitasNaMemoria);
  const tipoGuardadas = {};
  const sujas = new Set(lerSujas());

  for (const entrada of local) {
    if (lerApagadas().has(entrada.id)) {
      limparSuja(entrada.id);
      continue;
    }
    if (pendentes.has(entrada.id)) {
      const remota = remotoPorId.get(entrada.id);
      const editandoFeitaAqui = feitasInformadas.has(entrada.id);
      const base =
        remota && !editandoFeitaAqui
          ? { ...entrada, ...feitaDaEntrada(entrada, remota, feitaGuardadas, sujas) }
          : entrada;
      const montada = remota
        ? { ...base, destinos: destinosDaTela(entrada.destinos ?? [], remota.destinos ?? [], entrada.id) }
        : base;
      resultado.push(mesmaEntrada(entrada, montada) ? entrada : montada);
      vistos.add(entrada.id);
      continue;
    }
    const remota = remotoPorId.get(entrada.id);
    if (remota) {
      esquecerCriada(entrada.id);
      const montada = {
        ...remota,
        ...precoDaTela(entrada, remota, sujas),
        pago: pagoDaEntrada(entrada, remota),
        observacao: obsDaEntrada(entrada, remota, obsGuardadas, sujas),
        tipoCaixa: tipoCaixaGuardado(entrada, remota, tipoGuardadas, sujas),
        destinos: destinosDaTela(entrada.destinos ?? [], remota.destinos ?? [], entrada.id),
        ...feitaDaEntrada(entrada, remota, feitaGuardadas, sujas),
      };
      resultado.push(mesmaEntrada(entrada, montada) ? entrada : montada);
      vistos.add(entrada.id);
      continue;
    }
    if (entradaPersistivel(entrada) && !criadasNestaAba.has(entrada.id)) {
      limparSuja(entrada.id);
      limparDestinosAlterados(entrada.id);
      continue;
    }
    resultado.push(entrada);
    vistos.add(entrada.id);
    if (entradaPersistivel(entrada)) marcarSuja(entrada.id);
  }

  for (const entrada of remoto) {
    if (lerApagadas().has(entrada.id) || vistos.has(entrada.id) || pendentes.has(entrada.id)) continue;
    resultado.push({
      ...entrada,
      pago: Boolean(entrada.pago),
      observacao: obsDaEntrada(entrada, entrada, obsGuardadas, sujas),
      tipoCaixa: tipoCaixaGuardado(entrada, entrada, tipoGuardadas, sujas),
      ...feitaDaEntrada(entrada, entrada, feitaGuardadas, sujas),
    });
  }

  return mesmasEntradas(local, resultado) ? local : resultado;
}

function mesclarPedidos(
  local: PedidoCliente[],
  remoto: PedidoCliente[],
  prioridade: Set<string>,
): PedidoCliente[] {
  const remotoPorId = new Map(remoto.map((pedido) => [pedido.id, pedido]));
  const vistos = new Set<string>();
  const resultado: PedidoCliente[] = [];

  for (const pedido of local) {
    if (!pedidoPersistivel(pedido)) continue;
    const remota = remotoPorId.get(pedido.id);
    if (prioridade.has(pedido.id) || !remota) {
      resultado.push(pedido);
      vistos.add(pedido.id);
      if (!remota) marcarPedidoSujo(pedido.id);
      continue;
    }
    resultado.push(remota);
    vistos.add(pedido.id);
  }

  for (const pedido of remoto) {
    if (vistos.has(pedido.id) || prioridade.has(pedido.id) || !pedidoPersistivel(pedido)) continue;
    resultado.push(pedido);
  }

  return mesmosPedidos(local, resultado) ? local : resultado;
}

const PlanilhaContext = createContext<PlanilhaContextValue | undefined>(undefined);

export function PlanilhaProvider({ children }: { children: ReactNode }) {
  const { showError } = useToast();
  const { encerrarLiberacao } = useAuth();
  const [entradas, setEntradas] = useState<EntradaLancamento[]>(estadoInicialEntradas);
  const [pedidos, setPedidos] = useState<PedidoCliente[]>(() => {
    if (apiRemota) return [];
    return loadFromStorage("pedidos-v1", []);
  });
  const [previsoes, setPrevisoes] = useState<PrevisaoFornecedor[]>(() =>
    apiRemota ? [] : loadFromStorage("previsoes-v1", []).filter(previsaoPersistivel),
  );
  const [caixas, setCaixas] = useState<MovimentoCaixa[]>(() =>
    apiRemota ? [] : loadFromStorage("caixas-v1", []).filter(caixaPersistivel),
  );
  const [tiposCaixa, setTiposCaixa] = useState<TipoCaixa[]>(() =>
    apiRemota ? [] : loadFromStorage("tipos-caixa-v1", []).filter(tipoCaixaPersistivel),
  );
  const [ajustesRelatorio, setAjustesRelatorio] = useState<Record<string, AjusteRelatorio>>(() =>
    apiRemota ? {} : mapaAjustesRelatorio(loadFromStorage<AjusteRelatorio[]>(CHAVE_AJUSTES_RELATORIO, [])),
  );
  const [statusBanco, setStatusBanco] = useState<StatusBanco>("conectando");
  const [gravadas, setGravadas] = useState<Record<string, EntradaLancamento>>({});
  const timers = useRef(new Map<string, number>());
  const versaoSalva = useRef(new Map<string, number>());
  const tentativasPreco = useRef(new Map<string, number>());
  const bancoRef = useRef(false);
  const entradasRef = useRef(entradas);
  const pedidosRef = useRef(pedidos);
  const previsoesRef = useRef(previsoes);
  const caixasRef = useRef(caixas);
  const tiposCaixaRef = useRef(tiposCaixa);
  const ajustesRelatorioRef = useRef(ajustesRelatorio);
  const gravadasRef = useRef(gravadas);
  const extrasNoBancoRef = useRef(false);
  const extrasProntosRef = useRef(false);
  const extrasCarregandoRef = useRef(false);
  const extrasDecididoRef = useRef(!apiRemota);
  const previsoesGravadasRef = useRef<PrevisaoFornecedor[]>([]);
  const caixasGravadasRef = useRef<MovimentoCaixa[]>([]);
  const tiposCaixaGravadosRef = useRef<TipoCaixa[]>([]);
  entradasRef.current = entradas;
  pedidosRef.current = pedidos;
  previsoesRef.current = previsoes;
  caixasRef.current = caixas;
  tiposCaixaRef.current = tiposCaixa;
  ajustesRelatorioRef.current = ajustesRelatorio;
  gravadasRef.current = gravadas;

  function baseFeita(id: string) {
    const gravada = gravadasRef.current[id];
    return {
      feitaBoa: gravada?.feitaBoa ?? null,
      feitaFraca: gravada?.feitaFraca ?? null,
      feitaAa: gravada?.feitaAa ?? null,
      feitaA: gravada?.feitaA ?? null,
      feitaPerda: gravada?.feitaPerda ?? null,
    };
  }
  const usandoBanco = statusBanco === "vivo";

  function registrarGravadas(lista: EntradaLancamento[]) {
    const mapa: Record<string, EntradaLancamento> = {};
    for (const entrada of lista) {
      if (entradaPersistivel(entrada)) mapa[entrada.id] = paraApi(entrada);
    }
    setGravadas(mapa);
  }

  useEffect(() => {
    let cancelado = false;
    (async () => {
      const ok = await checarBanco();
      if (cancelado) return;
      if (!ok) {
        bancoRef.current = false;
        carregarExtrasLocais();
        setStatusBanco("local");
        return;
      }
      try {
        const dados = await api.get<PacoteSync>("/sync");
        if (cancelado) return;
        bancoRef.current = true;
        registrarVersao(dados.versao);
        const doBanco = dados.entradas ?? [];
        const pedidosBanco = dados.pedidos ?? [];
        if (!cancelado) {
          lembrarDestinosDoBanco(doBanco);
          setEntradas((local) => {
            const prioridade = idsQueATelaSegura();
            const idsBanco = new Set(doBanco.map((entrada) => entrada.id));
            protegerAusentes(local, idsBanco, prioridade);
            const mesclada = ordenarEntradasPorChegada(
              completarLinhasVazias(mesclarEntradas(local, doBanco, prioridade), toISODate()),
            );
            entradasRef.current = mesclada;
            return mesclada;
          });
          setPedidos((local) => {
            const proxima = mesclarPedidos(local, pedidosBanco, idsComPrioridadePedido());
            pedidosRef.current = proxima;
            return proxima;
          });
          registrarGravadas(doBanco);
          aplicarAjustesDoPacote(dados);
          try {
            await aplicarExtrasDoBanco(dados);
          } catch {
            extrasNoBancoRef.current = false;
            extrasProntosRef.current = false;
            carregarExtrasLocais();
          }
          aplicarAjustesDoPacote(dados);
          setStatusBanco("vivo");
        }
      } catch {
        bancoRef.current = false;
        carregarExtrasLocais();
        setStatusBanco("local");
      }
    })();
    return () => {
      cancelado = true;
    };
  }, []);

  useEffect(() => {
    if (!apiRemota || statusBanco !== "local") return;
    let cancelado = false;
    let ocupado = false;
    const tentar = async () => {
      if (ocupado || cancelado || bancoRef.current) return;
      ocupado = true;
      try {
        const ok = await checarBanco();
        if (cancelado || !ok) return;
        const dados = await api.get<PacoteSync>("/sync");
        if (cancelado) return;
        bancoRef.current = true;
        registrarVersao(dados.versao);
        const doBanco = dados.entradas ?? [];
        const pedidosBanco = dados.pedidos ?? [];
        lembrarDestinosDoBanco(doBanco);
        setEntradas((local) => {
          const prioridade = idsQueATelaSegura();
          const idsBanco = new Set(doBanco.map((entrada) => entrada.id));
          protegerAusentes(local, idsBanco, prioridade);
          const mesclada = ordenarEntradasPorChegada(
            completarLinhasVazias(mesclarEntradas(local, doBanco, prioridade), toISODate()),
          );
          entradasRef.current = mesclada;
          return mesclada;
        });
        setPedidos((local) => {
          const proxima = mesclarPedidos(local, pedidosBanco, idsComPrioridadePedido());
          pedidosRef.current = proxima;
          return proxima;
        });
        registrarGravadas(doBanco);
        aplicarAjustesDoPacote(dados);
        try {
          await aplicarExtrasDoBanco(dados);
        } catch {
          extrasNoBancoRef.current = false;
          extrasProntosRef.current = false;
          carregarExtrasLocais();
        }
        aplicarAjustesDoPacote(dados);
        if (!cancelado) setStatusBanco("vivo");
      } catch {
        bancoRef.current = false;
      } finally {
        ocupado = false;
      }
    };
    const id = window.setInterval(() => {
      void tentar();
    }, 4000);
    void tentar();
    return () => {
      cancelado = true;
      window.clearInterval(id);
    };
  }, [statusBanco]);

  async function gravarListaExtra<T extends { id: string }>(
    caminho: string,
    atuais: T[],
    gravadasLista: { current: T[] },
    persistivel: (item: T) => boolean,
  ) {
    const lista = atuais.filter(persistivel);
    const antes = new Map(gravadasLista.current.map((item) => [item.id, item]));
    const agora = new Set(lista.map((item) => item.id));
    for (const item of lista) {
      const velho = antes.get(item.id);
      if (velho && JSON.stringify(velho) === JSON.stringify(item)) continue;
      marcarPendente(item.id);
      try {
        await api.put(`/${caminho}/${item.id}`, item);
      } finally {
        limparPendente(item.id);
      }
    }
    for (const item of gravadasLista.current) {
      if (agora.has(item.id)) continue;
      marcarPendente(item.id);
      try {
        await api.delete(`/${caminho}/${item.id}`);
      } finally {
        limparPendente(item.id);
      }
    }
    gravadasLista.current = lista;
  }

  async function migrarListaExtra<T extends { id: string }>(
    caminho: string,
    banco: T[],
    chaveLocal: string,
    persistivel: (item: T) => boolean,
  ): Promise<T[]> {
    const noBanco = banco.filter(persistivel);
    const idsBanco = new Set(noBanco.map((item) => item.id));
    const locaisNovos = loadFromStorage<T[]>(chaveLocal, []).filter(
      (item) => persistivel(item) && !idsBanco.has(item.id),
    );
    for (const item of locaisNovos) {
      await api.put(`/${caminho}/${item.id}`, item);
    }
    return [...locaisNovos, ...noBanco];
  }

  function carregarExtrasLocais() {
    const previsoesLocais = loadFromStorage<PrevisaoFornecedor[]>("previsoes-v1", []).filter(previsaoPersistivel);
    const caixasLocais = loadFromStorage<MovimentoCaixa[]>("caixas-v1", []).filter(caixaPersistivel);
    const tiposLocais = loadFromStorage<TipoCaixa[]>("tipos-caixa-v1", []).filter(tipoCaixaPersistivel);
    previsoesRef.current = previsoesLocais;
    caixasRef.current = caixasLocais;
    tiposCaixaRef.current = tiposLocais;
    setPrevisoes(previsoesLocais);
    setCaixas(caixasLocais);
    setTiposCaixa(tiposLocais);
    if (!bancoRef.current) {
      const ajustesLocais = mapaAjustesRelatorio(loadFromStorage<AjusteRelatorio[]>(CHAVE_AJUSTES_RELATORIO, []));
      ajustesRelatorioRef.current = ajustesLocais;
      setAjustesRelatorio(ajustesLocais);
    }
    extrasDecididoRef.current = true;
  }

  async function aplicarExtrasDoBanco(pacote: PacoteSync) {
    if (!Array.isArray(pacote.previsoes) || !Array.isArray(pacote.caixas) || !Array.isArray(pacote.tiposCaixa)) {
      carregarExtrasLocais();
      return;
    }
    if (extrasCarregandoRef.current || extrasNoBancoRef.current) return;
    extrasCarregandoRef.current = true;
    try {
      const previsoesBanco = await migrarListaExtra("previsoes", pacote.previsoes, "previsoes-v1", previsaoPersistivel);
      const caixasBanco = await migrarListaExtra("caixas", pacote.caixas, "caixas-v1", caixaPersistivel);
      const tiposBanco = await migrarListaExtra("tipos-caixa", pacote.tiposCaixa, "tipos-caixa-v1", tipoCaixaPersistivel);
      extrasNoBancoRef.current = true;
      extrasProntosRef.current = true;
      extrasDecididoRef.current = true;
      previsoesGravadasRef.current = previsoesBanco;
      caixasGravadasRef.current = caixasBanco;
      tiposCaixaGravadosRef.current = tiposBanco;
      previsoesRef.current = previsoesBanco;
      caixasRef.current = caixasBanco;
      tiposCaixaRef.current = tiposBanco;
      setPrevisoes(previsoesBanco);
      setCaixas(caixasBanco);
      setTiposCaixa(tiposBanco);
      removeFromStorage("previsoes-v1", "caixas-v1", "tipos-caixa-v1", CHAVE_AJUSTES_RELATORIO);
    } finally {
      extrasCarregandoRef.current = false;
    }
  }

  function aplicarAjustesDoPacote(pacote: PacoteSync) {
    if (!Array.isArray(pacote.ajustesRelatorio)) return;
    const pendentes = idsPendentes();
    const atual = ajustesRelatorioRef.current;
    const proximo = mapaAjustesRelatorio(pacote.ajustesRelatorio);
    for (const [id, item] of Object.entries(atual)) {
      if (pendentes.has(`ajuste-relatorio:${id}`)) proximo[id] = item;
    }
    for (const id of Object.keys(proximo)) {
      if (pendentes.has(`ajuste-relatorio:${id}`) && !atual[id]) delete proximo[id];
    }
    ajustesRelatorioRef.current = proximo;
    setAjustesRelatorio(proximo);
  }

  function aplicarPacote(pacote: PacoteSync) {
    lembrarDestinosDoBanco(pacote.entradas);
    aplicarAjustesDoPacote(pacote);
    if (
      !extrasNoBancoRef.current &&
      Array.isArray(pacote.previsoes) &&
      Array.isArray(pacote.caixas) &&
      Array.isArray(pacote.tiposCaixa)
    ) {
      void aplicarExtrasDoBanco(pacote);
    }
    if (extrasNoBancoRef.current) {
      const pendentes = idsPendentes();
      const segura = <T extends { id: string }>(atual: T[], proxima: T[]) =>
        atual.some((item) => pendentes.has(item.id)) || proxima.some((item) => pendentes.has(item.id))
          ? atual
          : proxima;
      if (Array.isArray(pacote.previsoes)) {
        const lista = segura(previsoesRef.current, pacote.previsoes.filter(previsaoPersistivel));
        previsoesGravadasRef.current = lista;
        previsoesRef.current = lista;
        setPrevisoes(lista);
      }
      if (Array.isArray(pacote.caixas)) {
        const lista = segura(caixasRef.current, pacote.caixas.filter(caixaPersistivel));
        caixasGravadasRef.current = lista;
        caixasRef.current = lista;
        setCaixas(lista);
      }
      if (Array.isArray(pacote.tiposCaixa)) {
        const lista = segura(tiposCaixaRef.current, pacote.tiposCaixa.filter(tipoCaixaPersistivel));
        tiposCaixaGravadosRef.current = lista;
        tiposCaixaRef.current = lista;
        setTiposCaixa(lista);
      }
    }
    const prioridade = idsQueATelaSegura();
    const idsBanco = new Set(pacote.entradas.map((entrada) => entrada.id));
    protegerAusentes(entradasRef.current, idsBanco, prioridade);
    const mesclada = ordenarEntradasPorChegada(mesclarEntradas(entradasRef.current, pacote.entradas, prioridade));
    entradasRef.current = mesclada;
    const pedidosMesclados = mesclarPedidos(pedidosRef.current, pacote.pedidos ?? [], idsComPrioridadePedido());
    pedidosRef.current = pedidosMesclados;
    startTransition(() => {
      setEntradas(mesclada);
      setPedidos(pedidosMesclados);
    });
    return { entradas: mesclada, pedidos: pedidosMesclados };
  }

  useEffect(() => {
    if (!usandoBanco) return;
    let cancelado = false;
    const tentar = async () => {
      if (cancelado || extrasNoBancoRef.current || !bancoRef.current) return;
      try {
        const dados = await api.get<PacoteSync>("/sync");
        if (cancelado) return;
        if (!Array.isArray(dados.previsoes) || !Array.isArray(dados.caixas) || !Array.isArray(dados.tiposCaixa)) return;
        await aplicarExtrasDoBanco(dados);
      } catch {
        extrasNoBancoRef.current = false;
      }
    };
    const id = window.setInterval(() => {
      void tentar();
    }, 4000);
    void tentar();
    return () => {
      cancelado = true;
      window.clearInterval(id);
    };
  }, [usandoBanco]);

  useEffect(() => {
    if (!usandoBanco) return;
    return ouvirSync((pacote) => {
      aplicarPacote(pacote);
      setGravadas((prev) => {
        const next = { ...prev };
        const pendentes = idsPendentes();
        let mudou = false;
        for (const entrada of pacote.entradas) {
          if (!pendentes.has(entrada.id) && entradaPersistivel(entrada)) {
            const gravada = paraApi(entrada);
            if (!prev[entrada.id] || JSON.stringify(prev[entrada.id]) !== JSON.stringify(gravada)) {
              next[entrada.id] = gravada;
              mudou = true;
            }
          }
        }
        return mudou ? next : prev;
      });
    });
  }, [usandoBanco]);

  useEffect(() => {
    guardarVista(entradasParaVista(entradas), pedidos);
  }, [entradas, pedidos]);

  useEffect(() => {
    if (!usandoBanco) return;
    const idsSalvar = new Set([...editadosNestaSessao, ...feitasInformadas, ...criadasNestaAba]);
    for (const id of idsSalvar) {
      const entrada = entradasRef.current.find((item) => item.id === id);
      if (entrada) agendarSalvar(entrada);
      else if (!feitasInformadas.has(id)) limparSuja(id);
    }
    const esperas: number[] = [];
    let atraso = 0;
    for (const id of lerPedidosSujos()) {
      const pedido = pedidosRef.current.find((item) => item.id === id);
      if (!pedido || !pedidoPersistivel(pedido)) {
        limparPedidoSujo(id);
        continue;
      }
      esperas.push(window.setTimeout(() => agendarSalvarPedido(pedido), atraso));
      atraso += 40;
    }
    return () => {
      for (const espera of esperas) window.clearTimeout(espera);
    };
  }, [usandoBanco]);

  useEffect(() => {
    const aoSair = () => {
      guardarVista(entradasRef.current, pedidosRef.current);
      if (!bancoRef.current) return;
      const idsSair = new Set<string>([...feitasInformadas, ...destinosAlterados, ...criadasNestaAba]);
      for (const id of editadosNestaSessao) {
        if (lerSujas().includes(id)) idsSair.add(id);
      }
      for (const id of idsSair) {
        const entrada = entradasRef.current.find((item) => item.id === id);
        if (!entrada || !entradaPersistivel(entrada)) continue;
        if (lerApagadas().has(entrada.id)) continue;
        const seq = (versaoSalva.current.get(entrada.id) ?? 0) + 1;
        versaoSalva.current.set(entrada.id, seq);
        const informaFeita = feitasInformadas.has(entrada.id);
        putAoSair(`/entradas/${entrada.id}`, {
          ...corpoParaGravar(entrada),
          ...extrasDaGravacao(entrada.id),
          autorizacaoToken: tokenLiberacao(entrada.id),
          feitaInformada: informaFeita,
          ...(informaFeita ? { feitaBase: baseFeita(entrada.id) } : {}),
          seq,
          origemSalvar: ORIGEM_SALVAR,
        });
      }
      for (const id of lerPedidosSujos()) {
        const pedido = pedidosRef.current.find((item) => item.id === id);
        if (!pedido || !pedidoPersistivel(pedido)) continue;
        putAoSair(`/pedidos/${pedido.id}`, pedido);
      }
    };
    window.addEventListener("pagehide", aoSair);
    return () => window.removeEventListener("pagehide", aoSair);
  }, []);

  useEffect(() => {
    if (apiRemota || usandoBanco) return;
    saveToStorage("lancamentos-entradas-v5", entradas);
  }, [entradas, usandoBanco]);

  useEffect(() => {
    if (apiRemota || usandoBanco) return;
    saveToStorage("pedidos-v1", pedidos.filter(pedidoPersistivel));
  }, [pedidos, usandoBanco]);

  useEffect(() => {
    if (extrasNoBancoRef.current) {
      if (!extrasProntosRef.current) return;
      void gravarListaExtra("previsoes", previsoes, previsoesGravadasRef, previsaoPersistivel);
      return;
    }
    if (!extrasDecididoRef.current) return;
    saveToStorage("previsoes-v1", previsoes.filter(previsaoPersistivel));
  }, [previsoes]);

  useEffect(() => {
    if (extrasNoBancoRef.current) {
      if (!extrasProntosRef.current) return;
      void gravarListaExtra("caixas", caixas, caixasGravadasRef, caixaPersistivel);
      return;
    }
    if (!extrasDecididoRef.current) return;
    saveToStorage("caixas-v1", caixas.filter(caixaPersistivel));
  }, [caixas]);

  useEffect(() => {
    if (extrasNoBancoRef.current) {
      if (!extrasProntosRef.current) return;
      void gravarListaExtra("tipos-caixa", tiposCaixa, tiposCaixaGravadosRef, tipoCaixaPersistivel);
      return;
    }
    if (!extrasDecididoRef.current) return;
    saveToStorage("tipos-caixa-v1", tiposCaixa.filter(tipoCaixaPersistivel));
  }, [tiposCaixa]);

  function publicar(proxima: EntradaLancamento[], id?: string) {
    if (id) marcarSuja(id);
    entradasRef.current = proxima;
    guardarVista(proxima, pedidosRef.current);
    if (id) {
      const atualizada = proxima.find((entrada) => entrada.id === id);
      if (atualizada) agendarSalvar(atualizada);
    }
    setEntradas(proxima);
  }

  async function repetirFeita(id: string) {
    const agora = entradasRef.current.find((item) => item.id === id);
    if (!agora || !feitaPositiva(agora) || reenvioBaseFeita.has(id)) {
      soltarFeitaRecusada(id);
      await sincronizarAgora({ forcar: true });
      return;
    }
    reenvioBaseFeita.add(id);
    const pacote = await sincronizarAgora({ forcar: true });
    const remota = pacote?.entradas.find((item) => item.id === id);
    if (remota) {
      const gravada = paraApi(remota);
      gravadasRef.current = { ...gravadasRef.current, [id]: gravada };
      setGravadas((prev) => ({ ...prev, [id]: gravada }));
    }
    const atual = entradasRef.current.find((item) => item.id === id);
    if (!atual) return;
    feitasInformadas.add(id);
    marcarFeitaNestaAba(id);
    marcarSuja(id);
    agendarSalvar(atual);
  }

  function agendarSalvar(entrada: EntradaLancamento) {
    if (!bancoRef.current) {
      marcarSuja(entrada.id);
      return;
    }
    invalidarSyncEmCurso();
    marcarPendente(entrada.id);
    const atual = timers.current.get(entrada.id);
    if (atual) window.clearTimeout(atual);
    const versao = (versaoSalva.current.get(entrada.id) ?? 0) + 1;
    versaoSalva.current.set(entrada.id, versao);
    const aindaEhEsta = () => versaoSalva.current.get(entrada.id) === versao;
    timers.current.set(
      entrada.id,
      window.setTimeout(() => {
        if (!aindaEhEsta()) {
          if (!timers.current.has(entrada.id)) limparPendente(entrada.id);
          return;
        }
        timers.current.delete(entrada.id);
        const tela = entradasRef.current.find((item) => item.id === entrada.id);
        if (!tela) {
          limparPendente(entrada.id);
          return;
        }
        if (!entradaPersistivel(tela) && !gravadasRef.current[tela.id]) {
          limparSuja(tela.id);
          limparPendente(tela.id);
          return;
        }
        const enviada = corpoParaGravar(tela);
        const autorizacaoToken = tokenLiberacao(tela.id);
        const querFeita = feitasInformadas.has(tela.id);
        let salvou = false;
        const confirmar = (gravada: EntradaLancamento) => {
          feitasInformadas.delete(entrada.id);
          editadosNestaSessao.delete(entrada.id);
          reenvioFeita.delete(entrada.id);
          reenvioBaseFeita.delete(entrada.id);
          limparFeitaNestaAba(entrada.id);
          limparDestinosAlterados(entrada.id);
          limparToques(entrada.id);
          limparSuja(entrada.id);
          if (autorizacaoToken) {
            consumirLiberacao(entrada.id);
            encerrarLiberacao(entrada.id);
          }
          lembrarDestinosDoBanco([gravada]);
          setGravadas((prev) => ({ ...prev, [entrada.id]: gravada }));
          salvou = true;
        };
        void api
          .put<{ ignorado?: boolean; feitaMantida?: boolean }>(`/entradas/${tela.id}`, {
            ...enviada,
            ...extrasDaGravacao(tela.id),
            autorizacaoToken,
            feitaInformada: querFeita,
            ...(querFeita ? { feitaBase: baseFeita(tela.id) } : {}),
            seq: versao,
            origemSalvar: ORIGEM_SALVAR,
          })
          .then(async (resposta) => {
            invalidarSyncEmCurso();
            if (resposta?.feitaMantida) {
              if (!aindaEhEsta()) return;
              void repetirFeita(entrada.id);
              return;
            }
            if (resposta?.ignorado) {
              if (!aindaEhEsta()) return;
              const agora = entradasRef.current.find((item) => item.id === entrada.id);
              if (!agora) return;
              if (querFeita) feitasInformadas.add(agora.id);
              marcarSuja(agora.id);
              agendarSalvar(agora);
              return;
            }
            const agora = entradasRef.current.find((item) => item.id === entrada.id);
            if (!aindaEhEsta() || (agora && JSON.stringify(corpoParaGravar(agora)) !== JSON.stringify(enviada))) {
              if (agora) {
                marcarSuja(agora.id);
                agendarSalvar(agora);
              }
              return;
            }
            const pacote = await sincronizarAgora({ forcar: true });
            if (!aindaEhEsta()) return;
            const remota = pacote?.entradas?.find((item) => item.id === entrada.id);
            if (!precosGravados(enviada, remota)) {
              marcarSuja(entrada.id);
              editadosNestaSessao.add(entrada.id);
              const tentativas = (tentativasPreco.current.get(entrada.id) ?? 0) + 1;
              tentativasPreco.current.set(entrada.id, tentativas);
              if (tentativas <= 3) {
                window.setTimeout(() => {
                  if (!aindaEhEsta()) return;
                  const deNovo = entradasRef.current.find((item) => item.id === entrada.id);
                  if (deNovo) agendarSalvar(deNovo);
                }, 2000);
              }
              return;
            }
            tentativasPreco.current.delete(entrada.id);
            confirmar(enviada);
          })
          .catch(async (erro) => {
            if (!aindaEhEsta()) return;
            const base = gravadasRef.current[tela.id];
            if (erro instanceof ErroApi && erro.status === 403 && querFeita && base && !reenvioFeita.has(tela.id)) {
              reenvioFeita.add(tela.id);
              const corpo = corpoParaGravar({
                ...base,
                feitaBoa: tela.feitaBoa ?? null,
                feitaFraca: tela.feitaFraca ?? null,
                feitaAa: tela.feitaAa ?? null,
                feitaA: tela.feitaA ?? null,
                feitaPerda: tela.feitaPerda ?? null,
                rendimentoExtra: tela.rendimentoExtra ?? base.rendimentoExtra,
              });
              try {
                const resposta = await api.put<{ feitaMantida?: boolean }>(`/entradas/${tela.id}`, {
                  ...corpo,
                  ...extrasDaGravacao(tela.id),
                  autorizacaoToken,
                  feitaInformada: true,
                  feitaBase: baseFeita(tela.id),
                  seq: versao,
                  origemSalvar: ORIGEM_SALVAR,
                });
                if (!aindaEhEsta()) return;
                if (resposta?.feitaMantida) {
                  void repetirFeita(tela.id);
                  return;
                }
                confirmar(corpo);
                return;
              } catch (deNovo) {
                if (deNovo instanceof ErroApi && (deNovo.status === 401 || deNovo.status === 403 || deNovo.status === 400)) {
                  showError(deNovo.message);
                }
                return;
              }
            }
            if (erro instanceof ErroApi && (erro.status === 401 || erro.status === 403 || erro.status === 400)) {
              if (erro.status === 403 && destinosAlterados.has(tela.id)) {
                limparDestinosAlterados(tela.id);
                limparSuja(tela.id);
                const guardada = gravadasRef.current[tela.id];
                if (guardada && Array.isArray(guardada.destinos)) {
                  const volta = entradasRef.current.map((item) =>
                    item.id === tela.id ? { ...item, destinos: guardada.destinos ?? [] } : item,
                  );
                  entradasRef.current = volta;
                  guardarVista(volta, pedidosRef.current);
                  setEntradas(volta);
                }
              }
              showError(erro.message);
              return;
            }
            window.setTimeout(() => {
              if (!aindaEhEsta()) return;
              const deNovo = entradasRef.current.find((item) => item.id === entrada.id);
              if (deNovo) agendarSalvar(deNovo);
            }, 2000);
          })
          .finally(() => {
            if (salvou && (aindaEhEsta() || !timers.current.has(entrada.id))) limparPendente(entrada.id);
            if (salvou) void sincronizarAgora({ forcar: true });
          });
      }, 300),
    );
  }

  function publicarPedidos(proxima: PedidoCliente[]) {
    pedidosRef.current = proxima;
    guardarVista(entradasParaVista(entradasRef.current), proxima);
    setPedidos(proxima);
  }

  function invalidarSalvarPedido(id: string) {
    const timer = timers.current.get(id);
    if (timer) window.clearTimeout(timer);
    timers.current.delete(id);
    versaoSalva.current.set(id, (versaoSalva.current.get(id) ?? 0) + 1);
    limparPedidoSujo(id);
    limparPendente(id);
  }

  function agendarSalvarPedido(pedido: PedidoCliente) {
    if (!pedidoPersistivel(pedido)) return;
    marcarPedidoSujo(pedido.id);
    if (!bancoRef.current) return;
    invalidarSyncEmCurso();
    marcarPendente(pedido.id);
    const atual = timers.current.get(pedido.id);
    if (atual) window.clearTimeout(atual);
    const versao = (versaoSalva.current.get(pedido.id) ?? 0) + 1;
    versaoSalva.current.set(pedido.id, versao);
    const aindaEhEsta = () => versaoSalva.current.get(pedido.id) === versao;
    timers.current.set(
      pedido.id,
      window.setTimeout(() => {
        if (!aindaEhEsta()) {
          if (!timers.current.has(pedido.id)) limparPendente(pedido.id);
          return;
        }
        timers.current.delete(pedido.id);
        const tela = pedidosRef.current.find((item) => item.id === pedido.id);
        if (!tela || !pedidoPersistivel(tela)) {
          limparPedidoSujo(pedido.id);
          limparPendente(pedido.id);
          return;
        }
        const enviado = { ...tela };
        void api
          .put<{ apagado?: boolean }>(`/pedidos/${tela.id}`, enviado)
          .then((resposta) => {
            invalidarSyncEmCurso();
            const naTela = pedidosRef.current.find((item) => item.id === pedido.id);
            if (!aindaEhEsta()) {
              if (!naTela) void api.delete(`/pedidos/${pedido.id}`);
              else if (pedidoPersistivel(naTela)) agendarSalvarPedido(naTela);
              return;
            }
            if (resposta?.apagado) {
              if (naTela && pedidoPersistivel(naTela)) agendarSalvarPedido(naTela);
              return;
            }
            if (!naTela || JSON.stringify(naTela) !== JSON.stringify(enviado)) {
              if (naTela && pedidoPersistivel(naTela)) agendarSalvarPedido(naTela);
              return;
            }
            limparPedidoSujo(pedido.id);
          })
          .catch((erro) => {
            if (!aindaEhEsta()) return;
            if (erro instanceof ErroApi && (erro.status === 401 || erro.status === 403 || erro.status === 400)) {
              showError(erro.message);
              return;
            }
            window.setTimeout(() => {
              if (!aindaEhEsta()) return;
              const deNovo = pedidosRef.current.find((item) => item.id === pedido.id);
              if (deNovo && pedidoPersistivel(deNovo)) agendarSalvarPedido(deNovo);
            }, 2000);
          })
          .finally(() => {
            if (aindaEhEsta() || !timers.current.has(pedido.id)) limparPendente(pedido.id);
          });
      }, 300),
    );
  }

  const saidas = useMemo(() => saidasDerivadas(entradas), [entradas]);

  async function gravarAjusteRelatorio(id: string, patch: Omit<AjusteRelatorio, "entradaId"> | null) {
    const entradaId = id.trim();
    if (!entradaId) return;
    const pendente = `ajuste-relatorio:${entradaId}`;
    const item: AjusteRelatorio | null =
      patch && !ajusteRelatorioVazio(patch)
        ? {
            entradaId,
            feitaBoa: patch.feitaBoa ?? null,
            feitaAa: patch.feitaAa ?? null,
            feitaA: patch.feitaA ?? null,
            feitaFraca: patch.feitaFraca ?? null,
            feitaPerda: patch.feitaPerda ?? null,
          }
        : null;
    marcarPendente(pendente);
    invalidarSyncEmCurso();
    const anterior = ajustesRelatorioRef.current;
    const proximo = { ...anterior };
    if (item) proximo[entradaId] = item;
    else delete proximo[entradaId];
    ajustesRelatorioRef.current = proximo;
    setAjustesRelatorio(proximo);
    try {
      if (bancoRef.current) {
        if (item) await api.put(`/ajustes-relatorio/${encodeURIComponent(entradaId)}`, item);
        else await api.delete(`/ajustes-relatorio/${encodeURIComponent(entradaId)}`);
      } else {
        saveToStorage(CHAVE_AJUSTES_RELATORIO, Object.values(proximo));
      }
    } catch (erro) {
      ajustesRelatorioRef.current = anterior;
      setAjustesRelatorio(anterior);
      if (erro instanceof ErroApi) showError(erro.message);
      else showError("Não foi possível gravar o ajuste do relatório.");
      throw erro;
    } finally {
      limparPendente(pendente);
    }
  }

  const atualizarAgora = useCallback(async () => {
    if (bancoRef.current) await sincronizarAgora({ forcar: true });
    return {
      entradas: entradasRef.current,
      pedidos: pedidosRef.current,
      ajustesRelatorio: ajustesRelatorioRef.current,
    };
  }, []);

  const value = useMemo<PlanilhaContextValue>(
    () => ({
      entradas,
      pedidos,
      previsoes,
      caixas,
      tiposCaixa,
      ajustesRelatorio,
      dataInicial: toISODate(),
      usandoBanco,
      statusBanco,
      entradaGravada: (id) => gravadas[id],
      getLinhas: (data) => montarLinhas(entradas, data),
      getSaidasDoDia: (data) => saidas.filter((saida) => saida.data === data),
      addEntrada: (dados) => {
        const id = generateId("ent");
        editadosNestaSessao.add(id);
        marcarCriada(id);
        const entrada: EntradaLancamento = { destinos: [], ...dados, id };
        publicar([...entradasRef.current, entrada], id);
        return id;
      },
      updateEntrada: (id, patch) => {
        editadosNestaSessao.add(id);
        marcarCamposTocados(id, patch);
        if ("observacao" in patch) lembrarObservacao(id, patch.observacao);
        if ("tipoCaixa" in patch) lembrarTipoCaixa(id, patch.tipoCaixa);
        if ("feitaBoa" in patch || "feitaFraca" in patch || "feitaAa" in patch || "feitaA" in patch || "feitaPerda" in patch) {
          feitasInformadas.add(id);
          marcarFeitaNestaAba(id);
          const atual = entradasRef.current.find((entrada) => entrada.id === id);
          lembrarFeita(
            id,
            "feitaBoa" in patch ? patch.feitaBoa : atual?.feitaBoa,
            "feitaFraca" in patch ? patch.feitaFraca : atual?.feitaFraca,
            "feitaAa" in patch ? patch.feitaAa : atual?.feitaAa,
            "feitaA" in patch ? patch.feitaA : atual?.feitaA,
            "feitaPerda" in patch ? patch.feitaPerda : atual?.feitaPerda,
          );
        }
        publicar(
          entradasRef.current.map((entrada) => (entrada.id === id ? { ...entrada, ...patch } : entrada)),
          id,
        );
      },
      removeEntrada: (id) => {
        const eraCriada = criadasNestaAba.has(id);
        feitasInformadas.delete(id);
        editadosNestaSessao.delete(id);
        reenvioFeita.delete(id);
        reenvioBaseFeita.delete(id);
        limparFeitaNestaAba(id);
        limparDestinosAlterados(id);
        limparToques(id);
        marcarApagada(id);
        esquecerCriada(id);
        invalidarSyncEmCurso();
        const timer = timers.current.get(id);
        if (timer) window.clearTimeout(timer);
        timers.current.delete(id);
        limparSuja(id);
        versaoSalva.current.set(id, (versaoSalva.current.get(id) ?? 0) + 1);
        lembrarObservacao(id, "");
        lembrarFeita(id, null, null, null, null, null);
        const snapshot = gravadasRef.current[id];
        const proxima = entradasRef.current.filter((entrada) => entrada.id !== id);
        entradasRef.current = proxima;
        guardarVista(proxima, pedidosRef.current);
        setEntradas(proxima);
        if (bancoRef.current) {
          marcarPendente(id);
          void api
            .delete(`/entradas/${id}`)
            .then(() => {
              setGravadas((prev) => {
                const { [id]: _apagada, ...resto } = prev;
                return resto;
              });
            })
            .catch((erro) => {
              esquecerApagada(id);
              if (eraCriada) marcarCriada(id);
              if (snapshot) {
                const volta = [...entradasRef.current, snapshot];
                entradasRef.current = volta;
                guardarVista(volta, pedidosRef.current);
                setEntradas(volta);
              }
              if (erro instanceof ErroApi) showError(erro.message);
            })
            .finally(() => limparPendente(id));
        }
      },
      addDestino: (entradaId, destino) => {
        marcarDestinosAlterados(entradaId);
        const novo = { ...destino, id: generateId("dest") };
        publicar(
          entradasRef.current.map((entrada) =>
            entrada.id === entradaId
              ? { ...entrada, destinos: [...(entrada.destinos ?? []), novo] }
              : entrada,
          ),
          entradaId,
        );
      },
      updateDestino: (entradaId, destinoId, patch) => {
        marcarDestinosAlterados(entradaId);
        publicar(
          entradasRef.current.map((entrada) =>
            entrada.id === entradaId
              ? {
                  ...entrada,
                  destinos: (entrada.destinos ?? []).map((destino) =>
                    destino.id === destinoId ? { ...destino, ...patch } : destino,
                  ),
                }
              : entrada,
          ),
          entradaId,
        );
      },
      definirCaixa: (data, fornecedor, tipo, pegou) => {
        const nome = fornecedor.trim();
        const tipoNome = tipo.trim();
        if (!nome || !tipoNome) return;
        const pegouN = Number.isFinite(pegou) && pegou > 0 ? pegou : 0;
        setCaixas((prev) => {
          const indice = prev.findIndex(
            (item) =>
              item.data === data &&
              mesmaPessoa(item.fornecedor, nome) &&
              mesmoTipoCaixa(item.tipo ?? "", tipoNome),
          );
          if (pegouN <= 0) {
            if (indice < 0) return prev;
            return prev.filter((_, i) => i !== indice);
          }
          if (indice >= 0) {
            const atual = prev[indice];
            if (atual.pegou === pegouN && atual.fornecedor === nome && atual.tipo === tipoNome) {
              return prev;
            }
            const proxima = [...prev];
            proxima[indice] = { ...atual, fornecedor: nome, tipo: tipoNome, veio: 0, pegou: pegouN };
            return proxima;
          }
          return [...prev, { id: generateId("cx"), data, fornecedor: nome, tipo: tipoNome, veio: 0, pegou: pegouN }];
        });
      },
      addTipoCaixa: (nome) => {
        const limpo = nome.trim();
        if (!limpo) return false;
        let criou = false;
        setTiposCaixa((prev) => {
          if (prev.some((tipo) => mesmoTipoCaixa(tipo.nome, limpo))) return prev;
          criou = true;
          return [...prev, { id: generateId("tcx"), nome: limpo }];
        });
        return criou;
      },
      salvarAjusteRelatorio: (id, patch) => gravarAjusteRelatorio(id, patch),
      limparAjusteRelatorio: (id) => gravarAjusteRelatorio(id, null),
      removeTipoCaixa: (id) => {
        setTiposCaixa((prev) => prev.filter((tipo) => tipo.id !== id));
      },
      addPedido: (dados) => {
        const existente = pedidoExistente(
          pedidosRef.current,
          dados.data,
          dados.cliente,
          dados.mercadoria,
          dados.tipo,
        );
        if (existente) {
          const atualizado = { ...existente, qtd: existente.qtd + dados.qtd };
          publicarPedidos(pedidosRef.current.map((pedido) => (pedido.id === existente.id ? atualizado : pedido)));
          agendarSalvarPedido(atualizado);
          return existente.id;
        }
        const id = generateId("ped");
        const pedido: PedidoCliente = { ...dados, id };
        publicarPedidos([...pedidosRef.current, pedido]);
        agendarSalvarPedido(pedido);
        return id;
      },
      definirPedido: (dados) => {
        const daLinha = pedidosRef.current.filter(
          (pedido) =>
            pedido.data === dados.data &&
            mesmaChave(pedido.cliente, dados.cliente) &&
            mesmaChave(pedido.mercadoria, dados.mercadoria),
        );
        const quantidade = dados.qtd;
        const apagar = (lista: PedidoCliente[]) => {
          for (const pedido of lista) {
            invalidarSalvarPedido(pedido.id);
            if (bancoRef.current) {
              marcarPendente(pedido.id);
              void api.delete(`/pedidos/${pedido.id}`).finally(() => limparPendente(pedido.id));
            }
          }
        };
        if (quantidade == null || !Number.isFinite(quantidade) || quantidade <= 0) {
          if (daLinha.length === 0) return;
          apagar(daLinha);
          const ids = new Set(daLinha.map((pedido) => pedido.id));
          publicarPedidos(pedidosRef.current.filter((pedido) => !ids.has(pedido.id)));
          return;
        }
        const tipo = daLinha[0]?.tipo || dados.tipo?.trim() || "BOM";
        if (daLinha.length === 1 && daLinha[0].qtd === quantidade && mesmaChave(daLinha[0].tipo || "BOM", tipo)) {
          return;
        }
        if (daLinha.length === 0) {
          const id = generateId("ped");
          const pedido: PedidoCliente = {
            id,
            data: dados.data,
            cliente: dados.cliente,
            mercadoria: dados.mercadoria,
            tipo,
            qtd: quantidade,
          };
          publicarPedidos([...pedidosRef.current, pedido]);
          agendarSalvarPedido(pedido);
          return;
        }
        const [primeiro, ...resto] = daLinha;
        const atualizado: PedidoCliente = { ...primeiro, qtd: quantidade, tipo };
        const idsResto = new Set(resto.map((pedido) => pedido.id));
        apagar(resto);
        publicarPedidos(
          pedidosRef.current
            .filter((pedido) => !idsResto.has(pedido.id))
            .map((pedido) => (pedido.id === primeiro.id ? atualizado : pedido)),
        );
        agendarSalvarPedido(atualizado);
      },
      removePedido: (id) => {
        invalidarSalvarPedido(id);
        publicarPedidos(pedidosRef.current.filter((pedido) => pedido.id !== id));
        if (bancoRef.current) {
          marcarPendente(id);
          void api.delete(`/pedidos/${id}`).finally(() => limparPendente(id));
        }
      },
      definirPrevisao: (data, mercadoria, qtd, fornecedor) => {
        const nome = mercadoria.trim();
        if (!nome) return;
        const qtdN = Number.isFinite(qtd) && qtd > 0 ? qtd : 0;
        const existente = previsaoExistente(previsoesRef.current, data, nome, fornecedor);
        const forn = fornecedor?.trim() || undefined;
        setPrevisoes((prev) => {
          if (qtdN <= 0) {
            if (!existente) return prev;
            return prev.filter((item) => item.id !== existente.id);
          }
          if (existente) {
            if (
              existente.qtd === qtdN &&
              existente.mercadoria === nome &&
              (existente.fornecedor ?? "") === (forn ?? "")
            ) {
              return prev;
            }
            return prev.map((item) =>
              item.id === existente.id ? { ...item, mercadoria: nome, qtd: qtdN, fornecedor: forn } : item,
            );
          }
          return [
            ...prev,
            { id: generateId("prev"), data, mercadoria: nome, qtd: qtdN, fornecedor: forn },
          ];
        });
      },
      atualizarPrevisao: (id, patch) => {
        setPrevisoes((prev) => {
          const atual = prev.find((item) => item.id === id);
          if (!atual) return prev;
          const proximo = { ...atual, ...patch };
          if (!previsaoPersistivel(proximo)) return prev.filter((item) => item.id !== id);
          return prev.map((item) => (item.id === id ? proximo : item));
        });
      },
      removePrevisao: (id) => {
        setPrevisoes((prev) => prev.filter((item) => item.id !== id));
      },
      removeDestino: (entradaId, destinoId) => {
        const removidos = destinosRemovidosNestaAba.get(entradaId) ?? new Set<string>();
        removidos.add(destinoId);
        destinosRemovidosNestaAba.set(entradaId, removidos);
        marcarDestinosAlterados(entradaId);
        publicar(
          entradasRef.current.map((entrada) =>
            entrada.id === entradaId
              ? { ...entrada, destinos: (entrada.destinos ?? []).filter((destino) => destino.id !== destinoId) }
              : entrada,
          ),
          entradaId,
        );
      },
      garantirLinhasDoDia: (data, minimo = LINHAS_PADRAO) => {
        setEntradas((prev) => {
          const doDia = prev.filter((entrada) => entrada.data === data).length;
          if (doDia >= minimo) return prev;
          return [...prev, ...criarEntradasVazias(data, minimo - doDia)];
        });
      },
      garantirDestinosDoDia: (entradaId, data, origem, minimo = LINHAS_DESTINO_PADRAO) => {
        setEntradas((prev) => {
          const entrada = prev.find((item) => item.id === entradaId);
          if (!entrada) return prev;
          const atuais =
            origem === "estoque"
              ? destinosDoEstoqueNoDia(entrada, data)
              : destinosDaFolhaNoDia(entrada, data);
          const faltam = minimo - atuais.length;
          if (faltam <= 0) return prev;
          return prev.map((item) =>
            item.id === entradaId
              ? {
                  ...item,
                  destinos: [
                    ...(item.destinos ?? []),
                    ...criarDestinosVazios(faltam, data, origem, tipoPadraoDestino(item.mercadoria, origem, item)),
                  ],
                }
              : item,
          );
        });
      },
      resumo: (data) => resumoDoDia(entradas, data),
      sobras: (data) => sobrasPorDia(entradas, data),
      atualizarAgora,
    }),
    [entradas, pedidos, previsoes, caixas, tiposCaixa, ajustesRelatorio, saidas, usandoBanco, statusBanco, gravadas, atualizarAgora],
  );

  return <PlanilhaContext.Provider value={value}>{children}</PlanilhaContext.Provider>;
}

export function usePlanilha(): PlanilhaContextValue {
  const ctx = useContext(PlanilhaContext);
  if (!ctx) throw new Error("usePlanilha deve ser usado dentro de PlanilhaProvider");
  return ctx;
}
