import type {
  AjusteRelatorio,
  Anotacao,
  Classificacao,
  Cliente,
  EntradaLancamento,
  Fornecedor,
  MovimentoCaixa,
  PedidoCliente,
  PrevisaoFornecedor,
  Produto,
  TipoCaixa,
} from "../types";
import { api } from "./http";

export type PacoteSync = {
  versao: number;
  entradas: EntradaLancamento[];
  fornecedores: Fornecedor[];
  produtos: Produto[];
  clientes: Cliente[];
  pedidos?: PedidoCliente[];
  anotacoes?: Anotacao[];
  classificacoes?: Classificacao[];
  previsoes?: PrevisaoFornecedor[];
  caixas?: MovimentoCaixa[];
  tiposCaixa?: TipoCaixa[];
  ajustesRelatorio?: AjusteRelatorio[];
};

type Ouvinte = (pacote: PacoteSync) => void;

const ouvintes = new Set<Ouvinte>();
const pendentes = new Set<string>();
const INTERVALO_VERSAO = 2000;
const INTERVALO_COMPLETO = 20000;

let timer: number | null = null;
let versaoLocal = -1;
let ligado = false;
let pausas = 0;
let geracao = 0;
let ultimoPacoteEm = 0;
let emCurso: Promise<PacoteSync | null> | null = null;

/** Descarta um GET /sync que já estava no ar, para um pacote antigo não apagar o que acabou de ser digitado. */
export function invalidarSyncEmCurso() {
  geracao += 1;
}

export function marcarPendente(id: string) {
  pendentes.add(id);
}

export function limparPendente(id: string) {
  pendentes.delete(id);
}

export function idsPendentes(): Set<string> {
  return new Set(pendentes);
}

export function pausarSync() {
  pausas += 1;
}

export function retomarSync() {
  pausas = Math.max(0, pausas - 1);
  if (pausas === 0) void sincronizarAgora();
}

async function buscar(forcar: boolean): Promise<PacoteSync | null> {
  if (!ligado) return null;
  if (!forcar && pausas > 0) return null;
  const visto = geracao;
  try {
    const meta = await api.get<{ versao: number }>("/versao", { signal: AbortSignal.timeout(12000) });
    if (!ligado || visto !== geracao) return null;
    if (!forcar && pausas > 0) return null;
    const versaoMudou = meta.versao !== versaoLocal;
    const atrasado = Date.now() - ultimoPacoteEm >= INTERVALO_COMPLETO;
    if (!forcar && !versaoMudou && !atrasado) return null;
    const pacote = await api.get<PacoteSync>("/sync", { signal: AbortSignal.timeout(20000) });
    if (!ligado || visto !== geracao) return null;
    if (!forcar && pausas > 0) return null;
    versaoLocal = pacote.versao;
    ultimoPacoteEm = Date.now();
    for (const ouvinte of ouvintes) ouvinte(pacote);
    return pacote;
  } catch {
    return null;
  }
}

/** Busca a folha no banco. `forcar` ignora a pausa e a versão, para a impressão sair com o que o outro notebook já gravou. */
export function sincronizarAgora(opcoes?: { forcar?: boolean }): Promise<PacoteSync | null> {
  const forcar = Boolean(opcoes?.forcar);
  if (emCurso && !forcar) return emCurso;
  const anterior = emCurso ?? Promise.resolve(null);
  const execucao = anterior.then(
    () => buscar(forcar),
    () => buscar(forcar),
  );
  emCurso = execucao.finally(() => {
    if (emCurso === execucao) emCurso = null;
  });
  return execucao;
}

export function registrarVersao(versao: number) {
  versaoLocal = versao;
  ultimoPacoteEm = Date.now();
}

export function ouvirSync(ouvinte: Ouvinte) {
  ouvintes.add(ouvinte);
  if (timer == null) {
    ligado = true;
    void sincronizarAgora();
    timer = window.setInterval(() => void sincronizarAgora(), INTERVALO_VERSAO);
    document.addEventListener("visibilitychange", () => {
      if (!document.hidden) void sincronizarAgora({ forcar: true });
    });
  }
  return () => {
    ouvintes.delete(ouvinte);
  };
}
